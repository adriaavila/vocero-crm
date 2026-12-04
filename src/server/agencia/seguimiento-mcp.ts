import { timingSafeEqual } from "node:crypto";
import { asc, desc, eq, gte, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { fichaSinLectura, lecturaDeFicha } from "@/lib/lectura";

/**
 * Capa de agencia (fork) — seguimiento de solo lectura para un asistente
 * externo (Hermes Agent en el VPS del operador).
 *
 * El asistente NO le habla a los clientes: lee el CRM, arma la lista del día
 * para la persona que vende y le redacta borradores que ella manda desde su
 * propio teléfono. Por eso esta superficie:
 *  - es de SOLO LECTURA (ninguna herramienta escribe ni envía);
 *  - usa su propia clave (`SEGUIMIENTO_MCP_KEY`), nunca `BOT_API_KEY`, que sí
 *    puede mandar mensajes por `/api/bot/messages`;
 *  - está atada a UNA organización (`SEGUIMIENTO_MCP_ORG`): la clave no puede
 *    leer otro negocio aunque la instancia sea multitenant;
 *  - el número completo solo viaja dentro de `wa_link` (https://wa.me/…), para
 *    que la persona que vende abra el chat de un toque; en el texto, solo los
 *    últimos 4 dígitos (decisión del operador, 2026-12-04);
 *  - sin las dos variables, la ruta responde 404 (módulo apagado).
 */

export const MCP_PROTOCOL_VERSION = "2025-06-18";
const MIN_KEY_LENGTH = 24;

export type SeguimientoConfig = { organizationId: string };

/** Módulo encendido = las dos variables presentes y la clave con largo decente. */
export function seguimientoConfig(): SeguimientoConfig | null {
  const key = process.env.SEGUIMIENTO_MCP_KEY?.trim() ?? "";
  const org = process.env.SEGUIMIENTO_MCP_ORG?.trim() ?? "";
  if (key.length < MIN_KEY_LENGTH || !org) return null;
  return { organizationId: org };
}

/** Acepta `Authorization: Bearer <clave>` o `X-API-Key: <clave>`. */
export function claveValida(req: Request): boolean {
  const expected = process.env.SEGUIMIENTO_MCP_KEY?.trim() ?? "";
  if (expected.length < MIN_KEY_LENGTH) return false;
  const auth = req.headers.get("authorization") ?? "";
  const bearer = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  const provided = bearer || req.headers.get("x-api-key")?.trim() || "";
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ---------------------------------------------------------------------------
// Reglas puras (sin base): quién habló último, por qué toca seguimiento.
// ---------------------------------------------------------------------------

export type Hablante = "cliente" | "agente" | "persona";

export function quienHablo(direction: string, origin: string): Hablante {
  if (direction === "in") return "cliente";
  return origin === "ai" ? "agente" : "persona";
}

export function ultimos4(phone: string | null, waIdentity: string): string | null {
  const digits = (phone ?? waIdentity).replace(/\D/g, "");
  return digits.length >= 4 ? digits.slice(-4) : null;
}

/**
 * Link que abre el chat en WhatsApp (https://wa.me/<dígitos>). Sale del
 * teléfono, o de `wa_identity` cuando es un teléfono normalizado; un contacto
 * `bsuid:` no tiene número y devuelve null.
 */
export function linkWhatsApp(phone: string | null, waIdentity: string): string | null {
  const fuente = phone ?? (waIdentity.startsWith("bsuid:") ? null : waIdentity);
  if (!fuente) return null;
  const digits = fuente.replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? `https://wa.me/${digits}` : null;
}

export type Motivo = "cliente_espera" | "silencio";

export type CandidataInput = {
  hablante: Hablante | null;
  iaAtiende: boolean;
  etapaTipo: string | null;
  minutosDesdeUltimo: number;
  horasSilencio: number;
};

/**
 * - `cliente_espera`: lo último lo dijo el cliente y nadie contestó. Si el
 *   agente atiende esa conversación se le dan 30 minutos antes de contarla
 *   (es su trabajo, no el de la persona).
 * - `silencio`: lo último fue nuestro y el cliente lleva `horasSilencio` sin
 *   escribir.
 * Las etapas ganadas o perdidas no entran.
 */
export function motivoDeSeguimiento(c: CandidataInput): Motivo | null {
  if (c.etapaTipo === "won" || c.etapaTipo === "lost") return null;
  if (!c.hablante) return null;
  if (c.hablante === "cliente") {
    if (!c.iaAtiende || c.minutosDesdeUltimo >= 30) return "cliente_espera";
    return null;
  }
  return c.minutosDesdeUltimo >= c.horasSilencio * 60 ? "silencio" : null;
}

const PESO_PRIORIDAD: Record<string, number> = { alta: 0, media: 1, baja: 2 };

export type Pendiente = {
  contact_id: string;
  nombre: string;
  tel_ultimos4: string | null;
  wa_link: string | null;
  motivo: Motivo;
  etapa: string | null;
  prioridad: string | null;
  ia_atiende: boolean;
  traspaso: string | null;
  ventana_24h_abierta: boolean;
  ultimo_habla: Hablante;
  ultimo_mensaje: string | null;
  ultimo_mensaje_en: string;
  ultimo_entrante_en: string | null;
  horas_desde_ultimo: number;
  ficha: Record<string, unknown> | null;
  /** «Leyó tu chat»: la nota que dejó la lectura, o `null` si no se ha leído. */
  lectura: LecturaSeguimiento | null;
  notas: string | null;
};

export type LecturaSeguimiento = {
  intencion: string;
  intencion_texto: string;
  /** Pidió visitar o preguntó cómo pagar: a este se le llama hoy. */
  caliente: boolean;
  resumen: string | null;
  casa: string | null;
  siguiente_paso: string | null;
  dijo: string | null;
};

/** PURA: separa la nota de la lectura del resto de la ficha. */
export function partirFicha(ficha: Record<string, unknown> | null | undefined): {
  ficha: Record<string, unknown> | null;
  lectura: LecturaSeguimiento | null;
} {
  if (!ficha) return { ficha: null, lectura: null };
  const v = lecturaDeFicha(ficha);
  return {
    ficha: fichaSinLectura(ficha),
    lectura: v && {
      intencion: v.intencion,
      intencion_texto: v.intencionLabel,
      caliente: v.caliente,
      resumen: v.resumen,
      casa: v.casa,
      siguiente_paso: v.paso,
      dijo: v.dijo,
    },
  };
}

/**
 * Primero quien espera respuesta, luego por prioridad, luego quien pidió
 * visitar o preguntó cómo pagar, luego el más reciente.
 */
export function ordenarPendientes(items: Pendiente[]): Pendiente[] {
  return [...items].sort((a, b) => {
    if (a.motivo !== b.motivo) return a.motivo === "cliente_espera" ? -1 : 1;
    const pa = PESO_PRIORIDAD[a.prioridad ?? ""] ?? 3;
    const pb = PESO_PRIORIDAD[b.prioridad ?? ""] ?? 3;
    if (pa !== pb) return pa - pb;
    const ca = a.lectura?.caliente ? 0 : 1;
    const cb = b.lectura?.caliente ? 0 : 1;
    if (ca !== cb) return ca - cb;
    return a.horas_desde_ultimo - b.horas_desde_ultimo;
  });
}

function recorta(text: string | null | undefined, max: number): string | null {
  if (!text) return null;
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function textoDeMensaje(m: { text: string | null; transcript: string | null; type: string }): string {
  return m.text ?? m.transcript ?? `[${m.type}]`;
}

const HORA = 3_600_000;

// ---------------------------------------------------------------------------
// Consultas (todas con scoped()).
// ---------------------------------------------------------------------------

export async function pendientesDeSeguimiento(
  organizationId: string,
  opts: { limite: number; horasSilencio: number; now?: Date },
): Promise<{ total: number; pendientes: Pendiente[] }> {
  const db = getDb();
  const now = opts.now ?? new Date();

  const convs = await db
    .select({
      conversationId: schema.conversation.id,
      contactId: schema.contact.id,
      name: schema.contact.name,
      phone: schema.contact.phone,
      waIdentity: schema.contact.waIdentity,
      notes: schema.contact.notes,
      ficha: schema.contact.ficha,
      aiEnabled: schema.conversation.aiEnabled,
      handoffAt: schema.conversation.handoffAt,
      handoffReason: schema.conversation.handoffReason,
      lastInboundAt: schema.conversation.lastInboundAt,
      lastMessageAt: schema.conversation.lastMessageAt,
      stageName: schema.pipelineStage.name,
      stageKind: schema.pipelineStage.kind,
      priority: schema.lead.priority,
    })
    .from(schema.conversation)
    .innerJoin(schema.contact, eq(schema.contact.id, schema.conversation.contactId))
    .leftJoin(schema.lead, eq(schema.lead.contactId, schema.contact.id))
    .leftJoin(schema.pipelineStage, eq(schema.pipelineStage.id, schema.lead.stageId))
    .where(
      scoped(
        schema.conversation.organizationId,
        organizationId,
        eq(schema.conversation.isTest, false),
        isNull(schema.contact.archivedAt),
        isNotNull(schema.conversation.lastMessageAt),
      ),
    )
    .orderBy(desc(schema.conversation.lastMessageAt))
    .limit(500);

  if (convs.length === 0) return { total: 0, pendientes: [] };

  const ids = convs.map((c) => c.conversationId);
  const ultimos = await db
    .selectDistinctOn([schema.message.conversationId], {
      conversationId: schema.message.conversationId,
      direction: schema.message.direction,
      origin: schema.message.origin,
      text: schema.message.text,
      transcript: schema.message.transcript,
      type: schema.message.type,
      createdAt: schema.message.createdAt,
    })
    .from(schema.message)
    .where(
      scoped(
        schema.message.organizationId,
        organizationId,
        inArray(schema.message.conversationId, ids),
        sql`${schema.message.status} <> 'failed'`,
      ),
    )
    .orderBy(schema.message.conversationId, desc(schema.message.createdAt));
  const ultimoPorConv = new Map(ultimos.map((m) => [m.conversationId, m]));

  const items: Pendiente[] = [];
  for (const c of convs) {
    const m = ultimoPorConv.get(c.conversationId);
    if (!m) continue;
    const hablante = quienHablo(m.direction, m.origin);
    const iaAtiende = c.aiEnabled && !c.handoffAt;
    const minutos = Math.max(0, (now.getTime() - m.createdAt.getTime()) / 60_000);
    const motivo = motivoDeSeguimiento({
      hablante,
      iaAtiende,
      etapaTipo: c.stageKind,
      minutosDesdeUltimo: minutos,
      horasSilencio: opts.horasSilencio,
    });
    if (!motivo) continue;
    items.push({
      contact_id: c.contactId,
      nombre: c.name,
      tel_ultimos4: ultimos4(c.phone, c.waIdentity),
      wa_link: linkWhatsApp(c.phone, c.waIdentity),
      motivo,
      etapa: c.stageName,
      prioridad: c.priority,
      ia_atiende: iaAtiende,
      traspaso: c.handoffAt ? (c.handoffReason ?? "manual") : null,
      ventana_24h_abierta:
        !!c.lastInboundAt && now.getTime() - c.lastInboundAt.getTime() < 24 * HORA,
      ultimo_habla: hablante,
      ultimo_mensaje: recorta(textoDeMensaje(m), 280),
      ultimo_mensaje_en: m.createdAt.toISOString(),
      ultimo_entrante_en: c.lastInboundAt?.toISOString() ?? null,
      horas_desde_ultimo: Math.round((minutos / 60) * 10) / 10,
      ...partirFicha(c.ficha),
      notas: recorta(c.notes, 600),
    });
  }

  const ordenados = ordenarPendientes(items);
  return { total: ordenados.length, pendientes: ordenados.slice(0, opts.limite) };
}

export async function conversacionDeContacto(
  organizationId: string,
  contactId: string,
  mensajes: number,
) {
  const db = getDb();
  const rows = await db
    .select({
      conversationId: schema.conversation.id,
      name: schema.contact.name,
      phone: schema.contact.phone,
      waIdentity: schema.contact.waIdentity,
      notes: schema.contact.notes,
      ficha: schema.contact.ficha,
      aiEnabled: schema.conversation.aiEnabled,
      handoffAt: schema.conversation.handoffAt,
      lastInboundAt: schema.conversation.lastInboundAt,
      stageName: schema.pipelineStage.name,
      priority: schema.lead.priority,
    })
    .from(schema.conversation)
    .innerJoin(schema.contact, eq(schema.contact.id, schema.conversation.contactId))
    .leftJoin(schema.lead, eq(schema.lead.contactId, schema.contact.id))
    .leftJoin(schema.pipelineStage, eq(schema.pipelineStage.id, schema.lead.stageId))
    .where(
      scoped(
        schema.conversation.organizationId,
        organizationId,
        eq(schema.conversation.contactId, contactId),
        eq(schema.conversation.isTest, false),
      ),
    )
    .limit(1);
  const conv = rows[0];
  if (!conv) return null;

  const msgs = await db
    .select({
      direction: schema.message.direction,
      origin: schema.message.origin,
      text: schema.message.text,
      transcript: schema.message.transcript,
      type: schema.message.type,
      status: schema.message.status,
      createdAt: schema.message.createdAt,
    })
    .from(schema.message)
    .where(
      scoped(
        schema.message.organizationId,
        organizationId,
        eq(schema.message.conversationId, conv.conversationId),
      ),
    )
    .orderBy(desc(schema.message.createdAt))
    .limit(mensajes);

  return {
    contact_id: contactId,
    nombre: conv.name,
    tel_ultimos4: ultimos4(conv.phone, conv.waIdentity),
    wa_link: linkWhatsApp(conv.phone, conv.waIdentity),
    etapa: conv.stageName,
    prioridad: conv.priority,
    ia_atiende: conv.aiEnabled && !conv.handoffAt,
    ultimo_entrante_en: conv.lastInboundAt?.toISOString() ?? null,
    ...partirFicha(conv.ficha),
    notas: recorta(conv.notes, 1500),
    mensajes: msgs.reverse().map((m) => ({
      en: m.createdAt.toISOString(),
      habla: quienHablo(m.direction, m.origin),
      texto: recorta(textoDeMensaje(m), 600),
      ...(m.status === "failed" ? { fallo: true } : {}),
    })),
  };
}

export async function visitasProximas(organizationId: string, dias: number, now = new Date()) {
  const db = getDb();
  const hasta = new Date(now.getTime() + dias * 24 * HORA);
  const [settings] = await db
    .select({ timezone: schema.calendarSettings.timezone })
    .from(schema.calendarSettings)
    .where(scoped(schema.calendarSettings.organizationId, organizationId))
    .limit(1);
  const rows = await db
    .select({
      scheduledAt: schema.booking.scheduledAt,
      status: schema.booking.status,
      source: schema.booking.source,
      notes: schema.booking.notes,
      contactId: schema.contact.id,
      name: schema.contact.name,
    })
    .from(schema.booking)
    .leftJoin(schema.contact, eq(schema.contact.id, schema.booking.contactId))
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        eq(schema.booking.kind, "session"),
        eq(schema.booking.isTest, false),
        eq(schema.booking.status, "agendada"),
        gte(schema.booking.scheduledAt, new Date(now.getTime() - 2 * HORA)),
        lte(schema.booking.scheduledAt, hasta),
      ),
    )
    .orderBy(asc(schema.booking.scheduledAt))
    .limit(100);
  return {
    zona_horaria: settings?.timezone ?? null,
    visitas: rows.map((r) => ({
      en: r.scheduledAt.toISOString(),
      contact_id: r.contactId,
      nombre: r.name,
      agendo: r.source === "ai" ? "agente" : "persona",
      notas: recorta(r.notes, 300),
    })),
  };
}

export async function resumenPipeline(organizationId: string) {
  const db = getDb();
  const rows = await db
    .select({
      etapa: schema.pipelineStage.name,
      tipo: schema.pipelineStage.kind,
      posicion: schema.pipelineStage.position,
      prioridad: schema.lead.priority,
      cantidad: sql<number>`count(*)::int`,
    })
    .from(schema.lead)
    .innerJoin(schema.pipelineStage, eq(schema.pipelineStage.id, schema.lead.stageId))
    .innerJoin(schema.contact, eq(schema.contact.id, schema.lead.contactId))
    .where(scoped(schema.lead.organizationId, organizationId, isNull(schema.contact.archivedAt)))
    .groupBy(
      schema.pipelineStage.name,
      schema.pipelineStage.kind,
      schema.pipelineStage.position,
      schema.lead.priority,
    )
    .orderBy(asc(schema.pipelineStage.position));

  const etapas = new Map<string, { etapa: string; tipo: string; total: number; por_prioridad: Record<string, number> }>();
  for (const r of rows) {
    const e = etapas.get(r.etapa) ?? { etapa: r.etapa, tipo: r.tipo, total: 0, por_prioridad: {} };
    e.total += r.cantidad;
    const p = r.prioridad ?? "sin_prioridad";
    e.por_prioridad[p] = (e.por_prioridad[p] ?? 0) + r.cantidad;
    etapas.set(r.etapa, e);
  }
  return { etapas: [...etapas.values()] };
}

// ---------------------------------------------------------------------------
// MCP (JSON-RPC 2.0 sobre HTTP, respuestas JSON sin sesión).
// ---------------------------------------------------------------------------

type JsonRpcRequest = { jsonrpc?: string; id?: string | number | null; method?: string; params?: unknown };

const num = (v: unknown, def: number, min: number, max: number): number => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.round(n)));
};

