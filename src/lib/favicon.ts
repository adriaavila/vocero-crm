import { brand } from "./brand";
import { resolveAccentSet, type Branding } from "./branding";

/**
 * El icono de la pestaña, white-label.
 *
 * Toda instancia tiene uno **sin configurar nada**: se dibuja la inicial del
 * nombre sobre el acento de la organización. Una agencia que despliega para
 * su cliente puede subir el logo real y reemplazarlo.
 *
 * Que exista un respaldo generado no es un adorno: sin él, quien no suba nada
 * se queda con el icono genérico del navegador, y con cinco instancias abiertas
 * en pestañas todas se ven iguales.
 */

/**
 * Nombre fijo dentro del volumen de medios: una organización tiene un solo
 * icono. Vive aquí y no en la ruta que lo sirve porque Next solo admite
 * handlers como exports de un `route.ts` — cualquier otra cosa rompe el build.
 */
export const FAVICON_ASSET = "favicon";

/** Lo que el navegador acepta como icono y nosotros sabemos verificar. */
export const FAVICON_MIMES = [
  "image/png",
  "image/svg+xml",
  "image/x-icon",
  "image/vnd.microsoft.icon",
  "image/jpeg",
  "image/webp",
] as const;

export type FaviconMime = (typeof FAVICON_MIMES)[number];

/**
 * 256 KB. Un favicon de más no existe; el tope está para que nadie use este
 * campo como almacén de archivos.
 */
export const MAX_FAVICON_BYTES = 256 * 1024;

export function isFaviconMime(value: string): value is FaviconMime {
  return (FAVICON_MIMES as readonly string[]).includes(value);
}

/**
 * Qué es el archivo DE VERDAD, según sus primeros bytes.
 *
 * No se confía en el `content-type` que manda el cliente: declarar `image/png`
 * y subir un HTML es la forma clásica de colar un documento donde se espera
 * una imagen. Devuelve null si no reconoce el formato — y entonces no se
 * guarda.
 */
export function sniffFaviconMime(bytes: Uint8Array): FaviconMime | null {
  const at = (i: number) => bytes[i];

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47 &&
    at(4) === 0x0d && at(5) === 0x0a && at(6) === 0x1a && at(7) === 0x0a
  ) {
    return "image/png";
  }
  // JPEG: FF D8 FF
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "image/jpeg";
  // ICO: 00 00 01 00
  if (at(0) === 0x00 && at(1) === 0x00 && at(2) === 0x01 && at(3) === 0x00) {
    return "image/x-icon";
  }
  // WEBP: "RIFF" .... "WEBP"
  const ascii = (i: number, s: string) =>
    [...s].every((c, k) => bytes[i + k] === c.charCodeAt(0));
  if (ascii(0, "RIFF") && ascii(8, "WEBP")) return "image/webp";

  // SVG: es texto. Se admite con o sin declaración XML o comentarios delante.
  const head = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.slice(0, 1024))
    .trimStart();
  if (/^<(\?xml|!--|svg)[\s>]/i.test(head) && /<svg[\s>]/i.test(head)) {
    return "image/svg+xml";
  }

  return null;
}

/** Inicial que se dibuja. Vacío o raro cae a una inicial neutra. */
export function faviconInitial(name: string): string {
  const c = name.trim().charAt(0).toUpperCase();
  return c || "C";
}

/**
 * El icono generado. SVG y no PNG a propósito: se dibuja nítido en cualquier
 * densidad, pesa cientos de bytes y no necesita ninguna librería de imagen en
 * el servidor.
 */
export function generatedFaviconSvg(branding: Branding): string {
  const { accent, fg } = resolveAccentSet(branding.accent);
  const letra = faviconInitial(branding.name)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">`,
    `<rect width="64" height="64" rx="12" fill="${accent}"/>`,
    `<text x="32" y="33" fill="${fg}" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif"`,
    ` font-size="38" font-weight="700" text-anchor="middle" dominant-baseline="central">${letra}</text>`,
    `</svg>`,
  ].join("");
}


