/**
 * Fork (agencia) — API de cobros para OTRA app del negocio.
 *
 * Caso que la originó: Mística tiene su propia app de clases (alumnos,
 * mensualidades, asistencia). Esa app es la fuente de verdad de quién debe;
 * el CRM manda el recordatorio oficial por WhatsApp y recibe el «ya pagué».
 *
 *   PUT /api/cobros/externo  → la app manda sus cobros (crea o actualiza por
 *                              `externoId`, sin duplicar).
 *   GET /api/cobros/externo  → la app lee lo que cambió aquí (avisos de
 *                              pago, recordatorios, errores) desde un cursor.
 *
 * La clave es POR NEGOCIO y lo identifica sola (multi-tenant: nada de
 * `X-Organization-Id`). Se guarda solo su sha256; se muestra una vez.
 * El pago de un cobro externo se confirma en la app de origen: aquí no se
 * marca «pagado» ni se anula a mano (`server/agencia/cobros.ts`).
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, asc, eq, gt, inArray, isNotNull, notInArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { apiError } from "@/lib/api";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  CODIGO_PAIS_DEFECTO,
  fusionarEstadoExterno,
  normalizarTelefono,
  type EstadoCobro,
  type EstadoExterno,
} from "@/lib/cobros";
import { getBranding } from "@/server/branding";
import { getOrCreateContact } from "@/server/inbox/ingest";
import { cobrosDisabledResponse, cobrosEnabled } from "@/server/agencia/cobros-flag";

const PREFIJO = "alk_cob_";

function hash(clave: string): string {
  return createHash("sha256").update(clave).digest("hex");
}

/** Genera (o rota) la clave del negocio. Devuelve la clave en claro UNA vez. */
export async function generarClaveCobros(organizationId: string): Promise<{ clave: string; ultimos4: string }> {
  const clave = PREFIJO + randomBytes(24).toString("base64url");
  const ultimos4 = clave.slice(-4);
  const ahora = new Date();
  const valores = { apiKeyHash: hash(clave), apiKeyUltimos4: ultimos4, apiKeyCreadaAt: ahora, updatedAt: ahora };
  await getDb()
    .insert(schema.cobroAjustes)
    .values({ organizationId, ...valores })
    .onConflictDoUpdate({ target: schema.cobroAjustes.organizationId, set: valores });
  return { clave, ultimos4 };
}

export async function revocarClaveCobros(organizationId: string): Promise<void> {
  await getDb()
    .update(schema.cobroAjustes)
    .set({ apiKeyHash: null, apiKeyUltimos4: null, apiKeyCreadaAt: null, updatedAt: new Date() })
    .where(scoped(schema.cobroAjustes.organizationId, organizationId));
}

export async function estadoClaveCobros(
  organizationId: string
): Promise<{ ultimos4: string; creadaAt: string } | null> {
  const rows = await getDb()
    .select({ ultimos4: schema.cobroAjustes.apiKeyUltimos4, creadaAt: schema.cobroAjustes.apiKeyCreadaAt })
    .from(schema.cobroAjustes)
    .where(scoped(schema.cobroAjustes.organizationId, organizationId))
    .limit(1);
  const r = rows[0];
  return r?.ultimos4 && r.creadaAt ? { ultimos4: r.ultimos4, creadaAt: r.creadaAt.toISOString() } : null;
}

/**
 * Autentica la petición de la otra app: `Authorization: Bearer <clave>` o
 * `X-API-Key`. Devuelve la organización o la respuesta de error lista.
 */
export async function autenticarClaveCobros(
  req: Request
): Promise<{ organizationId: string } | { response: Response }> {
  if (!cobrosEnabled()) return { response: cobrosDisabledResponse() };
  const auth = req.headers.get("authorization") ?? "";
  const clave = (auth.toLowerCase().startsWith("bearer ") ? auth.slice(7) : req.headers.get("x-api-key") ?? "").trim();
  if (!clave.startsWith(PREFIJO) || clave.length < PREFIJO.length + 20) {
    return { response: apiError(401, "unauthorized", "Clave de la API de cobros inválida") };
  }
  const h = hash(clave);
  const rl = checkRateLimit(`cobros-api:${h.slice(0, 16)}`, { windowMs: 60_000, max: 120 });
  if (!rl.allowed) return { response: apiError(429, "rate_limited", "Demasiadas solicitudes") };

  const rows = await getDb()
    .select({ organizationId: schema.cobroAjustes.organizationId, apiKeyHash: schema.cobroAjustes.apiKeyHash })
    .from(schema.cobroAjustes)
    .where(eq(schema.cobroAjustes.apiKeyHash, h))
    .limit(1);
  const r = rows[0];
  if (!r?.apiKeyHash || !timingSafeEqual(Buffer.from(r.apiKeyHash), Buffer.from(h))) {
    return { response: apiError(401, "unauthorized", "Clave de la API de cobros inválida") };
  }
  return { organizationId: r.organizationId };
}

