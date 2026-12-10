"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronLeft, PanelRight } from "lucide-react";
import { cn, formatPhone } from "@/lib/utils";
import { ContactAvatar } from "@/components/avatar";
import type { ConversationDto, MessageDto } from "@/lib/types";
import { CHANNEL_LABEL, type Channel } from "@/lib/channels";
import { ChannelBadge } from "@/components/channel-badge";
import { useEvents } from "@/components/use-events";
import { ConversationList } from "./conversation-list";
import { useFijar } from "./use-fijar";
import { PinHeaderButton } from "./pin-toggle";
import { MessageThread } from "./message-thread";
import { Composer } from "./composer";
import { ContactPanel } from "./contact-panel";
import { EnsenarDialog } from "@/components/agencia/ensenar-dialog";
import { useToast } from "@/components/ui/toast-provider";
import { momentosParaEnsenar, type Momento } from "@/lib/ensenar";
import { fundirMensajes } from "@/lib/hilo";

/**
 * Texto que ya salió del compositor pero cuyo POST todavía viaja. Existe solo
 * en el cliente: se pinta como burbuja "enviando" para que escribir el
 * siguiente renglón no espere a Meta (~1,5 s de ida y vuelta).
 */
type PendingOut = {
  id: string;
  conversationId: string;
  text: string;
  createdAt: string;
};

/**
 * `xl` es el umbral donde caben las tres columnas (lista + hilo + detalles).
 * Debajo, el panel de detalles flota sobre el hilo. Debe coincidir con el
 * breakpoint `xl:` que usan las clases de la sección de detalles.
 */
const PANEL_MEDIA_QUERY = "(min-width: 1280px)";
const isWideEnoughForPanel = () =>
  typeof window !== "undefined" && window.matchMedia(PANEL_MEDIA_QUERY).matches;

/** Las respuestas ya enseñadas (o descartadas) no vuelven a ofrecerse en este navegador. */
const ENSENADOS_KEY = "allok.ensenados";

function leerEnsenados(): ReadonlySet<string> {
  try {
    if (typeof window === "undefined") return new Set();
    const raw = JSON.parse(localStorage.getItem(ENSENADOS_KEY) ?? "[]") as unknown;
    return new Set(Array.isArray(raw) ? raw.map(String) : []);
  } catch {
    return new Set();
  }
}

function guardarEnsenados(ids: ReadonlySet<string>): void {
  try {
    localStorage.setItem(ENSENADOS_KEY, JSON.stringify([...ids].slice(-500)));
  } catch {
    // Sin almacenamiento (modo privado): solo se vuelve a ofrecer.
  }
}

