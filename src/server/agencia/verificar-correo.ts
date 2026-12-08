import { AsyncLocalStorage } from "node:async_hooks";
import { brand, emailColors } from "@/lib/brand";
import { sendEmail, type EmailMessage } from "./email";

/**
 * «Confirma tu correo» (capa de agencia). No bloquea nada: la cuenta funciona
 * sin confirmarlo (`requireEmailVerification: false`). Sirve para saber que
 * el correo existe antes de que lo necesiten la recuperación de contraseña y
 * los avisos de la prueba. Better Auth pone el token y el endpoint; aquí vive
 * el texto y a dónde vuelve el dueño al confirmar: su propio negocio.
 */

/**
 * Un reenvío pedido por el propio dueño (enlace vencido) llama a `auth.api`
 * desde el servidor, sin `request`, igual que el alta del admin o del equipo:
 * esta marca lo distingue para que sí salga. En globalThis, como el
 * `runInternalSignup` de `lib/auth`: en dev cada ruta evalúa su copia del
 * módulo y el auth (también en globalThis) tiene que ver la misma marca.
 */
const globalReenvio = globalThis as unknown as { __allokReenvioConfirmacion?: AsyncLocalStorage<true> };
export const reenvioDeConfirmacion = (globalReenvio.__allokReenvioConfirmacion ??= new AsyncLocalStorage<true>());

/** Tras confirmar, la ruta que manda al dueño a su subdominio (ver `api/saas/correo-confirmado`). */
export const CORREO_CONFIRMADO_PATH = "/api/saas/correo-confirmado";

/** El enlace de Better Auth, pero volviendo a `CORREO_CONFIRMADO_PATH` en vez de a la raíz del host de alta. */
export function enlaceDeConfirmacion(url: string): string {
  const enlace = new URL(url);
  enlace.searchParams.set("callbackURL", CORREO_CONFIRMADO_PATH);
  return enlace.toString();
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function buildVerifyEmail(input: { to: string; url: string; brandName?: string }): EmailMessage {
  const name = input.brandName ?? brand().name;
  const subject = `Confirma tu correo de ${name}`;
  const text = [
    "Hola,",
    "",
    `Confirma que este es tu correo de ${name}. Así puedes recuperar tu contraseña y te llegan los avisos de tu prueba:`,
    "",
    input.url,
    "",
    "Si no creaste una cuenta, ignora este correo.",
    "",
    name,
  ].join("\n");
  const href = escapeHtml(input.url);
  const colors = emailColors();
  const html = [
    `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:${colors.text};max-width:480px;margin:0 auto;padding:24px;line-height:1.5">`,
    "<p>Hola,</p>",
    `<p>Confirma que este es tu correo de ${escapeHtml(name)}. Así puedes recuperar tu contraseña y te llegan los avisos de tu prueba.</p>`,
    `<p style="margin:24px 0"><a href="${href}" style="background:${colors.button};color:${colors.buttonText};text-decoration:none;padding:12px 20px;border-radius:10px;display:inline-block;font-weight:600">Confirmar mi correo</a></p>`,
    `<p style="font-size:13px;color:#5b6167">¿No abre el botón? Copia este enlace en tu navegador:<br><a href="${href}" style="color:#5b6167;word-break:break-all">${href}</a></p>`,
    `<p style="font-size:13px;color:#5b6167">Si no creaste una cuenta, ignora este correo.</p>`,
    "</div>",
  ].join("");
  return { to: input.to, subject, text, html };
}

/** Nunca lanza y no se espera desde el alta: un correo caído no frena a nadie. */
export async function sendVerifyEmail(input: { to: string; url: string }): Promise<void> {
  try {
    await sendEmail(buildVerifyEmail({ to: input.to, url: enlaceDeConfirmacion(input.url) }));
  } catch {
    // El correo es un extra.
  }
}
