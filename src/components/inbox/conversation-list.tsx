"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Hourglass, Megaphone, Search, Sparkles, UserRound, X } from "lucide-react";
import type { ConversationDto } from "@/lib/types";
import { etiquetaDeOrigen, titularDeOrigen } from "@/lib/anuncios";
import { CHANNEL_LABEL, type Channel } from "@/lib/channels";
import { ChannelBadge } from "@/components/channel-badge";
import { matchesQuery } from "@/lib/search";
import { cn } from "@/lib/utils";
import { ContactAvatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatTime, previewText } from "./helpers";
import { fijadosPrimero } from "@/lib/fijados";
import { PinMark, PinRowButton } from "./pin-toggle";
import { ResultadosMensajes, TituloSeccion } from "./resultados-mensajes";
import { buscaEnMensajes } from "@/lib/busqueda-mensajes";
import {
  EVENTO_VER_ESPERANDO,
  estaEsperando,
  minutosDeEspera,
  nivelDeEspera,
  textoMinutos,
} from "@/lib/esperando";
import { useReloj } from "@/components/esperando/estado";
import { COLOR_NIVEL } from "@/components/esperando/aviso-esperando";

/* Puntos de etapa con la paleta de la landing: azul (el de la marca), ámbar, verde WhatsApp. */
const STAGE_DOT: Record<string, string> = {
  Nuevo: "#8391aa",
  "En conversación": "var(--info)",
  Interesado: "#f2a71b",
  Cliente: "#1fb35b",
  Perdido: "#d94a4a",
};
const STAGE_DOT_FALLBACK = "#8391aa";

function EmptyState({
  onSeeded,
  saasMode,
  whatsappConnected,
  owner,
}: {
  onSeeded: () => void;
  saasMode: boolean;
  whatsappConnected: boolean;
  /** Conectar WhatsApp y Probar son del propietario: a un miembro no se le ofrecen. */
  owner: boolean;
}) {
  const [seeding, setSeeding] = useState(false);
  const [failed, setFailed] = useState(false);

  async function seed() {
    setSeeding(true);
    const res = await fetch("/api/seed/demo", { method: "POST" }).catch(
      () => null
    );
    setSeeding(false);
    if (res?.ok) onSeeded();
    else setFailed(true);
  }

  if (saasMode) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="font-serif text-[21px] italic leading-tight text-foreground">
          Sin conversaciones todavía
        </p>
        <p className="text-xs text-text-3">
          {whatsappConnected || !owner
            ? "Cuando un cliente te escriba por WhatsApp, su conversación aparecerá aquí."
            : "Conecta tu WhatsApp para que lleguen aquí las conversaciones de tus clientes."}
        </p>
        {owner && <Link
          href={whatsappConnected ? "/lab" : "/settings/whatsapp"}
          className="inline-flex min-h-11 items-center text-sm font-medium text-brand-text underline underline-offset-2"
        >
          {whatsappConnected ? "Probar tu agente" : "Conectar WhatsApp"}
        </Link>}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="font-serif text-[21px] italic leading-tight text-foreground">
        Sin conversaciones todavía
      </p>
      <p className="text-xs text-text-3">
        Cuando alguien escriba a tu número de WhatsApp, su conversación
        aparecerá aquí en tiempo real.
      </p>
      {!failed && (
        <Button
          size="sm"
          variant="outline"
          disabled={seeding}
          onClick={() => void seed()}
        >
          <Sparkles className="h-4 w-4" strokeWidth={1.7} />
          {seeding ? "Cargando demo…" : "Cargar datos de demostración"}
        </Button>
      )}
    </div>
  );
}

