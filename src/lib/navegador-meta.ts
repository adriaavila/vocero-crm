/**
 * Capa de agencia — dónde se puede abrir la ventana de Meta (Embedded Signup).
 *
 * La conexión de WhatsApp necesita dos cosas del navegador: cargar el SDK de
 * `connect.facebook.net` y abrir la ventana emergente de Meta, que avisa de
 * vuelta por `postMessage`. Dos navegadores comunes rompen eso sin decir nada:
 *
 * - Los navegadores DENTRO de Instagram, Facebook o TikTok (quien llega de un
 *   anuncio o de la bio cae ahí): la ventana se abre en otra vista y nunca
 *   avisa de vuelta.
 * - Un bloqueador de anuncios (Brave, uBlock, Safari con bloqueadores): el SDK
 *   de Meta no carga y el botón se quedaba en «Cargando Meta…» para siempre.
 *
 * Y uno que funciona pero tropieza: el teléfono, en coexistencia. Meta pide
 * confirmar dentro de WhatsApp Business; desde el mismo teléfono eso es salir
 * del navegador, y quien ve «conectado» en WhatsApp no vuelve a la ventana a
 * tocar «Finalizar», que es lo único que nos entrega el número.
 *
 * Aquí viven las piezas puras; el puente (`embedded-signup-bridge.tsx`) las usa.
 */

/** Cuánto esperar al SDK de Meta antes de decirle al dueño que no cargó. */
export const META_SDK_TIMEOUT_MS = 12_000;

/**
 * Cuánto esperar la respuesta de `FB.login` antes de volver a habilitar el
 * botón. Si el navegador bloquea la ventana de Meta, el SDK nunca llama de
 * vuelta y el botón quedaba en «Abriendo Meta…» para siempre.
 */
export const META_POPUP_STALL_MS = 8_000;

const IN_APP_BROWSERS: Array<[RegExp, string]> = [
  [/Instagram/i, "Instagram"],
  [/FBAN|FBAV|FB_IAB|FBIOS|FB4A|\bMessenger/i, "Facebook"],
  [/musical_ly|BytedanceWebview|TikTok/i, "TikTok"],
  [/\bLine\//i, "LINE"],
];

/** Nombre de la app cuyo navegador interno es este, o null en un navegador normal. */
export function inAppBrowserName(userAgent: string | null | undefined): string | null {
  if (!userAgent) return null;
  for (const [pattern, name] of IN_APP_BROWSERS) {
    if (pattern.test(userAgent)) return name;
  }
  return null;
}

/**
 * Un teléfono: iPhone, o Android con «Mobile» (las tabletas Android no lo
 * llevan y el iPad se presenta como Mac). Ahí conviene sugerir la computadora
 * para conectar en coexistencia.
 */
export function isPhoneBrowser(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  return /\b(iPhone|iPod)\b/.test(userAgent) || (/\bAndroid\b/.test(userAgent) && /\bMobile\b/.test(userAgent));
}