export function InboxClient({
  channels,
  owner = false,
  saasMode = false,
  whatsappConnected = true,
}: {
  channels: readonly Channel[];
  /** Solo el dueño edita el conocimiento: solo él ve «Enséñaselo a tu agente». */
  owner?: boolean;
  /** En el SaaS la bandeja vacía no ofrece datos de demostración (gastarían la prueba). */
  saasMode?: boolean;
  whatsappConnected?: boolean;
}) {
  const multiChannel = channels.length > 1;
  const [conversations, setConversations] = useState<ConversationDto[] | null>(
    null
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [pending, setPending] = useState<PendingOut[]>([]);
  // Arranca cerrado: en pantallas angostas el panel de detalles es un cajón
  // ENCIMA del hilo, así que abrirlo por defecto taparía la conversación. El
  // efecto de abajo lo abre solo si de veras hay tres columnas de ancho.
  const [panelOpen, setPanelOpen] = useState(false);
  // Se incrementa con cada evento SSE que puede cambiar la etapa/lead o el
  // estado del agente: el panel de detalles lo observa y refetch en vivo.
  const [detailRev, setDetailRev] = useState(0);

  useEffect(() => {
    if (!isWideEnoughForPanel()) return;
    setPanelOpen(localStorage.getItem("vocero.panelOpen") !== "false");
  }, []);
  const togglePanel = useCallback((open: boolean) => {
    setPanelOpen(open);
    // La preferencia es de escritorio: abrir el cajón en el teléfono no debe
    // reescribir cómo queda la Bandeja en la computadora.
    if (isWideEnoughForPanel()) {
      localStorage.setItem("vocero.panelOpen", String(open));
    }
  }, []);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const lastFetchRef = useRef<string | null>(null);
  const tmpSeq = useRef(0);
  // Los envíos salen en fila: el compositor ya no espera, pero WhatsApp debe
  // recibir "hola" antes que el renglón siguiente. Sin esta cadena, dos POST
  // simultáneos pueden llegar a Meta en desorden.
  const sendQueue = useRef<Promise<unknown>>(Promise.resolve());

  const refetchConversations = useCallback(async () => {
    const res = await fetch("/api/conversations").catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { conversations: ConversationDto[] };
    setConversations(data.conversations);
    lastFetchRef.current = new Date().toISOString();
  }, []);
  // 070 — Chats fijados (de cada usuario).
  const fijar = useFijar(conversations, setConversations, refetchConversations);

  // El hilo baja por páginas (la última primero): un chat de meses ya no se
  // descarga entero en cada envío. Releer trae la última página y la funde
  // con lo cargado, así no se pierden las páginas viejas que el dueño abrió.
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const refetchMessages = useCallback(
    async (conversationId: string, opts: { replace?: boolean } = {}) => {
      const res = await fetch(
        `/api/conversations/${conversationId}/messages`
      ).catch(() => null);
      if (!res?.ok) return;
      const data = (await res.json()) as { messages: MessageDto[]; hasMore?: boolean };
      if (selectedIdRef.current !== conversationId) return;
      if (opts.replace) {
        setMessages(data.messages);
        setHasMore(Boolean(data.hasMore));
      } else {
        setMessages((prev) => fundirMensajes(prev, data.messages));
      }
    },
    []
  );

  const loadOlder = useCallback(async () => {
    const conversationId = selectedIdRef.current;
    const oldest = messages[0];
    if (!conversationId || !oldest || loadingOlder) return;
    setLoadingOlder(true);
    const res = await fetch(
      `/api/conversations/${conversationId}/messages?beforeId=${encodeURIComponent(oldest.id)}`
    ).catch(() => null);
    setLoadingOlder(false);
    if (!res?.ok || selectedIdRef.current !== conversationId) return;
    const data = (await res.json()) as { messages: MessageDto[]; hasMore?: boolean };
    setMessages((prev) => fundirMensajes(prev, data.messages));
    setHasMore(Boolean(data.hasMore));
  }, [messages, loadingOlder]);

  useEffect(() => {
    void refetchConversations();
  }, [refetchConversations]);

  // Los eventos llegan en ráfaga (mensaje nuevo → marcado leído → cambio de
  // estado): una sola relectura de la lista por ráfaga, no una por evento.
  const listTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleConversations = useCallback(() => {
    if (listTimer.current) clearTimeout(listTimer.current);
    listTimer.current = setTimeout(() => void refetchConversations(), 250);
  }, [refetchConversations]);
  useEffect(
    () => () => {
      if (listTimer.current) clearTimeout(listTimer.current);
    },
    []
  );

  const select = useCallback(
    (id: string) => {
      setSelectedId(id);
      setMessages([]);
      setHasMore(false);
      void refetchMessages(id, { replace: true });
      void fetch(`/api/conversations/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ markRead: true }),
      });
    },
    [refetchMessages]
  );

  // 079 — Mensaje al que saltar, elegido en el buscador de la Bandeja.
  const [salto, setSalto] = useState<{ conversationId: string; messageId: string; nonce: number } | null>(null);
  const abrirMensaje = useCallback(
    (r: { conversationId: string; messageId: string }) => {
      setSalto({ conversationId: r.conversationId, messageId: r.messageId, nonce: Date.now() });
      if (selectedIdRef.current !== r.conversationId) select(r.conversationId);
    },
    [select]
  );
  const elegirConversacion = useCallback(
    (id: string) => {
      setSalto(null);
      select(id);
    },
    [select]
  );

  // Enlace directo desde Contactos/Pipeline: /inbox?contact=<id>
  const searchParams = useSearchParams();
  const contactParam = searchParams.get("contact");
  useEffect(() => {
    if (!contactParam || selectedIdRef.current) return;
    const match = conversations?.find((c) => c.contact.id === contactParam);
    if (match) select(match.id);
  }, [contactParam, conversations, select]);

  // Upstream 077 — El aviso «Esperando» abre una conversación por su id:
  // /inbox?conversation=<id>. Cada enlace se atiende una vez, aunque ya haya
  // otra abierta (el aviso puede llegar con la Bandeja en otro chat).
  const conversationParam = searchParams.get("conversation");
  const atendido = useRef<string | null>(null);
  useEffect(() => {
    if (!conversationParam || atendido.current === conversationParam) return;
    if (!conversations?.some((c) => c.id === conversationParam)) return;
    atendido.current = conversationParam;
    if (selectedIdRef.current !== conversationParam) select(conversationParam);
  }, [conversationParam, conversations, select]);

  useEvents({
    onMessageNew: ({ conversationId, message }) => {
      if (selectedIdRef.current === conversationId) {
        const m = message as MessageDto;
        setMessages((prev) =>
          prev.some((x) => x.id === m.id) ? prev : [...prev, m]
        );
        void fetch(`/api/conversations/${conversationId}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ markRead: true }),
        });
      }
      scheduleConversations();
      // Un entrante nuevo puede crear/mover el lead: refresca el panel.
      setDetailRev((v) => v + 1);
    },
    onMessageStatus: ({ conversationId, messageId, status, error, transcript }) => {
      if (selectedIdRef.current !== conversationId) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? {
                ...m,
                status: status as MessageDto["status"],
                error: error ?? null,
                // Nea transcribió un adjunto (item 10): el hilo lo pinta sin
                // esperar a un refetch completo.
                ...(transcript !== undefined ? { transcript } : {}),
              }
            : m
        )
      );
    },
    onConversationUpdated: () => {
      scheduleConversations();
      // El agente movió de etapa o cambió el handoff: refresca el panel en vivo.
      setDetailRev((v) => v + 1);
    },
    onReconnect: () => {
      // Catch-up tras reconexión (contrato sse.md): refetch completo.
      void refetchConversations();
      if (selectedIdRef.current) void refetchMessages(selectedIdRef.current);
      setDetailRev((v) => v + 1);
    },
  });

  const selected = conversations?.find((c) => c.id === selectedId) ?? null;

  // Fork — «Enséñaselo a tu agente»: lo que el dueño contestó por el agente.
  const notify = useToast();
  const [ensenando, setEnsenando] = useState<string | null>(null);
  const [ensenados, setEnsenados] = useState<ReadonlySet<string>>(() => leerEnsenados());
  const momentos = useMemo(() => (owner ? momentosParaEnsenar(messages) : new Map<string, Momento>()), [owner, messages]);
  const ensenables = useMemo(
    () => new Set([...momentos.keys()].filter((id) => !ensenados.has(id))),
    [momentos, ensenados]
  );
  const momentoActivo = ensenando ? momentos.get(ensenando) ?? null : null;
  function marcarEnsenado(id: string) {
    const next = new Set(ensenados).add(id);
    setEnsenados(next);
    guardarEnsenados(next);
  }

  /**
   * Hilo visible = lo confirmado + lo que aún viaja. El mensaje real puede
   * llegar por refetch o por SSE antes de que retiremos el provisional, así
   * que cada pendiente se empareja con UN mensaje real (no por texto suelto:
   * mandar "hola" dos veces seguidas no debe borrar la segunda burbuja).
   */
  const thread = useMemo(() => {
    const propios = pending.filter((p) => p.conversationId === selectedId);
    if (propios.length === 0) return messages;
    const emparejados = new Set<string>();
    const visibles = propios.filter((p) => {
      const real = messages.find(
        (m) =>
          !emparejados.has(m.id) &&
          m.direction === "out" &&
          m.text === p.text &&
          Date.parse(m.createdAt) >= Date.parse(p.createdAt) - 60_000
      );
      if (real) emparejados.add(real.id);
      return !real;
    });
    if (visibles.length === 0) return messages;
    return [
      ...messages,
      ...visibles.map<MessageDto>((p) => ({
        id: p.id,
        conversationId: p.conversationId,
        direction: "out",
        type: "text",
        text: p.text,
        status: "pending",
        error: null,
        aiGenerated: false,
        origin: "operator",
        media: null,
        transcript: null,
        createdAt: p.createdAt,
      })),
    ];
  }, [messages, pending, selectedId]);

  /**
   * El compositor NO espera a que esto termine: limpia su campo al instante y
   * aquí se pinta la burbuja "enviando". Si el envío falla, la burbuja se
   * retira y el error vuelve al compositor, que devuelve el texto — un mensaje
   * jamás se pierde en silencio.
   */
  const sendText = useCallback(
    async (text: string): Promise<string | null> => {
      const conversationId = selectedIdRef.current;
      if (!conversationId) return "Sin conversación seleccionada";

      const tmpId = `tmp_${++tmpSeq.current}`;
      setPending((prev) => [
        ...prev,
        {
          id: tmpId,
          conversationId,
          text,
          createdAt: new Date().toISOString(),
        },
      ]);
      const drop = () => setPending((prev) => prev.filter((p) => p.id !== tmpId));

      const run = async (): Promise<string | null> => {
        const res = await fetch(`/api/conversations/${conversationId}/messages`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text }),
        }).catch(() => null);
        if (!res) {
          drop();
          return "Sin conexión con el servidor";
        }
        if (!res.ok) {
          const data = (await res.json().catch(() => null)) as {
            error?: { message?: string };
          } | null;
          drop();
          return data?.error?.message ?? "No se pudo enviar el mensaje";
        }
        // Primero traer el mensaje real, después quitar el provisional: al
        // revés, la burbuja parpadearía.
        await refetchMessages(conversationId);
        drop();
        void refetchConversations();
        return null;
      };

      const queued = sendQueue.current.then(run, run);
      sendQueue.current = queued.catch(() => null);
      return queued;
    },
    [refetchMessages, refetchConversations]
  );

  const patchConversation = useCallback(
    async (patch: { aiEnabled?: boolean; reactivate?: boolean }): Promise<boolean> => {
      if (!selectedIdRef.current) return false;
      const res = await fetch(`/api/conversations/${selectedIdRef.current}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      }).catch(() => null);
      void refetchConversations();
      return res?.ok === true;
    },
    [refetchConversations]
  );

  return (
    <div className="flex h-full">
      {/* Móvil: una columna a la vez. La lista cede la pantalla completa al
          hilo en cuanto hay conversación elegida (patrón maestro-detalle). */}
      <section
        className={cn(
          "w-full shrink-0 overflow-hidden border-r md:w-[300px] lg:w-[360px]",
          selected && "max-md:hidden"
        )}
      >
        {fijar.error && (
          <p data-aviso-fijar role="status" className="border-b px-4 py-2.5 text-xs text-danger-text">
            {fijar.error}
          </p>
        )}
        <ConversationList
          conversations={conversations}
          channels={channels}
          saasMode={saasMode}
          whatsappConnected={whatsappConnected}
          owner={owner}
          selectedId={selectedId}
          onSelect={elegirConversacion}
          onOpenMessage={abrirMensaje}
          onTogglePin={(c) => void fijar.toggle(c)}
          onSeeded={() => void refetchConversations()}
        />
      </section>

      <section
        className={cn(
          "flex min-w-0 flex-1 flex-col",
          !selected && "max-md:hidden"
        )}
      >
        {selected ? (
          <>
            <header className="flex items-center justify-between gap-1 border-b bg-background px-2 py-2.5 md:px-4">
              {/* Volver a la lista: en móvil el hilo ocupa toda la pantalla. */}
              <button
                onClick={() => setSelectedId(null)}
                aria-label="Volver a las conversaciones"
                className="shrink-0 rounded-md p-1.5 text-text-2 hover:bg-accent hover:text-foreground md:hidden"
              >
                <ChevronLeft className="h-5 w-5" strokeWidth={1.8} />
              </button>
              <div className="flex min-w-0 flex-1 items-center gap-3 p-1">
                <ContactAvatar
                  name={selected.contact.name}
                  seed={selected.contact.id}
                  size="md"
                />
                <div className="min-w-0">
                  <p className="flex min-w-0 items-center gap-1.5 text-[15px] font-bold leading-tight tracking-tight">
                    {multiChannel && <ChannelBadge channel={selected.channel} />}
                    <span className="truncate">{selected.contact.name}</span>
                  </p>
                  <p
                    className={cn(
                      "mt-0.5 font-mono text-[10.5px] tracking-[0.04em]",
                      selected.windowOpen
                        ? "font-medium text-success-text"
                        : "text-text-3"
                    )}
                  >
                    {selected.windowOpen
                      ? "ventana abierta"
                      : selected.contact.phone
                        ? formatPhone(selected.contact.phone)
                        : // Instagram no tiene teléfono: decir "Sin teléfono"
                          // sería contestar una pregunta que nadie hizo.
                          CHANNEL_LABEL[selected.channel]}
                  </p>
                </div>
              </div>
              <PinHeaderButton
                pinned={Boolean(selected.pinnedAt)}
                onToggle={() => void fijar.toggle(selected)}
              />
              {!panelOpen && (
                <button
                  onClick={() => togglePanel(true)}
                  aria-label="Mostrar detalles"
                  className="shrink-0 rounded-full border border-border-strong p-1.5 text-text-3 transition-colors hover:border-text-3 hover:text-foreground"
                >
                  <PanelRight className="h-4 w-4" strokeWidth={1.7} />
                </button>
              )}
            </header>
            {momentoActivo && ensenando && (
              <EnsenarDialog
                momento={momentoActivo}
                onCancel={() => setEnsenando(null)}
                onSaved={() => {
                  marcarEnsenado(ensenando);
                  setEnsenando(null);
                  notify("Listo: tu agente ya lo sabe.");
                }}
              />
            )}
            <MessageThread
              irA={salto?.conversationId === selected.id ? salto : null}
              messages={thread}
              hasMore={hasMore}
              loadingOlder={loadingOlder}
              onLoadOlder={() => void loadOlder()}
              ensenables={owner ? ensenables : undefined}
              onEnsenar={owner ? (id) => setEnsenando(id) : undefined}
            />
            <Composer
              conversation={selected}
              onSend={sendText}
              onSent={() => {
                if (selectedIdRef.current)
                  void refetchMessages(selectedIdRef.current);
                void refetchConversations();
              }}
            />
          </>
        ) : (
          <div className="thread-bg flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
            <p className="font-serif text-[24px] italic leading-tight text-text-2">
              Elige una conversación para ver el hilo
            </p>
            <p className="kicker">Bandeja · tiempo real</p>
          </div>
        )}
      </section>

      {/* Velo del cajón de detalles (solo donde no caben tres columnas). */}
      {panelOpen && selected && (
        <button
          aria-label="Cerrar los detalles"
          tabIndex={-1}
          onClick={() => togglePanel(false)}
          className="fixed inset-0 z-30 bg-overlay xl:hidden"
        />
      )}

      <section
        className={cn(
          "shrink-0 overflow-hidden border-l transition-[width] duration-200",
          // Debajo de xl no hay ancho para una tercera columna: el panel se
          // vuelve un cajón que entra desde la derecha, encima del hilo.
          "max-xl:fixed max-xl:inset-y-0 max-xl:right-0 max-xl:z-40 max-xl:w-auto max-xl:bg-background max-xl:transition-transform",
          panelOpen && selected
            ? "w-[320px] max-xl:translate-x-0 max-xl:shadow-pop"
            : "w-0 border-l-0 max-xl:translate-x-full"
        )}
      >
        {selected && (
          <div className="h-full w-[320px] max-xl:w-[min(320px,88vw)]">
            <ContactPanel
              conversation={selected}
              refreshKey={detailRev}
              onPatchConversation={patchConversation}
              onClose={() => togglePanel(false)}
            />
          </div>
        )}
      </section>
    </div>
  );
}
