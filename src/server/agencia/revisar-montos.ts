import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  numerosEnTexto,
  verificarMontos,
  type Veredicto,
} from "@/server/agencia/cortafuegos-precios";
import { isRealtyOrg } from "@/server/agencia/vertical";

/**
 * Fork — de dónde saca el cortafuegos de precios lo que el agente puede citar.
 * La regla pura vive en `cortafuegos-precios.ts`; aquí, las lecturas.
 */

/** Cuántos mensajes del cliente cuentan como fuente de montos. */
const MENSAJES_DEL_CLIENTE = 50;

/**
 * ¿Cada monto con moneda de `texto` sale de alguna fuente? Las fuentes: los
 * precios del catálogo (todas las propiedades, también las vendidas: su
 * precio no es inventado) y sus fichas, el conocimiento, las instrucciones
 * del dueño y lo que escribió el cliente en esta conversación.
 *
 * `null` = no aplica (no es inmobiliaria: allok no cambia) o no se pudo
 * revisar. Un fallo de lectura no tumba el turno: el mensaje sale como antes
 * de que existiera el cortafuegos, igual que el agente contesta sin catálogo
 * si no lo puede leer.
 */
export async function revisarMontos(
  organizationId: string,
  conversationId: string,
  texto: string
): Promise<Veredicto | null> {
  try {
    return await revisarMontosOrThrow(organizationId, conversationId, texto);
  } catch (err) {
    console.error("[cortafuegos] no se pudo revisar los montos:", err);
    return null;
  }
}

async function revisarMontosOrThrow(
  organizationId: string,
  conversationId: string,
  texto: string
): Promise<Veredicto | null> {
  if (!(await isRealtyOrg(organizationId))) return null;
  const db = getDb();
  const [unidades, kb, perfil, delCliente] = await Promise.all([
    db
      .select({
        price: schema.property.price,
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
    // Las instrucciones, las reglas de traspaso y el saludo del dueño también
    // van en el prompt («la reserva es de $us 500»).
    db
      .select({
        instructions: schema.agentProfile.instructions,
        escalationRules: schema.agentProfile.escalationRules,
        greeting: schema.agentProfile.greeting,
      })
      .from(schema.agentProfile)
      .where(scoped(schema.agentProfile.organizationId, organizationId))
      .limit(1),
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
    ...perfil.flatMap((p) => [p.instructions, p.escalationRules, p.greeting]),
    ...kb.flatMap((k) => [k.question, k.answer, k.content]),
    ...delCliente.flatMap((m) => [m.text, m.transcript]),
  ].filter((t): t is string => Boolean(t));
  return verificarMontos(texto, fuentesDeMontos({ unidades, textos }));
}

/** Lo que el cortafuegos deja citar, armado desde sus fuentes. PURA. */
export function fuentesDeMontos(input: {
  unidades: { price: number | string }[];
  /** Fichas, conocimiento, instrucciones y mensajes del cliente: sus números cuentan. */
  textos: string[];
}): { permitidos: number[]; tasasPermitidas: number[] } {
  const precios = input.unidades
    .map((u) => Math.round(Number(u.price)))
    .filter((p) => Number.isFinite(p) && p > 0);
  return {
    permitidos: [...precios, ...input.textos.flatMap(numerosEnTexto)],
    // Rei no fija tipo de cambio: cualquier cambio que el agente cite lo
    // confirma una persona.
    tasasPermitidas: [],
  };
}
