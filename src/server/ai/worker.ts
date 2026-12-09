import { and, eq, gt, lt, ne, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { isAllokSaaSMode } from "@/lib/tenant-host";
import { applyHandoff, runAgentTurn, scheduleAgentTurn } from "@/server/ai/pipeline";
import { barrerPausasVencidas } from "@/server/agencia/pausa-manual";
import { barrerClientesEsperando } from "@/server/agencia/clientes-esperando";
import { maybeRunAgentTurn } from "@/server/ai/trigger";
import { barrerSeguimientos } from "@/server/agencia/seguimiento";

const POLL_MS = 1_000;
/** Fork — pausa que vence: cada cuánto se reanudan las pausas manuales vencidas. */
const SWEEP_MS = 60_000;
const STALE_AFTER_MS = 10 * 60_000;
const DEFAULT_CONCURRENCY = 4;

type WorkerState = {
  started: boolean;
  id: string;
  inFlight: number;
  sweptAt?: number;
  /** Fork — hay un barrido de seguimientos en curso. */
  siguiendo?: boolean;
  /** Fork — hay un barrido de lecturas de conversaciones en curso. */
  leyendo?: boolean;
  /** Fork — hay un barrido de resúmenes diarios en curso. */
  resumiendo?: boolean;
};

const globalForWorker = globalThis as unknown as {
  __voceroAgentWorker?: WorkerState;
};

function workerState(): WorkerState {
  if (!globalForWorker.__voceroAgentWorker) {
    globalForWorker.__voceroAgentWorker = {
      started: false,
      id: `agent-worker-${process.pid}-${crypto.randomUUID()}`,
      inFlight: 0,
    };
  }
  return globalForWorker.__voceroAgentWorker;
}

/** Solo para tests: limpia el estado global del worker (cupo, id, arranque). */
export function resetWorkerStateForTests(): void {
  globalForWorker.__voceroAgentWorker = undefined;
}

function workerConcurrency(): number {
  const raw = Number(process.env.AGENT_WORKER_CONCURRENCY);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : DEFAULT_CONCURRENCY;
}

/** Arranca una sola vez por proceso; Coolify mantiene este proceso vivo. */
export function startAgentWorker(): void {
  if (!isAllokSaaSMode() || process.env.NEXT_PHASE === "phase-production-build") return;
  const state = workerState();
  if (state.started) return;
  state.started = true;
  void poll(state);
}

/** La inserción de un trabajo despierta el worker sin crear otro intervalo. */
export function kickAgentWorker(): void {
  startAgentWorker();
}

async function poll(state: WorkerState): Promise<void> {
  try {
    await markStaleJobs();
    if (Date.now() - (state.sweptAt ?? 0) >= SWEEP_MS) {
      state.sweptAt = Date.now();
      // Con su propio catch: un barrido roto no deja trabajos sin reclamar.
      await barrerPausasVencidas().catch((error) => {
        console.error("[agent-worker] barrido de pausas falló:", error);
      });
      // Fork — después de reanudar pausas: un cliente que nadie contestó en
      // horario del equipo recibe su turno en cuanto el agente puede hablar.
      await barrerClientesEsperando(maybeRunAgentTurn).catch((error) => {
        console.error("[agent-worker] barrido de clientes esperando falló:", error);
      });
      // Fork — seguimiento: sin `await`, para que el modelo no frene el
      // reclamo de turnos; `siguiendo` evita que dos barridos se pisen.
      if (!state.siguiendo) {
        state.siguiendo = true;
        void barrerSeguimientos()
          .catch((error) => console.error("[agent-worker] barrido de seguimientos falló:", error))
          .finally(() => {
            state.siguiendo = false;
          });
      }
      // Fork — «leyó tu chat»: la ficha y el embudo se llenan aunque conteste
      // una persona. Sin `await` (llama al modelo) e import diferido.
      if (!state.leyendo) {
        state.leyendo = true;
        void import("@/server/agencia/lectura")
          .then((m) => m.barrerLecturas())
          .catch((error) => console.error("[agent-worker] barrido de lecturas falló:", error))
          .finally(() => {
            state.leyendo = false;
          });
      }
      // Fork — resumen diario al celular (19:00 local, una vez por día).
      if (!state.resumiendo) {
        state.resumiendo = true;
        // Import diferido: el resumen arrastra Inicio entero (métricas y
        // prioridades) y el worker no lo necesita para reclamar turnos.
        void import("@/server/agencia/resumen-diario")
          .then((m) => m.barrerResumenesDiarios())
          .catch((error) => console.error("[agent-worker] barrido de resúmenes falló:", error))
          .finally(() => {
            state.resumiendo = false;
          });
      }
    }
    await claimUpToCapacity(state);
  } catch (error) {
    console.error("[agent-worker] poll falló:", error);
  }

  const timer = setTimeout(() => void poll(state), POLL_MS);
  timer.unref?.();
}

/**
 * Reclama trabajos hasta llenar el cupo (`AGENT_WORKER_CONCURRENCY`, default
 * 4) SIN esperar a que terminen los que ya están en vuelo — cada uno corre su
 * propio turno en paralelo. El claim ya usa `FOR UPDATE SKIP LOCKED` y hay un
 * índice único de trabajo activo por conversación (`claimNextJob`), así que
 * varios cupos del mismo proceso nunca chocan por el mismo trabajo.
 *
 * Antes, un solo turno lento (un despacho a Nea colgado, o simplemente
 * tardado) bloqueaba a TODOS los demás negocios: `poll` esperaba a que ese
 * turno terminara — `await processJob(...)` — antes de reclamar el
 * siguiente, y el reintento solo se reprogramaba DESPUÉS de esa espera.
 */
export async function claimUpToCapacity(state: WorkerState = workerState()): Promise<void> {
  const capacity = workerConcurrency() - state.inFlight;
  for (let i = 0; i < capacity; i++) {
    const job = await claimNextJob(state.id);
    if (!job) break;
    state.inFlight++;
    // `processJob` ya atrapa el fallo del turno y lo convierte en
    // `needs_review`, pero su PROPIA limpieza (el `update`/`applyHandoff` del
    // catch) puede fallar a su vez — sin este `.catch`, eso se escapa como
    // una promesa rechazada sin nadie que la maneje.
    void processJob(job, state.id)
      .catch((error) => {
        console.error(`[agent-worker] limpieza del trabajo ${job.id} falló:`, error);
      })
      .finally(() => {
        state.inFlight--;
      });
  }
}

async function markStaleJobs(): Promise<void> {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - STALE_AFTER_MS);
  const db = getDb();
  const stale = await db
    .update(schema.agentJob)
    .set({
      status: "needs_review",
      lockedAt: null,
      lockedBy: null,
      lastError: "El trabajo quedó interrumpido; no se reintentó para evitar un envío duplicado.",
      updatedAt: now,
    })
    .where(
      and(
        eq(schema.agentJob.status, "running"),
        lt(schema.agentJob.lockedAt, staleBefore),
      )
    )
    .returning({
      id: schema.agentJob.id,
      conversationId: schema.agentJob.conversationId,
      organizationId: schema.agentJob.organizationId,
    });
  if (stale.length) {
    console.warn(`[agent-worker] ${stale.length} trabajo(s) requieren revisión`);
    await Promise.allSettled(
      stale.map((job) => applyHandoff(job.conversationId, job.organizationId, "error"))
    );
  }
}

