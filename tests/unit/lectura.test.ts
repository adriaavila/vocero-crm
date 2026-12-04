import { describe, expect, it } from "vitest";
import {
  CLAVE_AL,
  CLAVE_PASO,
  etapaPorLectura,
  fichaDeLectura,
  fichaSinLectura,
  lecturaDeFicha,
  lecturaSchema,
  transcriptoLectura,
} from "@/lib/lectura";
import { aiMockCompletion } from "@/server/dev/ai-mock";
import { lecturaInstruccion } from "@/lib/lectura";

const STAGES = [
  { id: "nuevo", name: "Nuevo", kind: "open" },
  { id: "contactado", name: "Contactado", kind: "open" },
  { id: "visita", name: "Visita por coordinar", kind: "open" },
  { id: "negociacion", name: "Negociación", kind: "open" },
  { id: "ganado", name: "Ganado", kind: "won" },
  { id: "perdido", name: "Perdido", kind: "lost" },
];

describe("lectura — esquema", () => {
  it("vacía lo inválido en vez de tirar la lectura", () => {
    const r = lecturaSchema.parse({ resumen: 5, intencion: "comprar_ya", casa: null, siguiente_paso: "  Llamar \n hoy ", dijo: "x" });
    expect(r).toEqual({ resumen: "", intencion: "sin_datos", casa: "", siguiente_paso: "Llamar hoy", dijo: "x" });
  });

  it("recorta lo que se pasa de largo", () => {
    expect(lecturaSchema.parse({ resumen: "a".repeat(999) }).resumen).toHaveLength(240);
  });
});

describe("lectura — transcripto", () => {
  it("es null si el cliente no dijo nada legible", () => {
    expect(transcriptoLectura([{ direction: "out", text: "Hola" }, { direction: "in", text: null, type: "sticker" }])).toBeNull();
  });

  it("usa la transcripción de un audio y marca quién habla", () => {
    const t = transcriptoLectura([
      { direction: "in", text: null, transcript: "Quiero visitar la casa", type: "audio" },
      { direction: "out", text: "Claro, ¿el sábado?" },
    ]);
    expect(t).toBe("Cliente: Quiero visitar la casa\nNegocio: Claro, ¿el sábado?");
  });
});

describe("lectura — ficha", () => {
  const lectura = lecturaSchema.parse({
    resumen: "Busca casa de 3 dormitorios.",
    intencion: "quiere_visitar",
    casa: "Casa V2",
    siguiente_paso: "Llamarlo",
    dijo: "¿Puedo ir a verla el sábado?",
  });

  it("un campo vacío borra el anterior", () => {
    const patch = fichaDeLectura({ ...lectura, siguiente_paso: "" }, 123);
    expect(patch[CLAVE_PASO]).toBeNull();
    expect(patch[CLAVE_AL]).toBe(123);
  });

  it("la vista sale de la ficha y marca al que hay que llamar", () => {
    const vista = lecturaDeFicha(fichaDeLectura(lectura, 123));
    expect(vista).toMatchObject({ caliente: true, intencionLabel: "Quiere visitar", casa: "Casa V2", paso: "Llamarlo", leidoAl: 123 });
  });

  it("sin lectura, o con una sin contenido, no hay vista", () => {
    expect(lecturaDeFicha({ presupuesto: 100 })).toBeNull();
    expect(lecturaDeFicha(fichaDeLectura(lecturaSchema.parse({}), 1))).toBeNull();
  });

  it("la ficha editable no enseña las claves de la lectura", () => {
    expect(fichaSinLectura({ presupuesto: 100, ...fichaDeLectura(lectura, 1) })).toEqual({ presupuesto: 100 });
  });
});

describe("lectura — embudo", () => {
  it("pidió visitar: va a la etapa que se llama como una visita", () => {
    expect(etapaPorLectura("quiere_visitar", STAGES, "nuevo")).toBe("visita");
  });

  it("sin etapa de visita, a la última abierta", () => {
    const sin = STAGES.filter((s) => s.id !== "visita");
    expect(etapaPorLectura("quiere_visitar", sin, "nuevo")).toBe("negociacion");
  });

  it("preguntó el precio en la primera etapa: pasa a la segunda, y no más", () => {
    expect(etapaPorLectura("pide_precio", STAGES, "nuevo")).toBe("contactado");
    expect(etapaPorLectura("pide_plan_pago", STAGES, "contactado")).toBeNull();
  });

  it("nunca retrocede", () => {
    expect(etapaPorLectura("quiere_visitar", STAGES, "negociacion")).toBeNull();
    expect(etapaPorLectura("quiere_visitar", STAGES, "visita")).toBeNull();
  });

  it("no toca un trato ganado o perdido, ni pierde a nadie", () => {
    expect(etapaPorLectura("quiere_visitar", STAGES, "ganado")).toBeNull();
    expect(etapaPorLectura("quiere_visitar", STAGES, "perdido")).toBeNull();
    expect(etapaPorLectura("no_interesado", STAGES, "nuevo")).toBeNull();
    expect(etapaPorLectura("sin_datos", STAGES, "nuevo")).toBeNull();
  });
});

describe("lectura — ai-mock", () => {
  const leer = (transcripto: string) =>
    lecturaSchema.parse(
      JSON.parse(
        aiMockCompletion([
          { role: "system", content: lecturaInstruccion() },
          { role: "user", content: `CONVERSACIÓN:\n${transcripto}\n\nResponde el JSON.` },
        ])
      )
    );

  it("reconoce el marcador y cita al cliente", () => {
    const r = leer("Cliente: Hola\nNegocio: Hola, ¿en qué te ayudo?\nCliente: Quisiera visitar la casa el sábado");
    expect(r.intencion).toBe("quiere_visitar");
    expect(r.dijo).toBe("Quisiera visitar la casa el sábado");
  });

  it("un saludo no es una intención", () => {
    expect(leer("Cliente: Hola").intencion).toBe("sin_datos");
  });
});
