import { describe, expect, it } from "vitest";
import {
  esAvisoDePago,
  fechaLegible,
  fusionarEstadoExterno,
  normalizarTelefono,
  parseFecha,
  parseListaCobros,
  PLANTILLA_RECORDATORIO,
  tocaRecordatorio,
  variablesRecordatorio,
} from "@/lib/cobros";
import { countVariables, validateBodyVariables } from "@/lib/templates";

const HOY = "2026-12-09";

describe("normalizarTelefono", () => {
  it("antepone el código de país a un número local de Bolivia", () => {
    expect(normalizarTelefono("70012345")).toBe("59170012345");
    expect(normalizarTelefono("700 123 45")).toBe("59170012345");
  });

  it("respeta un número internacional", () => {
    expect(normalizarTelefono("+591 70012345")).toBe("59170012345");
    expect(normalizarTelefono("0059170012345")).toBe("59170012345");
    expect(normalizarTelefono("59170012345")).toBe("59170012345");
  });

  it("quita el 0 de larga distancia con otro código de país", () => {
    expect(normalizarTelefono("0414 123 4567", "58")).toBe("584141234567");
  });

  it("rechaza números que no pueden ser reales", () => {
    expect(normalizarTelefono("")).toBeNull();
    expect(normalizarTelefono("123")).toBe(null);
    expect(normalizarTelefono("+1234567890123456")).toBeNull();
  });
});

describe("parseFecha", () => {
  it("acepta los formatos de siempre, día antes que mes", () => {
    expect(parseFecha("2026-12-10", HOY)).toBe("2026-12-10");
    expect(parseFecha("10/12/2026", HOY)).toBe("2026-12-10");
    expect(parseFecha("10-12-2026", HOY)).toBe("2026-12-10");
    expect(parseFecha("5/1/27", HOY)).toBe("2027-01-05");
    expect(parseFecha("10/12", HOY)).toBe("2026-12-10");
  });

  it("rechaza fechas que no existen", () => {
    expect(parseFecha("31/02/2026", HOY)).toBeNull();
    expect(parseFecha("mañana", HOY)).toBeNull();
    expect(parseFecha("", HOY)).toBeNull();
  });
});

describe("parseListaCobros", () => {
  it("lee una lista pegada de Excel (tabuladores) y salta el encabezado", () => {
    const texto = [
      "Nombre\tTeléfono\tConcepto\tMonto\tVence",
      "Ana Pérez\t70012345\tMensualidad diciembre\t350\t10/12/2026",
      "Luis Rojas\t+591 71122334\tMensualidad diciembre\t1.200,50\t2026-12-10",
    ].join("\n");
    const { filas, errores } = parseListaCobros(texto, { hoy: HOY });
    expect(errores).toEqual([]);
    expect(filas).toEqual([
      { nombre: "Ana Pérez", telefono: "59170012345", concepto: "Mensualidad diciembre", montoCents: 35000, venceEl: "2026-12-10" },
      { nombre: "Luis Rojas", telefono: "59171122334", concepto: "Mensualidad diciembre", montoCents: 120050, venceEl: "2026-12-10" },
    ]);
  });

  it("acepta punto y coma, y comas con coma decimal en el monto", () => {
    const texto = [
      "Ana; 70012345; Mensualidad; 350; 10/12/2026",
      "Luis, 71122334, Mensualidad, 350,50, 10/12/2026",
    ].join("\n");
    const { filas, errores } = parseListaCobros(texto, { hoy: HOY });
    expect(errores).toEqual([]);
    expect(filas.map((f) => f.montoCents)).toEqual([35000, 35050]);
  });

  it("informa cada línea mala sin frenar a las buenas", () => {
    const texto = [
      "Ana, 70012345, Mensualidad, 350, 10/12/2026",
      "Sin teléfono, 12, Mensualidad, 350, 10/12/2026",
      "Monto malo, 70012345, Mensualidad, gratis, 10/12/2026",
      "Fecha mala, 70012345, Mensualidad, 350, 31/02/2026",
      "Corta, 70012345",
    ].join("\n");
    const { filas, errores } = parseListaCobros(texto, { hoy: HOY });
    expect(filas).toHaveLength(1);
    expect(errores.map((e) => e.linea)).toEqual([2, 3, 4, 5]);
    expect(errores[0]!.motivo).toMatch(/Teléfono/);
    expect(errores[1]!.motivo).toMatch(/Monto/);
    expect(errores[2]!.motivo).toMatch(/Fecha/);
    expect(errores[3]!.motivo).toMatch(/columnas/);
  });
});

