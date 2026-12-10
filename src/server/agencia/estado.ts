import { count, eq, gte, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  WINDOW_MS,
  systemState,
  type SystemSnapshot,
  type SystemState,
  type WhatsAppLink,
} from "@/lib/estado";
import { getPlanState } from "@/server/agencia/plan-estado";
import type { PlanState } from "@/lib/plan-estado";
import { cerebroExternoLegadoSiempreOn } from "@/server/agencia/cerebro-externo";
import { hasPaidSaaSPlanFromMetadata } from "@/server/agencia/entitlements";
import {
  agentShiftOpen,
  canAgentRespondNow,
  getBusinessHours,
  hasConfiguredBusinessHours,
} from "@/server/business-hours";
import { describeAgentSchedule } from "@/server/agencia/horario-texto";
import { isAllokSaaSMode } from "@/lib/tenant-host";
import { coverage, minuteInTz, nextDay, weekdayInTz, type Span } from "@/lib/cobertura";
import { dayIsoInTz, zonedWallClockToUtc } from "@/lib/time/slots";
import { CANDIDATE_CAP, getPrioridades } from "@/server/agencia/prioridades";
import type { EsperaDto } from "@/lib/esperando";
import { getSetupProgress } from "@/server/agencia/setup-progress";
import { orgVersion } from "@/server/events/bus";

/**
 * Capa de agencia (fork) — el estado de la operación con datos reales: el
 * punto del logotipo, la barra lateral, el icono de la pestaña e Inicio.
 * Las reglas viven en `lib/estado` (puras y probadas); acá solo se leen.
 */

export async function agentOn(organizationId: string): Promise<{ on: boolean; timezone: string }> {
  const rows = await getDb()
    .select({ enabled: schema.agentProfile.enabled, timezone: schema.agentProfile.businessTimezone })
    .from(schema.agentProfile)
    .where(scoped(schema.agentProfile.organizationId, organizationId))
    .limit(1);
  // Un cerebro externo LEGADO (BOT_API_KEY sin despacho) también contesta: no
  // es «apagado». Nea (con despacho) NO cuenta aquí — respeta
  // `profile.enabled` igual que Rei (ver `cerebro-externo.ts`).
  return {
    on: Boolean(rows[0]?.enabled) || (await cerebroExternoLegadoSiempreOn(organizationId)),
    timezone: rows[0]?.timezone ?? "UTC",
  };
}

/**
 * Si el agente contesta AHORA: encendido, con un plan que lo deja y en su
 * turno del horario (`canAgentRespondNow`, el mismo freno que el turno). Es lo
 * que decide si un cliente que acaba de escribir «lo tiene el agente» o te
 * toca a ti: con «Solo cuando no atiendes tú», en horas del equipo el agente
 * calla, y decir «allok está respondiendo» dejaba a ese cliente sin nadie.
 */
export async function agentAnswersNow(organizationId: string, now: Date = new Date()): Promise<boolean> {
  const [agent, plan] = await Promise.all([agentOn(organizationId), getPlanState(organizationId)]);
  return agent.on && plan.agentAllowed && (await canAgentRespondNow(organizationId, now));
}

/**
 * La cola de «esperando» se pide en CADA pantalla (layout), en cada evento
 * (punto del logotipo) y cada minuto por pestaña, y recorre las conversaciones
 * de dos semanas: con un par de miles de chats eran ~300 ms por pedido. Se
 * guarda una copia por negocio mientras no se publique ningún evento suyo (un
 * mensaje o un cambio de conversación siempre publica) y por a lo más
 * QUEUE_TTL_MS: lo que cambia sin evento, como una ventana de 24 h que se
 * cierra, se nota con ese retraso. Lo barato (WhatsApp, agente, plan) se lee
 * fresco siempre: encender el agente se ve al instante.
 */
const QUEUE_TTL_MS = 15_000;
type Queue = Awaited<ReturnType<typeof getPrioridades>>;
const globalForQueue = globalThis as unknown as {
  __voceroQueueCache?: Map<string, { at: number; version: number; value: Promise<Queue> }>;
};

function colaDeEspera(organizationId: string, agentLive: boolean): Promise<Queue> {
  if (!globalForQueue.__voceroQueueCache) globalForQueue.__voceroQueueCache = new Map();
  const cache = globalForQueue.__voceroQueueCache;
  const key = `${organizationId}:${agentLive ? 1 : 0}`;
  const version = orgVersion(organizationId);
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.version === version && now - hit.at < QUEUE_TTL_MS) return hit.value;
  // `light`: aquí solo importan los conteos, no el texto de las tarjetas. Se
  // guarda la PROMESA: dos pedidos simultáneos comparten una sola lectura.
  // Con todas las tarjetas (no solo los conteos): la pestaña «Esperando» y el
  // cintillo (upstream 077) leen quién espera de esta misma copia.
  const value = getPrioridades(organizationId, { agentOn: agentLive, light: true, limit: CANDIDATE_CAP });
  cache.set(key, { at: now, version, value });
  value.catch(() => cache.delete(key));
  if (cache.size > 2_000) {
    for (const [k, v] of cache) if (now - v.at >= QUEUE_TTL_MS) cache.delete(k);
  }
  return value;
}

