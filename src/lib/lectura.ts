import { z } from "zod";

/**
 * Fork — «leyó tu chat»: lo que se le pide al modelo al leer una conversación
 * que ya se aquietó, y cómo se convierte su respuesta en ficha y etapa.
 *
 * Existe porque la ficha y el embudo solo se movían cuando HABLABA el agente.
 * Un negocio que contesta a mano (agente apagado, o el dueño desde la app del
 * teléfono) veía su CRM vacío: todos los leads en la primera etapa y ninguna
 * ficha. En SAMER, 57 interesados en tres semanas y ninguno salió de «Nuevo».
 *
 * Puro (sin red ni base) para probarlo solo y para que el ai-mock lo reconozca
 * por el marcador. El servidor vive en `server/agencia/lectura.ts`.
 */

export const LECTURA_MARKER = "[[LECTURA]]";

/** Qué tan cerca está de comprar, en una palabra que el equipo entiende. */
export const INTENCIONES = [
  "quiere_visitar",
  "pide_plan_pago",
  "pide_precio",
  "explorando",
  "no_interesado",
  "sin_datos",
] as const;
export type Intencion = (typeof INTENCIONES)[number];

export const INTENCION_LABELS: Record<Intencion, string> = {
  quiere_visitar: "Quiere visitar",
  pide_plan_pago: "Pregunta cómo pagar",
  pide_precio: "Preguntó el precio",
  explorando: "Está mirando",
  no_interesado: "No le interesa",
  sin_datos: "Todavía no dijo qué busca",
};

const texto = (max: number) =>
  z
    .string()
    .transform((v) => v.replace(/\s+/g, " ").trim().slice(0, max))
    .catch("");

/**
 * Tolerante a propósito: del otro lado hay un modelo. Lo inválido se vacía en
 * vez de tirar la lectura entera (una intención desconocida es `sin_datos`).
 */
export const lecturaSchema = z.object({
  resumen: texto(240),
  intencion: z.enum(INTENCIONES).catch("sin_datos"),
  casa: texto(120),
  siguiente_paso: texto(200),
  dijo: texto(200),
});
export type Lectura = z.infer<typeof lecturaSchema>;

export function lecturaInstruccion(): string {
  return `${LECTURA_MARKER}
Eres el asistente interno de un equipo de ventas inmobiliario. Lees una conversación de WhatsApp entre el negocio y un cliente y dejas una nota corta para el vendedor. NO le escribes al cliente: nada de lo que respondas se envía.

Reglas:
- Usa solo lo que está en la conversación. No inventes nombres, montos, fechas ni intenciones. Si algo no se dijo, deja el campo vacío.
- "resumen": una frase (máximo 30 palabras) con lo que el cliente busca y en qué quedó la conversación.
- "intencion": la más avanzada que el cliente expresó, una de:
  "quiere_visitar" (pidió ver, visitar, conocer o agendar),
  "pide_plan_pago" (preguntó cuotas, financiamiento, anticipo, crédito o cómo pagar),
  "pide_precio" (preguntó el precio o cuánto cuesta),
  "explorando" (preguntó ubicación, fotos, tamaño u otra información),
  "no_interesado" (dijo que no le interesa, que ya compró o pidió que no le escriban),
  "sin_datos" (solo saludó o no se entiende qué busca).
- "casa": la propiedad que le interesa, con el nombre EXACTO del catálogo si aparece ahí; si no nombró ninguna, vacío.
- "siguiente_paso": lo que el vendedor debería hacer ahora, en una frase que empiece con un verbo (por ejemplo «Llamarlo para coordinar la visita del sábado»). Si la conversación ya está atendida y no falta nada, vacío.
- "dijo": la frase textual del cliente (copiada tal cual, máximo 25 palabras) que mejor justifica la intención. Si no hay ninguna, vacío.

Responde SOLO un JSON: {"resumen": "", "intencion": "", "casa": "", "siguiente_paso": "", "dijo": ""}`;
}

export type MensajeLectura = {
  direction: "in" | "out";
  text: string | null;
  transcript?: string | null;
  type?: string | null;
};

const TRANSCRIPTO_MAX = 6_000;

/**
 * «Cliente:» / «Negocio:» línea por línea, o `null` si el cliente no dijo nada
 * legible (solo stickers, o nada): ahí no se gasta ni un token.
 */
export function transcriptoLectura(messages: MensajeLectura[]): string | null {
  const lineas: string[] = [];
  let cliente = 0;
  for (const m of messages) {
    const cuerpo = (m.text?.trim() || m.transcript?.trim() || "").replace(/\s+/g, " ");
    if (!cuerpo) {
      if (m.type && m.type !== "text") lineas.push(`${m.direction === "in" ? "Cliente" : "Negocio"}: [${m.type}]`);
      continue;
    }
    if (m.direction === "in") cliente++;
    lineas.push(`${m.direction === "in" ? "Cliente" : "Negocio"}: ${cuerpo.slice(0, 600)}`);
  }
  if (cliente === 0) return null;
  const entero = lineas.join("\n");
  // Lo último pesa más que lo primero: si no cabe, se recorta por arriba.
  return entero.length > TRANSCRIPTO_MAX ? entero.slice(-TRANSCRIPTO_MAX) : entero;
}

/* ------------------------------------------------------------------ */
/* La lectura vive en la ficha del contacto                           */
/* ------------------------------------------------------------------ */

