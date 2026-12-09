import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { z } from "zod";
import { chatJson, type ChatMessage } from "@/lib/ai";
import { activeBrandId } from "@/lib/brand";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  etapaPorLectura,
  CLAVE_AL,
  fichaDeLectura,
  lecturaInstruccion,
  lecturaSchema,
  LECTURA_QUIETA_MS,
  LECTURA_VENTANA_MS,
  transcriptoLectura,
  type Lectura,
} from "@/lib/lectura";
import { getAiRuntimeConfig, hasConfiguredAiProvider } from "@/server/ai/credentials";
import { catalogoParaPrompt } from "@/server/agencia/catalogo-agente";
import { isRealtyOrg } from "@/server/agencia/vertical";
import { upsertFicha } from "@/server/bot/ficha";
import { moveLeadToStage } from "@/server/leads/stage-history";

/**
 * Fork — «leyó tu chat»: el CRM se llena aunque el agente no hable.
 *
 * El barrido del worker (cada minuto) busca conversaciones reales que ya se
 * aquietaron (`LECTURA_QUIETA_MS` sin mensajes) y que tienen algo nuevo desde
 * la última lectura, y le pide al modelo una nota para el vendedor: resumen,
 * qué tan cerca está de comprar, qué casa le interesa, el siguiente paso y la
 * frase del cliente que lo justifica. La nota va a la ficha del contacto
 * (`lib/lectura.ts` dice por qué ahí) y el lead avanza de etapa, solo hacia
 * adelante.
 *
 * No importa quién contestó: el agente, una persona desde la bandeja, o el
 * dueño desde la app del teléfono (los echoes de coexistence). Ese último
 * caso es el que hasta ahora no dejaba rastro.
 *
 * Lo que NO hace, a propósito:
 *  - no le escribe a nadie: solo ordena lo que ya está en el CRM;
 *  - no toca conversaciones del Laboratorio (`is_test`);
 *  - no gana ni pierde tratos, ni devuelve un lead a una etapa anterior;
 *  - no corre fuera del vertical inmobiliario (allok no cambia).
 *
 * Interruptor: `LECTURA_CHATS` (`on`/`off`). Sin la variable, encendida en Rei
 * y apagada en las demás marcas.
 */

/** Cuántas conversaciones se leen por barrido: acota el gasto por minuto. */
const POR_BARRIDO = 5;
const MENSAJES_MAX = 40;
const REINTENTO_MS = 30 * 60_000;
const SIN_CONTENIDO_MS = 24 * 60 * 60_000;

const globalForLectura = globalThis as unknown as { __voceroLecturaFallidas?: Map<string, number> };
function fallidas(): Map<string, number> {
  globalForLectura.__voceroLecturaFallidas ??= new Map();
  return globalForLectura.__voceroLecturaFallidas;
}

/** Solo para tests. */
export function resetLecturaForTests(): void {
  globalForLectura.__voceroLecturaFallidas = undefined;
}

export function lecturaActiva(): boolean {
  const raw = process.env.LECTURA_CHATS?.trim().toLowerCase();
  if (raw === "on" || raw === "true") return true;
  if (raw === "off" || raw === "false") return false;
  return activeBrandId() === "rei";
}

export type CandidatoLectura = {
  conversationId: string;
  organizationId: string;
  contactId: string;
  lastMessageMs: number;
  /** Ya tiene una nota de una lectura anterior. */
  yaLeida: boolean;
};

/**
 * Conversaciones reales, quietas, con algo sin leer. Las más recientes
 * primero: lo de hoy importa más que el historial importado.
 */
