/**
 * Fork (agencia) — Cobros: recordatorios de pago por WhatsApp.
 *
 * El negocio carga a sus pagadores (una fila por persona y concepto), el CRM
 * les manda la plantilla de UTILIDAD que el negocio eligió, desde su propio
 * número, y un «ya pagué» o la foto del comprobante deja el cobro
 * «reportado». «Pagado» lo marca SIEMPRE una persona: el CRM no ve el banco.
 *
 * Detrás de la bandera `COBROS` (`cobros-flag.ts`). Lo puro (leer la lista,
 * reconocer un aviso, cuándo toca recordar) vive en `lib/cobros.ts`.
 *
 * El envío es un recordatorio de pago del propio acreedor, que la política de
 * WhatsApp permite; el negocio de cobranza de deudas de terceros no. Por eso
 * la plantilla y la pantalla hablan de «recordatorio de pago», nunca de mora.
 */
import { and, asc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { todayInTz } from "@/lib/time/slots";
import { horaDecente } from "@/lib/seguimiento";
import {
  AJUSTES_DEFECTO,
  esAvisoDePago,
  PLANTILLA_RECORDATORIO,
  tocaRecordatorio,
  variablesRecordatorio,
  type EstadoCobro,
  type FilaCobro,
} from "@/lib/cobros";
import { getBranding } from "@/server/branding";
import { getBusinessHours } from "@/server/business-hours";
import { getOrCreateContact, getOrCreateConversation } from "@/server/inbox/ingest";
import { createTemplate, sendTemplate, TemplateError } from "@/server/whatsapp/templates";
import { SendError } from "@/server/inbox/send";
import { cobrosEnabled } from "@/server/agencia/cobros-flag";

export type CobroVista = {
  id: string;
  contactId: string;
  nombre: string;
  telefono: string | null;
  conversationId: string | null;
  concepto: string;
  montoCents: number;
  moneda: string;
  venceEl: string;
  estado: EstadoCobro;
  recordatorios: number;
  ultimoRecordatorioAt: string | null;
  ultimoError: string | null;
  reportadoAt: string | null;
  pagadoAt: string | null;
  /** Viene de otra app del negocio: su pago se confirma allá. */
  externo: boolean;
};

export type ResumenCobros = Record<EstadoCobro, { cantidad: number; montoCents: number }>;

export type AjustesCobros = {
  templateId: string | null;
  automatico: boolean;
  diasAntes: number;
  cadaDias: number;
  maximo: number;
};

/* ------------------------------------------------------------------ lectura */

export async function listarCobros(
  organizationId: string,
  filtro: { estado?: EstadoCobro } = {}
): Promise<CobroVista[]> {
  const db = getDb();
  const rows = await db
    .select({
      cobro: schema.cobro,
      nombre: schema.contact.name,
      telefono: schema.contact.phone,
      conversationId: sql<string | null>`(
        select ${schema.conversation.id} from ${schema.conversation}
        where ${schema.conversation.contactId} = ${schema.cobro.contactId}
          and ${schema.conversation.organizationId} = ${schema.cobro.organizationId}
        order by ${schema.conversation.lastMessageAt} desc nulls last
        limit 1
      )`,
    })
    .from(schema.cobro)
    .innerJoin(schema.contact, eq(schema.contact.id, schema.cobro.contactId))
    .where(
      scoped(
        schema.cobro.organizationId,
        organizationId,
        filtro.estado ? eq(schema.cobro.estado, filtro.estado) : undefined
      )
    )
    .orderBy(asc(schema.cobro.venceEl), asc(schema.contact.name))
    .limit(2000);

  return rows.map(({ cobro, nombre, telefono, conversationId }) => ({
    id: cobro.id,
    contactId: cobro.contactId,
    nombre,
    telefono,
    conversationId,
    concepto: cobro.concepto,
    montoCents: cobro.montoCents,
    moneda: cobro.moneda,
    venceEl: cobro.venceEl,
    estado: cobro.estado,
    recordatorios: cobro.recordatorios,
    ultimoRecordatorioAt: cobro.ultimoRecordatorioAt?.toISOString() ?? null,
    ultimoError: cobro.ultimoError,
    reportadoAt: cobro.reportadoAt?.toISOString() ?? null,
    pagadoAt: cobro.pagadoAt?.toISOString() ?? null,
    externo: cobro.externoId !== null,
  }));
}

export async function resumenCobros(organizationId: string): Promise<ResumenCobros> {
  const db = getDb();
  const rows = await db
    .select({
      estado: schema.cobro.estado,
      cantidad: sql<number>`count(*)::int`,
      montoCents: sql<number>`coalesce(sum(${schema.cobro.montoCents}), 0)::bigint`,
    })
    .from(schema.cobro)
    .where(scoped(schema.cobro.organizationId, organizationId))
    .groupBy(schema.cobro.estado);

  const vacio = { cantidad: 0, montoCents: 0 };
  const resumen: ResumenCobros = {
    pendiente: { ...vacio },
    reportado: { ...vacio },
    pagado: { ...vacio },
    anulado: { ...vacio },
  };
  for (const r of rows) {
    resumen[r.estado] = { cantidad: Number(r.cantidad), montoCents: Number(r.montoCents) };
  }
  return resumen;
}

/* --------------------------------------------------------------- importar */

export type ResultadoImportar = { creados: number; actualizados: number; omitidos: number };

/**
 * Carga (o vuelve a cargar) la lista. Idempotente: la misma persona con el
 * mismo concepto es el mismo cobro, así que pegar la lista dos veces no
 * duplica nada. Un cobro que ya no está «pendiente» (reportado, pagado o
 * anulado) no se pisa: cuenta como omitido.
 */
export async function importarCobros(
  organizationId: string,
  filas: FilaCobro[]
): Promise<ResultadoImportar> {
  const db = getDb();
  const { currency } = await getBranding(organizationId);
  const resultado: ResultadoImportar = { creados: 0, actualizados: 0, omitidos: 0 };

  for (const fila of filas) {
    const { contact } = await getOrCreateContact(organizationId, fila.telefono, fila.nombre);
    // Un contacto que entró sin nombre guarda su número como nombre: la
    // lista del negocio sabe más.
    if (fila.nombre && /^[+\d\s]+$/.test(contact.name)) {
      await db
        .update(schema.contact)
        .set({ name: fila.nombre, updatedAt: new Date() })
        .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contact.id)));
    }

    const ahora = new Date();
    const filasAfectadas = await db
      .insert(schema.cobro)
      .values({
        id: newId("cobro"),
        organizationId,
        contactId: contact.id,
        concepto: fila.concepto,
        montoCents: fila.montoCents,
        moneda: currency,
        venceEl: fila.venceEl,
      })
      .onConflictDoUpdate({
        target: [schema.cobro.organizationId, schema.cobro.contactId, schema.cobro.concepto],
        set: { montoCents: fila.montoCents, moneda: currency, venceEl: fila.venceEl, updatedAt: ahora },
        // Ni lo ya avisado/pagado, ni lo que manda otra app (su dueña es ella).
        setWhere: and(eq(schema.cobro.estado, "pendiente"), isNull(schema.cobro.externoId)),
      })
      .returning({ nuevo: sql<boolean>`(xmax = 0)` });

    const afectada = filasAfectadas[0];
    if (!afectada) resultado.omitidos++;
    else if (afectada.nuevo) resultado.creados++;
    else resultado.actualizados++;
  }
  return resultado;
}

