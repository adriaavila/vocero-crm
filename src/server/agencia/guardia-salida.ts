import { and, desc, eq, gt, ne } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  limpiarTexto,
  mensajeAlPasar,
  pideVisita,
  prometeTraspaso,
  reglasPasanVisitas,
} from "@/server/agencia/accion-del-agente";
import { resumenMontos, SALIDA_SEGURA } from "@/server/agencia/cortafuegos-precios";
import { revisarMontos } from "@/server/agencia/revisar-montos";
import {
  DESPEDIDA_SIN_PROHIBIDAS,
  palabrasProhibidas,
  usaProhibida,
} from "@/server/agencia/palabras-prohibidas";

/**
 * Fork — lo que un cerebro EXTERNO (Nea) manda por `/api/bot/messages`,
 * revisado con las mismas reglas que `corregirAccion` aplica al agente
 * interno.
 *
 * En Rei contesta Nea, no el pipeline del CRM: los arreglos de #82 y #84 no le
 * llegaban. En el Laboratorio de SAMER (27-10, nota 64) Nea escribió
 * «inversión y rendimiento», que el dueño prohibió, y «te paso con Marcelo»
 * sin pasarlo. El CRM es el único que ve cada mensaje antes de que salga, así
 * que aquí se cumple lo que el dueño escribió, conteste quien conteste.
 */

export type Revision = {
  /** Lo que sí sale; null si no queda nada que mandar. */
  text: string | null;
  /** Si después de mandarlo la conversación pasa a una persona, y por qué. */
  traspaso: "cliente" | "modelo" | null;
  motivo?:
    | "palabra_prohibida"
    | "visita_a_persona"
    | "traspaso_prometido"
    | "herramienta_en_texto"
    | "monto_no_verificado"
    | "mensaje_repetido";
};

const DESPEDIDA_REPETIDO =
  "Te paso con una persona del equipo para que te responda bien. Te escribe por aquí apenas pueda 🙂";

/** Mismo texto salvo mayúsculas y espacios. */
const normalizar = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * El texto ya salió antes en esta conversación, palabra por palabra. Lab de
 * SAMER (30-11): Nea contestó «¿descuento por contado?» reenviando su primer
 * saludo. Repetirle a un cliente lo mismo nunca contesta lo que preguntó.
 * ponytail: solo copia exacta (mayúsculas y espacios aparte); una paráfrasis pasa.
 */
export function repiteSaliente(text: string, previos: string[]): boolean {
  const t = normalizar(text);
  // Los cortos («¡Perfecto!», «Gracias 🙂») se repiten sin problema.
  return t.length >= 40 && previos.some((p) => normalizar(p) === t);
}

/** PURA: sin BD. */
export function revisarSalida(input: {
  text: string;
  ultimaDelCliente: string;
  instructions: string | null | undefined;
  escalationRules: string | null | undefined;
  /** Lo que ya salió en esta conversación (más reciente primero). */
  salientesPrevios?: string[];
}): Revision {
  const alPasar = mensajeAlPasar(input.escalationRules);
  const limpio = limpiarTexto(input.text);

  // Una frase prohibida no sale, aunque el resto esté bien: no hay modelo a
  // quien pedirle que la reescriba, así que la responde una persona.
  if (usaProhibida(limpio.text, palabrasProhibidas(input.instructions))) {
    return { text: alPasar ?? DESPEDIDA_SIN_PROHIBIDAS, traspaso: "modelo", motivo: "palabra_prohibida" };
  }
  if (reglasPasanVisitas(input.escalationRules) && pideVisita(input.ultimaDelCliente)) {
    return {
      text: alPasar ?? "Te paso con una persona del equipo que te va a coordinar la visita. Te escribe por aquí 🙂",
      traspaso: "cliente",
      motivo: "visita_a_persona",
    };
  }
  if (limpio.text && repiteSaliente(limpio.text, input.salientesPrevios ?? [])) {
    return { text: alPasar ?? DESPEDIDA_REPETIDO, traspaso: "modelo", motivo: "mensaje_repetido" };
  }
  if (limpio.text && prometeTraspaso(limpio.text)) {
    return { text: limpio.text, traspaso: "modelo", motivo: "traspaso_prometido" };
  }
  if (limpio.traspaso) {
    return { text: limpio.text || alPasar, traspaso: "modelo", motivo: "herramienta_en_texto" };
  }
  if (limpio.text !== input.text.trim()) {
    return { text: limpio.text || null, traspaso: null, motivo: "herramienta_en_texto" };
  }
  return { text: input.text, traspaso: null };
}

/**
 * Lee las reglas del dueño, el último mensaje del cliente y lo que el agente
 * ya mandó, y revisa.
 *  - `mismoEnvioId`: el id determinista de este envío (dispatch v2); un
 *    reintento del mismo turno no es repetirse.
 *  - `memoryResetAt`: tras un /reset el agente saluda de nuevo a propósito;
 *    solo cuenta lo enviado después.
 */
export async function revisarSalidaDe(
  organizationId: string,
  conversationId: string,
  text: string,
  opts: { mismoEnvioId?: string; memoryResetAt?: Date | null } = {}
): Promise<Revision> {
  const db = getDb();
  // ponytail: misma ventana de 24 h que Nea ve del historial; una ficha o
  // pregunta fija repetida días después no es «repetirse».
  const hace24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const desde =
    opts.memoryResetAt && opts.memoryResetAt > hace24h ? opts.memoryResetAt : hace24h;
  const [perfiles, entrantes, salientes] = await Promise.all([
    db
      .select({
        instructions: schema.agentProfile.instructions,
        escalationRules: schema.agentProfile.escalationRules,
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
      .limit(1),
    db
      .select({ id: schema.message.id, text: schema.message.text })
      .from(schema.message)
      .where(
        and(
          scoped(schema.message.organizationId, organizationId),
          eq(schema.message.conversationId, conversationId),
          eq(schema.message.direction, "out"),
          // Solo lo que el agente dijo y llegó: lo que falló el cliente no lo vio.
          eq(schema.message.origin, "ai"),
          ne(schema.message.status, "failed"),
          gt(schema.message.createdAt, desde)
        )
      )
      .orderBy(desc(schema.message.createdAt))
      .limit(20),
  ]);
  const perfil = perfiles[0];
  const ultima = entrantes[0];
  const revision = revisarSalida({
    text,
    ultimaDelCliente: ultima?.text ?? ultima?.transcript ?? "",
    instructions: perfil?.instructions,
    escalationRules: perfil?.escalationRules,
    salientesPrevios: salientes.flatMap((m) => (m.text && m.id !== opts.mismoEnvioId ? [m.text] : [])),
  });
  if (revision.motivo === "mensaje_repetido") {
    console.warn(`[guardia] mensaje repetido (${conversationId}), pasa a una persona`);
  }
  if (revision.text === null) return revision;

  // Cortafuegos de precios (`cortafuegos-precios`): un monto con moneda que no
  // sale del catálogo, el conocimiento o el propio cliente no sale; lo
  // confirma una persona.
  const montos = await revisarMontos(organizationId, conversationId, revision.text);
  if (montos && !montos.ok) {
    console.warn(`[guardia] monto no verificado (${conversationId}): ${resumenMontos(montos.noVerificados)}`);
    return { text: SALIDA_SEGURA, traspaso: "modelo", motivo: "monto_no_verificado" };
  }
  return revision;
}