/**
 * Las claves de la lectura en `contact.ficha`. Van en la ficha —y no en una
 * tabla nueva— para que este cambio no traiga migración (hay otras ramas
 * abiertas con la suya), y porque así el agente las hereda como memoria del
 * cliente sin tocar nada más.
 */
export const LECTURA_PREFIJO = "lectura_";
export const CLAVE_RESUMEN = "lectura_resumen";
export const CLAVE_INTENCION = "lectura_intencion";
export const CLAVE_CASA = "lectura_casa";
export const CLAVE_PASO = "lectura_paso";
export const CLAVE_DIJO = "lectura_dijo";
/** Hasta qué mensaje se leyó, en milisegundos: la marca que evita releer. */
export const CLAVE_AL = "lectura_al";

export function esClaveDeLectura(key: string): boolean {
  return key.startsWith(LECTURA_PREFIJO);
}

/** La ficha sin las claves de la lectura: lo que se enseña como «ficha». */
export function fichaSinLectura<T>(ficha: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(ficha).filter(([k]) => !esClaveDeLectura(k)));
}

type ParcheFicha = Record<string, string | number | null>;

/**
 * El parche de ficha de una lectura. Un campo que esta vez vino vacío BORRA el
 * anterior (`null`): un «siguiente paso» de ayer no puede quedarse pegado
 * cuando la conversación ya se resolvió.
 */
export function fichaDeLectura(lectura: Lectura, leidoHastaMs: number): ParcheFicha {
  return {
    [CLAVE_RESUMEN]: lectura.resumen || null,
    [CLAVE_INTENCION]: lectura.intencion,
    [CLAVE_CASA]: lectura.casa || null,
    [CLAVE_PASO]: lectura.siguiente_paso || null,
    [CLAVE_DIJO]: lectura.dijo || null,
    [CLAVE_AL]: leidoHastaMs,
  };
}

export type LecturaVista = {
  resumen: string | null;
  intencion: Intencion;
  intencionLabel: string;
  /** Pidió visitar o preguntó cómo pagar: a este se le llama hoy. */
  caliente: boolean;
  casa: string | null;
  paso: string | null;
  dijo: string | null;
  leidoAl: number | null;
};

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Lo que la pantalla enseña, o `null` si esta ficha nunca se leyó con contenido. */
export function lecturaDeFicha(ficha: Record<string, unknown> | null | undefined): LecturaVista | null {
  if (!ficha) return null;
  const cruda = ficha[CLAVE_INTENCION];
  const intencion = (INTENCIONES as readonly string[]).includes(cruda as string)
    ? (cruda as Intencion)
    : null;
  if (!intencion) return null;
  const resumen = str(ficha[CLAVE_RESUMEN]);
  const paso = str(ficha[CLAVE_PASO]);
  if (intencion === "sin_datos" && !resumen && !paso) return null;
  const al = ficha[CLAVE_AL];
  return {
    resumen,
    intencion,
    intencionLabel: INTENCION_LABELS[intencion],
    caliente: intencion === "quiere_visitar" || intencion === "pide_plan_pago",
    casa: str(ficha[CLAVE_CASA]),
    paso,
    dijo: str(ficha[CLAVE_DIJO]),
    leidoAl: typeof al === "number" && Number.isFinite(al) ? al : null,
  };
}

/* ------------------------------------------------------------------ */
/* La lectura mueve el embudo                                         */
/* ------------------------------------------------------------------ */

export type EtapaLectura = { id: string; name: string; kind: string };

const ES_VISITA = /visita|cita|recorrido/i;

/**
 * PURA: a qué etapa toca ir, o `null` si no toca moverse.
 *
 * - Solo hacia ADELANTE, y solo entre etapas abiertas: nunca gana ni pierde un
 *   trato (eso lo decide una persona), y un lead ya ganado o perdido no se toca.
 * - Pidió visitar → la etapa abierta que se llame como una visita; sin una,
 *   la última abierta.
 * - Dijo qué busca (precio, pago, información) y sigue en la primera → la
 *   segunda. Después no se adelanta solo por cada dato suelto.
 * - `no_interesado` y `sin_datos` no mueven nada.
 */
export function etapaPorLectura(
  intencion: Intencion,
  stages: EtapaLectura[],
  etapaActual: string | null
): string | null {
  const abiertas = stages.filter((s) => s.kind === "open");
  const actual = abiertas.findIndex((s) => s.id === etapaActual);
  // No está en una etapa abierta (ganado, perdido o desconocida): se respeta.
  if (actual === -1) return null;

  let destino = -1;
  if (intencion === "quiere_visitar") {
    const visita = abiertas.findIndex((s) => ES_VISITA.test(s.name));
    destino = visita !== -1 ? visita : abiertas.length - 1;
  } else if (intencion === "pide_plan_pago" || intencion === "pide_precio" || intencion === "explorando") {
    destino = actual === 0 && abiertas.length > 1 ? 1 : -1;
  }
  if (destino <= actual) return null;
  return abiertas[destino]?.id ?? null;
}

/** Cuánto debe llevar callada una conversación antes de leerla. */
export const LECTURA_QUIETA_MS = 10 * 60_000;
/** Más vieja que esto no se lee: el CRM no reescribe la prehistoria. */
export const LECTURA_VENTANA_MS = 30 * 24 * 60 * 60_000;