/* ------------------------------------------------------------ sincronizar */

export type CobroExterno = {
  externoId: string;
  nombre: string;
  telefono: string;
  concepto: string;
  montoCents: number;
  venceEl: string;
  estado: EstadoExterno;
};

export type ResultadoExterno =
  | { externoId: string; ok: true; id: string; accion: "creado" | "actualizado" | "sin_cambios"; estado: EstadoCobro }
  | { externoId: string; ok: false; error: string };

/**
 * Crea o actualiza cada cobro por su `externoId`. Idempotente: mandar la
 * misma lista dos veces deja todo igual. Una fila mala no frena a las demás.
 */
export async function sincronizarCobrosExternos(
  organizationId: string,
  items: CobroExterno[],
  opts: { codigoPais?: string } = {}
): Promise<ResultadoExterno[]> {
  const db = getDb();
  const { currency } = await getBranding(organizationId);
  const resultados: ResultadoExterno[] = [];

  for (const item of items) {
    const telefono = normalizarTelefono(item.telefono, opts.codigoPais ?? CODIGO_PAIS_DEFECTO);
    if (!telefono) {
      resultados.push({ externoId: item.externoId, ok: false, error: "Teléfono inválido" });
      continue;
    }
    try {
      const { contact } = await getOrCreateContact(organizationId, telefono, item.nombre);
      if (item.nombre && /^[+\d\s]+$/.test(contact.name)) {
        await db
          .update(schema.contact)
          .set({ name: item.nombre, updatedAt: new Date() })
          .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contact.id)));
      }

      const existentes = await db
        .select()
        .from(schema.cobro)
        .where(scoped(schema.cobro.organizationId, organizationId, eq(schema.cobro.externoId, item.externoId)))
        .limit(1);
      // Si no existe por externoId, puede existir el mismo cobro cargado a mano
      // (mismo pagador y concepto): se adopta en vez de chocar con el índice.
      const actual =
        existentes[0] ??
        (
          await db
            .select()
            .from(schema.cobro)
            .where(
              scoped(
                schema.cobro.organizationId,
                organizationId,
                eq(schema.cobro.contactId, contact.id),
                eq(schema.cobro.concepto, item.concepto)
              )
            )
            .limit(1)
        )[0];

      if (actual?.externoId && actual.externoId !== item.externoId) {
        resultados.push({
          externoId: item.externoId,
          ok: false,
          error: `El pagador ya tiene «${item.concepto}» con otro externoId: el concepto debe ser único por pagador`,
        });
        continue;
      }

      const ahora = new Date();
      if (!actual) {
        const [nuevo] = await db
          .insert(schema.cobro)
          .values({
            id: newId("cobro"),
            organizationId,
            contactId: contact.id,
            externoId: item.externoId,
            concepto: item.concepto,
            montoCents: item.montoCents,
            moneda: currency,
            venceEl: item.venceEl,
            estado: item.estado,
            pagadoAt: item.estado === "pagado" ? ahora : null,
          })
          .returning({ id: schema.cobro.id });
        resultados.push({ externoId: item.externoId, ok: true, id: nuevo!.id, accion: "creado", estado: item.estado });
        continue;
      }

      const estado = fusionarEstadoExterno(actual.estado, item.estado);
      const igual =
        actual.externoId === item.externoId &&
        actual.contactId === contact.id &&
        actual.concepto === item.concepto &&
        actual.montoCents === item.montoCents &&
        actual.venceEl === item.venceEl &&
        actual.estado === estado;
      if (igual) {
        resultados.push({ externoId: item.externoId, ok: true, id: actual.id, accion: "sin_cambios", estado });
        continue;
      }
      await db
        .update(schema.cobro)
        .set({
          externoId: item.externoId,
          contactId: contact.id,
          concepto: item.concepto,
          montoCents: item.montoCents,
          venceEl: item.venceEl,
          estado,
          pagadoAt: estado === "pagado" ? (actual.pagadoAt ?? ahora) : null,
          // Volver a pendiente desde allá descarta un aviso viejo.
          ...(estado === "pendiente" ? { reportadoAt: null, reportadoMessageId: null } : {}),
          updatedAt: ahora,
        })
        .where(scoped(schema.cobro.organizationId, organizationId, eq(schema.cobro.id, actual.id)));
      resultados.push({ externoId: item.externoId, ok: true, id: actual.id, accion: "actualizado", estado });
    } catch (err) {
      console.error(`[cobros-api] ${organizationId} externoId=${item.externoId}:`, err);
      resultados.push({ externoId: item.externoId, ok: false, error: "No se pudo guardar este cobro" });
    }
  }
  return resultados;
}