export const HERRAMIENTAS = [
  {
    name: "pendientes_de_seguimiento",
    description:
      "Lista de solo lectura de los contactos a los que una persona del equipo debería escribirle: los que esperan respuesta (motivo cliente_espera) y los que llevan horas_silencio callados después de nuestro último mensaje (motivo silencio). Ordenada por urgencia y prioridad. Excluye ganados y perdidos. Teléfonos con los últimos 4 dígitos; wa_link abre el chat (úsalo solo como link, no escribas el número). Si el chat ya se leyó, `lectura` trae la intención del cliente, la casa, el siguiente paso sugerido y su frase textual; `caliente` marca a quien pidió visitar o preguntó cómo pagar.",
    inputSchema: {
      type: "object",
      properties: {
        limite: { type: "integer", minimum: 1, maximum: 100, default: 25 },
        horas_silencio: { type: "integer", minimum: 1, maximum: 720, default: 24 },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "conversacion",
    description:
      "Historial reciente de un contacto (solo lectura): ficha, notas del equipo, etapa y los últimos mensajes con quién habló (cliente, agente o persona).",
    inputSchema: {
      type: "object",
      properties: {
        contact_id: { type: "string" },
        mensajes: { type: "integer", minimum: 1, maximum: 60, default: 20 },
      },
      required: ["contact_id"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "visitas_proximas",
    description: "Visitas agendadas (no canceladas) de las próximas `dias` días, con la zona horaria del negocio.",
    inputSchema: {
      type: "object",
      properties: { dias: { type: "integer", minimum: 1, maximum: 14, default: 2 } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "resumen_pipeline",
    description: "Cantidad de leads por etapa del embudo y por prioridad (solo lectura).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
] as const;

export type Consultas = {
  pendientes: typeof pendientesDeSeguimiento;
  conversacion: typeof conversacionDeContacto;
  visitas: typeof visitasProximas;
  resumen: typeof resumenPipeline;
};

const consultasReales: Consultas = {
  pendientes: pendientesDeSeguimiento,
  conversacion: conversacionDeContacto,
  visitas: visitasProximas,
  resumen: resumenPipeline,
};

function ok(id: JsonRpcRequest["id"], result: unknown) {
  return { jsonrpc: "2.0", id: id ?? null, result };
}
function err(id: JsonRpcRequest["id"], code: number, message: string) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}
function texto(data: unknown, isError = false) {
  return { content: [{ type: "text", text: JSON.stringify(data) }], ...(isError ? { isError: true } : {}) };
}

/** Devuelve el objeto de respuesta, o `null` para una notificación (sin id). */
export async function atenderMcp(
  body: JsonRpcRequest,
  organizationId: string,
  consultas: Consultas = consultasReales,
): Promise<object | null> {
  if (!body || typeof body !== "object" || typeof body.method !== "string") {
    return err(null, -32600, "Solicitud inválida");
  }
  const esNotificacion = body.id === undefined;
  if (esNotificacion) return null;

  switch (body.method) {
    case "initialize": {
      const requested = (body.params as { protocolVersion?: unknown } | undefined)?.protocolVersion;
      return ok(body.id, {
        protocolVersion: typeof requested === "string" ? requested : MCP_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "vocero-seguimiento", version: "1.0.0" },
        instructions:
          "Solo lectura del CRM para preparar el seguimiento comercial. Ninguna herramienta envía mensajes a clientes.",
      });
    }
    case "ping":
      return ok(body.id, {});
    case "tools/list":
      return ok(body.id, { tools: HERRAMIENTAS });
    case "tools/call": {
      const p = (body.params ?? {}) as { name?: unknown; arguments?: Record<string, unknown> };
      const args = p.arguments ?? {};
      try {
        switch (p.name) {
          case "pendientes_de_seguimiento":
            return ok(
              body.id,
              texto(
                await consultas.pendientes(organizationId, {
                  limite: num(args.limite, 25, 1, 100),
                  horasSilencio: num(args.horas_silencio, 24, 1, 720),
                }),
              ),
            );
          case "conversacion": {
            const contactId = typeof args.contact_id === "string" ? args.contact_id.trim() : "";
            if (!contactId) return ok(body.id, texto({ error: "Falta contact_id" }, true));
            const conv = await consultas.conversacion(organizationId, contactId, num(args.mensajes, 20, 1, 60));
            return ok(body.id, conv ? texto(conv) : texto({ error: "Contacto no encontrado" }, true));
          }
          case "visitas_proximas":
            return ok(body.id, texto(await consultas.visitas(organizationId, num(args.dias, 2, 1, 14))));
          case "resumen_pipeline":
            return ok(body.id, texto(await consultas.resumen(organizationId)));
          default:
            return err(body.id, -32602, "Herramienta desconocida");
        }
      } catch (e) {
        console.error("[seguimiento-mcp] fallo en", p.name, e instanceof Error ? e.message : e);
        return ok(body.id, texto({ error: "Error interno al leer el CRM" }, true));
      }
    }
    default:
      return err(body.id, -32601, "Método no soportado");
  }
}
