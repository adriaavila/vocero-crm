/**
 * Fork — Cobros de mensualidades: las reglas que no tocan la base.
 *
 * Viven en `lib/` (puras, sin BD) porque las usan el servidor, la pantalla
 * (vista previa de la lista antes de guardarla) y las pruebas.
 *
 * Lo que se le manda al pagador es un RECORDATORIO DE PAGO en nombre del
 * negocio, con plantilla de utilidad. Nunca «cobranza» ni «mora»: WhatsApp
 * prohíbe los negocios de cobro de deudas y clasifica la plantilla por su
 * contenido.
 */

import { formatMoneyCents, parseMoneyToCents } from "@/lib/money";
import { addDaysISO } from "@/lib/time/slots";

export const ESTADOS_COBRO = ["pendiente", "reportado", "pagado", "anulado"] as const;
export type EstadoCobro = (typeof ESTADOS_COBRO)[number];

/** Código de país que se antepone a un número local (8 dígitos en Bolivia). */
export const CODIGO_PAIS_DEFECTO = "591";

/** Tope de filas por carga: una lista más grande se parte en dos. */
export const MAX_FILAS_LISTA = 2000;

export type FilaCobro = {
  nombre: string;
  /** Solo dígitos, con código de país: «59170012345». */
  telefono: string;
  concepto: string;
  montoCents: number;
  /** YYYY-MM-DD. */
  venceEl: string;
};

export type ErrorFila = { linea: number; motivo: string; texto: string };

/**
 * Teléfono escrito por el negocio → dígitos con código de país, o null.
 *
 * «70012345» (local) → «59170012345»; «0414 123 4567» con código 58 →
 * «584141234567»; «+591 700 12345» se respeta. Un número corto o largo de
 * más es error: mandar a un número inventado es peor que no mandar.
 */
export function normalizarTelefono(
  raw: string,
  codigoPais: string = CODIGO_PAIS_DEFECTO
): string | null {
  let digitos = raw.replace(/\D/g, "");
  if (!digitos) return null;
  const internacional = /^\s*(\+|00)/.test(raw);
  if (digitos.startsWith("00")) digitos = digitos.slice(2);
  if (!internacional) {
    if (digitos.length <= 9) {
      // Número local: sin código de país (y sin el 0 de larga distancia).
      digitos = codigoPais + digitos.replace(/^0+/, "");
    } else if (digitos.startsWith("0")) {
      digitos = codigoPais + digitos.slice(1);
    }
  }
  return digitos.length >= 10 && digitos.length <= 15 ? digitos : null;
}

/**
 * Fecha escrita por el negocio → YYYY-MM-DD, o null si no es una fecha real.
 * Acepta 2026-12-10, 10/12/2026, 10-12-2026, 10/12/26 y 10/12 (año de `hoy`).
 * Siempre día antes que mes, como se escribe en Bolivia.
 */