/* --------------------------------------------------------------- cambios */

export type CambioExterno = {
  externoId: string;
  id: string;
  estado: EstadoCobro;
  recordatorios: number;
  ultimoRecordatorioAt: string | null;
  ultimoError: string | null;
  reportadoAt: string | null;
  /** El aviso del pagador: «ya pagué…», o «[imagen]» si mandó foto. */
  aviso: { tipo: string; texto: string | null } | null;
  contactId: string;
  conversationId: string | null;
  updatedAt: string;
};

/**
 * Lo que cambió aquí en los cobros externos desde `desde` (exclusivo), en
 * orden. `cursor` es el `updatedAt` del último: la app lo guarda y lo
 * manda en la siguiente lectura.
 */
export async function cambiosCobrosExternos(
  organizationId: string,
  desde: Date,
  limite = 500
): Promise<{ cambios: CambioExterno[]; cursor: string; hayMas: boolean }> {
  const rows = await getDb()
    .select({
      cobro: schema.cobro,
      avisoTipo: schema.message.type,
      avisoTexto: schema.message.text,
      conversationId: schema.message.conversationId,
    })
    .from(schema.cobro)
    .leftJoin(
      schema.message,
      and(eq(schema.message.id, schema.cobro.reportadoMessageId), eq(schema.message.organizationId, organizationId))
    )
    .where(
      scoped(
        schema.cobro.organizationId,
        organizationId,
        isNotNull(schema.cobro.externoId),
        gt(schema.cobro.updatedAt, desde)
      )
    )
    .orderBy(asc(schema.cobro.updatedAt), asc(schema.cobro.id))
    .limit(limite + 1);

  const hayMas = rows.length > limite;
  const pagina = rows.slice(0, limite);
  const cambios = pagina.map(({ cobro, avisoTipo, avisoTexto, conversationId }) => ({
    externoId: cobro.externoId!,
    id: cobro.id,
    estado: cobro.estado,
    recordatorios: cobro.recordatorios,
    ultimoRecordatorioAt: cobro.ultimoRecordatorioAt?.toISOString() ?? null,
    ultimoError: cobro.ultimoError,
    reportadoAt: cobro.reportadoAt?.toISOString() ?? null,
    aviso: avisoTipo ? { tipo: avisoTipo, texto: avisoTexto } : null,
    contactId: cobro.contactId,
    conversationId: conversationId ?? null,
    updatedAt: cobro.updatedAt.toISOString(),
  }));
  const cursor = cambios.at(-1)?.updatedAt ?? desde.toISOString();
  return { cambios, cursor, hayMas };
}

/** ¿Este cobro viene de otra app? Entonces su pago se confirma allá. */
export async function esCobroExterno(organizationId: string, cobroId: string): Promise<boolean> {
  const rows = await getDb()
    .select({ externo: sql<boolean>`${schema.cobro.externoId} is not null` })
    .from(schema.cobro)
    .where(scoped(schema.cobro.organizationId, organizationId, eq(schema.cobro.id, cobroId)))
    .limit(1);
  return Boolean(rows[0]?.externo);
}

/**
 * Con `completo`, la app manda TODOS sus cobros abiertos: lo externo que
 * aquí sigue pendiente o avisado y ya no vino (allá lo borraron, p. ej. al dar
 * de baja a un alumno) se anula, para no seguir recordando algo que no existe.
 * Devuelve cuántos anuló.
 */
export async function anularExternosAusentes(organizationId: string, presentes: string[]): Promise<number> {
  if (presentes.length === 0) return 0;
  const ahora = new Date();
  const rows = await getDb()
    .update(schema.cobro)
    .set({ estado: "anulado", updatedAt: ahora })
    .where(
      scoped(
        schema.cobro.organizationId,
        organizationId,
        isNotNull(schema.cobro.externoId),
        inArray(schema.cobro.estado, ["pendiente", "reportado"]),
        notInArray(schema.cobro.externoId, presentes)
      )
    )
    .returning({ id: schema.cobro.id });
  return rows.length;
}