export async function candidatosLectura(
  now: Date = new Date(),
  opts: { quietaMs?: number; limit?: number; organizationId?: string } = {}
): Promise<CandidatoLectura[]> {
  const quieta = new Date(now.getTime() - (opts.quietaMs ?? LECTURA_QUIETA_MS)).toISOString();
  const ventana = new Date(now.getTime() - LECTURA_VENTANA_MS).toISOString();
  const deOrg = opts.organizationId ? sql`AND c.organization_id = ${opts.organizationId}` : sql``;
  // El SQL crudo devuelve las fechas como texto sin zona: se pide el instante
  // en milisegundos para no depender de la zona del proceso.
  const rows = (await getDb().execute(sql`
    SELECT c.id, c.organization_id, c.contact_id,
           (extract(epoch from c.last_message_at) * 1000)::float8 AS last_ms,
           (ct.ficha->>'lectura_al' IS NOT NULL) AS ya_leida
    FROM conversation c
    JOIN contact ct ON ct.id = c.contact_id AND ct.organization_id = c.organization_id
    WHERE c.is_test = false
      AND c.last_inbound_at IS NOT NULL
      AND c.last_message_at <= ${quieta}::timestamp
      AND c.last_message_at > ${ventana}::timestamp
      AND (
        ct.ficha->>'lectura_al' IS NULL
        OR (extract(epoch from c.last_message_at) * 1000)::float8 > (ct.ficha->>'lectura_al')::float8
      )
      ${deOrg}
    ORDER BY c.last_message_at DESC
    LIMIT 200
  `)) as unknown as { id: string; organization_id: string; contact_id: string; last_ms: number; ya_leida: boolean }[];
  const ahora = now.getTime();
  return rows
    .map((r) => ({
      conversationId: r.id,
      organizationId: r.organization_id,
      contactId: r.contact_id,
      lastMessageMs: Number(r.last_ms),
      yaLeida: r.ya_leida === true,
    }))
    // El tope va DESPUÉS del filtro: si no, las que fallan ocuparían el cupo
    // de cada barrido y las demás no se leerían nunca.
    .filter((c) => (fallidas().get(c.conversationId) ?? 0) <= ahora)
    .slice(0, opts.limit ?? 50);
}

export type ResultadoLectura = "leida" | "sin_contenido" | "no_aplica" | "fallo";

/** Lee UNA conversación y deja la nota en la ficha. */
export async function leerConversacion(c: CandidatoLectura, now: Date = new Date()): Promise<ResultadoLectura> {
  if (!(await isRealtyOrg(c.organizationId))) return "no_aplica";
  const aiConfig = await getAiRuntimeConfig(c.organizationId);
  if (!hasConfiguredAiProvider(aiConfig)) return "no_aplica";

  const db = getDb();
  const hilo = (
    await db
      .select({
        direction: schema.message.direction,
        text: schema.message.text,
        transcript: schema.message.transcript,
        type: schema.message.type,
      })
      .from(schema.message)
      .where(
        and(
          eq(schema.message.conversationId, c.conversationId),
          eq(schema.message.organizationId, c.organizationId)
        )
      )
      .orderBy(desc(schema.message.createdAt))
      .limit(MENSAJES_MAX)
  ).reverse();

  const transcripto = transcriptoLectura(hilo);
  if (!transcripto) {
    // Nada legible (solo stickers): no se escribe ficha (contaría como
    // «tiene ficha» en Resultados). Se deja de mirar por un día; revisarla
    // de nuevo no llama al modelo.
    fallidas().set(c.conversationId, now.getTime() + SIN_CONTENIDO_MS);
    return "sin_contenido";
  }

  const [profile] = await db
    .select({ aiProvider: schema.agentProfile.aiProvider })
    .from(schema.agentProfile)
    .where(eq(schema.agentProfile.organizationId, c.organizationId))
    .limit(1);
  const catalogo = await catalogoParaPrompt(c.organizationId).catch(() => null);

  const messages: ChatMessage[] = [
    { role: "system", content: lecturaInstruccion() },
    ...(catalogo ? [{ role: "system" as const, content: `CATÁLOGO (solo para reconocer el nombre de la propiedad):\n${catalogo}` }] : []),
    { role: "user", content: `CONVERSACIÓN:\n${transcripto}\n\nResponde el JSON.` },
  ];
  // El esquema limpia (vacía lo inválido): su entrada no es su salida.
  const result = await chatJson(lecturaSchema as unknown as z.ZodType<Lectura>, messages, {
    provider: profile?.aiProvider ?? undefined,
    credentials: aiConfig.providers,
  });
  if (!result.ok) {
    // Sin marca se reintenta, pero no cada minuto.
    fallidas().set(c.conversationId, now.getTime() + REINTENTO_MS);
    console.error(`[lectura] el modelo falló en ${c.conversationId}: ${result.detail ?? result.error}`);
    return "fallo";
  }
  const lectura = result.data;

  // No entendió nada (un «hola», o un tropiezo del modelo): no se inventa una
  // nota ni se pisa la que hubiera. Si ya había una, solo avanza la marca; si
  // no, no se escribe ficha (contaría como «tiene ficha» en Resultados) y se
  // deja de mirar por un día.
  if (lectura.intencion === "sin_datos" && !lectura.resumen && !lectura.siguiente_paso) {
    if (c.yaLeida) {
      await upsertFicha({
        organizationId: c.organizationId,
        contactId: c.contactId,
        ficha: { [CLAVE_AL]: c.lastMessageMs },
      });
    } else {
      fallidas().set(c.conversationId, now.getTime() + SIN_CONTENIDO_MS);
    }
    return "sin_contenido";
  }

  await upsertFicha({
    organizationId: c.organizationId,
    contactId: c.contactId,
    ficha: fichaDeLectura(lectura, c.lastMessageMs),
  });

  // Best-effort: la nota ya se guardó, y un fallo moviendo el tablero no
  // puede costar la lectura.
  await moverPorLectura(c, lectura).catch((err) => {
    console.warn(`[lectura] no pude mover la etapa de ${c.conversationId}: ${err}`);
  });

  return "leida";
}

