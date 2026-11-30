import { describe, expect, it } from "vitest";
import {
  equivalenteBs,
  formatTc,
  montosCitables,
  partesDePrecio,
  planDePagos,
  PreciosSchema,
  reglaDeMontos,
  tcVigente,
  textoTc,
  usdABs,
  type Precios,
  type TipoDeCambio,
} from "@/lib/realty/cotizador";

const tc: TipoDeCambio = { bobPorUsd: 11.9, fijadoEn: "2026-11-30T08:00:00-04:00", fuente: "bcb" };
const plan = { inicialPct: 30, cuotas: 18, recargoPct: 0 };
const precios: Precios = { tc, plan };
const ahora = new Date("2026-11-30T15:00:00-04:00");
const vivienda = { price: "132000.00", currency: "USD" };

describe("Cotizador de preventa — cuentas", () => {
  it("dólares a bolivianos sin errores de coma flotante", () => {
    expect(usdABs(132_000, tc)).toBe(1_570_800);
    expect(usdABs(5_134, tc)).toBe(61_095); // 61.094,6 → 61.095
    expect(usdABs(39_600, tc)).toBe(471_240);
  });

  it("plan: inicial 30 % y 18 cuotas, la cuota se redondea hacia arriba", () => {
    expect(planDePagos(132_000, plan)).toEqual({
      precio: 132_000,
      inicial: 39_600,
      saldo: 92_400,
      financiado: 92_400,
      cuotas: 18,
      cuota: 5_134,
      total: 132_012,
    });
  });

  it("un recargo se aplica sobre el saldo, no sobre el precio", () => {
    const p = planDePagos(100_000, { inicialPct: 20, cuotas: 10, recargoPct: 5 });
    expect(p.saldo).toBe(80_000);
    expect(p.financiado).toBe(84_000);
    expect(p.cuota).toBe(8_400);
  });

  it("al contado (inicial 100 %) no hay cuotas", () => {
    expect(planDePagos(120_000, { inicialPct: 100, cuotas: 12, recargoPct: 0 }).cuota).toBe(0);
  });
});

describe("Cotizador de preventa — el cambio vence", () => {
  it("vale 24 h desde que la desarrolladora lo fijó", () => {
    expect(tcVigente(tc, new Date("2026-12-01T07:59:00-04:00"))).toBe(true);
    expect(tcVigente(tc, new Date("2026-12-01T08:01:00-04:00"))).toBe(false);
    expect(tcVigente(null, ahora)).toBe(false);
  });

  it("sin cambio vigente no hay equivalente en Bs", () => {
    expect(equivalenteBs(132_000, "USD", tc, ahora)).toBe(1_570_800);
    expect(equivalenteBs(132_000, "USD", tc, new Date("2026-12-02T09:00:00-04:00"))).toBeNull();
    expect(equivalenteBs(950_000, "BOB", tc, ahora)).toBeNull();
  });

  it("escribe el cambio como lo lee un boliviano", () => {
    expect(formatTc(tc)).toBe("11,90");
    expect(textoTc(tc)).toBe("TC 11,90 (BCB oficial, 30/11)");
  });
});

describe("Cotizador de preventa — lo que ve el agente", () => {
  it("agrega el equivalente en Bs y el plan, ya calculados", () => {
    expect(partesDePrecio(vivienda, precios, ahora)).toEqual([
      "≈ Bs 1.570.800",
      "plan preventa: inicial 30% $39.600 USD (Bs 471.240) + 18 cuotas de $5.134 USD (Bs 61.095) hasta la entrega",
    ]);
  });

  it("con el cambio vencido, el plan va solo en dólares", () => {
    const tarde = new Date("2026-12-02T09:00:00-04:00");
    expect(partesDePrecio(vivienda, precios, tarde)).toEqual([
      "plan preventa: inicial 30% $39.600 USD + 18 cuotas de $5.134 USD hasta la entrega",
    ]);
  });

  it("una unidad en bolivianos se cotiza en bolivianos", () => {
    expect(partesDePrecio({ price: 950_000, currency: "BOB" }, precios, ahora)).toEqual([
      "plan preventa: inicial 30% Bs 285.000 + 18 cuotas de Bs 36.945 hasta la entrega",
    ]);
  });

  it("sin cambio ni plan, nada cambia (allok y el resto de verticales)", () => {
    const vacio = { tc: null, plan: null };
    expect(partesDePrecio(vivienda, vacio, ahora)).toEqual([]);
    expect(reglaDeMontos(vacio, ahora)).toBeNull();
  });

  it("la regla de montos nombra el cambio y prohíbe calcular", () => {
    const regla = reglaDeMontos(precios, ahora)!;
    expect(regla).toContain("Nunca conviertas, sumes ni calcules montos tú");
    expect(regla).toContain("TC 11,90 (BCB oficial, 30/11)");
    expect(regla).toContain("otra cuota inicial");
  });

  it("con el cambio vencido, la regla manda a confirmar con un asesor", () => {
    const regla = reglaDeMontos(precios, new Date("2026-12-02T09:00:00-04:00"))!;
    expect(regla).toContain("El tipo de cambio venció");
    expect(regla).not.toContain("TC 11,90");
  });
});

describe("Cotizador de preventa — montos citables", () => {
  it("incluye precio, plan y su equivalente en Bs, y el cambio", () => {
    const m = montosCitables([vivienda], precios, ahora);
    for (const n of [132_000, 1_570_800, 39_600, 471_240, 92_400, 5_134, 61_095, 132_012, 11.9]) {
      expect(m).toContain(n);
    }
  });

  it("con el cambio vencido no hay bolivianos citables", () => {
    const m = montosCitables([vivienda], precios, new Date("2026-12-02T09:00:00-04:00"));
    expect(m).toContain(132_000);
    expect(m).not.toContain(1_570_800);
    expect(m).not.toContain(11.9);
  });
});

describe("Cotizador de preventa — validación de lo que guarda el dueño", () => {
  it("acepta un cambio y un plan válidos", () => {
    expect(PreciosSchema.safeParse(precios).success).toBe(true);
  });

  it("rechaza un cambio en cero o un plan sin cuotas", () => {
    expect(PreciosSchema.safeParse({ tc: { ...tc, bobPorUsd: 0 }, plan }).success).toBe(false);
    expect(PreciosSchema.safeParse({ tc, plan: { ...plan, cuotas: 0 } }).success).toBe(false);
  });
});