export async function getSystemState(organizationId: string, owner: boolean): Promise<SystemSnapshot> {
  const db = getDb();
  const [creds, agent, jobs, plan] = await Promise.all([
    db
      .select({ status: schema.metaCredentials.status, phone: schema.metaCredentials.displayPhoneNumber })
      .from(schema.metaCredentials)
      .where(scoped(schema.metaCredentials.organizationId, organizationId))
      .limit(1),
    agentOn(organizationId),
    db
      .select({ n: count() })
      .from(schema.agentJob)
      .where(
        scoped(
          schema.agentJob.organizationId,
          organizationId,
          inArray(schema.agentJob.status, ["queued", "running"]),
        ),
      ),
    getPlanState(organizationId),
  ]);
  // El plan manda: un agente que el plan no deja contestar (prueba vencida,
  // tope de la prueba, cobro fallido) no «está respondiendo» aunque esté
  // encendido, y un cliente sin respuesta tiene que contar como espera.
  const billingActive = plan.agentAllowed;
  const whatsapp: WhatsAppLink = creds[0] ? creds[0].status : "missing";
  // Puesta en marcha (solo SaaS, solo el dueño): la barra lateral dice qué toca
  // cuando falta WhatsApp o el agente está apagado. Se arranca YA, en paralelo
  // con la cola de abajo, y solo en esos dos casos; es la misma lectura que
  // pide Configuración en este render (`cache` de React).
  const setupRead =
    isAllokSaaSMode() && owner && (whatsapp === "missing" || !agent.on)
      ? getSetupProgress(organizationId).catch(() => null)
      : null;
  // Y el horario: en horas del equipo el agente no contesta, así que quien
  // escribe espera por una persona (la misma regla que `agentAnswersNow`).
  const agentLive = agent.on && billingActive && (await canAgentRespondNow(organizationId));

  // LA regla de «esperando» es la de «Por dónde arrancar» (`prioridades.ts`):
  // el punto, la barra, el icono y el encabezado de Inicio cuentan lo mismo.
  // `light`: aquí solo importan los conteos, no el texto de las tarjetas.
  const queue = await colaDeEspera(organizationId, agentLive);
  const waiting = queue.needsYou;
  // Un turno en cola es de una conversación que ya puede estar contada como
  // viva: se toma el mayor, no la suma, para no contar dos veces la misma.
  const working = Math.max(queue.live, jobs[0]?.n ?? 0);
  // Con alguien esperando, eso manda: el lateral no habla de la alta.
  const progress = waiting === 0 ? await setupRead : null;
  const current = progress?.active ? progress.steps.find((step) => step.key === progress.current) : null;
  const setup = current ? { label: current.label, href: current.href } : null;

  return {
    ...systemState({ whatsapp, billingActive, plan: plan.kind, agentOn: agent.on, waiting, working, owner }),
    setup,
    whatsapp: { status: whatsapp, phone: creds[0]?.phone ?? null },
    waiting,
    working,
  };
}

/** Una conversación de hoy en la línea del día: el minuto en que el cliente escribió por última vez. */
export type DayPoint = { id: string; contactId: string; name: string; state: SystemState; minute: number };

export type Centro = {
  timezone: string;
  /** En qué punto del plan está el negocio (prueba, cobro fallido…): Inicio lo dice y ofrece la única acción. */
  plan: PlanState;
  /** Inicio, «Hoy, hora por hora»: quién escribió y quién contesta cada minuto del día. */
  day: {
    points: DayPoint[];
    team: Span[];
    agent: Span[];
    /** A qué minuto abre el equipo mañana (null: no abre). */
    tomorrow: number | null;
    agentOn: boolean;
    /** El plan deja automatizar (`canAutomate`): sin eso el agente no contesta. */
    billingActive: boolean;
    /** Sin horario de respuesta el agente del SaaS no contesta nunca. */
    configured: boolean;
    allDay: boolean;
    /**
     * Encendido y con plan, pero fuera de su turno: quién atiende ahora y
     * cuándo entra el agente («Ahora atiendes tú. Tu agente empieza a
     * responder hoy a las 18:00.»). null si el agente contesta ahora, o si
     * está apagado o sin plan (eso ya lo dicen otras frases).
     */
    offShift: string | null;
  };
};

