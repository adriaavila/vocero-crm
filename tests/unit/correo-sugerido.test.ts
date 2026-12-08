import { describe, expect, it } from "vitest";
import { correoSugerido } from "@/lib/correo-sugerido";

/** Registro: sin verificación de correo, un dominio mal tecleado se sugiere antes de crear la cuenta. */
describe("correoSugerido", () => {
  it.each([
    ["ana@gmial.com", "ana@gmail.com"],
    ["ana@gamil.com", "ana@gmail.com"],
    ["ana@gmail.con", "ana@gmail.com"],
    ["ana@gmail.co", "ana@gmail.com"],
    ["ana@gmailcom", "ana@gmail.com"],
    ["Ana.Perez@Hotmial.com", "Ana.Perez@hotmail.com"],
    ["ana@outlok.com", "ana@outlook.com"],
    ["ana@yaho.com.mx", "ana@yahoo.com.mx"],
  ])("%s → %s", (escrito, sugerido) => {
    expect(correoSugerido(escrito)).toBe(sugerido);
  });

  it.each(["ana@gmail.com", "ana@ymail.com", "ana@mail.com", "ana@clinicasonrisa.mx", "ana@yahoo.cl", "ana@hotmail.com.br", "ana@yahoo.com.br", "ana@gm", "ana", "@gmail.com", ""])(
    "%s no se toca",
    (escrito) => {
      expect(correoSugerido(escrito)).toBeNull();
    }
  );
});
