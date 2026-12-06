import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Toda nota de voz del cliente se transcribe al llegar, con o sin agente.
 * Base, credenciales y proveedor van falsos: aquí se prueba qué se transcribe
 * y qué no.
 */

const filas: { message: unknown[]; asset: unknown[]; pendientes: unknown[] } = {
  message: [],
  asset: [],
  pendientes: [],
};
let consulta = 0;

function cadena(resultado: () => unknown[]) {
  const c: Record<string, unknown> = {};
  for (const k of ["from", "where", "orderBy"]) c[k] = () => c;
  c.limit = async () => resultado();
  return c;
}

vi.mock("@/lib/db", () => ({
  schema: {
    message: { organizationId: "o", id: "i", direction: "d", type: "t", transcript: "tr", mediaAssetId: "ma", createdAt: "c" },
    mediaAsset: { organizationId: "o", id: "i" },
  },
  getDb: () => ({
    select: () => {
      const n = consulta++;
      return cadena(() => {
        if (filas.pendientes.length && n === 0) return filas.pendientes;
        return n % 2 === 0 ? filas.message : filas.asset;
      });
    },
  }),
}));
vi.mock("@/server/ai/credentials", () => ({
  getAiRuntimeConfig: async () => ({ providers: {} }),
}));
const oirOVer = vi.fn(async () => "quiero una casa con un cuarto más");
const guardarTranscripcion = vi.fn(async (_o: string, _c: string, _m: unknown, t: string) => t);
vi.mock("@/server/agencia/oir-y-ver", () => ({ oirOVer, guardarTranscripcion }));

const { transcribirAudioEntrante } = await import("@/server/agencia/transcribir-al-llegar");

const audio = {
  id: "msg_1",
  organizationId: "org",
  conversationId: "cv_1",
  direction: "in",
  type: "audio",
  transcript: null,
  mediaAssetId: "ma_1",
};

beforeEach(() => {
  consulta = 0;
  filas.pendientes = [];
  filas.message = [audio];
  filas.asset = [{ id: "ma_1", kind: "audio" }];
  oirOVer.mockClear();
  guardarTranscripcion.mockClear();
});

describe("transcribirAudioEntrante", () => {
  it("transcribe y guarda la nota de voz de un cliente", async () => {
    await expect(transcribirAudioEntrante("org", "msg_1")).resolves.toBe("quiero una casa con un cuarto más");
    expect(oirOVer).toHaveBeenCalledOnce();
    expect(guardarTranscripcion).toHaveBeenCalledWith("org", "cv_1", audio, "quiero una casa con un cuarto más");
  });

  it("no vuelve a pagar una nota que ya tiene texto", async () => {
    filas.message = [{ ...audio, transcript: "ya estaba" }];
    await expect(transcribirAudioEntrante("org", "msg_1")).resolves.toBe("ya estaba");
    expect(oirOVer).not.toHaveBeenCalled();
  });

  it("no toca audios del negocio", async () => {
    filas.message = [{ ...audio, direction: "out" }];
    await expect(transcribirAudioEntrante("org", "msg_1")).resolves.toBeNull();
    expect(oirOVer).not.toHaveBeenCalled();
  });

  it("si el proveedor falla, deja el mensaje sin texto y no lanza", async () => {
    oirOVer.mockResolvedValueOnce(null as never);
    await expect(transcribirAudioEntrante("org", "msg_1")).resolves.toBeNull();
    expect(guardarTranscripcion).not.toHaveBeenCalled();
  });
});