/* ---------------------------------------------------------------- estados */

export type AccionCobro = "pagado" | "pendiente" | "anulado";

/**
 * Cambios que hace una persona: confirmar el pago, devolverlo a pendiente
 * («no era el comprobante») o anularlo. Devuelve false si no existe.
 */
export async function cambiarEstadoCobro(
  organizationId: string,
  cobroId: string,
  accion: AccionCobro
): Promise<boolean> {
  const db = getDb();
  const ahora = new Date();
  const set =
    accion === "pagado"
      ? { estado: "pagado" as const, pagadoAt: ahora, updatedAt: ahora }
      : accion === "pendiente"
        ? { estado: "pendiente" as const, pagadoAt: null, reportadoAt: null, reportadoMessageId: null, updatedAt: ahora }
        : { estado: "anulado" as const, updatedAt: ahora };
  const rows = await db
    .update(schema.cobro)
    .set(set)
    .where(scoped(schema.cobro.organizationId, organizationId, eq(schema.cobro.id, cobroId)))
    .returning({ id: schema.cobro.id });
  return rows.length > 0;
}

export async function borrarCobro(organizationId: string, cobroId: string): Promise<boolean> {
  const rows = await getDb()
    .delete(schema.cobro)
    .where(scoped(schema.cobro.organizationId, organizationId, eq(schema.cobro.id, cobroId)))
    .returning({ id: schema.cobro.id });
  return rows.length > 0;
}

