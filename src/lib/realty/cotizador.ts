/**
 * Fork — Cotizador de preventa bimoneda (hackathon de Vocero, 30-11-2026).
 *
 * En Bolivia el inmueble se cotiza en dólares y se paga en bolivianos, y desde
 * junio de 2026 el cambio flota. El comprador de una preventa pregunta dos
 * cosas: «¿cuánto es en bolivianos?» y «¿cuánto pago por mes?». Un modelo que
 * hace esas cuentas inventa números; aquí las hace el CRM, una sola vez, con el
 * cambio que FIJA LA DESARROLLADORA (un CRM que adivina tipos de cambio miente:
 * ver `lib/money.ts`). El agente solo repite lo que sale de aquí, y el
 * cortafuegos (`server/agencia/cortafuegos-precios.ts`) bloquea cualquier
 * monto que no salga de aquí.
 *
 * PURA: sin BD y sin reloj propio; el `ahora` llega de quien llama.
 */
import { z } from "zod";
import { formatPrice } from "@/lib/realty/catalog";

export const FUENTES_TC = ["bcb", "paralelo", "propio"] as const;
export type FuenteTc = (typeof FUENTES_TC)[number];

export const FUENTE_TC_LABELS: Record<FuenteTc, string> = {
  bcb: "BCB oficial",
  paralelo: "paralelo",
  propio: "propio de la desarrolladora",
};

/** Horas que vale un cambio fijado. Pasado eso, Rei deja de cotizar en Bs. */
export const TC_VIGENCIA_HORAS = 24;

/** Zona del negocio para escribir la fecha del cambio ("30/11"). */
export const TZ_POR_DEFECTO = "America/La_Paz";

export const TipoDeCambioSchema = z.object({
  /** Bolivianos por 1 dólar, p. ej. 11.9. */
  bobPorUsd: z.number().positive().max(1000),
  /** Cuándo lo fijó el dueño (ISO-8601 con zona). */
  fijadoEn: z.string().datetime({ offset: true }),
  fuente: z.enum(FUENTES_TC),
});
export type TipoDeCambio = z.infer<typeof TipoDeCambioSchema>;

export const PlanPreventaSchema = z.object({
  /** Cuota inicial, en % del precio (0–100). */
  inicialPct: z.number().min(0).max(100),
  /** Cuotas mensuales del saldo, hasta la entrega. */
  cuotas: z.number().int().min(1).max(240),
  /** Recargo sobre el saldo financiado, en % (0 = sin recargo). */
  recargoPct: z.number().min(0).max(100),
});
export type PlanPreventa = z.infer<typeof PlanPreventaSchema>;

export const PreciosSchema = z.object({
  tc: TipoDeCambioSchema.nullable(),
  plan: PlanPreventaSchema.nullable(),
});
export type Precios = z.infer<typeof PreciosSchema>;

export const SIN_PRECIOS: Precios = { tc: null, plan: null };

/** Lo mínimo de una unidad para cotizarla. */
export type UnidadCotizable = {
  price: number | string;
  currency: string;
};

/**
 * ¿Se puede cotizar en Bs con este cambio ahora? Un cambio de hace más de
 * `horas` ya no lo es: el dueño tiene que volver a fijarlo. Se tolera un
 * cambio fijado hasta 5 minutos "en el futuro" (relojes desfasados).
 */
export function tcVigente(
  tc: TipoDeCambio | null | undefined,
  ahora: Date,
  horas: number = TC_VIGENCIA_HORAS
): tc is TipoDeCambio {
  if (!tc) return false;
  const fijado = Date.parse(tc.fijadoEn);
  if (!Number.isFinite(fijado)) return false;
  const edad = ahora.getTime() - fijado;
  return edad >= -5 * 60_000 && edad <= horas * 3_600_000;
}

/**
 * Dólares → bolivianos enteros. La cuenta va en centavos del cambio para que
 * `132000 × 11.9` no dé `1570800.0000000002`.
 */
export function usdABs(usd: number, tc: TipoDeCambio): number {
  const centavosPorDolar = Math.round(tc.bobPorUsd * 100);
  return Math.round((usd * centavosPorDolar) / 100);
}

export type PlanCalculado = {
  /** En la moneda de la unidad. */
  precio: number;
  inicial: number;
  /** precio − inicial */
  saldo: number;
  /** saldo + recargo */
  financiado: number;
  cuotas: number;
  /** Redondeada HACIA ARRIBA a la unidad: nunca se cotiza de menos. */
  cuota: number;
  /** inicial + cuota × cuotas */
  total: number;
};

/** El plan de pagos de una unidad. Montos enteros en su moneda. */
export function planDePagos(precio: number, plan: PlanPreventa): PlanCalculado {
  const p = Math.round(precio);
  const inicial = Math.round((p * plan.inicialPct) / 100);
  const saldo = p - inicial;
  const financiado = Math.round(saldo * (1 + plan.recargoPct / 100));
  const cuota = saldo > 0 ? Math.ceil(financiado / plan.cuotas) : 0;
  return {
    precio: p,
    inicial,
    saldo,
    financiado,
    cuotas: plan.cuotas,
    cuota,
    total: inicial + cuota * plan.cuotas,
  };
}