export function ConversationList({
  conversations: conversationsProp,
  channels,
  selectedId,
  onSelect,
  onSeeded,
  onTogglePin,
  onOpenMessage,
  saasMode = false,
  whatsappConnected = true,
  owner = false,
}: {
  saasMode?: boolean;
  whatsappConnected?: boolean;
  owner?: boolean;
  conversations: ConversationDto[] | null;
  /** Canales encendidos en esta instancia (ADR-001). */
  channels: readonly Channel[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onSeeded: () => void;
  /** 070 — Fijar o desfijar el chat (de cada usuario). */
  onTogglePin?: (conversation: ConversationDto) => void;
  /** 079 — Abrir un mensaje encontrado por el buscador. Sin él, no se busca en mensajes. */
  onOpenMessage?: (r: { conversationId: string; messageId: string }) => void;
}) {
  const [query, setQuery] = useState("");
  // Upstream 077 — «Esperando»: los clientes que esperan a una persona.
  const [filter, setFilter] = useState<"all" | "unread" | "anuncios" | "esperando">("all");
  // Los minutos de espera avanzan solos; no se pide nada al servidor.
  const ahora = useReloj();
  const [stage, setStage] = useState<string>("all");
  const [inbox, setInbox] = useState<Channel | "all">("all");
  const inputRef = useRef<HTMLInputElement>(null);
  // Upstream 077 — El cintillo y el aviso abren «Esperando» con
  // `?vista=esperando` o, si la Bandeja ya está abierta, con un evento. Se
  // quitan los filtros: lo que se ve tiene que ser lo que contó el cintillo.
  const vista = useSearchParams().get("vista");
  useEffect(() => {
    const verEsperando = () => {
      setFilter("esperando");
      setStage("all");
      setInbox("all");
      if (inputRef.current) inputRef.current.value = "";
      setQuery("");
    };
    if (vista === "esperando") verEsperando();
    window.addEventListener(EVENTO_VER_ESPERANDO, verEsperando);
    return () => window.removeEventListener(EVENTO_VER_ESPERANDO, verEsperando);
  }, [vista]);

  /**
   * Rescate de lo tecleado ANTES de que hidratara el JS. La caja se pinta en
   * el HTML del servidor, así que se puede escribir en ella mientras carga la
   * página; al montar, React la dejaba vacía y esas pulsaciones se perdían en
   * silencio (el usuario veía la lista entera "sin filtrar"). Por eso el input
   * es NO controlado: el DOM manda y aquí solo adoptamos su valor.
   */
  useEffect(() => {
    const typed = inputRef.current?.value ?? "";
    if (typed) setQuery(typed);
  }, []);

  const loading = conversationsProp === null;
  const conversations = conversationsProp ?? [];
  // Solo NOMBRE y TELÉFONO, como cualquier filtro de contactos. Antes también
  // miraba el preview, y como el agente nombra al dueño en sus propios
  // mensajes, buscar ese nombre devolvía media bandeja. Encima era una
  // búsqueda de mensajes a medias: solo el último de cada hilo, no el historial.
  const searched = conversations.filter(
    (c) =>
      matchesQuery(query, {
        text: [c.contact.name],
        phone: c.contact.phone,
      }) && (stage === "all" || c.stageName === stage)
  );
  // La bandeja elegida es el filtro de AFUERA: "Todas" y "No leídas" cuentan
  // dentro de ella, no sobre la suma de los dos canales.
  const inInbox =
    inbox === "all" ? searched : searched.filter((c) => c.channel === inbox);
  const inboxCount = (ch: Channel) =>
    searched.filter((c) => c.channel === ch).length;
  const unreadCount = inInbox.filter((c) => c.unreadCount > 0).length;
  // 018: las que abrió un anuncio (o una publicación con botón de WhatsApp).
  const deAnuncios = inInbox.filter((c) => c.anuncio !== null);
  // 077 — La misma regla que el cintillo, de la que más lleva a la que menos
  // (aquí los fijados no suben: manda quién lleva más esperando).
  const esperando = inInbox
    .filter((c) => estaEsperando(c, ahora))
    .sort((a, b) => Date.parse(a.espera!.desde) - Date.parse(b.espera!.desde));
  // 070 — Los fijados del usuario arriba, en cualquier otra pestaña y filtro.
  const visible =
    filter === "esperando"
      ? esperando
      : fijadosPrimero(
          filter === "unread"
            ? inInbox.filter((c) => c.unreadCount > 0)
            : filter === "anuncios"
              ? deAnuncios
              : inInbox
        );
  // Sin ninguna conversación de anuncio el filtro no aparece: a quien no
  // anuncia no se le pinta un botón que siempre dice 0. Si está elegido, se
  // queda, para poder salir de él aunque el contador baje a cero.
  const filtros: { id: typeof filter; label: string; count: number }[] = [
    { id: "all", label: "Todas", count: inInbox.length },
    { id: "unread", label: "No leídas", count: unreadCount },
    { id: "esperando", label: "Esperando", count: esperando.length },
  ];
  if (deAnuncios.length > 0 || filter === "anuncios") {
    filtros.push({ id: "anuncios", label: "Anuncios", count: deAnuncios.length });
  }
  // Con un solo canal encendido no hay bandejas que distinguir: ni marca en
  // los renglones ni filtro. La pantalla queda exactamente como antes de 014.
  const multiChannel = channels.length > 1;
  const enMensajes = onOpenMessage !== undefined && buscaEnMensajes(query);

  // Etapas presentes en la bandeja, en el orden en que llegan del pipeline.
  const stages: string[] = [];
  for (const c of conversations) {
    if (c.stageName && !stages.includes(c.stageName)) stages.push(c.stageName);
  }

  function clearQuery() {
    if (inputRef.current) inputRef.current.value = "";
    setQuery("");
    inputRef.current?.focus();
  }

  return (
    <div className="flex h-full flex-col">
      <header className="border-b px-4 pb-3 pt-4">
        <div className="mb-3 flex items-center gap-2">
          <h2 className="page-title text-[17px] font-bold tracking-tight">{saasMode ? "Conversaciones" : "Bandeja"}</h2>
          <span className="font-mono text-[12px] text-text-3">{conversations.length}</span>
          {multiChannel && (
            <div className="ml-auto flex items-center gap-1">
              {channels.map((ch) => {
                const on = inbox === ch;
                return (
                  <button
                    key={ch}
                    onClick={() => setInbox(on ? "all" : ch)}
                    aria-pressed={on}
                    title={
                      on
                        ? "Ver todas las bandejas"
                        : `Ver solo ${CHANNEL_LABEL[ch]}`
                    }
                    className={cn(
                      "flex items-center gap-1 rounded-[var(--chip-radius)] border py-[3px] pl-[5px] pr-2 text-[11.5px] font-medium transition-colors",
                      on
                        ? "border-brand bg-brand-veil text-foreground"
                        : "text-text-3 hover:bg-accent",
                      inbox !== "all" && !on && "opacity-45"
                    )}
                  >
                    <ChannelBadge
                      channel={ch}
                      className="h-[13px] w-[13px] rounded-[4px]"
                    />
                    {inboxCount(ch)}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 rounded-[var(--chip-radius)] border border-border-strong bg-background px-3.5 py-[7px] shadow-sm transition-[border-color,box-shadow] focus-within:border-brand focus-within:ring-[3px] focus-within:ring-brand-soft">
          <Search className="h-4 w-4 shrink-0 text-text-3" strokeWidth={1.7} />
          <input
            ref={inputRef}
            placeholder={onOpenMessage ? "Buscar chats o mensajes…" : "Buscar por nombre o teléfono…"}
            aria-label="Buscar conversación"
            defaultValue=""
            onChange={(e) => setQuery(e.target.value)}
            className="w-full bg-transparent text-[13px] outline-none placeholder:text-text-3"
          />
          {query && (
            <button
              onClick={clearQuery}
              aria-label="Limpiar búsqueda"
              className="shrink-0 rounded-full p-0.5 text-text-3 hover:bg-accent hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          )}
        </div>
      </header>

      {/* Envuelve: con el filtro de anuncios, los tres botones y el selector de
          etapa no caben en una columna de 300-360 px, y el selector se
          aplastaba hasta dejar solo la flecha. */}
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2 border-b px-4 py-2.5">
        {filtros.map((f) => (
          <button
            key={f.id}
            onClick={() => setFilter(f.id)}
            className={cn(
              "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--chip-radius)] border px-2.5 py-[5px] text-[12.5px] font-semibold transition-colors",
              filter === f.id
                ? "border-brand bg-brand text-brand-fg"
                : "border-border-strong bg-background text-text-2 hover:border-text-3"
            )}
          >
            {f.label}
            <span
              data-pestana-count={f.id}
              className={cn(
                "rounded-[var(--chip-radius)] px-1.5 text-[11px]",
                filter === f.id
                  ? "bg-brand-veil"
                  : f.id === "esperando" && f.count > 0
                    ? "bg-danger-tint font-bold text-danger-text"
                    : "bg-secondary text-text-3"
              )}
            >
              {f.count}
            </span>
          </button>
        ))}

        {stages.length > 0 && (
          <select
            value={stage}
            onChange={(e) => setStage(e.target.value)}
            aria-label="Filtrar por etapa del embudo"
            className={cn(
              "ml-auto min-w-0 max-w-[42%] truncate rounded-[var(--chip-radius)] border px-2 py-[5px] text-[12.5px] font-semibold transition-colors",
              stage === "all"
                ? "border-border-strong bg-background text-text-2 hover:border-text-3"
                : "border-brand bg-brand text-brand-fg"
            )}
          >
            <option value="all">Toda etapa</option>
            {stages.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        {/* 079 — Desde 3 letras, los mensajes van en su propia sección, debajo:
            nunca filtran la lista de chats. */}
        {enMensajes && <TituloSeccion>Chats</TituloSeccion>}
        {loading ? (
          <ConversationListSkeleton />
        ) : conversations.length === 0 ? (
          <EmptyState onSeeded={onSeeded} saasMode={saasMode} whatsappConnected={whatsappConnected} owner={owner} />
        ) : visible.length === 0 ? (
          <p className="p-6 text-center text-xs text-text-3">
            {filter === "esperando"
              ? "Nadie espera a una persona ahora mismo."
              : "Sin resultados para este filtro."}
          </p>
        ) : (
          <ul data-lista-chats>
            {visible.map((c) => {
              const unread = c.unreadCount > 0;
              const active = selectedId === c.id;
              const minutos = estaEsperando(c, ahora) ? minutosDeEspera(c.espera!.desde, ahora) : null;
              return (
                <li key={c.id} className="group relative border-b border-border">
                  {active && (
                    <span className="absolute inset-y-0 left-0 w-[3px] bg-brand" />
                  )}
                  <button
                    onClick={() => onSelect(c.id)}
                    className={cn(
                      "flex w-full items-start gap-[11px] px-4 py-[var(--row-py)] text-left transition-colors",
                      active ? "bg-[var(--bg-active)]" : "hover:bg-subtle"
                    )}
                  >
                    <span className="relative shrink-0">
                      <ContactAvatar name={c.contact.name} seed={c.contact.id} size="lg" />
                      {c.windowOpen && (
                        <span className="absolute bottom-0 right-0 h-[11px] w-[11px] rounded-full border-[2.5px] border-background bg-success" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5">
                          {multiChannel && <ChannelBadge channel={c.channel} />}
                          <span
                            className={cn(
                              "truncate text-sm",
                              unread ? "font-[680]" : "font-semibold"
                            )}
                          >
                            {c.contact.name}
                          </span>
                        </span>
                        <span
                          className={cn(
                            "flex shrink-0 items-center gap-1 font-mono text-[10.5px] tracking-[0.02em]",
                            unread ? "font-semibold text-brand" : "text-text-3"
                          )}
                        >
                          <PinMark pinned={Boolean(c.pinnedAt)} />
                          {formatTime(c.lastMessageAt)}
                        </span>
                      </span>
                      <span className="mt-0.5 flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            "truncate text-[13px]",
                            unread ? "font-medium text-text-2" : "text-text-3"
                          )}
                        >
                          {previewText(c.preview)}
                        </span>
                        {unread && (
                          <span className="flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-[var(--chip-radius)] bg-brand px-1.5 text-[10.5px] font-semibold text-brand-fg">
                            {c.unreadCount}
                          </span>
                        )}
                      </span>
                      <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {c.stageName && (
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-[var(--chip-radius)] border border-border-strong bg-background px-2 py-0.5 text-[11px] font-medium text-text-2">
                            <span
                              className="h-[7px] w-[7px] rounded-full"
                              style={{
                                background: STAGE_DOT[c.stageName] ?? STAGE_DOT_FALLBACK,
                              }}
                            />
                            {c.stageName}
                          </span>
                        )}
                        {c.handoffReason === "manual_reply" && (
                          <span
                            data-state="pausado"
                            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-[var(--chip-radius)] border border-[var(--st-soft,var(--border-strong))] bg-[var(--st-soft,var(--bg))] px-2 py-0.5 text-[11px] font-medium text-[var(--st-ink,var(--text-2))]"
                          >
                            <span aria-hidden className="h-[7px] w-[7px] rounded-full bg-[var(--st,var(--text-3))]" />
                            La atiendes tú
                          </span>
                        )}
                        {minutos !== null ? (
                          // Upstream 077 — Espera a una persona: cuánto lleva, con color.
                          <span
                            data-espera={minutos}
                            title="Espera a una persona desde su primer mensaje sin respuesta"
                            className={cn(
                              "inline-flex items-center gap-1 whitespace-nowrap rounded-[var(--chip-radius)] border px-2 py-0.5 text-[11px] font-semibold",
                              COLOR_NIVEL[nivelDeEspera(minutos)]
                            )}
                          >
                            <Hourglass className="h-3 w-3" strokeWidth={1.8} />
                            Espera · {textoMinutos(minutos)}
                          </span>
                        ) : (
                          c.handoffAt &&
                          c.handoffReason !== "manual_reply" && (
                            <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-[var(--chip-radius)] border border-warning-soft bg-warning-tint px-2 py-0.5 text-[11px] text-warning-text">
                              <UserRound className="h-3 w-3" strokeWidth={1.7} />
                              Atención humana
                            </span>
                          )
                        )}
                        {c.anuncio && (
                          <span
                            className="inline-flex min-w-0 items-center gap-1 rounded-[var(--chip-radius)] border border-info-soft bg-info-tint px-2 py-0.5 text-[11px] text-info-text"
                            title={titularDeOrigen(c.anuncio.headline, c.anuncio.sourceType)}
                          >
                            <Megaphone className="h-3 w-3 shrink-0" strokeWidth={1.7} />
                            <span className="truncate">
                              {etiquetaDeOrigen(c.anuncio.sourceType)}
                              {c.anuncio.headline ? ` · ${c.anuncio.headline}` : ""}
                            </span>
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                  {onTogglePin && (
                    <PinRowButton pinned={Boolean(c.pinnedAt)} onToggle={() => onTogglePin(c)} />
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {enMensajes && (
          <ResultadosMensajes query={query} multiChannel={multiChannel} onOpen={onOpenMessage!} />
        )}
      </div>
    </div>
  );
}

/** Filas del tamaño real (avatar + dos líneas) para no saltar de alto al llegar los datos. */
function ConversationListSkeleton() {
  return (
    <ul>
      {Array.from({ length: 6 }).map((_, i) => (
        <li key={i} className="flex items-start gap-[11px] border-b border-border px-4 py-[var(--row-py)]">
          <Skeleton className="h-11 w-11 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2 pt-0.5">
            <Skeleton className="h-3.5 w-1/3" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        </li>
      ))}
    </ul>
  );
}