export async function claimNextJob(workerId: string) {
  const now = new Date();
  const timestamp = now.toISOString();
  // El CTE bloquea y toma un solo trabajo aun con varios procesos Coolify.
  // ponytail: una fila por poll; si el volumen exige más throughput, aumentar
  // el número de workers antes de convertirlo en un batch.
  const rows = await getDb().execute(sql`
    with next_job as (
      select id
      from agent_job
      where status = 'queued' and available_at <= ${timestamp}::timestamp
      order by available_at asc, created_at asc
      for update skip locked
      limit 1
    )
    update agent_job
    set status = 'running',
        locked_at = ${timestamp}::timestamp,
        locked_by = ${workerId},
        attempts = attempts + 1,
        updated_at = ${timestamp}::timestamp
    where id in (select id from next_job)
    returning id, conversation_id as "conversationId"
  `);
  const row = rows[0] as { id: string; conversationId: string } | undefined;
  // `locked_at` volvería como TEXTO: el SQL crudo no pasa por el mapeo de
  // drizzle. Ese texto terminaba en `gt(message.createdAt, claimedAt)`, que
  // llama `.toISOString()` y reventaba DESPUÉS de cada turno. Se devuelve el
  // mismo instante que se escribió, ya como Date.
  return row ? { id: row.id, conversationId: row.conversationId, lockedAt: now } : null;
}