const DOS_DECIMALES = new Intl.NumberFormat("es-BO", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** «11,90» */
export function formatTc(tc: TipoDeCambio): string {
  return DOS_DECIMALES.format(tc.bobPorUsd);
}

/** «30/11» en la zona del negocio. */
export function fechaCorta(iso: string, timeZone: string = TZ_POR_DEFECTO): string {
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return "—";
  return new Intl.DateTimeFormat("es-BO", {
    day: "2-digit",
    month: "2-digit",
    timeZone,
  }).format(fecha);
}

/** «TC 11,90 (BCB oficial, 30/11)» */
export function textoTc(tc: TipoDeCambio, timeZone: string = TZ_POR_DEFECTO): string {
  return `TC ${formatTc(tc)} (${FUENTE_TC_LABELS[tc.fuente]}, ${fechaCorta(tc.fijadoEn, timeZone)})`;
}

/** El equivalente en Bs de un monto de una unidad, o null si no aplica. */
export function equivalenteBs(
  monto: number,
  currency: string,
  tc: TipoDeCambio | null | undefined,
  ahora: Date
): number | null {
  if (currency !== "USD" || !tcVigente(tc, ahora)) return null;
  return usdABs(monto, tc);
}

/** «$39.600 USD (Bs 471.240)» o solo «$39.600 USD». */
function bimoneda(monto: number, currency: string, tc: TipoDeCambio | null, ahora: Date): string {
  const bs = equivalenteBs(monto, currency, tc, ahora);
  const base = formatPrice(monto, currency);
  return bs === null ? base : `${base} (${formatPrice(bs, "BOB")})`;
}

/**
 * Lo que se agrega a la línea de una unidad en el catálogo del agente:
 * el equivalente en Bs y el plan de preventa, ya calculados.
 * `[]` si no hay nada que agregar.
 */
export function partesDePrecio(
  unidad: UnidadCotizable,
  precios: Precios,
  ahora: Date
): string[] {
  const precio = Number(unidad.price);
  if (!Number.isFinite(precio) || precio <= 0) return [];
  const partes: string[] = [];
  const bs = equivalenteBs(precio, unidad.currency, precios.tc, ahora);
  if (bs !== null) partes.push(`≈ ${formatPrice(bs, "BOB")}`);
  if (precios.plan) {
    const p = planDePagos(precio, precios.plan);
    const tc = precios.tc;
    if (p.saldo > 0) {
      partes.push(
        `plan preventa: inicial ${precios.plan.inicialPct}% ${bimoneda(p.inicial, unidad.currency, tc, ahora)}` +
          ` + ${p.cuotas} cuotas de ${bimoneda(p.cuota, unidad.currency, tc, ahora)} hasta la entrega`
      );
    }
  }
  return partes;
}

/**
 * La regla de montos para el encabezado del catálogo, o null si la
 * desarrolladora no cargó ni cambio ni plan (allok y el resto no cambian).
 */
export function reglaDeMontos(
  precios: Precios,
  ahora: Date,
  timeZone: string = TZ_POR_DEFECTO
): string | null {
  if (!precios.tc && !precios.plan) return null;
  const reglas: string[] = [
    "MONTOS: cita solo los montos que aparecen aquí (precio, su equivalente en Bs y el plan de preventa) o en el conocimiento. Nunca conviertas, sumes ni calcules montos tú.",
  ];
  if (tcVigente(precios.tc, ahora)) {
    reglas.push(
      `Los bolivianos están calculados con el cambio que fijó la desarrolladora: ${textoTc(precios.tc, timeZone)}. Si el cliente propone otro cambio, no lo aceptes: pásalo a una persona.`
    );
  } else if (precios.tc) {
    reglas.push(
      "El tipo de cambio venció: da los precios solo en dólares y, si piden el monto en bolivianos, di que un asesor confirma el cambio del día y pásalo."
    );
  }
  if (precios.plan) {
    reglas.push(
      "Si el cliente pide otra cuota inicial u otro número de cuotas, no lo calcules: dile que un asesor le prepara la cotización exacta y pásalo."
    );
  }
  return reglas.join(" ");
}

/**
 * Todos los montos que el agente puede citar sobre estas unidades, en su
 * moneda y en Bs: precio, inicial, saldo, cuota, total y el cambio mismo.
 * El cortafuegos compara contra esta lista.
 */
export function montosCitables(
  unidades: UnidadCotizable[],
  precios: Precios,
  ahora: Date
): number[] {
  const out = new Set<number>();
  const tc = tcVigente(precios.tc, ahora) ? precios.tc : null;
  if (tc) out.add(tc.bobPorUsd);
  for (const u of unidades) {
    const precio = Number(u.price);
    if (!Number.isFinite(precio) || precio <= 0) continue;
    const agregar = (monto: number) => {
      out.add(monto);
      const bs = equivalenteBs(monto, u.currency, tc, ahora);
      if (bs !== null) out.add(bs);
    };
    agregar(Math.round(precio));
    if (precios.plan) {
      const p = planDePagos(precio, precios.plan);
      agregar(p.inicial);
      agregar(p.saldo);
      agregar(p.financiado);
      agregar(p.cuota);
      agregar(p.total);
    }
  }
  return [...out];
}