/* ---------------------------------------------------------------- ajustes */

export async function getAjustesCobros(organizationId: string): Promise<AjustesCobros> {
  const rows = await getDb()
    .select()
    .from(schema.cobroAjustes)
    .where(scoped(schema.cobroAjustes.organizationId, organizationId))
    .limit(1);
  const a = rows[0];
  if (!a) return { templateId: null, automatico: false, ...AJUSTES_DEFECTO };
  return {
    templateId: a.templateId,
    automatico: a.automatico,
    diasAntes: a.diasAntes,
    cadaDias: a.cadaDias,
    maximo: a.maximo,
  };
}

export class CobrosError extends Error {
  constructor(
    public code: "template_invalida" | "sin_plantilla",
    message: string
  ) {
    super(message);
    this.name = "CobrosError";
  }
}

export async function guardarAjustesCobros(
  organizationId: string,
  input: AjustesCobros
): Promise<AjustesCobros> {
  const db = getDb();
  if (input.templateId) {
    const t = await db
      .select({ id: schema.template.id })
      .from(schema.template)
      .where(scoped(schema.template.organizationId, organizationId, eq(schema.template.id, input.templateId)))
      .limit(1);
    if (!t[0]) throw new CobrosError("template_invalida", "Esa plantilla no es de este negocio");
  }
  const valores = { ...input, updatedAt: new Date() };
  await db
    .insert(schema.cobroAjustes)
    .values({ organizationId, ...valores })
    .onConflictDoUpdate({ target: schema.cobroAjustes.organizationId, set: valores });
  return getAjustesCobros(organizationId);
}

/**
 * Crea en Meta la plantilla recomendada (utilidad, 4 variables) y la deja
 * elegida. Meta la revisa: queda «pending» hasta que la apruebe y la
 * sincronización de plantillas la traiga como «approved».
 */
export async function crearPlantillaRecomendada(organizationId: string) {
  const db = getDb();
  const existente = await db
    .select()
    .from(schema.template)
    .where(
      scoped(
        schema.template.organizationId,
        organizationId,
        eq(schema.template.name, PLANTILLA_RECORDATORIO.name),
        eq(schema.template.language, PLANTILLA_RECORDATORIO.language)
      )
    )
    .limit(1);
  const template = existente[0] ?? (await createTemplate(organizationId, { ...PLANTILLA_RECORDATORIO }));
  const ajustes = await getAjustesCobros(organizationId);
  await guardarAjustesCobros(organizationId, { ...ajustes, templateId: template.id });
  return template;
}

/* -------------------------------------------------------------- recordar */

export type ResultadoRecordar = { id: string; ok: boolean; error?: string };

/**
 * Manda el recordatorio a cada cobro pendiente de la lista, uno por uno.
 * Un fallo (sin WhatsApp, plantilla sin aprobar, Meta caído) queda en
 * `ultimo_error` de ESE cobro y no frena a los demás.
 *
 * Doble clic o barrido simultáneo: cada envío reclama el cobro moviendo
 * `ultimo_recordatorio_at` solo si nadie lo movió desde que se leyó, así que
 * dos procesos nunca mandan el mismo recordatorio dos veces a la vez.
 */
