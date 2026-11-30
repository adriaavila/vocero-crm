/**
 * Fork — Cortafuegos de precios (hackathon de Vocero, 30-11-2026).
 *
 * Un agente inmobiliario que inventa un precio, un descuento o un tipo de
 * cambio le cuesta plata y confianza a la desarrolladora, y ninguna línea del
 * prompt lo impide de verdad. Esto sí: antes de que un mensaje salga, cada
 * monto CON MONEDA (US$, $us, USD, dólares, Bs, bolivianos, «el dólar»…) se
 * compara contra lo citable: catálogo + plan + cambio
 * (`lib/realty/cotizador.ts#montosCitables`), los montos del conocimiento y
 * los que escribió el propio cliente. Un tipo de cambio («a 9,7 el dólar»)
 * solo pasa si es el que fijó la desarrolladora. Lo que no cuadra no sale.
 *
 * Los números sin moneda (dormitorios, cuotas, fechas, horas, teléfonos,
 * porcentajes) no se tocan: no son plata.
 *
 * PURA: sin BD.
 */

export type Moneda = "USD" | "BOB";

export type MontoEncontrado = {
  valor: number;
  moneda: Moneda;
  /** «tasa»: un tipo de cambio («a 9,7 el dólar», «Bs 11,90 por dólar»). */
  tipo: "monto" | "tasa";
  /** El pedazo de texto tal como lo escribió el agente. */
  texto: string;
};

/** Lo que sale en lugar de un mensaje con un monto que no cuadra. */
export const SALIDA_SEGURA =
  "Ese monto te lo confirma una persona del equipo para no darte un dato equivocado. Te escribe por aquí apenas pueda.";

/** Tolerancia relativa por redondeo («Bs 1.571.000» por «Bs 1.570.800»). */
export const TOLERANCIA_REL = 0.001;

const NUMERO = String.raw`\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`;
const MULTIPLICADOR = String.raw`(?:\s*(mil|mill[oó]n(?:es)?)(?![\p{L}]))?`;
const NUMERO_RE = new RegExp(String.raw`(?<![\d.,])(${NUMERO})${MULTIPLICADOR}`, "giu");

const MARCA_ANTES = new RegExp(
  String.raw`(?:^|[^\p{L}])(US\$|U\$S|\$us|\$US|USD|Bs\.?|BOB|\$)\s*$`,
  "iu"
);
const TASA_DESPUES = new RegExp(
  String.raw`^\s*(?:Bs\.?\s*)?(?:bolivianos\s+)?(?:por|el|x)\s+(?:cada\s+)?d[oó]lar`,
  "iu"
);
/** «TC 9,7» · «tipo de cambio de 9,70» */
const TASA_ANTES = new RegExp(
  String.raw`(?:^|[^\p{L}])(?:TC|T\/C|tipo\s+de\s+cambio(?:\s+de)?)\s*:?\s*(?:Bs\.?\s*)?$`,
  "iu"
);
/**
 * Frases que a veces son un cambio y a veces no: «un cambio de 9,7» (sí) y
 * «un cambio de 2 a 3 dormitorios» (no); «el dólar está a 9,7» y «el
 * paralelo a 9,7» (sí), «lanzamiento oficial en 2027» (no). Solo cuentan
 * con un número que parece un cambio: con decimales, o entre 1 y 100 en las
 * del dólar.
 */
const CAMBIO_ANTES = /(?:^|[^\p{L}])cambio\s+(?:de|a)\s*:?\s*(?:Bs\.?\s*)?$/iu;
const DOLAR_ANTES = new RegExp(
  String.raw`(?:^|[^\p{L}])(?:d[oó]lar|oficial|paralelo|blue)(?:\s+(?:oficial|paralelo|blue))?\s+(?:est[aá]\s+|anda\s+)?(?:a|en)\s*(?:Bs\.?\s*)?$`,
  "iu"
);
function tasaBlanda(previo: string, raw: string, valor: number): RegExpExecArray | null {
  const conDecimales = /[.,]\d{1,2}$/.test(raw);
  const cambio = CAMBIO_ANTES.exec(previo);
  if (cambio && conDecimales) return cambio;
  const dolar = DOLAR_ANTES.exec(previo);
  if (dolar && (conDecimales || (valor > 1 && valor < 100))) return dolar;
  return null;
}
const MARCA_DESPUES = new RegExp(
  String.raw`^\s*(?:de\s+)?(USD|US\$|d[oó]lares|d[oó]lar|dls\.?|Bs\.?|BOB|bolivianos)(?![\p{L}])`,
  "iu"
);

function monedaDe(marca: string): Moneda {
  const m = marca.toLowerCase();
  return m.startsWith("bs") || m === "bob" || m.startsWith("bolivian") ? "BOB" : "USD";
}

/**
 * «1.570.800» → 1570800 · «132,000» → 132000 · «11,90» → 11.9 · «5.134» →
 * 5134 · «1.570.800,00» → 1570800. Un separador seguido de exactamente 3
 * dígitos es de miles; de 1 o 2, decimal.
 */
