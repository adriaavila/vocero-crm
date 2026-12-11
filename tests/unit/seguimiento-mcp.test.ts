import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ getDb: () => ({}), schema: {} }));

import {
  atenderMcp,
  claveDeUrlValida,
  claveValida,
  linkWhatsApp,
  motivoDeSeguimiento,
  ordenarPendientes,
  quienHablo,
  seguimientoConfig,
  ultimos4,
  type Consultas,
  type Pendiente,
} from "@/server/agencia/seguimiento-mcp";
import { POST, GET } from "@/app/api/seguimiento/mcp/route";
import { POST as POST_URL, GET as GET_URL } from "@/app/api/seguimiento/mcp/[clave]/route";
import { agruparPorAnuncio, type FilaAnuncio } from "@/server/agencia/seguimiento-anuncios";
import { PeriodError } from "@/server/analytics/period";

const KEY = "k".repeat(32);

function req(body: unknown, headers: Record<string, string> = { authorization: `Bearer ${KEY}` }) {
  return new Request("http://localhost/api/seguimiento/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const fakeConsultas = (): Consultas & { calls: unknown[][] } => {
  const calls: unknown[][] = [];
  return {
    calls,
    pendientes: (async (...a: unknown[]) => {
      calls.push(["pendientes", ...a]);
      return { total: 0, pendientes: [] };
    }) as Consultas["pendientes"],
    conversacion: (async (...a: unknown[]) => {
      calls.push(["conversacion", ...a]);
      return a[1] === "ct_x" ? null : ({ contact_id: a[1] } as never);
    }) as Consultas["conversacion"],
    visitas: (async (...a: unknown[]) => {
      calls.push(["visitas", ...a]);
      return { zona_horaria: "America/La_Paz", visitas: [] };
    }) as Consultas["visitas"],
    resumen: (async (...a: unknown[]) => {
      calls.push(["resumen", ...a]);
      return { etapas: [] };
    }) as Consultas["resumen"],
    anuncios: (async (...a: unknown[]) => {
      calls.push(["anuncios", ...a]);
      return { desde: "2026-12-10", hasta: "2026-12-10", zona_horaria: "America/La_Paz", total_llegadas: 0, anuncios: [] };
    }) as Consultas["anuncios"],
  };
};

afterEach(() => vi.unstubAllEnvs());

describe("configuración y clave", () => {
  it("apagado sin variables o con clave corta", () => {
    vi.stubEnv("SEGUIMIENTO_MCP_KEY", "");
    vi.stubEnv("SEGUIMIENTO_MCP_ORG", "org_1");
    expect(seguimientoConfig()).toBeNull();
    vi.stubEnv("SEGUIMIENTO_MCP_KEY", "corta");
    expect(seguimientoConfig()).toBeNull();
    vi.stubEnv("SEGUIMIENTO_MCP_KEY", KEY);
    vi.stubEnv("SEGUIMIENTO_MCP_ORG", "");
    expect(seguimientoConfig()).toBeNull();
  });

  it("acepta Bearer y X-API-Key, rechaza otra clave", () => {
    vi.stubEnv("SEGUIMIENTO_MCP_KEY", KEY);
    expect(claveValida(req({}, { authorization: `Bearer ${KEY}` }))).toBe(true);
    expect(claveValida(req({}, { "x-api-key": KEY }))).toBe(true);
    expect(claveValida(req({}, { authorization: `Bearer ${"x".repeat(32)}` }))).toBe(false);
    expect(claveValida(req({}, {}))).toBe(false);
  });
});

describe("ruta", () => {
  it("404 con el módulo apagado", async () => {
    vi.stubEnv("SEGUIMIENTO_MCP_KEY", "");
    expect((await POST(req({ jsonrpc: "2.0", id: 1, method: "ping" }))).status).toBe(404);
    expect((await GET()).status).toBe(404);
  });

  it("401 sin la clave correcta, aunque traiga BOT_API_KEY", async () => {
    vi.stubEnv("SEGUIMIENTO_MCP_KEY", KEY);
    vi.stubEnv("SEGUIMIENTO_MCP_ORG", "org_1");
    vi.stubEnv("BOT_API_KEY", "b".repeat(32));
    const res = await POST(req({ jsonrpc: "2.0", id: 1, method: "ping" }, { "x-api-key": "b".repeat(32) }));
    expect(res.status).toBe(401);
  });

  it("ping, notificación 202, JSON roto 400 y lotes 400", async () => {
    vi.stubEnv("SEGUIMIENTO_MCP_KEY", KEY);
    vi.stubEnv("SEGUIMIENTO_MCP_ORG", "org_1");
    const ping = await POST(req({ jsonrpc: "2.0", id: 7, method: "ping" }));
    expect(ping.status).toBe(200);
    expect(await ping.json()).toEqual({ jsonrpc: "2.0", id: 7, result: {} });
    expect((await POST(req({ jsonrpc: "2.0", method: "notifications/initialized" }))).status).toBe(202);
    expect((await POST(req("{no es json"))).status).toBe(400);
    expect((await POST(req([{ jsonrpc: "2.0", id: 1, method: "ping" }]))).status).toBe(400);
    expect((await GET()).status).toBe(405);
  });
});

describe("protocolo MCP", () => {
  it("initialize devuelve la versión pedida y capacidades de herramientas", async () => {
    const r = (await atenderMcp(
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } },
      "org_1",
      fakeConsultas(),
    )) as { result: { protocolVersion: string; capabilities: { tools: object } } };
    expect(r.result.protocolVersion).toBe("2025-03-26");
    expect(r.result.capabilities.tools).toBeDefined();
  });

  it("tools/list solo trae herramientas de lectura", async () => {
    const r = (await atenderMcp({ jsonrpc: "2.0", id: 2, method: "tools/list" }, "org_1", fakeConsultas())) as {
      result: { tools: { name: string; annotations: { readOnlyHint: boolean } }[] };
    };
    const names = r.result.tools.map((t) => t.name);
    expect(names).toEqual([
      "pendientes_de_seguimiento",
      "conversacion",
      "visitas_proximas",
      "resumen_pipeline",
      "leads_por_anuncio",
    ]);
    expect(r.result.tools.every((t) => t.annotations.readOnlyHint)).toBe(true);
  });

  it("tools/call usa SIEMPRE la organización configurada y acota los argumentos", async () => {
    const c = fakeConsultas();
    await atenderMcp(
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "pendientes_de_seguimiento", arguments: { limite: 9999, horas_silencio: 0 } } },
      "org_1",
      c,
    );
    expect(c.calls[0]).toEqual(["pendientes", "org_1", { limite: 100, horasSilencio: 1 }]);
    await atenderMcp(
      { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "visitas_proximas", arguments: { dias: "3" } } },
      "org_1",
      c,
    );
    expect(c.calls[1]).toEqual(["visitas", "org_1", 3]);
  });

  it("contacto inexistente o sin id → isError, no excepción", async () => {
    const c = fakeConsultas();
    const a = (await atenderMcp(
      { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "conversacion", arguments: { contact_id: "ct_x" } } },
      "org_1",
      c,
    )) as { result: { isError?: boolean } };
    expect(a.result.isError).toBe(true);
    const b = (await atenderMcp(
      { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "conversacion", arguments: {} } },
      "org_1",
      c,
    )) as { result: { isError?: boolean } };
    expect(b.result.isError).toBe(true);
  });

  it("un fallo de la base se devuelve como isError sin detalles", async () => {
    const c = fakeConsultas();
    c.resumen = (async () => {
      throw new Error("connection refused 10.0.0.5");
    }) as Consultas["resumen"];
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = (await atenderMcp(
      { jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "resumen_pipeline" } },
      "org_1",
      c,
    )) as { result: { isError: boolean; content: { text: string }[] } };
    spy.mockRestore();
    expect(r.result.isError).toBe(true);
    expect(r.result.content[0]!.text).not.toContain("10.0.0.5");
  });

  it("método o herramienta desconocidos → error JSON-RPC", async () => {
    const a = (await atenderMcp({ jsonrpc: "2.0", id: 9, method: "resources/list" }, "org_1", fakeConsultas())) as {
      error: { code: number };
    };
    expect(a.error.code).toBe(-32601);
    const b = (await atenderMcp(
      { jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "enviar_mensaje" } },
      "org_1",
      fakeConsultas(),
    )) as { error: { code: number } };
    expect(b.error.code).toBe(-32602);
  });
});