function safeTimeZone(tz: string): string {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

/**
 * Inicio del SaaS: la línea del día y el horario. Solo se leen las
 * conversaciones de HOY (en la zona del negocio), y el color de cada punto sale
 * de la misma regla que el punto del logotipo (`stateById`, de `prioridades`):
 * lo que no está esperando ni atendiéndose ya fue contestado.
 */
export async function getCentro(organizationId: string, stateById: Record<string, SystemState>): Promise<Centro> {
  const agent = await agentOn(organizationId);
  const tz = safeTimeZone(agent.timezone);
  const now = Date.now();
  const today = dayIsoInTz(new Date(now), tz);
  const dayStart = zonedWallClockToUtc(today, "00:00", tz) ?? new Date(now - 24 * 3_600_000);
  const [schedule, orgRows, todays, plan] = await Promise.all([
    getBusinessHours(organizationId),
    getDb()
      .select({ metadata: schema.organization.metadata })
      .from(schema.organization)
      .where(eq(schema.organization.id, organizationId))
      .limit(1),
    getDb()
      .select({
        id: schema.conversation.id,
        contactId: schema.conversation.contactId,
        name: schema.contact.name,
        lastInboundAt: schema.conversation.lastInboundAt,
      })
      .from(schema.conversation)
      .innerJoin(schema.contact, eq(schema.contact.id, schema.conversation.contactId))
      .where(
        scoped(
          schema.conversation.organizationId,
          organizationId,
          eq(schema.conversation.isTest, false),
          gte(schema.conversation.lastInboundAt, dayStart),
        ),
      ),
    getPlanState(organizationId),
  ]);

  // Un punto por conversación de hoy, en el minuto en que el cliente escribió
  // por última vez, con el color de su estado.
  const points = todays
    .filter((c) => c.lastInboundAt)
    .map((c): DayPoint => ({
      id: c.id,
      contactId: c.contactId,
      name: c.name,
      state: stateById[c.id] ?? "activo",
      minute: minuteInTz(c.lastInboundAt as Date, tz),
    }))
    .sort((a, b) => a.minute - b.minute);
  // Las mismas lecturas que los gates: canAutomate y hasSaaSPlan.
  const metadata = orgRows[0]?.metadata;
  const pro = hasPaidSaaSPlanFromMetadata(metadata, "pro");
  // «Todo el día» es de Completo: con Esencial el agente contesta fuera del horario.
  const allDay = schedule.responseMode === "all_day" && pro;
  const weekday = weekdayInTz(new Date(now), tz);
  const shifts = coverage(schedule.weeklyHours, schedule.responseMode, pro, weekday);
  const tomorrow = coverage(schedule.weeklyHours, schedule.responseMode, pro, nextDay(weekday)).team[0]?.[0] ?? null;
  const configured = hasConfiguredBusinessHours(schedule);
  // La regla del turno (`canAgentRespondNow`) con lo que ya se leyó.
  const shiftOpen = !isAllokSaaSMode() || agentShiftOpen(schedule, pro, new Date(now));
  const offShift =
    agent.on && plan.agentAllowed && !shiftOpen
      ? configured
        ? (describeAgentSchedule({ ...schedule, responseMode: allDay ? "all_day" : "outside_hours" }, new Date(now))?.now ??
          null)
        : "Sin horario de respuesta, tu agente no contesta."
      : null;

  return {
    timezone: tz,
    plan,
    day: {
      points,
      ...shifts,
      tomorrow,
      agentOn: agent.on,
      billingActive: plan.agentAllowed,
      configured,
      allDay,
      offShift,
    },
  };
}

/**
 * Upstream 077 — Quién espera a una persona, por conversación: la pestaña
 * «Esperando» de la Bandeja, el cintillo y el aviso de los 15 minutos. Sale
 * de LA regla de «esperando» (`prioridades.ts`, la misma cola que el punto
 * del logotipo e Inicio), así que los tres cuentan lo mismo: ventana abierta
 * y le toca a una persona (agente apagado o fuera de su turno, IA en pausa,
 * traspaso, o 10 minutos sin respuesta).
 *
 * `desde`: el primer mensaje del cliente sin respuesta. `hasta`: cuándo se
 * cierra la ventana para contestarle con texto libre.
 */
export async function esperasDelNegocio(
  organizationId: string,
  now: Date = new Date()
): Promise<Map<string, EsperaDto & { nombre: string }>> {
  const queue = await colaDeEspera(organizationId, await agentAnswersNow(organizationId, now));
  const esperas = new Map<string, EsperaDto & { nombre: string }>();
  for (const c of queue.cards) {
    if (!c.windowOpen || c.handler !== "persona") continue;
    esperas.set(c.conversationId, {
      nombre: c.name,
      desde: c.waitingSince,
      // Del entrante, no de `remainingMs`: la cola es una copia de hasta 15 s.
      hasta: new Date(Date.parse(c.lastInboundAt) + WINDOW_MS).toISOString(),
    });
  }
  return esperas;
}