export function aNumero(raw: string): number | null {
  const limpio = raw.trim();
  if (!/^\d[\d.,]*$/.test(limpio)) return null;
  const ultimo = Math.max(limpio.lastIndexOf("."), limpio.lastIndexOf(","));
  if (ultimo === -1) return Number(limpio);
  const decimales = limpio.length - ultimo - 1;
  if (decimales === 3) return Number(limpio.replace(/[.,]/g, ""));
  const entero = limpio.slice(0, ultimo).replace(/[.,]/g, "");
  const fraccion = limpio.slice(ultimo + 1);
  const valor = Number(`${entero}.${fraccion}`);
  return Number.isFinite(valor) ? valor : null;
}

function multiplicar(valor: number, palabra: string | undefined): number {
  if (!palabra) return valor;
  const p = palabra.toLowerCase();
  if (p === "mil") return valor * 1_000;
  return valor * 1_000_000;
}

/** Todos los números del texto, con «mil» y «millones» aplicados. PURA. */
export function numerosEnTexto(texto: string): number[] {
  const out: number[] = [];
  for (const m of texto.matchAll(NUMERO_RE)) {
    const valor = aNumero(m[1] ?? "");
    if (valor === null) continue;
    out.push(multiplicar(valor, m[2]));
  }
  return out;
}

/** Los montos CON MONEDA del texto (los únicos que revisa el cortafuegos). */
export function montosEnTexto(texto: string): MontoEncontrado[] {
  const out: MontoEncontrado[] = [];
  for (const m of texto.matchAll(NUMERO_RE)) {
    const inicio = m.index ?? 0;
    const fin = inicio + m[0].length;
    const base = aNumero(m[1] ?? "");
    if (base === null) continue;
    const valor = multiplicar(base, m[2]);

    const previo = texto.slice(0, inicio);
    const antes = MARCA_ANTES.exec(previo);
    const despues = texto.slice(fin);
    const tasaDespues = TASA_DESPUES.exec(despues);
    const tasaAntes = TASA_ANTES.exec(previo) ?? tasaBlanda(previo, m[1] ?? "", valor);
    if (tasaDespues || tasaAntes) {
      const desde = tasaAntes
        ? inicio - tasaAntes[0].trimStart().length
        : antes
          ? inicio - antes[0].trimStart().length
          : inicio;
      const hasta = tasaDespues ? fin + tasaDespues[0].length : fin;
      out.push({ valor, moneda: "BOB", tipo: "tasa", texto: texto.slice(Math.max(0, desde), hasta).trim() });
      continue;
    }
    const marcaDespues = MARCA_DESPUES.exec(despues);
    const marca = antes?.[1] ?? marcaDespues?.[1];
    if (!marca) continue;
    const desde = antes ? inicio - antes[0].trimStart().length : inicio;
    const hasta = marcaDespues ? fin + marcaDespues[0].length : fin;
    out.push({
      valor,
      moneda: monedaDe(marca),
      tipo: "monto",
      texto: texto.slice(Math.max(0, desde), hasta).trim(),
    });
  }
  return out;
}

function cuadra(valor: number, permitido: number, tolRel: number): boolean {
  const tolerancia = Math.max(Math.abs(permitido) * tolRel, Math.abs(permitido) >= 100 ? 1 : 0.005);
  return Math.abs(valor - permitido) <= tolerancia;
}

export type Veredicto = {
  ok: boolean;
  /** Lo que el agente escribió y no sale de ninguna fuente. */
  noVerificados: MontoEncontrado[];
};

/**
 * ¿Cada monto con moneda del texto sale de alguna fuente?
 *
 * `permitidos`: montos citables (catálogo + plan + cambio), los del
 * conocimiento y los que escribió el cliente — ver `numerosEnTexto`.
 * `tasasPermitidas`: los únicos tipos de cambio que pueden salir (el vigente
 * de la desarrolladora; `[]` si venció). Si se omite, una tasa se revisa
 * contra `permitidos` como cualquier monto.
 */
export function verificarMontos(
  texto: string,
  opciones: {
    permitidos: number[];
    tasasPermitidas?: number[];
    toleranciaRel?: number;
  }
): Veredicto {
  const tolRel = opciones.toleranciaRel ?? TOLERANCIA_REL;
  const noVerificados = montosEnTexto(texto).filter((m) => {
    const lista =
      m.tipo === "tasa" && opciones.tasasPermitidas !== undefined
        ? opciones.tasasPermitidas
        : opciones.permitidos;
    return !lista.some((p) => cuadra(m.valor, p, tolRel));
  });
  return { ok: noVerificados.length === 0, noVerificados };
}

/** Para la bitácora: «$118.800 USD · 9,7 Bs por dólar». */
export function resumenMontos(montos: MontoEncontrado[]): string {
  return montos.map((m) => m.texto).join(" · ");
}