export async function recordarCobros(
  organizationId: string,
  ids: string[],
  opts: { senderUserId?: string } = {}
): Promise<ResultadoRecordar[]> {
  if (ids.length === 0) return [];
  const db = getDb();
  const ajustes = await getAjustesCobros(organizationId);
  if (!ajustes.templateId) {
    throw new CobrosError("sin_plantilla", "Elige la plantilla del recordatorio en Ajustes de Cobros");
  }

  const rows = await db
    .select({ cobro: schema.cobro, nombre: schema.contact.name })
    .from(schema.cobro)
    .innerJoin(schema.contact, eq(schema.contact.id, schema.cobro.contactId))
    .where(scoped(schema.cobro.organizationId, organizationId, inArray(schema.cobro.id, ids)));

  const resultados: ResultadoRecordar[] = [];
  for (const { cobro, nombre } of rows) {
    if (cobro.estado !== "pendiente") {
      resultados.push({ id: cobro.id, ok: false, error: "Solo se recuerdan los cobros pendientes" });
      continue;
    }

    const reclamado = await db
      .update(schema.cobro)
      .set({ ultimoRecordatorioAt: new Date() })
      .where(
        scoped(
          schema.cobro.organizationId,
          organizationId,
          eq(schema.cobro.id, cobro.id),
          eq(schema.cobro.estado, "pendiente"),
          cobro.ultimoRecordatorioAt
            ? eq(schema.cobro.ultimoRecordatorioAt, cobro.ultimoRecordatorioAt)
            : isNull(schema.cobro.ultimoRecordatorioAt)
        )
      )
      .returning({ id: schema.cobro.id });
    if (!reclamado[0]) {
      resultados.push({ id: cobro.id, ok: false, error: "Ya se estaba enviando" });
      continue;
    }

    try {
      const conversation = await getOrCreateConversation(organizationId, cobro.contactId);
      await sendTemplate({
        organizationId,
        conversationId: conversation.id,
        templateId: ajustes.templateId,
        variables: variablesRecordatorio({
          nombre,
          concepto: cobro.concepto,
          montoCents: cobro.montoCents,
          moneda: cobro.moneda,
          venceEl: cobro.venceEl,
        }),
        senderUserId: opts.senderUserId,
      });
      await db
        .update(schema.cobro)
        .set({
          recordatorios: sql`${schema.cobro.recordatorios} + 1`,
          ultimoError: null,
          updatedAt: new Date(),
        })
        .where(scoped(schema.cobro.organizationId, organizationId, eq(schema.cobro.id, cobro.id)));
      resultados.push({ id: cobro.id, ok: true });
    } catch (err) {
      const mensaje = describirError(err);
      // Devuelve el reclamo: un envío que falló no cuenta como recordado hoy.
      await db
        .update(schema.cobro)
        .set({ ultimoRecordatorioAt: cobro.ultimoRecordatorioAt, ultimoError: mensaje, updatedAt: new Date() })
        .where(scoped(schema.cobro.organizationId, organizationId, eq(schema.cobro.id, cobro.id)));
      resultados.push({ id: cobro.id, ok: false, error: mensaje });
    }
  }
  return resultados;
}

function describirError(err: unknown): string {
  if (err instanceof TemplateError) return err.message;
  if (err instanceof SendError) {
    return err.code === "sandbox_violation" ? "Conversación de prueba: no se envía a WhatsApp" : err.message;
  }
  console.error("[cobros] recordatorio falló:", err);
  return "No se pudo enviar. Intenta de nuevo en unos minutos.";
}

/** Los cobros pendientes a los que hoy les toca recordatorio, según los ajustes. */
export async function cobrosQueTocanHoy(organizationId: string, now: Date = new Date()): Promise<string[]> {
  const [ajustes, hours] = await Promise.all([getAjustesCobros(organizationId), getBusinessHours(organizationId)]);
  const hoy = todayInTz(now, hours.timezone);
  const rows = await getDb()
    .select({
      id: schema.cobro.id,
      estado: schema.cobro.estado,
      venceEl: schema.cobro.venceEl,
      recordatorios: schema.cobro.recordatorios,
      ultimoRecordatorioAt: schema.cobro.ultimoRecordatorioAt,
    })
    .from(schema.cobro)
    .where(
      scoped(
        schema.cobro.organizationId,
        organizationId,
        eq(schema.cobro.estado, "pendiente"),
        lt(schema.cobro.recordatorios, ajustes.maximo)
      )
    );
  return rows
    .filter((c) =>
      tocaRecordatorio(
        {
          estado: c.estado,
          venceEl: c.venceEl,
          recordatorios: c.recordatorios,
          ultimoDia: c.ultimoRecordatorioAt ? todayInTz(c.ultimoRecordatorioAt, hours.timezone) : null,
        },
        ajustes,
        hoy
      )
    )
    .map((c) => c.id);
}