describe("esAvisoDePago", () => {
  it("una foto o un documento es un comprobante", () => {
    expect(esAvisoDePago({ texto: null, tipo: "image" })).toBe(true);
    expect(esAvisoDePago({ texto: "", tipo: "document" })).toBe(true);
  });

  it("reconoce los avisos de siempre", () => {
    for (const texto of ["Ya pagué", "ya pague la mensualidad", "Le transferí ayer", "ahí va el comprobante", "ya está pagado"]) {
      expect(esAvisoDePago({ texto, tipo: "text" })).toBe(true);
    }
  });

  it("no confunde una negación ni una pregunta cualquiera", () => {
    for (const texto of ["todavía no pagué", "aún no transferí", "¿a qué cuenta deposito?", "hola, ¿cuánto es?", ""]) {
      expect(esAvisoDePago({ texto, tipo: "text" })).toBe(false);
    }
  });
});

describe("tocaRecordatorio", () => {
  const ajustes = { diasAntes: 1, cadaDias: 3, maximo: 3 };
  const base = { estado: "pendiente" as const, venceEl: "2026-12-10", recordatorios: 0, ultimoDia: null };

  it("empieza diasAntes del vencimiento", () => {
    expect(tocaRecordatorio(base, ajustes, "2026-12-08")).toBe(false);
    expect(tocaRecordatorio(base, ajustes, "2026-12-09")).toBe(true);
    expect(tocaRecordatorio(base, ajustes, "2026-12-20")).toBe(true);
  });

  it("espera cadaDias entre avisos y respeta el máximo", () => {
    const avisado = { ...base, recordatorios: 1, ultimoDia: "2026-12-09" };
    expect(tocaRecordatorio(avisado, ajustes, "2026-12-11")).toBe(false);
    expect(tocaRecordatorio(avisado, ajustes, "2026-12-12")).toBe(true);
    expect(tocaRecordatorio({ ...avisado, recordatorios: 3 }, ajustes, "2026-12-30")).toBe(false);
  });

  it("nunca a un cobro reportado, pagado o anulado", () => {
    for (const estado of ["reportado", "pagado", "anulado"] as const) {
      expect(tocaRecordatorio({ ...base, estado }, ajustes, "2026-12-20")).toBe(false);
    }
  });
});

describe("plantilla y variables", () => {
  it("la plantilla recomendada es válida para Meta y usa las 4 variables", () => {
    expect(validateBodyVariables(PLANTILLA_RECORDATORIO.body)).toBeNull();
    expect(countVariables(PLANTILLA_RECORDATORIO.body)).toBe(4);
    expect(PLANTILLA_RECORDATORIO.category).toBe("UTILITY");
    expect(PLANTILLA_RECORDATORIO.body).not.toMatch(/mora|deuda|cobranza/i);
  });

  it("arma los valores en orden: primer nombre, concepto, monto, fecha", () => {
    const vars = variablesRecordatorio({
      nombre: "Ana Pérez",
      concepto: "Mensualidad diciembre",
      montoCents: 35000,
      moneda: "BOB",
      venceEl: "2026-12-10",
    });
    expect(vars[0]).toBe("Ana");
    expect(vars[1]).toBe("Mensualidad diciembre");
    expect(vars[2]).toMatch(/350/);
    expect(vars[3]).toBe("10/12/2026");
    expect(fechaLegible("2027-01-05")).toBe("05/01/2027");
  });
});

describe("variablesRecordatorio sin nombre", () => {
  it("no saluda a un número de teléfono", () => {
    const base = { concepto: "Mensualidad", montoCents: 100, moneda: "BOB", venceEl: "2026-12-10" };
    expect(variablesRecordatorio({ ...base, nombre: "59170012345" })[0]).toBe("cliente");
    expect(variablesRecordatorio({ ...base, nombre: "  " })[0]).toBe("cliente");
  });
});

describe("fusionarEstadoExterno", () => {
  it("la app de origen manda", () => {
    expect(fusionarEstadoExterno(null, "pendiente")).toBe("pendiente");
    expect(fusionarEstadoExterno("pendiente", "pagado")).toBe("pagado");
    expect(fusionarEstadoExterno("reportado", "pagado")).toBe("pagado");
    expect(fusionarEstadoExterno("pagado", "pendiente")).toBe("pendiente");
    expect(fusionarEstadoExterno("reportado", "anulado")).toBe("anulado");
  });

  it("no borra un aviso de pago que allá todavía no revisaron", () => {
    expect(fusionarEstadoExterno("reportado", "pendiente")).toBe("reportado");
  });
});