async function processJob(
  job: { id: string; conversationId: string; lockedAt: Date | null },
  workerId: string,
): Promise<void> {
  const claimedAt = job.lockedAt ?? new Date();
  let leftover = false;
  try {
    // Dispatch v2: `job.id` es el `dispatchId` — estable entre los reintentos
    // que `runNeaAgentTurn` hace DENTRO de este mismo turno (no se genera uno
    // nuevo por intento). `leftover`: el turno mismo pudo NO cubrir todo lo
    // pendiente (la regla conservadora de la carrera de reintentos, o el
    // límite de 10 por despacho) — la contabilidad de abajo lo usa además
    // del chequeo de entrantes frescos.
    ({ leftover } = await runAgentTurn(job.conversationId, job.id));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error desconocido";
    await getDb()
      .update(schema.agentJob)
      .set({
        status: "needs_review",
        lockedAt: null,
        lockedBy: null,
        lastError: message,
        updatedAt: new Date(),
      })
      .where(and(eq(schema.agentJob.id, job.id), eq(schema.agentJob.lockedBy, workerId)));
    const organizationId = await organizationForJob(job.id).catch(() => null);
    if (organizationId) {
      await applyHandoff(job.conversationId, organizationId, "error").catch(() => {});
    }
    console.error(`[agent-worker] trabajo ${job.id} requiere revisión:`, error);
    return;
  }

  // Lo que sigue es contabilidad del worker, no el turno: si falla, se anota y
  // se sigue, pero NUNCA le pausa la conversación al negocio. (Antes vivía en
  // el mismo try que el turno, y un error aquí terminaba en handoff "error"
  // aunque el agente hubiera contestado bien.)
  try {
    await getDb()
      .update(schema.agentJob)
      .set({ status: "done", lockedAt: null, lockedBy: null, updatedAt: new Date() })
      .where(and(eq(schema.agentJob.id, job.id), eq(schema.agentJob.lockedBy, workerId)));

    // `agent_cursor_at` se lee de vuelta como un `Date` de JS — trunca los
    // microsegundos que Postgres guarda en `created_at`, así que comparar
    // `created_at > agentCursorAt` sale verdadero para el PROPIO mensaje
    // recién contestado casi siempre (round-trip con pérdida de precisión:
    // ver el comentario de `advanceCursor`) — una conversación YA contestada
    // se reprogramaría sola para siempre. `claimedAt` (cuándo arrancó ESTE
    // turno) no tiene ese problema: es un instante de JS de punta a punta,
    // nunca se compara contra una columna de microsegundos. Lo que el turno
    // no llegó a cubrir hasta `claimedAt` lo señala `leftover` en su lugar
    // (la regla conservadora de la carrera de reintentos, o el límite de 10
    // pendientes por despacho) — nunca comparando contra el cursor.
    // Fork — Embedded Signup en la app: un mensaje importado por `history`
    // (server/agencia/whatsapp-signup/history-sync.ts) trae su timestamp real
    // de WhatsApp como `createdAt`, así que casi nunca caería aquí — pero un
    // historial de "ayer" sí podría, y una importación NUNCA es evidencia de
    // que hay algo nuevo que contestar.
    const freshInbound = await getDb()
      .select({ id: schema.message.id })
      .from(schema.message)
      .where(
        and(
          eq(schema.message.conversationId, job.conversationId),
          eq(schema.message.direction, "in"),
          gt(schema.message.createdAt, claimedAt),
          ne(schema.message.origin, "history"),
        )
      )
      .limit(1);
    if (freshInbound[0] || leftover) await scheduleAgentTurn(job.conversationId);
  } catch (error) {
    console.error(`[agent-worker] cierre del trabajo ${job.id} falló (el turno sí corrió):`, error);
  }
}

async function organizationForJob(jobId: string): Promise<string> {
  const rows = await getDb()
    .select({ organizationId: schema.agentJob.organizationId })
    .from(schema.agentJob)
    .where(eq(schema.agentJob.id, jobId))
    .limit(1);
  return rows[0]?.organizationId ?? "";
}