describe("clave en la URL (conector de Claude)", () => {
  const URL_KEY = "u".repeat(32);
  const ctx = (clave: string) => ({ params: Promise.resolve({ clave }) });
  const reqUrl = (body: unknown) =>
    new Request("http://localhost/api/seguimiento/mcp/x", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("404 sin SEGUIMIENTO_MCP_URL_KEY aunque el módulo esté encendido", async () => {
    vi.stubEnv("SEGUIMIENTO_MCP_KEY", KEY);
    vi.stubEnv("SEGUIMIENTO_MCP_ORG", "org_1");
    vi.stubEnv("SEGUIMIENTO_MCP_URL_KEY", "");
    expect((await POST_URL(reqUrl({ jsonrpc: "2.0", id: 1, method: "ping" }), ctx(KEY))).status).toBe(404);
  });

  it("la clave de cabecera no sirve en la URL; la de URL sí; la equivocada da 404", async () => {
    vi.stubEnv("SEGUIMIENTO_MCP_KEY", KEY);
    vi.stubEnv("SEGUIMIENTO_MCP_ORG", "org_1");
    vi.stubEnv("SEGUIMIENTO_MCP_URL_KEY", URL_KEY);
    expect(claveDeUrlValida(KEY)).toBe(false);
    expect(claveDeUrlValida(URL_KEY)).toBe(true);
    expect((await POST_URL(reqUrl({ jsonrpc: "2.0", id: 1, method: "ping" }), ctx(KEY))).status).toBe(404);
    const ok = await POST_URL(reqUrl({ jsonrpc: "2.0", id: 1, method: "ping" }), ctx(URL_KEY));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ jsonrpc: "2.0", id: 1, result: {} });
    expect((await GET_URL(reqUrl({}), ctx(URL_KEY))).status).toBe(405);
  });

  it("apagado si falta el módulo aunque haya clave de URL", async () => {
    vi.stubEnv("SEGUIMIENTO_MCP_KEY", "");
    vi.stubEnv("SEGUIMIENTO_MCP_URL_KEY", URL_KEY);
    expect((await POST_URL(reqUrl({ jsonrpc: "2.0", id: 1, method: "ping" }), ctx(URL_KEY))).status).toBe(404);
  });
});

