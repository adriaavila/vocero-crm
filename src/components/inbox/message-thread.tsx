"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCheck,
  Clock3,
  FileText,
  MapPin,
  Paperclip,
  Smartphone,
  Sparkles,
  UserRound,
} from "lucide-react";
import type { MessageDto, MessageMediaDto } from "@/lib/types";
import { cn } from "@/lib/utils";
import { formatBytes, isTextType, mediaLabel } from "./helpers";

function StatusTicks({ status }: { status: MessageDto["status"] }) {
  const cls = "h-[13px] w-[13px]";
  if (status === "pending") return <Clock3 className={cn(cls, "text-text-4")} strokeWidth={1.7} />;
  if (status === "sent") return <Check className={cn(cls, "text-text-4")} strokeWidth={1.7} />;
  if (status === "delivered")
    return <CheckCheck className={cn(cls, "text-text-4")} strokeWidth={1.7} />;
  if (status === "read")
    return <CheckCheck className={cn(cls, "text-[#53bdeb]")} strokeWidth={1.7} />;
  return <AlertTriangle className={cn(cls, "text-destructive")} strokeWidth={1.7} />;
}

/**
 * Item 10 — una transcripción larga no debe empujar el resto del hilo: se
 * clampea a 4 líneas con un "Ver más" que expande. El clamp se mide de
 * verdad (`scrollHeight` contra `clientHeight`) en vez de adivinar por
 * cantidad de caracteres — el ancho real de la burbuja varía con la pantalla.
 */
function TranscriptText({ text, label = "Transcripción" }: { text: string; label?: string }) {
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setOverflowing(el.scrollHeight > el.clientHeight + 1);
  }, [text]);

  return (
    <span className="mt-1 block text-[12.5px] text-text-3">
      <span
        ref={ref}
        className={cn("whitespace-pre-wrap break-words", !expanded && "line-clamp-4")}
      >
        {label}: {text}
      </span>
      {overflowing && !expanded && (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="mt-0.5 font-medium text-brand hover:underline"
        >
          Ver más
        </button>
      )}
    </span>
  );
}

type LocationPayload = {
  latitude?: number;
  longitude?: number;
  name?: string;
  address?: string;
};

type ContactPayload = {
  name?: { formatted_name?: string; first_name?: string } | string;
  phones?: { phone?: string }[];
  phone?: string;
};

/** 008 — Previsualización del adjunto de un mensaje, por tipo. */
function MediaBlock({
  media,
  transcript,
}: {
  media: MessageMediaDto;
  /** Dispatch v2: transcripción de un entrante de audio/documento/imagen. */
  transcript?: string | null;
}) {
  const src = `/api/media/${media.assetId}`;

  if (media.kind === "location") {
    const loc = (media.payload ?? {}) as LocationPayload;
    const coords =
      typeof loc.latitude === "number" && typeof loc.longitude === "number"
        ? `${loc.latitude.toFixed(5)}, ${loc.longitude.toFixed(5)}`
        : null;
    return (
      <span className="flex items-start gap-1.5">
        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand" strokeWidth={1.7} />
        <span className="min-w-0">
          <span className="block font-medium">{loc.name ?? "Ubicación"}</span>
          {loc.address && (
            <span className="block text-[12.5px] text-text-3">{loc.address}</span>
          )}
          {coords && (
            <a
              className="text-[12.5px] text-brand underline-offset-2 hover:underline"
              href={`https://maps.google.com/?q=${loc.latitude},${loc.longitude}`}
              target="_blank"
              rel="noreferrer noopener"
            >
              {coords} — abrir mapa
            </a>
          )}
        </span>
      </span>
    );
  }

  if (media.kind === "contacts") {
    const list = Array.isArray(media.payload)
      ? (media.payload as ContactPayload[])
      : [];
    return (
      <span className="flex flex-col gap-1">
        {list.length ? (
          list.map((c, i) => {
            const name =
              typeof c.name === "string"
                ? c.name
                : c.name?.formatted_name ?? c.name?.first_name ?? "Contacto";
            const phone = c.phones?.[0]?.phone ?? c.phone ?? null;
            return (
              <span key={i} className="flex items-center gap-1.5">
                <UserRound className="h-4 w-4 shrink-0 text-brand" strokeWidth={1.7} />
                <span>
                  <span className="block font-medium">{name}</span>
                  {phone && (
                    <span className="block text-[12.5px] text-text-3">{phone}</span>
                  )}
                </span>
              </span>
            );
          })
        ) : (
          <span className="text-text-3">Contacto compartido</span>
        )}
      </span>
    );
  }

  if (media.fetchStatus !== "available") {
    return (
      <span className="inline-flex items-center gap-1.5 text-text-3">
        <Paperclip className="h-3.5 w-3.5" strokeWidth={1.7} />
        {mediaLabel(media.kind)}
        {media.fetchStatus === "failed"
          ? " — contenido no disponible"
          : " — descargando…"}
      </span>
    );
  }

  if (media.kind === "image" || media.kind === "sticker") {
    return (
      <span className="block">
        <a href={src} target="_blank" rel="noreferrer noopener" title="Ver completa">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={media.caption ?? mediaLabel(media.kind)}
            className="max-h-72 max-w-full rounded-md object-contain"
            loading="lazy"
          />
        </a>
        {/* Fork — lo que el agente vio en la foto (oír y ver). */}
        {transcript && <TranscriptText text={transcript} label="El agente vio" />}
      </span>
    );
  }
  if (media.kind === "video") {
    return (
      <video controls preload="metadata" className="max-h-72 max-w-full rounded-md">
        <source src={src} type={media.mimeType ?? undefined} />
      </video>
    );
  }
  if (media.kind === "audio") {
    return (
      <span className="block">
        <audio controls preload="metadata" src={src} className="max-w-full" />
        {transcript && <TranscriptText text={transcript} />}
      </span>
    );
  }
  // document
  return (
    <a
      className="flex items-center gap-2 rounded-md border border-border-strong bg-background px-2.5 py-2 hover:bg-subtle"
      href={src}
      download={media.fileName ?? undefined}
      target="_blank"
      rel="noreferrer noopener"
    >
      <FileText className="h-6 w-6 shrink-0 text-brand" strokeWidth={1.5} />
      <span className="min-w-0">
        <span className="block truncate font-medium">
          {media.fileName ?? "Documento"}
        </span>
        {media.fileSize != null && (
          <span className="block text-[12px] text-text-3">
            {formatBytes(media.fileSize)}
          </span>
        )}
      </span>
    </a>
  );
}

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86400000);
  if (d.toDateString() === today.toDateString()) return "Hoy";
  if (d.toDateString() === yesterday.toDateString()) return "Ayer";
  return d.toLocaleDateString("es-MX", { day: "numeric", month: "long" });
}

function bubbleTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("es-MX", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function MessageThread({
  messages,
  ensenables,
  onEnsenar,
  hasMore = false,
  loadingOlder = false,
  onLoadOlder,
  irA = null,
}: {
  /** 079 — Mensaje al que saltar (buscador de la Bandeja). `nonce` distingue dos saltos al mismo. */
  irA?: { messageId: string; nonce: number } | null;
  messages: MessageDto[];
  /** Quedan mensajes más viejos que los cargados (el hilo baja por páginas). */
  hasMore?: boolean;
  loadingOlder?: boolean;
  onLoadOlder?: () => void;
  /** Fork — respuestas del dueño que se pueden enseñar al agente (`lib/ensenar`). */
  ensenables?: ReadonlySet<string>;
  onEnsenar?: (messageId: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const prevRef = useRef<{ first?: string; last?: string; height: number }>({ height: 0 });

  // Un mensaje nuevo al final baja al fondo; una página vieja que entra arriba
  // deja la vista donde estaba (si no, el dueño saltaría al fondo cada vez).
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const prev = prevRef.current;
    const first = messages[0]?.id;
    const last = messages[messages.length - 1]?.id;
    if (prev.last === last && prev.first !== first && prev.first !== undefined) {
      el.scrollTop += el.scrollHeight - prev.height;
    } else if (prev.last !== last && !(irA && saltoHecho.current !== irA.nonce)) {
      // Con un salto pendiente (079) no se baja al fondo: lo centra el efecto de abajo.
      el.scrollTop = el.scrollHeight;
    }
    prevRef.current = { first, last, height: el.scrollHeight };
  }, [messages, irA]);

  // 079 — Saltar al mensaje que eligió el buscador. El hilo baja por páginas:
  // si el mensaje es viejo, se piden páginas anteriores (hasta 10) hasta
  // tenerlo; luego se centra y se resalta un momento.
  const [resaltado, setResaltado] = useState<string | null>(null);
  const saltoHecho = useRef<number | null>(null);
  const resaltadoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (resaltadoTimer.current) clearTimeout(resaltadoTimer.current);
    },
    []
  );
  const paginasPedidas = useRef<{ nonce: number; n: number }>({ nonce: 0, n: 0 });
  useEffect(() => {
    if (!irA || saltoHecho.current === irA.nonce) return;
    const el = scrollRef.current;
    if (!messages.some((m) => m.id === irA.messageId)) {
      if (paginasPedidas.current.nonce !== irA.nonce) paginasPedidas.current = { nonce: irA.nonce, n: 0 };
      if (hasMore && !loadingOlder && onLoadOlder && paginasPedidas.current.n < 10) {
        paginasPedidas.current.n += 1;
        onLoadOlder();
      }
      return;
    }
    saltoHecho.current = irA.nonce;
    const destino = el?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(irA.messageId)}"]`);
    if (el && destino) {
      el.scrollTop +=
        destino.getBoundingClientRect().top -
        el.getBoundingClientRect().top -
        el.clientHeight / 2 +
        destino.offsetHeight / 2;
    }
    setResaltado(irA.messageId);
    if (resaltadoTimer.current) clearTimeout(resaltadoTimer.current);
    resaltadoTimer.current = setTimeout(() => setResaltado(null), 2500);
  }, [irA, messages, hasMore, loadingOlder, onLoadOlder]);

  return (
    <div
      ref={scrollRef}
      className="thread-bg flex flex-1 flex-col gap-[3px] overflow-y-auto px-3 py-5 sm:px-[6%]"
    >
      {hasMore && onLoadOlder && (
        <div className="mb-2 flex justify-center">
          <button
            type="button"
            onClick={onLoadOlder}
            disabled={loadingOlder}
            className="kicker rounded-[var(--chip-radius)] border border-border-strong bg-background px-3 py-1 text-text-2 shadow-sm hover:text-foreground disabled:opacity-60"
          >
            {loadingOlder ? "Cargando…" : "Ver mensajes anteriores"}
          </button>
        </div>
      )}
      {messages.map((m, i) => {
        const prev = messages[i - 1];
        const newDay =
          !prev ||
          new Date(prev.createdAt).toDateString() !==
            new Date(m.createdAt).toDateString();
        const grouped =
          !newDay && prev !== undefined && prev.direction === m.direction;
        const out = m.direction === "out";

        return (
          <div key={m.id} data-message-id={m.id}>
            {newDay && (
              <div className="my-3 flex justify-center">
                <span className="kicker rounded-[var(--chip-radius)] border border-border-strong bg-background px-3 py-1 text-text-2 shadow-sm">
                  {dayLabel(m.createdAt)}
                </span>
              </div>
            )}
            <div
              className={cn(
                "flex",
                out ? "justify-end" : "justify-start",
                grouped ? "mt-[3px]" : "mt-2.5"
              )}
            >
              <div
                className={cn(
                  // En el teléfono la burbuja necesita casi todo el renglón:
                  // con 64% cada mensaje se parte en tres líneas.
                  // Burbujas del mockup de la landing: el cliente entra en
                  // verde WhatsApp, el CRM contesta con el lavado del acento.
                  "max-w-[85%] rounded-[14px] border px-3 pb-1.5 pt-2 text-[13.5px] leading-[1.45] shadow-sm sm:max-w-[64%]",
                  out
                    ? "border-bubble-out-border bg-bubble-out text-bubble-out-text"
                    : "border-bubble-in-border bg-bubble-in",
                  !grouped && (out ? "rounded-tr-[5px]" : "rounded-tl-[5px]"),
                  // 079 — El mensaje que eligió el buscador, un momento.
                  resaltado === m.id && "ring-2 ring-ring ring-offset-2 ring-offset-background"
                )}
                data-resaltado={resaltado === m.id ? "" : undefined}
              >
                {m.media ? (
                  <span className="block">
                    <MediaBlock media={m.media} transcript={m.transcript} />
                    {m.media.caption && (
                      <span className="mt-1 block whitespace-pre-wrap break-words">
                        {m.media.caption}
                      </span>
                    )}
                  </span>
                ) : isTextType(m.type) ? (
                  <span className="whitespace-pre-wrap break-words">
                    {m.text}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-text-3">
                    <Paperclip className="h-3.5 w-3.5" strokeWidth={1.7} />
                    {mediaLabel(m.type)}
                    {m.text ? ` — ${m.text}` : ""}
                  </span>
                )}
                <span className="float-right ml-2 mt-1 flex items-center gap-1">
                  {m.aiGenerated && (
                    <span
                      className="inline-flex items-center gap-0.5 text-[10px] font-medium text-brand"
                      title="Respuesta generada por IA"
                    >
                      <Sparkles className="h-3 w-3" strokeWidth={1.7} /> IA
                    </span>
                  )}
                  {m.origin === "manual" && (
                    <span
                      className="inline-flex items-center gap-0.5 text-[10px] font-medium text-text-3"
                      title="Enviado a mano desde la app de WhatsApp Business"
                    >
                      <Smartphone className="h-3 w-3" strokeWidth={1.7} /> Celular
                    </span>
                  )}
                  <span className="font-mono text-[10px] tracking-[0.04em] text-text-3">
                    {bubbleTime(m.createdAt)}
                  </span>
                  {out && <StatusTicks status={m.status} />}
                </span>
                {out && m.status === "failed" && (
                  // El triángulo solo decía "algo falló". El motivo lo manda
                  // Meta y lo guardábamos sin enseñarlo nunca.
                  <p className="mt-1.5 flex items-start gap-1.5 rounded-md border border-danger-soft bg-danger-tint px-2 py-1.5 text-[11.5px] leading-snug text-danger-text">
                    <AlertTriangle
                      className="mt-[1px] h-3.5 w-3.5 shrink-0"
                      strokeWidth={1.8}
                    />
                    <span>
                      <span className="font-semibold">No se entregó.</span>{" "}
                      {m.error ?? "Meta no informó el motivo."}
                    </span>
                  </p>
                )}
              </div>
            </div>
            {onEnsenar && ensenables?.has(m.id) && (
              <div className="mt-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => onEnsenar(m.id)}
                  className="inline-flex min-h-8 items-center gap-1 rounded-full px-2 text-[12px] font-medium text-brand-text hover:underline"
                >
                  <Sparkles className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
                  Enséñaselo a tu agente
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