async function moverPorLectura(c: CandidatoLectura, lectura: Lectura): Promise<void> {
  const db = getDb();
  const [lead] = await db
    .select({ id: schema.lead.id, stageId: schema.lead.stageId })
    .from(schema.lead)
    .where(scoped(schema.lead.organizationId, c.organizationId, eq(schema.lead.contactId, c.contactId)))
    .limit(1);
  if (!lead) return;
  const stages = await db
    .select({
      id: schema.pipelineStage.id,
      name: schema.pipelineStage.name,
      kind: schema.pipelineStage.kind,
    })
    .from(schema.pipelineStage)
    .where(scoped(schema.pipelineStage.organizationId, c.organizationId))
    .orderBy(asc(schema.pipelineStage.position));
  const destino = etapaPorLectura(lectura.intencion, stages, lead.stageId);
  if (!destino) return;
  await moveLeadToStage({
    organizationId: c.organizationId,
    leadId: lead.id,
    toStageId: destino,
    source: "sistema",
    extra: { lastActivityAt: new Date() },
  });
}

export type BarridoLectura = { leidas: number; revisadas: number };

/** Barrido del worker. Secuencial: son pocas y cada una llama al modelo. */
export async function barrerLecturas(
  now: Date = new Date(),
  opts: { quietaMs?: number; limit?: number; organizationId?: string } = {}
): Promise<BarridoLectura> {
  if (!lecturaActiva()) return { leidas: 0, revisadas: 0 };
  const candidatos = await candidatosLectura(now, { ...opts, limit: opts.limit ?? POR_BARRIDO });
  let leidas = 0;
  for (const c of candidatos) {
    const r = await leerConversacion(c, now).catch((err) => {
      fallidas().set(c.conversationId, now.getTime() + REINTENTO_MS);
      console.error(`[lectura] error leyendo ${c.conversationId}:`, err);
      return "fallo" as const;
    });
    if (r === "leida") leidas++;
    // Una organización que no aplica no se vuelve a mirar en media hora.
    if (r === "no_aplica") fallidas().set(c.conversationId, now.getTime() + REINTENTO_MS);
  }
  return { leidas, revisadas: candidatos.length };
}
