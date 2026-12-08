import { beforeEach, describe, expect, it, vi } from "vitest";
import { armarCsv, celdaCsv, fichaTexto } from "@/server/agencia/exportar-contactos";

// La primera importación de una ruta compila medio proyecto: con la máquina cargada pasa de 5 s.
vi.setConfig({ testTimeout: 30_000 });

/** Mi cuenta → Tus datos: los contactos en un CSV que se abre sin sorpresas y sin fórmulas ajenas. */

describe("celdaCsv", () => {
  it("un nombre con fórmula se muestra, no se ejecuta", () => {
    expect(celdaCsv('=HYPERLINK("http://x","clic")')).toBe(`"'=HYPERLINK(""http://x"",""clic"")"`);
    expect(celdaCsv("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(celdaCsv("-2+3")).toBe("'-2+3");
    expect(celdaCsv("+cmd|' /C calc'!A0")).toBe("'+cmd|' /C calc'!A0");
  });

  it("un teléfono sigue siendo un teléfono", () => {
    expect(celdaCsv("+5214621234567")).toBe("+5214621234567");
  });

  it("comas, comillas y saltos de línea van entre comillas", () => {
    expect(celdaCsv("Juan, el de la tienda")).toBe('"Juan, el de la tienda"');
    expect(celdaCsv('dijo "hola"')).toBe('"dijo ""hola"""');
    expect(celdaCsv("línea 1\nlínea 2")).toBe('"línea 1\nlínea 2"');
    expect(celdaCsv("Ana")).toBe("Ana");
  });
});

describe("fichaTexto", () => {
  it("clave: valor, sin los vacíos", () => {
    expect(fichaTexto(null)).toBe("");
    expect(fichaTexto({ tratamiento: "limpieza", presupuesto: 500, vacio: null, nada: "" })).toBe(
      "tratamiento: limpieza · presupuesto: 500"
    );
  });
});

describe("armarCsv", () => {
  it("BOM, encabezados, filas legibles y el alta en la zona del negocio", () => {
    const csv = armarCsv([
      {
        name: "Ana Muñoz",
        phone: "5214621234567",
        channel: "whatsapp",
        stage: "Cita agendada",
        source: "anuncio",
        notes: null,
        ficha: { tratamiento: "limpieza" },
        createdAt: new Date("2026-12-01T15:00:00Z"),
        archivedAt: null,
      },
      {
        name: "Luis",
        phone: null,
        channel: "instagram",
        stage: null,
        source: null,
        notes: "vino por la promo",
        ficha: null,
        // 22:30 del 2 en La Paz: en UTC ya es el 3.
        createdAt: new Date("2026-12-03T02:30:00Z"),
        archivedAt: new Date("2026-12-03T15:00:00Z"),
      },
    ], "America/La_Paz");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv.slice(1).split("\r\n")).toEqual([
      "Nombre,Teléfono,Canal,Etapa,Origen,Notas,Ficha,Alta,Archivado",
      "Ana Muñoz,+5214621234567,WhatsApp,Cita agendada,Anuncio,,tratamiento: limpieza,2026-12-01,",
      "Luis,,Instagram,,,vino por la promo,,2026-12-02,Sí",
      "",
    ]);
  });
});

const { requireSession, contactosCsv } = vi.hoisted(() => ({
  requireSession: vi.fn(),
  contactosCsv: vi.fn(async () => "\uFEFFNombre\r\n"),
}));
vi.mock("@/lib/auth/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/session")>()),
  requireSession,
}));
vi.mock("@/server/agencia/exportar-contactos", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agencia/exportar-contactos")>()),
  contactosCsv,
}));

describe("GET /api/exportar/contactos", () => {
  beforeEach(() => {
    requireSession.mockReset();
    contactosCsv.mockClear();
  });

  it("un miembro no descarga los teléfonos de todos", async () => {
    requireSession.mockResolvedValue({ userId: "u", organizationId: "org_1", role: "member" });
    const { GET } = await import("@/app/api/exportar/contactos/route");
    const res = await GET();
    expect(res.status).toBe(403);
    expect(contactosCsv).not.toHaveBeenCalled();
  });

  it("el dueño recibe un adjunto CSV de su organización", async () => {
    requireSession.mockResolvedValue({ userId: "u", organizationId: "org_1", role: "owner" });
    const { GET } = await import("@/app/api/exportar/contactos/route");
    const res = await GET();
    expect(res.status).toBe(200);
    expect(contactosCsv).toHaveBeenCalledWith("org_1");
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="contactos-\d{4}-\d{2}-\d{2}\.csv"$/);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
