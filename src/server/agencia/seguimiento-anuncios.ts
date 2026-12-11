import { and, eq, gte, isNotNull, lt, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { businessTimezone, resolvePeriod } from "@/server/analytics/period";

/**
 * Capa de agencia (fork) — embudo por anuncio para el MCP de seguimiento
 * (herramienta `leads_por_anuncio`, solo lectura).
 *
 * Para qué: un agente que mide la campaña de Meta cada mañana une el gasto y
 * las conversaciones que da Meta (por ID de anuncio) con lo que pasó DESPUÉS
 * en el CRM: en qué etapa está cada persona que llegó por ese anuncio, si
 * agendó visita, si la hizo, si compró. La llave es `ad_attribution.source_id`,
 * que en un anuncio clic-a-WhatsApp es el ID del anuncio de Meta.
 *
 * Qué cuenta como "llegó por el anuncio en el periodo": la fila de
 * `ad_attribution` con `created_at` dentro del rango. Esa fecha es la del
 * anuncio que la conversación enseña HOY (store.ts: quien vuelve por otro
 * anuncio queda con el más reciente), así que alguien que escribió en octubre
 * y volvió en diciembre por un anuncio nuevo cuenta para el de diciembre, y se
 * marca como `volvio` (contacto creado antes del rango).
 *
 * Etapas por NOMBRE (cada negocio nombra las suyas: «Interesado», «Visita»…);
 * el agente que lee decide cuál es "calificado". Sin teléfonos ni nombres:
 * son conteos.
 */

export type FilaAnuncio = {
  sourceId: string;
  headline: string | null;
  contactoNuevo: boolean;
  etapa: string | null;
  etapaTipo: string | null;
  visitasAgendadas: number;
  visitasRealizadas: number;
};

export type ResumenAnuncio = {
  anuncio_id: string;
  titulo: string | null;
  llegadas: number;
  nuevos: number;
  volvieron: number;
  por_etapa: Record<string, number>;
  ganados: number;
  perdidos: number;
  con_visita_agendada: number;
  con_visita_realizada: number;
};

/** Pura: filas (una por conversación atribuida) → una fila por anuncio. */
export function agruparPorAnuncio(filas: FilaAnuncio[]): ResumenAnuncio[] {
  const porAnuncio = new Map<string, ResumenAnuncio>();
  for (const f of filas) {
    const r =
      porAnuncio.get(f.sourceId) ??
      ({
        anuncio_id: f.sourceId,
        titulo: f.headline,
        llegadas: 0,
        nuevos: 0,
        volvieron: 0,
        por_etapa: {},
        ganados: 0,
        perdidos: 0,
        con_visita_agendada: 0,
        con_visita_realizada: 0,
      } satisfies ResumenAnuncio);
    r.titulo ??= f.headline;
    r.llegadas += 1;
    if (f.contactoNuevo) r.nuevos += 1;
    else r.volvieron += 1;
    const etapa = f.etapa ?? "sin_etapa";
    r.por_etapa[etapa] = (r.por_etapa[etapa] ?? 0) + 1;
    if (f.etapaTipo === "won") r.ganados += 1;
    if (f.etapaTipo === "lost") r.perdidos += 1;
    if (f.visitasAgendadas > 0) r.con_visita_agendada += 1;
    if (f.visitasRealizadas > 0) r.con_visita_realizada += 1;
    porAnuncio.set(f.sourceId, r);
  }
  return [...porAnuncio.values()].sort(
    (a, b) => b.llegadas - a.llegadas || a.anuncio_id.localeCompare(b.anuncio_id),
  );
}

export async function leadsPorAnuncio(
  organizationId: string,
  opts: { desde?: string | null; hasta?: string | null; now?: Date },
) {
  const timezone = await businessTimezone(organizationId);
  // Lanza PeriodError con un mensaje legible si las fechas no sirven.
  const periodo = resolvePeriod({ from: opts.desde, to: opts.hasta, timezone, now: opts.now });
  const aa = schema.adAttribution;

  // Visitas de la persona desde que llegó por ese anuncio (no las de antes).
  const visitas = (estado: string | null) => sql<number>`(
    select count(*)::int from "booking" b
    where b."organization_id" = ${aa.organizationId}
      and b."contact_id" = ${aa.contactId}
      and b."kind" = 'session'
      and b."is_test" = false
      and b."created_at" >= ${aa.createdAt}
      and ${estado ? sql`b."status" = ${estado}` : sql`b."status" <> 'cancelada'`}
  )`;

  const filas = await getDb()
    .select({
      sourceId: aa.sourceId,
      headline: aa.headline,
      contactCreatedAt: schema.contact.createdAt,
      etapa: schema.pipelineStage.name,
      etapaTipo: schema.pipelineStage.kind,
      visitasAgendadas: visitas(null),
      visitasRealizadas: visitas("realizada"),
    })
    .from(aa)
    .innerJoin(
      schema.conversation,
      and(
        eq(schema.conversation.id, aa.conversationId),
        eq(schema.conversation.organizationId, aa.organizationId),
        eq(schema.conversation.isTest, false),
      ),
    )
    .innerJoin(
      schema.contact,
      and(eq(schema.contact.id, aa.contactId), eq(schema.contact.organizationId, aa.organizationId)),
    )
    .leftJoin(
      schema.lead,
      and(eq(schema.lead.contactId, aa.contactId), eq(schema.lead.organizationId, aa.organizationId)),
    )
    .leftJoin(
      schema.pipelineStage,
      and(
        eq(schema.pipelineStage.id, schema.lead.stageId),
        eq(schema.pipelineStage.organizationId, aa.organizationId),
      ),
    )
    .where(
      scoped(
        aa.organizationId,
        organizationId,
        isNotNull(aa.sourceId),
        gte(aa.createdAt, periodo.start),
        lt(aa.createdAt, periodo.end),
      ),
    )
    .limit(5000);

  const anuncios = agruparPorAnuncio(
    filas.map((f) => ({
      sourceId: f.sourceId as string,
      headline: f.headline,
      contactoNuevo: f.contactCreatedAt >= periodo.start,
      etapa: f.etapa,
      etapaTipo: f.etapaTipo,
      visitasAgendadas: f.visitasAgendadas,
      visitasRealizadas: f.visitasRealizadas,
    })),
  );

  return {
    desde: periodo.dto.from,
    hasta: periodo.dto.to,
    zona_horaria: periodo.timezone,
    total_llegadas: anuncios.reduce((a, r) => a + r.llegadas, 0),
    anuncios,
  };
}