describe("leads por anuncio", () => {
  it("tools/call pasa las fechas y la organización configurada", async () => {
    const c = fakeConsultas();
    await atenderMcp(
      {
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: { name: "leads_por_anuncio", arguments: { desde: " 2026-12-10 ", hasta: "" } },
      },
      "org_1",
      c,
    );
    expect(c.calls[0]).toEqual(["anuncios", "org_1", { desde: "2026-12-10", hasta: null }]);
  });

  it("fechas inválidas → isError con el mensaje legible", async () => {
    const c = fakeConsultas();
    c.anuncios = (async () => {
      throw new PeriodError("Fechas inválidas: usa el formato AAAA-MM-DD");
    }) as Consultas["anuncios"];
    const r = (await atenderMcp(
      { jsonrpc: "2.0", id: 12, method: "tools/call", params: { name: "leads_por_anuncio", arguments: { desde: "ayer" } } },
      "org_1",
      c,
    )) as { result: { isError: boolean; content: { text: string }[] } };
    expect(r.result.isError).toBe(true);
    expect(r.result.content[0]!.text).toContain("AAAA-MM-DD");
  });

  it("agrupa por anuncio: llegadas, nuevos/volvieron, etapas, visitas", () => {
    const f = (o: Partial<FilaAnuncio>): FilaAnuncio => ({
      sourceId: "ad_A3",
      headline: "Alquiler pagado",
      contactoNuevo: true,
      etapa: "Nuevo",
      etapaTipo: "open",
      visitasAgendadas: 0,
      visitasRealizadas: 0,
      ...o,
    });
    const out = agruparPorAnuncio([
      f({}),
      f({ etapa: "Interesado", visitasAgendadas: 1 }),
      f({ etapa: "Interesado", contactoNuevo: false, visitasAgendadas: 2, visitasRealizadas: 1 }),
      f({ sourceId: "ad_B3", headline: null, etapa: null, etapaTipo: null }),
      f({ sourceId: "ad_B3", headline: "5 %", etapa: "Ganado", etapaTipo: "won" }),
    ]);
    expect(out.map((r) => r.anuncio_id)).toEqual(["ad_A3", "ad_B3"]);
    expect(out[0]).toEqual({
      anuncio_id: "ad_A3",
      titulo: "Alquiler pagado",
      llegadas: 3,
      nuevos: 2,
      volvieron: 1,
      por_etapa: { Nuevo: 1, Interesado: 2 },
      ganados: 0,
      perdidos: 0,
      con_visita_agendada: 2,
      con_visita_realizada: 1,
    });
    expect(out[1]!.titulo).toBe("5 %");
    expect(out[1]!.por_etapa).toEqual({ sin_etapa: 1, Ganado: 1 });
    expect(out[1]!.ganados).toBe(1);
  });
});

