import { describe, expect, it } from "vitest";
import { buildVerifyEmail, CORREO_CONFIRMADO_PATH, enlaceDeConfirmacion } from "@/server/agencia/verificar-correo";

/** «Confirma tu correo»: vuelve al negocio del dueño, no a la raíz del host de alta. */
describe("verificar correo", () => {
  it("el enlace de Better Auth vuelve a la ruta que lleva al negocio", () => {
    const enlace = new URL(enlaceDeConfirmacion("https://app.allok.fun/api/auth/verify-email?token=abc&callbackURL=%2F"));
    expect(enlace.searchParams.get("token")).toBe("abc");
    expect(enlace.searchParams.get("callbackURL")).toBe(CORREO_CONFIRMADO_PATH);
  });

  it("el correo lleva el enlace, escapado en el HTML", () => {
    const mail = buildVerifyEmail({ to: "ana@clinica.mx", url: "https://app.allok.fun/v?a=1&b=2", brandName: "allok" });
    expect(mail.subject).toBe("Confirma tu correo de allok");
    expect(mail.text).toContain("https://app.allok.fun/v?a=1&b=2");
    expect(mail.html).toContain('href="https://app.allok.fun/v?a=1&amp;b=2"');
  });
});