/**
 * El símbolo de allok en una caja de 64, del sistema de allok.fun (v2): el
 * lazo abierto abajo a la derecha y el punto que lo cierra. Es `MarkSvg`
 * (rejilla de 80, radio 24, trazo 12) con la misma escala que allok.fun usa
 * en su `icon.svg` (×1,27 sobre 128, aquí ×0,635 sobre 64). `src/app/icon.svg`,
 * los PNG de `public/` y la imagen OG copian estos números.
 */
export const ALLOK_MARK = {
  ring: "M47.18 33.33A15.24 15.24 0 1 0 33.33 47.18",
  stroke: 7.62,
  dot: { cx: 42.78, cy: 42.78, r: 3.81 },
} as const;

/** Electric Blue: el punto del símbolo en reposo (allok.fun/icon.svg). */
export const ALLOK_BLUE = "#315cff";

/**
 * El icono del SaaS allok: loseta de tinta (radio 23,4 %), el lazo en Cloud y
 * el punto en Electric Blue. Un negocio que sube su icono lo reemplaza; si no,
 * en la pestaña el punto puede avisar que algo espera por una persona.
 */
export function allokFaviconSvg(dot = ALLOK_BLUE): string {
  const { ring, stroke, dot: d } = ALLOK_MARK;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">`,
    `<rect width="64" height="64" rx="15" fill="#0b0d0e"/>`,
    `<path d="${ring}" fill="none" stroke="#f7f8f8" stroke-width="${stroke}" stroke-linecap="round"/>`,
    `<circle cx="${d.cx}" cy="${d.cy}" r="${d.r}" fill="${dot}"/>`,
    `</svg>`,
  ].join("");
}

/**
 * Sufijo de caché del icono.
 *
 * Los navegadores guardan el favicon con una insistencia notable: sin que la
 * URL cambie, el logo nuevo puede tardar días en aparecer. Para el subido va
 * el número de versión; para el generado, un hash de los dos dibujos posibles
 * (el símbolo y la inicial sobre el acento). Se sirve `immutable` por un año:
 * si el dibujo cambia y la clave no, cada pestaña que ya lo vio se queda con
 * el viejo.
 */
export function faviconCacheKey(branding: Branding): string {
  if (branding.favicon) return `u${branding.favicon.version}`;
  return `g${huella(`${brandFaviconSvg()}|${generatedFaviconSvg(branding)}`)}`;
}

/**
 * El símbolo de Rei: un sello simple, esmeralda, con la inicial en serif —
 * la misma voz editorial del sistema Rei (Instrument Serif), sin degradados
 * ni emoji. Geometría propia y fija (no depende del nombre del negocio),
 * como ALLOK_MARK: es la identidad de la MARCA, no del white-label por
 * organización.
 */
export const REI_MARK_ACCENT = "#0a7350";

export function reiFaviconSvg(): string {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" role="img" aria-label="Rei">`,
    `<rect width="64" height="64" rx="14" fill="${REI_MARK_ACCENT}"/>`,
    `<text x="32" y="35" fill="#ffffff" font-family="Georgia,'Instrument Serif',serif"`,
    ` font-size="34" font-weight="600" text-anchor="middle" dominant-baseline="central">R</text>`,
    `</svg>`,
  ].join("");
}

/**
 * El símbolo de la marca activa del despliegue (`brand()`), para donde el
 * icono se dibuja sin logo subido: allok firma con su punto de estado, Rei
 * con su sello. Único punto de despacho — favicon y OG pasan por acá.
 */
export function brandFaviconSvg(): string {
  return brand().id === "rei" ? reiFaviconSvg() : allokFaviconSvg();
}

/** Sufijo de `/icon.svg` y los PNG del manifiesto: cambia con el símbolo. */
export const ALLOK_ICON_VERSION = huella(allokFaviconSvg());

function huella(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** URL que va en el `<link rel="icon">`. */
export function faviconHref(branding: Branding): string {
  return `/api/branding/favicon?v=${faviconCacheKey(branding)}`;
}
