import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  montosCitables,
  PreciosSchema,
  SIN_PRECIOS,
  tcVigente,
  type Precios,
  type UnidadCotizable,
} from "@/lib/realty/cotizador";
import {
  numerosEnTexto,
  verificarMontos,
  type Veredicto,
} from "@/server/agencia/cortafuegos-precios";
import { isRealtyOrg } from "@/server/agencia/vertical";

/**
 * Fork — dónde viven el cambio y el plan de preventa de una desarrolladora, y
 * de dónde saca el cortafuegos lo que el agente puede citar.
 *
 * Van en `organization.metadata` (el mismo JSON donde vive la marca,
 * `server/branding.ts`): son dos valores por organización y no piden
 * migración.
 */

function parseMetadata(metadata: string | null | undefined): Record<string, unknown> {
  if (!metadata) return {};
  try {
    const parsed = JSON.parse(metadata) as unknown;
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** El cambio y el plan guardados; sin nada (o mal formado), `SIN_PRECIOS`. */
export async function leerPrecios(organizationId: string): Promise<Precios> {
  const rows = await getDb()
    .select({ metadata: schema.organization.metadata })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  const parsed = PreciosSchema.safeParse(parseMetadata(rows[0]?.metadata).precios);
  return parsed.success ? parsed.data : SIN_PRECIOS;
}

export async function guardarPrecios(organizationId: string, precios: Precios): Promise<void> {
  const db = getDb();
  const rows = await db
    .select({ metadata: schema.organization.metadata })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  const meta = parseMetadata(rows[0]?.metadata);
  meta.precios = PreciosSchema.parse(precios);
  await db
    .update(schema.organization)
    .set({ metadata: JSON.stringify(meta) })
    .where(eq(schema.organization.id, organizationId));
}

/** Cuántos mensajes del cliente cuentan como fuente de montos. */
const MENSAJES_DEL_CLIENTE = 50;

/**
 * ¿Cada monto con moneda de `texto` sale de alguna fuente? Las fuentes:
 * el catálogo (todas las propiedades y sus fichas, también las vendidas: su precio no es
 * inventado, con su equivalente en Bs y su plan), el conocimiento, y lo que escribió el cliente en esta conversación.
 *
 * `null` = no aplica (no es inmobiliaria: allok no cambia) o no se pudo
 * revisar. Un fallo de lectura no tumba el turno: el mensaje sale como antes
 * de que existiera el cortafuegos, igual que el agente contesta sin catálogo
 * si no lo puede leer.
 */
export async function revisarMontos(
  organizationId: string,
  conversationId: string,
  texto: string,
  ahora: Date = new Date()
): Promise<Veredicto | null> {
  try {
    return await revisarMontosOrThrow(organizationId, conversationId, texto, ahora);
  } catch (err) {
    console.error("[cortafuegos] no se pudo revisar los montos:", err);
    return null;
  }
}

async function revisarMontosOrThrow(
  organizationId: string,
  conversationId: string,
  texto: string,
  ahora: Date
): Promise<Veredicto | null> {
  if (!(await isRealtyOrg(organizationId))) return null;
  const db = getDb();
  const [precios, unidades, kb, delCliente] = await Promise.all([
    leerPrecios(organizationId),
    db
      .select({
        price: schema.property.price,
        currency: schema.property.currency,
        description: schema.property.description,
      })
      .from(schema.property)
      .where(scoped(schema.property.organizationId, organizationId)),
    db
      .select({
        question: schema.kbEntry.question,
        answer: schema.kbEntry.answer,
        content: schema.kbEntry.content,
      })
      .from(schema.kbEntry)
      .where(scoped(schema.kbEntry.organizationId, organizationId)),
    db
      .select({ text: schema.message.text, transcript: schema.message.transcript })
      .from(schema.message)
      .where(
        and(
          scoped(schema.message.organizationId, organizationId),
          eq(schema.message.conversationId, conversationId),
          eq(schema.message.direction, "in")
        )
      )
      .orderBy(desc(schema.message.createdAt))
      .limit(MENSAJES_DEL_CLIENTE),
  ]);
  // La ficha de cada propiedad también entra al prompt (reserva, entrega, oferta).
  const textos = [
    ...unidades.map((u) => u.description),
    ...kb.flatMap((k) => [k.question, k.answer, k.content]),
    ...delCliente.flatMap((m) => [m.text, m.transcript]),
  ].filter((t): t is string => Boolean(t));
  return verificarMontos(texto, fuentesDeMontos({ unidades, precios, textos, ahora }));
}

/** Lo que el cortafuegos deja citar, armado desde sus fuentes. PURA. */
export function fuentesDeMontos(input: {
  unidades: UnidadCotizable[];
  precios: Precios;
  /** Conocimiento y mensajes del cliente: sus números cuentan como citables. */
  textos: string[];
  ahora: Date;
}): { permitidos: number[]; tasasPermitidas: number[] } {
  const { unidades, precios, textos, ahora } = input;
  return {
    permitidos: [...montosCitables(unidades, precios, ahora), ...textos.flatMap(numerosEnTexto)],
    tasasPermitidas: tcVigente(precios.tc, ahora) ? [precios.tc.bobPorUsd] : [],
  };
}