/* -------------------------------------------------------------- ya pagué */

/**
 * Llamado por la ingesta con cada mensaje entrante. Si el contacto tiene
 * cobros pendientes que YA se le recordaron y el mensaje avisa un pago (foto,
 * documento o «ya pagué»), esos cobros pasan a «reportado» con el mensaje
 * como evidencia. Sin recordatorio previo no se toca nada: una foto
 * cualquiera de un contacto al que nadie le recordó un pago no es un
 * comprobante. Nunca lanza: la ingesta sigue pase lo que pase.
 */
export async function registrarAvisoDePago(input: {
  organizationId: string;
  contactId: string;
  messageId: string;
  texto: string | null;
  tipo: string;
}): Promise<number> {
  if (!cobrosEnabled()) return 0;
  if (!esAvisoDePago({ texto: input.texto, tipo: input.tipo })) return 0;
  try {
    const ahora = new Date();
    const rows = await getDb()
      .update(schema.cobro)
      .set({ estado: "reportado", reportadoAt: ahora, reportadoMessageId: input.messageId, updatedAt: ahora })
      .where(
        scoped(
          schema.cobro.organizationId,
          input.organizationId,
          eq(schema.cobro.contactId, input.contactId),
          eq(schema.cobro.estado, "pendiente"),
          sql`${schema.cobro.recordatorios} > 0`
        )
      )
      .returning({ id: schema.cobro.id });
    return rows.length;
  } catch (err) {
    console.warn("[cobros] no se registró el aviso de pago:", err instanceof Error ? err.message : err);
    return 0;
  }
}

/* ---------------------------------------------------------------- barrido */

const POR_BARRIDO = 30;
const CADA_NEGOCIO_MS = 30 * 60_000;

const globalCobros = globalThis as unknown as { __voceroCobrosPasada?: Map<string, number> };
function ultimaPasada(): Map<string, number> {
  globalCobros.__voceroCobrosPasada ??= new Map();
  return globalCobros.__voceroCobrosPasada;
}

/** Solo para tests. */
export function resetBarridoCobrosForTests(): void {
  globalCobros.__voceroCobrosPasada = undefined;
}

/**
 * Barrido del worker (cada minuto): a los negocios con recordatorio
 * automático y plantilla elegida, en hora decente de su zona, les manda los
 * recordatorios que toquen hoy. Tope por barrido para no acaparar el minuto;
 * lo que falte sale en el siguiente.
 */
export async function barrerCobros(now: Date = new Date()): Promise<number> {
  if (!cobrosEnabled()) return 0;
  const orgs = await getDb()
    .select({ organizationId: schema.cobroAjustes.organizationId })
    .from(schema.cobroAjustes)
    .where(
      and(
        eq(schema.cobroAjustes.automatico, true),
        sql`${schema.cobroAjustes.templateId} is not null`,
        sql`exists (select 1 from ${schema.cobro} c where c.organization_id = ${schema.cobroAjustes.organizationId} and c.estado = 'pendiente')`
      )
    );

  let enviados = 0;
  const vistos = ultimaPasada();
  for (const { organizationId } of orgs) {
    // Un negocio cada media hora como mucho: lo que salió bien ya no toca, y
    // lo que falló (plantilla sin aprobar, WhatsApp desconectado) no se
    // reintenta contra Meta cada minuto.
    if (now.getTime() - (vistos.get(organizationId) ?? 0) < CADA_NEGOCIO_MS) continue;
    vistos.set(organizationId, now.getTime());
    try {
      const hours = await getBusinessHours(organizationId);
      if (!horaDecente(now, hours.timezone)) continue;
      const ids = (await cobrosQueTocanHoy(organizationId, now)).slice(0, POR_BARRIDO);
      if (ids.length === 0) continue;
      const resultados = await recordarCobros(organizationId, ids);
      enviados += resultados.filter((r) => r.ok).length;
    } catch (err) {
      console.error(`[cobros] barrido de ${organizationId} falló:`, err);
    }
  }
  return enviados;
}
