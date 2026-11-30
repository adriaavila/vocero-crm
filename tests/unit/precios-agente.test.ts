import { describe, expect, it } from "vitest";
import type { Precios } from "@/lib/realty/cotizador";
import { verificarMontos } from "@/server/agencia/cortafuegos-precios";
import { renderCatalogo } from "@/server/agencia/catalogo-agente";
import { fuentesDeMontos } from "@/server/agencia/precios-preventa";

/** El cotizador y el cortafuegos, conectados: lo que ve el agente y lo que deja salir. */

const AHORA = new Date("2026-11-30T15:00:00-04:00");
const PRECIOS: Precios = {
  tc: { bobPorUsd: 11.9, fijadoEn: "2026-11-30T09:00:00-04:00", fuente: "bcb" },
  plan: { inicialPct: 30, cuotas: 24, recargoPct: 0 },
};
const CASA = {
  title: "Casa 8",
  operation: "venta",
  kind: "casa",
  price: "132000.00",
  currency: "USD",
  neighborhood: "Santorini",
  city: "Tarija",
  bedrooms: 3,
  acceptedPayments: [],
};

describe("renderCatalogo con cambio y plan", () => {
  it("sin precios, la línea queda como antes (allok no cambia)", () => {
    expect(renderCatalogo([CASA])).not.toContain("Bs");
  });

  it("la línea trae el equivalente en Bs y el plan ya calculados", () => {
    const linea = renderCatalogo([CASA], PRECIOS, AHORA);
    expect(linea).toContain("1.570.800"); // 132.000 × 11,90
    expect(linea).toContain("plan preventa: inicial 30%");
    expect(linea).toContain("24 cuotas");
  });

  it("con el cambio vencido, no hay Bs", () => {
    const manana = new Date("2026-12-01T12:00:00-04:00");
    expect(renderCatalogo([CASA], PRECIOS, manana)).not.toContain("≈");
  });
});

describe("fuentesDeMontos + verificarMontos", () => {
  const fuentes = (textos: string[] = [], ahora = AHORA) =>
    fuentesDeMontos({ unidades: [CASA], precios: PRECIOS, textos, ahora });

  it("los montos del catálogo, en USD y en Bs, salen", () => {
    const v = verificarMontos("La Casa 8 cuesta US$ 132.000, unos Bs 1.570.800.", fuentes());
    expect(v.ok).toBe(true);
  });

  it("la cuota del plan sale; una inventada no", () => {
    // 132.000 × 70% = 92.400 / 24 = 3.850
    expect(verificarMontos("Serían 24 cuotas de 3.850 USD.", fuentes()).ok).toBe(true);
    expect(verificarMontos("Serían cuotas de 3.500 USD.", fuentes()).ok).toBe(false);
  });

  it("un cambio que no es el de la desarrolladora no sale", () => {
    expect(verificarMontos("Lo calculamos a 9,7 el dólar.", fuentes()).ok).toBe(false);
    expect(verificarMontos("Con TC 11,90 te queda así.", fuentes()).ok).toBe(true);
  });

  it("con el cambio vencido, ningún cambio sale", () => {
    const manana = new Date("2026-12-01T12:00:00-04:00");
    expect(verificarMontos("Con TC 11,90 te queda así.", fuentes([], manana)).ok).toBe(false);
  });

  it("lo que escribió el cliente o el conocimiento sí sale", () => {
    const v = verificarMontos(
      "Con tu presupuesto de 90 mil dólares y la reserva de Bs 5.000, sí.",
      fuentes(["Tengo 90 mil dólares", "R: La reserva es de Bs 5.000"])
    );
    expect(v.ok).toBe(true);
  });
});

describe("cortafuegos: frases de cambio (revisión)", () => {
  const fuentes = (ahora = AHORA) =>
    fuentesDeMontos({ unidades: [CASA], precios: PRECIOS, textos: [], ahora });

  it("«el dólar está a» y «el paralelo a» son un cambio", () => {
    const v = verificarMontos("El dólar oficial está a 6,96 y el paralelo a 9,7.", fuentes());
    expect(v.ok).toBe(false);
    expect(v.noVerificados.map((m) => m.tipo)).toEqual(["tasa", "tasa"]);
  });

  it("un cambio de dormitorios o de año no es un tipo de cambio", () => {
    expect(verificarMontos("Hay un cambio de 2 a 3 dormitorios.", fuentes()).ok).toBe(true);
    expect(verificarMontos("Lanzamiento oficial en 2027.", fuentes()).ok).toBe(true);
  });

  it("«1 dólar = 11,90 Bs» sale con el cambio vigente", () => {
    expect(verificarMontos("Hoy 1 dólar = 11,90 Bs.", fuentes()).ok).toBe(true);
  });
});
