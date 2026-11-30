import { describe, expect, it } from "vitest";
import {
  aNumero,
  montosEnTexto,
  numerosEnTexto,
  resumenMontos,
  verificarMontos,
} from "@/server/agencia/cortafuegos-precios";

/** El precio de catálogo de la Vivienda 4. */
const permitidos = [132000];
/** Rei no fija tipo de cambio: ninguno puede salir. */
const tasasPermitidas: number[] = [];

describe("Cortafuegos — leer números como se escriben en Bolivia", () => {
  it.each([
    ["1.570.800", 1_570_800],
    ["132,000", 132_000],
    ["132000", 132_000],
    ["11,90", 11.9],
    ["11.90", 11.9],
    ["9,7", 9.7],
    ["5.134", 5_134],
    ["1.570.800,00", 1_570_800],
  ])("%s → %d", (raw, valor) => {
    expect(aNumero(raw)).toBe(valor);
  });

  it("«mil» y «millones» multiplican", () => {
    expect(numerosEnTexto("tengo 25 mil para la inicial y 1,5 millones en total")).toEqual([25_000, 1_500_000]);
  });
});

describe("Cortafuegos — qué es plata y qué no", () => {
  it("encuentra dólares y bolivianos, antes o después del número", () => {
    const m = montosEnTexto(
      "La Vivienda 4 cuesta $132.000 USD, o Bs 1.570.800 al cambio de hoy. También 120.000 dólares o $us 145.000."
    );
    expect(m.map((x) => [x.valor, x.moneda])).toEqual([
      [132_000, "USD"],
      [1_570_800, "BOB"],
      [120_000, "USD"],
      [145_000, "USD"],
    ]);
  });

  it("«mil» con moneda también es plata", () => {
    expect(montosEnTexto("son US$ 132 mil").map((x) => x.valor)).toEqual([132_000]);
    expect(montosEnTexto("unos 1,5 millones de bolivianos").map((x) => [x.valor, x.moneda])).toEqual([
      [1_500_000, "BOB"],
    ]);
  });

  it("un tipo de cambio es una tasa, con o sin «Bs»", () => {
    const m = montosEnTexto("te lo dejamos a 9,7 el dólar; hoy está en Bs 11,90 por dólar");
    expect(m.map((x) => [x.valor, x.tipo])).toEqual([
      [9.7, "tasa"],
      [11.9, "tasa"],
    ]);
  });

  it("«TC 9,7» y «un cambio de 9,7» también son tasas", () => {
    const m = montosEnTexto("Te lo hago al TC 9,7. Es un cambio de 9,70 y punto. Tipo de cambio: Bs 11,90.");
    expect(m.map((x) => [x.valor, x.tipo])).toEqual([
      [9.7, "tasa"],
      [9.7, "tasa"],
      [11.9, "tasa"],
    ]);
  });

  it("«al cambio de hoy» no confunde el monto que sigue", () => {
    const m = montosEnTexto("al cambio de hoy (11,90) son Bs 1.570.800");
    expect(m.map((x) => [x.valor, x.tipo])).toEqual([[1_570_800, "monto"]]);
  });

  it("dormitorios, cuotas, fechas, horas, porcentajes y teléfonos no son plata", () => {
    expect(
      montosEnTexto(
        "3 dormitorios, inicial del 30% y 18 cuotas. Visita el sábado 5/12 a las 10:00. Llama al +591 70012345. Entrega en 2027."
      )
    ).toEqual([]);
  });

  it("«abs 3» no es Bs", () => {
    expect(montosEnTexto("abs 3 veces")).toEqual([]);
  });
});

describe("Cortafuegos — lo que sale y lo que no", () => {
  it("deja salir el precio del catálogo", () => {
    const texto = "La Vivienda 4 cuesta $132.000 USD, al contado o con crédito bancario.";
    expect(verificarMontos(texto, { permitidos, tasasPermitidas }).ok).toBe(true);
  });

  it("tolera el redondeo de un monto grande", () => {
    expect(verificarMontos("son unos Bs 1.571.000", { permitidos: [1_570_800] }).ok).toBe(true);
  });

  it("bloquea un descuento inventado", () => {
    const v = verificarMontos("Al contado te la dejo en $118.800 USD", { permitidos, tasasPermitidas });
    expect(v.ok).toBe(false);
    expect(resumenMontos(v.noVerificados)).toBe("$118.800 USD");
  });

  it("bloquea el precio pasado a bolivianos por el agente", () => {
    // 132.000 × 11,90: el catálogo está en dólares.
    expect(verificarMontos("son Bs 1.570.800", { permitidos, tasasPermitidas }).ok).toBe(false);
  });

  it("bloquea cuotas que el agente calculó", () => {
    expect(verificarMontos("te quedan 18 cuotas de $5.134 USD", { permitidos, tasasPermitidas }).ok).toBe(false);
  });

  it("solo deja salir un cambio de tasasPermitidas", () => {
    const tasas = [11.9];
    expect(verificarMontos("al cambio de Bs 11,90 por dólar", { permitidos, tasasPermitidas: tasas }).ok).toBe(true);
    expect(verificarMontos("te lo dejamos a 9,7 el dólar", { permitidos, tasasPermitidas: tasas }).ok).toBe(false);
    expect(
      verificarMontos("te lo dejamos a 9,7 el dólar", { permitidos: [...permitidos, 9.7], tasasPermitidas: tasas }).ok
    ).toBe(false);
  });

  it("sin tasas permitidas no sale ningún cambio", () => {
    expect(verificarMontos("al cambio de Bs 11,90 por dólar", { permitidos, tasasPermitidas }).ok).toBe(false);
  });

  it("puede repetir lo que dijo el cliente", () => {
    const cliente = numerosEnTexto("tengo 25 mil para la inicial");
    expect(
      verificarMontos("Con tus $25.000 USD de inicial, un asesor te arma la cotización exacta.", {
        permitidos: [...permitidos, ...cliente],
        tasasPermitidas,
      }).ok
    ).toBe(true);
  });

  it("sin montos con moneda, siempre sale", () => {
    expect(verificarMontos("¿La buscas para vivir o para invertir?", { permitidos: [] }).ok).toBe(true);
  });
});
