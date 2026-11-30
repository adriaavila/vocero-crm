import { describe, expect, it } from "vitest";
import { CONOCIMIENTO, MARCA, UNIDADES } from "@/server/seed/preventa-demo";

// --force borra por MARCA: todo lo que el seed crea tiene que llevarla, o
// una recarga duplicaría filas.
describe("demo de preventa", () => {
  it("cada entrada de conocimiento lleva la marca", () => {
    for (const k of CONOCIMIENTO) expect(`${k.question ?? ""}${k.content ?? ""}`).toContain(MARCA);
  });

  it("5 casas de 2 y 3 dormitorios entre US$98.000 y US$146.000", () => {
    expect(UNIDADES).toHaveLength(5);
    for (const u of UNIDADES) {
      expect([2, 3]).toContain(u.bedrooms);
      expect(Number(u.price)).toBeGreaterThanOrEqual(98000);
      expect(Number(u.price)).toBeLessThanOrEqual(146000);
    }
  });
});
