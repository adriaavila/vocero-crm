import { describe, expect, it } from "vitest";
import { verificarMontos } from "@/server/agencia/cortafuegos-precios";
import { fuentesDeMontos } from "@/server/agencia/revisar-montos";

/** El cortafuegos con sus fuentes: qué deja salir de lo que escribe el agente. */

const CASA = { price: "132000.00" };
const fuentes = (textos: string[] = []) => fuentesDeMontos({ unidades: [CASA], textos });

describe("fuentesDeMontos + verificarMontos", () => {
  it("el precio del catálogo sale; pasado a Bs por el agente, no", () => {
    expect(verificarMontos("La Casa 8 cuesta US$ 132.000.", fuentes()).ok).toBe(true);
    expect(verificarMontos("Son unos Bs 1.570.800.", fuentes()).ok).toBe(false);
  });

  it("un descuento o una cuota inventada no sale", () => {
    expect(verificarMontos("Al contado te la dejo en US$ 125.000.", fuentes()).ok).toBe(false);
    expect(verificarMontos("Serían 24 cuotas de 3.850 USD.", fuentes()).ok).toBe(false);
  });

  it("ningún tipo de cambio sale: Rei no lo fija", () => {
    expect(verificarMontos("Lo calculamos a 9,7 el dólar.", fuentes()).ok).toBe(false);
    expect(verificarMontos("Con TC 11,90 te queda así.", fuentes()).ok).toBe(false);
    expect(verificarMontos("Hoy 1 dólar = 11,90 Bs.", fuentes()).ok).toBe(false);
  });

  it("lo que escribió el cliente o el conocimiento sí sale", () => {
    const v = verificarMontos(
      "Con tu presupuesto de 90 mil dólares y la reserva de Bs 5.000, sí.",
      fuentes(["Tengo 90 mil dólares", "R: La reserva es de Bs 5.000"])
    );
    expect(v.ok).toBe(true);
  });

  it("un precio vacío o en cero no cuenta como fuente", () => {
    const sinPrecio = fuentesDeMontos({ unidades: [{ price: "0" }, { price: "" }], textos: [] });
    expect(sinPrecio.permitidos).toEqual([]);
  });
});

describe("cortafuegos: frases de cambio", () => {
  it("«el dólar está a» y «el paralelo a» son un cambio", () => {
    const v = verificarMontos("El dólar oficial está a 6,96 y el paralelo a 9,7.", fuentes());
    expect(v.ok).toBe(false);
    expect(v.noVerificados.map((m) => m.tipo)).toEqual(["tasa", "tasa"]);
  });

  it("un cambio de dormitorios o de año no es un tipo de cambio", () => {
    expect(verificarMontos("Hay un cambio de 2 a 3 dormitorios.", fuentes()).ok).toBe(true);
    expect(verificarMontos("Lanzamiento oficial en 2027.", fuentes()).ok).toBe(true);
  });
});