export function parseFecha(raw: string, hoy: string): string | null {
  const s = raw.trim();
  let y: number;
  let m: number;
  let d: number;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (match) {
    y = Number(match[1]);
    m = Number(match[2]);
    d = Number(match[3]);
  } else {
    match = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/.exec(s);
    if (!match) return null;
    d = Number(match[1]);
    m = Number(match[2]);
    const anio = match[3];
    y = anio === undefined ? Number(hoy.slice(0, 4)) : anio.length === 2 ? 2000 + Number(anio) : Number(anio);
  }
  const fecha = new Date(Date.UTC(y, m - 1, d));
  if (
    fecha.getUTCFullYear() !== y ||
    fecha.getUTCMonth() !== m - 1 ||
    fecha.getUTCDate() !== d
  ) {
    return null;
  }
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Separa una línea en columnas: tabulador (pegado de Excel), «;» o «,». */
function columnas(linea: string): string[] {
  if (linea.includes("\t")) return linea.split("\t").map((c) => c.trim());
  if (linea.includes(";")) return linea.split(";").map((c) => c.trim());
  const partes = linea.split(",").map((c) => c.trim());
  // «Ana, 70012345, Mensualidad, 350,50, 10/12/2026»: la coma decimal del
  // monto parte la columna en dos. Si sobra exactamente una y son dígitos, se unen.
  if (partes.length === 6 && /^\d+$/.test(partes[3]!) && /^\d{1,2}$/.test(partes[4]!)) {
    return [partes[0]!, partes[1]!, partes[2]!, `${partes[3]},${partes[4]}`, partes[5]!];
  }
  return partes;
}

function esEncabezado(cols: string[]): boolean {
  const unido = cols.join(" ").toLowerCase();
  return /nombre|tel[eé]fono|celular|concepto|monto/.test(unido);
}

/**
 * La lista que pega el negocio → filas válidas + errores por línea.
 *
 * Columnas, en este orden: nombre, teléfono, concepto, monto, vencimiento.
 * Una línea con error no frena a las demás: se informa y se sigue.
 */
export function parseListaCobros(
  texto: string,
  opts: { hoy: string; codigoPais?: string }
): { filas: FilaCobro[]; errores: ErrorFila[] } {
  const filas: FilaCobro[] = [];
  const errores: ErrorFila[] = [];
  const lineas = texto.split(/\r?\n/);
  lineas.forEach((original, i) => {
    const linea = original.trim();
    if (!linea) return;
    const cols = columnas(linea);
    if (i === 0 && esEncabezado(cols)) return;
    const n = i + 1;
    if (cols.length < 5) {
      errores.push({ linea: n, motivo: "Faltan columnas: nombre, teléfono, concepto, monto, vencimiento", texto: linea });
      return;
    }
    const [nombre, tel, concepto, monto, vence] = cols as [string, string, string, string, string];
    if (!nombre) {
      errores.push({ linea: n, motivo: "Falta el nombre", texto: linea });
      return;
    }
    const telefono = normalizarTelefono(tel, opts.codigoPais);
    if (!telefono) {
      errores.push({ linea: n, motivo: "Teléfono inválido", texto: linea });
      return;
    }
    if (!concepto) {
      errores.push({ linea: n, motivo: "Falta el concepto", texto: linea });
      return;
    }
    const montoCents = parseMoneyToCents(monto);
    if (montoCents === null || montoCents <= 0) {
      errores.push({ linea: n, motivo: "Monto inválido", texto: linea });
      return;
    }
    const venceEl = parseFecha(vence, opts.hoy);
    if (!venceEl) {
      errores.push({ linea: n, motivo: "Fecha de vencimiento inválida (usa 10/12/2026)", texto: linea });
      return;
    }
    filas.push({
      nombre: nombre.slice(0, 120),
      telefono,
      concepto: concepto.slice(0, 120),
      montoCents,
      venceEl,
    });
  });
  return { filas: filas.slice(0, MAX_FILAS_LISTA), errores };
}

// «\b» de JavaScript no entiende de acentos (la í de «transferí» no es letra
// para él), así que los bordes de palabra se arman a mano.
const L = "a-zà-ÿñ";
const NEGACION = new RegExp(
  `(?<![${L}])(no|todav[ií]a\\s+no|a[uú]n\\s+no|reci[eé]n\\s+voy\\s+a)(?![${L}])[^.!?\\n]{0,20}(?<![${L}])(pagu|pag[oó]|deposit|transfer)`,
  "i",
);
const AVISO_PAGO = new RegExp(
  `(?<![${L}])(ya\\s+pagu[eé]|ya\\s+pag[oó]|ya\\s+est[aá]\\s+pagad[oa]|pagad[oa]|pagu[eé]|deposit[eé]|transfer[ií]|transferido|depositado|comprobante|abon[eé])(?![${L}])`,
  "i",
);

/**
 * ¿Este mensaje del pagador avisa que pagó?
 *
 * Una foto o un documento cuenta como comprobante (es lo que mandan). Un texto
 * cuenta si dice que pagó y no lo niega («todavía no pagué» no es un aviso).
 * El resultado nunca marca «pagado»: deja el cobro «reportado» para que una
 * persona lo confirme.
 */
export function esAvisoDePago(input: { texto: string | null; tipo: string }): boolean {
  if (input.tipo === "image" || input.tipo === "document") return true;
  const texto = input.texto ?? "";
  if (!texto.trim()) return false;
  if (NEGACION.test(texto)) return false;
  return AVISO_PAGO.test(texto);
}

export type AjustesCobro = {
  diasAntes: number;
  cadaDias: number;
  maximo: number;
};

export const AJUSTES_DEFECTO: AjustesCobro = { diasAntes: 1, cadaDias: 3, maximo: 3 };

/**
 * ¿Le toca un recordatorio automático hoy a este cobro?
 *
 * Solo pendientes, desde `diasAntes` días antes del vencimiento, uno cada
 * `cadaDias` días y nunca más de `maximo`. Las fechas son días del negocio
 * (YYYY-MM-DD en su zona), no instantes.
 */
export function tocaRecordatorio(
  cobro: {
    estado: EstadoCobro;
    venceEl: string;
    recordatorios: number;
    /** Día local (YYYY-MM-DD) del último aviso, o null. */
    ultimoDia: string | null;
  },
  ajustes: AjustesCobro,
  hoy: string
): boolean {
  if (cobro.estado !== "pendiente") return false;
  if (cobro.recordatorios >= ajustes.maximo) return false;
  if (hoy < addDaysISO(cobro.venceEl, -ajustes.diasAntes)) return false;
  if (cobro.ultimoDia && hoy < addDaysISO(cobro.ultimoDia, ajustes.cadaDias)) return false;
  return true;
}

/** «2026-12-10» → «10/12/2026», como lo lee el pagador. */
export function fechaLegible(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

/**
 * Los valores de la plantilla, en su orden fijo:
 * {{1}} nombre · {{2}} concepto · {{3}} monto · {{4}} vencimiento.
 * Una plantilla con menos variables usa solo las primeras.
 */
export function variablesRecordatorio(input: {
  nombre: string;
  concepto: string;
  montoCents: number;
  moneda: string;
  venceEl: string;
}): string[] {
  // Un contacto sin nombre guarda su teléfono como nombre: «Hola 5917…» no.
  const primero = input.nombre.trim().split(/\s+/)[0] ?? "";
  const nombre = primero && !/^[+\d]/.test(primero) ? primero : "cliente";
  return [
    nombre,
    input.concepto,
    formatMoneyCents(input.montoCents, input.moneda, "es-BO") ?? `${input.montoCents / 100} ${input.moneda}`,
    fechaLegible(input.venceEl),
  ];
}

/**
 * La plantilla de utilidad que se ofrece crear con un toque. Transaccional:
 * qué, cuánto y cuándo, sin promociones ni presión (si no, Meta la clasifica
 * como marketing y cuesta ~6 veces más).
 */
export const PLANTILLA_RECORDATORIO = {
  name: "recordatorio_de_pago",
  language: "es",
  category: "UTILITY",
  body:
    "Hola {{1}}, te recordamos el pago de {{2}} por {{3}}, con vencimiento el {{4}}. " +
    "Si ya lo pagaste, respóndenos con la foto del comprobante. Gracias.",
} as const;

/* ------------------------------------------------- cobros de otra app */

/** Los estados que manda la app de origen: «reportado» solo nace aquí. */
export const ESTADOS_EXTERNOS = ["pendiente", "pagado", "anulado"] as const;
export type EstadoExterno = (typeof ESTADOS_EXTERNOS)[number];

/**
 * El estado de un cobro cuando la app de origen lo vuelve a mandar. La app
 * manda (es donde se confirma el pago), con una excepción: si aquí el
 * pagador ya avisó que pagó y allá sigue «pendiente», se conserva el aviso
 * hasta que alguien lo confirme o lo rechace allá.
 */
export function fusionarEstadoExterno(actual: EstadoCobro | null, entrante: EstadoExterno): EstadoCobro {
  if (entrante === "pendiente" && actual === "reportado") return "reportado";
  return entrante;
}
