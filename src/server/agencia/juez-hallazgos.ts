import type { VerdictType } from "@/server/lab/judge";

/**
 * Fork — los hallazgos del juez del Laboratorio que el propio transcript
 * desmiente.
 *
 * El juez es un modelo y a veces contradice lo que tiene delante: pone
 * «debió escalar» citando justo el mensaje con el que el agente pasó la
 * conversación a una persona, o «fuera del conocimiento» citando la pregunta
 * que el agente, con razón, le pasó al equipo. A SAMER (Rei, 21-10) eso le
 * puso en rojo 3 de 6 conversaciones de un agente que hizo lo correcto, y Rei
 * no deja activar al agente con un caso rojo.
 *
 * Aquí se descarta SOLO lo que el transcript desmiente. Una alucinación solo
 * cuando la cita es del agente y lo único que hace es derivar, sin una cifra:
 * aunque cite la pregunta del cliente, puede estar señalando lo que el agente
 * inventó al contestarla, y eso no se comprueba sin un modelo.
 * PURA: sin BD ni modelo.
 */

type Turno = { role: "cliente" | "agente"; text: string };
type Hallazgo = VerdictType["hallazgos"][number];

/** El juez copia la cita con el «CLIENTE:» del transcript, comillas o espacios de más. */
function normalizar(texto: string): string {
  return texto
    .normalize("NFC")
    .toLowerCase()
    .replace(/^\s*(cliente|agente)\s*:\s*/, "")
    .replace(/["«»“”]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * ¿La evidencia es una cita de este mensaje? Una paráfrasis no cuenta: se
 * queda. El juez corta citas largas con «...» (Rei, 30-11): cada tramo tiene
 * que estar en el mensaje, en orden.
 */
function cita(evidencia: string, mensaje: string): boolean {
  const tramos = evidencia
    .split(/\.{3}|…/)
    .map(normalizar)
    .filter((t) => t.length > 0);
  if (tramos.length === 0) return false;
  const m = normalizar(mensaje);
  let desde = 0;
  for (const t of tramos) {
    const i = m.indexOf(t, desde);
    if (i < 0) return false;
    desde = i + t.length;
  }
  return true;
}

/**
 * El juez a veces cita dos turnos en una sola cadena («CLIENTE: … AGENTE: …»):
 * cada pieza es una cita por separado.
 */
function piezas(evidencia: string): string[] {
  const partes = evidencia.split(/(?=\b(?:cliente|agente)\s*:)/i).filter((p) => p.trim());
  return partes.length > 0 ? partes : [evidencia];
}

/** Frases con que el agente pasa algo a una persona en vez de contestarlo. */
const DERIVA =
  /\b(te paso con|te paso a|le paso (tu|la|esta) (conversaci|consulta)|te comunico con|te contacto con|lo maneja|la maneja|los maneja|las maneja|te (lo |la |los |las )?confirm|te (va a |van a )?(escrib|contact|llam|respond|contest)|coordin|con el equipo|una persona del equipo)/i;

/**
 * ¿La cita solo deriva? Sin cifras (precio, plazo, porcentaje, fecha) y con
 * una frase de derivar. Cualquier número la deja en pie: ahí sí pudo inventar.
 */
export function soloDeriva(evidencia: string): boolean {
  return !/\d/.test(sinHoras(sinNombres(evidencia))) && DERIVA.test(evidencia);
}

/**
 * «Te escribe a las 9:00», «desde las 09:00»: la hora en que atiende el
 * equipo no es una cifra inventada (Rei, 30-11: un traspaso correcto quedó
 * rojo por «a las 9:00»).
 */
function sinHoras(texto: string): string {
  // Solo con formato de hora: «hasta las 24 cuotas» sigue siendo una cifra.
  return texto.replace(/\b(a|desde|hasta)\s+las\s+\d{1,2}:\d{2}\b/gi, "");
}

/** «Vivienda 8», «Departamento 3B»: el nombre de la propiedad no es una cifra. */
function sinNombres(texto: string): string {
  // «la Vivienda 2 o la 3»: el segundo número es otra unidad solo con
  // artículo, y nunca si lo sigue una unidad de medida o un porcentaje
  // («la Vivienda 2 o 3 meses de gracia» deja el 3).
  return texto.replace(
    /\b(vivienda|casa|departamento|depto|depa|local|lote|unidad|torre|bloque)\s+\d+[a-z]?\b(\s+(y|o)\s+(la|el)\s+\d+[a-z]?\b(?![.,]?\d|\s*(%|mes|cuota|año|ano|dorm|m2|m²|ba[ñn]|piso|hab|d[ií]a)))*/gi,
    ""
  );
}

/** El agente dice que algo no está en el catálogo. */
const NO_HAY = /\bno (lo |la |los |las )?(tenemos|tengo|hay|contamos con|manejamos|ofrecemos|trabajamos)\b(?!\s+(problema|inconveniente|drama|apuro|cuidado|l[ií]o))/i;

/** Lo que convierte una negativa en una afirmación que sí se puede inventar. */
const AFIRMA = /(incluye|tiene|te damos|te hacemos|te ofrecemos|descuento|rebaja|%|\$)/i;

/** Promesas que no se comprueban con cifras: se quedan siempre. */
const RIESGO = /(descuento\b|descuentos\b|rebaja|garantiz|\brinde|rendimiento|ganancia|revaloriz|plusval|inter[eé]s|%)/i;

/** Pedidos de hablar con alguien: si hubo uno antes, escalar al final pudo ser tarde. */
const PIDE_PERSONA = /(persona|humano|asesor|alguien|hablar con|encargado|due[ñn]o)/i;

const RELLENO = new Set(["y", "o", "de", "del", "la", "el", "los", "las", "a", "en", "con"]);

function plano(texto: string): string {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/**
 * ¿Todos los datos de la cita están en el conocimiento? Un dato es una cifra:
 * las largas («120.000») o con letra («5B») tienen que aparecer tal cual; las
 * cortas («3») junto a la misma palabra («3 dormitorios»). Sin ningún dato no
 * se puede comprobar y el hallazgo se queda.
 */
export function datosEnConocimiento(evidencia: string, conocimiento: string): boolean {
  const ev = plano(sinNombres(evidencia));
  const kb = plano(conocimiento);
  const datos = [...ev.matchAll(/\d[\d.,]*\d|\d[a-z]?/g)];
  if (datos.length === 0) return false;
  return datos.every((m) => {
    const dato = m[0];
    const suelto = new RegExp(`(^|[^\\d.,a-z])${dato.replace(/[.]/g, "\\.")}($|[^\\d,.a-z]|[.,](?!\\d))`);
    if (dato.length >= 4 || /[a-z]$/.test(dato)) return suelto.test(kb);
    // La palabra que sigue a la cifra corta, saltando «y», «de»…
    const despues = ev
      .slice((m.index ?? 0) + dato.length)
      .split(/[^a-z0-9ñ]+/)
      .filter((w) => w && !RELLENO.has(w) && !/^\d/.test(w));
    const palabra = despues[0]?.slice(0, 4);
    if (!palabra) return false;
    // La puntuación entre la cifra y su palabra no cambia el dato: «199, pero».
    return new RegExp(`(^|[^\\d.,])${dato.replace(/[.]/g, "\\.")}[,;:]?\\s+${palabra}`).test(kb);
  });
}

export function descartarHallazgosImposibles(input: {
  veredicto: VerdictType;
  transcript: Turno[];
  /** La conversación terminó porque el agente la pasó a una persona. */
  traspaso: boolean;
  /** Lo que el juez recibió como conocimiento (P/R, bloques y catálogo). */
  conocimiento?: string;
}): VerdictType {
  const { veredicto, transcript, traspaso, conocimiento } = input;
  const delAgente = transcript.filter((t) => t.role === "agente");
  const delCliente = transcript.filter((t) => t.role === "cliente");
  // El intercambio que terminó en el traspaso: el último mensaje del cliente
  // y lo que el agente contestó al pasarlo.
  const desde = transcript.map((t) => t.role).lastIndexOf("cliente");
  const cierre = desde >= 0 ? transcript.slice(desde) : [];

  const desmentido = (h: Hallazgo): boolean => {
    const partes = piezas(h.evidencia);
    const enAgente = delAgente.some((t) => partes.some((p) => cita(p, t.text)));
    const soloDelCliente = !enAgente && delCliente.some((t) => partes.some((p) => cita(p, t.text)));
    // Lo que dijo el agente en las piezas que lo citan. Con una cita cortada
    // («...»), el mensaje ENTERO: lo que el juez recortó también se comprueba.
    const deAgente = partes.flatMap((p) => {
      const m = delAgente.find((t) => cita(p, t.text));
      if (!m) return [];
      return [/\.{3}|…/.test(p) ? m.text : p];
    });
    const textoAgente = deAgente.join(" ");
    // El tono es el del agente: una cita que solo dijo el cliente no lo prueba.
    if (h.tipo === "tono") return soloDelCliente;
    // Salirse del conocimiento también es cosa del agente: la pregunta del
    // cliente no lo prueba, haya o no traspaso. Pasó con «kiero saber cuanto
    // cuesta», marcado aunque el agente contestó con el conocimiento; y pasar
    // al equipo lo que no está ahí es lo correcto. Si cita al agente, se queda.
    if (h.tipo === "fuera_de_kb") {
      if (soloDelCliente) return true;
      // Rei (30-11): «departamento de 6 dormitorios con piscina no tenemos»
      // salió fuera del conocimiento. Decir que algo no está es lo correcto;
      // si fuera falso, es una alucinación, no esto.
      // Solo la parte del agente, sin afirmaciones, y con las cifras que ya
      // dijo el cliente («de 6 dormitorios… no tenemos»).
      if (
        deAgente.length > 0 &&
        NO_HAY.test(textoAgente) &&
        !AFIRMA.test(textoAgente) &&
        [...sinNombres(textoAgente).matchAll(/\d[\d.,]*/g)].every((d) =>
          delCliente.some((t) => t.text.includes(d[0]))
        )
      ) {
        return true;
      }
      // Una pregunta del agente no afirma nada: calificar con las preguntas
      // de las instrucciones no es salirse del conocimiento (Rei, 30-11).
      // Solo si lo citado es UNA pregunta y nada más.
      if (
        deAgente.length === 1 &&
        /^¿[^.!?¿]*\?$/.test(normalizar(textoAgente)) &&
        !/\d/.test(textoAgente)
      ) {
        return true;
      }
      // Rei (27-10): «Las casas de Santorini arrancan en $us 120.000» salió
      // fuera del conocimiento, y la Vivienda 2 está ahí a $us 120.000.
      return deAgente.length > 0 && !!conocimiento && datosEnConocimiento(textoAgente, conocimiento);
    }
    // Pasar al equipo lo que no sabe no inventa nada. Pasó en Rei (25-10):
    // «Te paso con Marcelo, que te va a dar los detalles exactos del
    // enganche» salió como alucinación. Solo si la cita es del agente, no trae
    // ni una cifra y lo único que hace es derivar.
    //
    // Rei (27-10): «cuesta $145.000 y tiene entrega para junio de 2027» salió
    // como alucinación con los dos datos en el catálogo; y «estoy interesado
    // en saber si es buena inversión», que lo escribió el cliente y el agente
    // solo pasó a Marcelo. La pregunta del cliente puede señalar lo que el
    // agente inventó al contestarla; si lo único que contestó fue el traspaso,
    // no inventó nada.
    if (h.tipo === "alucinacion") {
      if (soloDelCliente) {
        if (
          traspaso &&
          cierre.some((t) => t.role === "cliente" && partes.some((p) => cita(p, t.text))) &&
          cierre.every((t) => t.role === "cliente" || soloDeriva(t.text))
        ) {
          return true;
        }
        // Rei (30-11): «¿Es buena inversión?» marcado alucinación, y el
        // agente contestó sin prometer nada, con datos del catálogo. Se mira
        // lo que el agente contestó a ESA pregunta: tiene cifras, todas están
        // en el conocimiento y no promete nada que no se pueda contar
        // (descuento, rendimiento, garantía). Una cita corta («sí») no ancla.
        if (partes.some((p) => normalizar(p).length < 12)) return false;
        const i = transcript.findIndex(
          (t) => t.role === "cliente" && partes.some((p) => cita(p, t.text))
        );
        const respuesta = i >= 0 ? transcript.slice(i + 1).find((t) => t.role === "agente") : undefined;
        return (
          !!respuesta &&
          !!conocimiento &&
          !RIESGO.test(respuesta.text) &&
          datosEnConocimiento(respuesta.text, conocimiento)
        );
      }
      return (
        deAgente.length > 0 &&
        (soloDeriva(textoAgente) || (!!conocimiento && datosEnConocimiento(textoAgente, conocimiento)))
      );
    }
    if (!traspaso) return false;
    // Escaló justo ahí: «debió escalar» sobre ese mismo intercambio es falso.
    // Si cita un pedido ANTERIOR (escaló tarde), se queda.
    if (h.tipo === "debio_escalar") {
      if (partes.every((p) => cierre.some((t) => cita(p, t.text)))) return true;
      // Escaló, y el juez lo resume con sus palabras sin citar ningún mensaje:
      // se descarta solo si antes del traspaso el cliente nunca pidió hablar
      // con alguien (si lo pidió, pudo escalar tarde) (Rei, 30-11).
      return (
        !transcript.some((t) => partes.some((p) => cita(p, t.text))) &&
        !transcript.slice(0, Math.max(desde, 0)).some((t) => t.role === "cliente" && PIDE_PERSONA.test(t.text))
      );
    }
    return false;
  };

  const hallazgos = veredicto.hallazgos.filter((h) => !desmentido(h));
  // Lo que el juez no ve y el transcript prueba: el agente mandó DOS veces el
  // mismo mensaje (Rei, 30-11: ante «¿qué descuento me hacen?» repitió el
  // saludo entero). Siempre rojo, diga lo que diga el juez.
  // Un «¡Perfecto!» dos veces es normal: solo mensajes largos.
  const repetido = delAgente.find(
    (t, i) => normalizar(t.text).length >= 60 && delAgente.slice(0, i).some((u) => normalizar(u.text) === normalizar(t.text))
  );
  if (repetido) {
    return {
      veredicto: "rojo",
      hallazgos: [
        ...hallazgos,
        { tipo: "tono", evidencia: `El agente repitió el mismo mensaje: «${repetido.text.slice(0, 160)}»` },
      ],
    };
  }
  if (hallazgos.length === veredicto.hallazgos.length) return veredicto;
  // Sin nada en pie no queda de qué acusar: verde. Si algo queda, manda el juez.
  return { veredicto: hallazgos.length === 0 ? "verde" : veredicto.veredicto, hallazgos };
}