describe("reglas de seguimiento", () => {
  it("quién habló", () => {
    expect(quienHablo("in", "operator")).toBe("cliente");
    expect(quienHablo("out", "ai")).toBe("agente");
    expect(quienHablo("out", "manual")).toBe("persona");
    expect(quienHablo("out", "operator")).toBe("persona");
  });

  it("últimos 4 dígitos, nunca el teléfono completo", () => {
    expect(ultimos4("59178254440", "59178254440")).toBe("4440");
    expect(ultimos4(null, "bsuid:abc")).toBeNull();
  });

  it("wa_link abre el chat con el número; sin número, null", () => {
    expect(linkWhatsApp("+591 78254440", "59178254440")).toBe("https://wa.me/59178254440");
    expect(linkWhatsApp(null, "59170000001")).toBe("https://wa.me/59170000001");
    expect(linkWhatsApp(null, "bsuid:abc123")).toBeNull();
    expect(linkWhatsApp("123", "bsuid:x")).toBeNull();
  });

  const base = { hablante: "cliente" as const, iaAtiende: false, etapaTipo: "open", minutosDesdeUltimo: 5, horasSilencio: 24 };

  it("cliente esperando: ya si la IA está apagada; a los 30 min si la IA atiende", () => {
    expect(motivoDeSeguimiento(base)).toBe("cliente_espera");
    expect(motivoDeSeguimiento({ ...base, iaAtiende: true })).toBeNull();
    expect(motivoDeSeguimiento({ ...base, iaAtiende: true, minutosDesdeUltimo: 31 })).toBe("cliente_espera");
  });

  it("silencio después de nuestro último mensaje", () => {
    expect(motivoDeSeguimiento({ ...base, hablante: "persona", minutosDesdeUltimo: 23 * 60 })).toBeNull();
    expect(motivoDeSeguimiento({ ...base, hablante: "agente", minutosDesdeUltimo: 25 * 60 })).toBe("silencio");
  });

  it("ganados y perdidos no entran", () => {
    expect(motivoDeSeguimiento({ ...base, etapaTipo: "lost" })).toBeNull();
    expect(motivoDeSeguimiento({ ...base, etapaTipo: "won" })).toBeNull();
  });

  it("orden: espera > prioridad > más reciente", () => {
    const p = (o: Partial<Pendiente>): Pendiente =>
      ({ motivo: "silencio", prioridad: null, horas_desde_ultimo: 10, nombre: "x", ...o }) as Pendiente;
    const out = ordenarPendientes([
      p({ nombre: "baja", prioridad: "baja" }),
      p({ nombre: "alta-vieja", prioridad: "alta", horas_desde_ultimo: 90 }),
      p({ nombre: "espera", motivo: "cliente_espera" }),
      p({ nombre: "alta-nueva", prioridad: "alta", horas_desde_ultimo: 30 }),
    ]);
    expect(out.map((x) => x.nombre)).toEqual(["espera", "alta-nueva", "alta-vieja", "baja"]);
  });
});
