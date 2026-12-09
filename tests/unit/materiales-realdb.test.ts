import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Fork — materiales del agente (`server/agencia/materiales.ts`) contra
 * Postgres de verdad (se salta sin `REALDB_TEST_DATABASE_URL`): subir, que
 * viajen en el perfil del cerebro, mandarlos por `POST
 * /api/bot/materials/send` a una conversación de prueba sin tocar WhatsApp,
 * no duplicarlos en un reintento, verlos en «Escríbele como cliente» y
 * borrarlos.
 */

const REALDB_URL = process.env.REALDB_TEST_DATABASE_URL;
const describeReal = REALDB_URL ? describe : describe.skip;

const SFX = Date.now().toString(36);
const ORG = `org_mat_${SFX}`;
const KEY = "clave-de-servicio-larga-0123456789abcdef";

vi.mock("@/server/bot/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/bot/auth")>();
  return { ...actual, resolveInstanceOrg: async () => ORG };
});

// PNG de 1×1: lo justo para que sea una imagen de verdad.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

type Mod = {
  db: ReturnType<typeof import("@/lib/db").getDb>;
  schema: typeof import("@/lib/db").schema;
  eq: typeof import("drizzle-orm").eq;
  ids: typeof import("@/lib/db/ids");
  mat: typeof import("@/server/agencia/materiales") & typeof import("@/server/agencia/materiales-envio");
};
let m: Mod;

async function conversacion(over: { isTest?: boolean; aiEnabled?: boolean } = {}) {
  const contactId = m.ids.newId("contact");
  const conversationId = m.ids.newId("conversation");
  await m.db.insert(m.schema.contact).values({
    id: contactId,
    organizationId: ORG,
    waIdentity: `mat${SFX}${Math.random().toString(36).slice(2, 8)}`,
    name: "Lucía",
  });
  await m.db.insert(m.schema.conversation).values({
    id: conversationId,
    organizationId: ORG,
    contactId,
    isTest: over.isTest ?? true,
    aiEnabled: over.aiEnabled ?? true,
    lastInboundAt: new Date(),
  });
  return conversationId;
}

function enviar(body: unknown): Promise<Response> {
  return import("@/app/api/bot/materials/send/route").then(({ POST }) =>
    POST(
      new Request("http://localhost/api/bot/materials/send", {
        method: "POST",
        headers: { "x-api-key": KEY, "content-type": "application/json" },
        body: JSON.stringify(body),
      })
    )
  );
}

describeReal("materiales del agente — Postgres real", { timeout: 30_000 }, () => {
  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: REALDB_URL,
      APP_BASE_URL: "http://localhost:3999",
      BETTER_AUTH_SECRET: "x".repeat(32),
      ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
      META_WEBHOOK_VERIFY_TOKEN: "mat-verify",
      META_APP_SECRET: "mat-secret",
      META_GRAPH_BASE_URL: "http://graph.invalid",
      MEDIA_DIR: mkdtempSync(path.join(tmpdir(), "mat-")),
      BOT_API_KEY: KEY,
      NEA_DISPATCH_URL: "http://nea.invalid/dispatch",
    });
    const { resetEnvCacheForTests } = await import("@/lib/env");
    resetEnvCacheForTests();
    const dbMod = await import("@/lib/db");
    m = {
      db: dbMod.getDb(),
      schema: dbMod.schema,
      eq: (await import("drizzle-orm")).eq,
      ids: await import("@/lib/db/ids"),
      mat: { ...(await import("@/server/agencia/materiales")), ...(await import("@/server/agencia/materiales-envio")) },
    };
    await m.db.insert(m.schema.organization).values({ id: ORG, name: ORG, slug: ORG });
    await m.db.insert(m.schema.agentProfile).values({
      id: m.ids.newId("agentProfile"),
      organizationId: ORG,
      enabled: true,
      name: "Asistente",
      updatedAt: new Date("2026-01-01T00:00:00Z"),
    });
  }, 60_000);

  afterAll(async () => {
    await m.db.delete(m.schema.organization).where(m.eq(m.schema.organization.id, ORG));
  });

  it("rechaza lo que WhatsApp no muestra y lo que pesa de más", async () => {
    await expect(
      m.mat.crearMaterial(ORG, {
        file: { data: Buffer.from("hola"), mimeType: "text/plain" },
        title: "Nota",
        whenToSend: "nunca",
      })
    ).rejects.toMatchObject({ code: "unsupported_type" });
    await expect(
      m.mat.crearMaterial(ORG, {
        file: { data: Buffer.alloc(5 * 1024 * 1024 + 1), mimeType: "image/png" },
        title: "Grande",
        whenToSend: "nunca",
      })
    ).rejects.toMatchObject({ code: "too_large" });
  });

  it("sube, viaja en el perfil del cerebro, se manda a una prueba sin WhatsApp y no se duplica", async () => {
    const material = await m.mat.crearMaterial(ORG, {
      file: { data: PNG, mimeType: "image/png", fileName: "oferta.png" },
      title: "Oferta de diciembre",
      whenToSend: "Cuando pregunten por la preventa de diciembre",
      caption: "La oferta vigente de diciembre",
    });
    expect(material.kind).toBe("image");

    // La prueba del Laboratorio anterior ya no cubre este contenido.
    const perfil = await m.db
      .select({ updatedAt: m.schema.agentProfile.updatedAt })
      .from(m.schema.agentProfile)
      .where(m.eq(m.schema.agentProfile.organizationId, ORG));
    expect(+perfil[0]!.updatedAt).toBeGreaterThan(+new Date("2026-01-02T00:00:00Z"));

    const { buildBotProfile } = await import("@/server/bot/profile");
    const bot = await buildBotProfile(ORG);
    expect(bot?.materials).toEqual([
      {
        id: material.id,
        title: "Oferta de diciembre",
        whenToSend: "Cuando pregunten por la preventa de diciembre",
        kind: "image",
      },
    ]);

    const cv = await conversacion();
    const first = await enviar({ conversationId: cv, materialId: material.id, dispatchId: "dsp_1", seq: 1 });
    expect(first.status).toBe(200);
    const sent = (await first.json()) as { messageId: string; duplicate?: boolean };
    expect(sent.duplicate).toBeUndefined();

    const retry = await enviar({ conversationId: cv, materialId: material.id, dispatchId: "dsp_1", seq: 1 });
    expect(await retry.json()).toEqual({ messageId: sent.messageId, duplicate: true });

    const out = await m.db
      .select({ message: m.schema.message, asset: m.schema.mediaAsset })
      .from(m.schema.message)
      .innerJoin(m.schema.mediaAsset, m.eq(m.schema.message.mediaAssetId, m.schema.mediaAsset.id))
      .where(m.eq(m.schema.message.conversationId, cv));
    expect(out).toHaveLength(1);
    expect(out[0]!.message).toMatchObject({
      id: sent.messageId,
      direction: "out",
      type: "image",
      text: null,
      origin: "ai",
      aiGenerated: true,
      waMessageId: null,
    });
    // Copia propia: borrar el material no rompe el hilo.
    expect(out[0]!.asset.id).not.toBe(material.mediaAssetId);
    expect(out[0]!.asset).toMatchObject({ fileName: "Oferta de diciembre", caption: "La oferta vigente de diciembre" });
  });

  it("la IA en pausa no manda nada, y un material apagado o ajeno es 404", async () => {
    const [material] = await m.mat.listarMateriales(ORG);
    const pausada = await conversacion({ aiEnabled: false });
    const r1 = await enviar({ conversationId: pausada, materialId: material!.id });
    expect(r1.status).toBe(409);
    expect(((await r1.json()) as { error: { code: string } }).error.code).toBe("ai_paused");

    const cv = await conversacion();
    const r2 = await enviar({ conversationId: cv, materialId: "amat_no_existe" });
    expect(r2.status).toBe(404);

    expect(await m.mat.actualizarMaterial(ORG, material!.id, { enabled: false })).toBe(true);
    expect(await m.mat.materialesParaElAgente(ORG)).toEqual([]);
    const r3 = await enviar({ conversationId: cv, materialId: material!.id });
    expect(r3.status).toBe(404);
    expect(((await r3.json()) as { error: { code: string } }).error.code).toBe("material_not_found");
    await m.mat.actualizarMaterial(ORG, material!.id, { enabled: true });
  });

  it("«Escríbele como cliente» muestra la imagen que mandó el agente", async () => {
    const [material] = await m.mat.listarMateriales(ORG);
    const { getChatPrueba, CHAT_PRUEBA_IDENTITY } = await import("@/server/agencia/chat-prueba");
    await getChatPrueba(ORG); // crea el contacto de prueba
    const contact = await m.db
      .select({ id: m.schema.contact.id })
      .from(m.schema.contact)
      .where(m.eq(m.schema.contact.waIdentity, CHAT_PRUEBA_IDENTITY));
    const conversationId = m.ids.newId("conversation");
    await m.db.insert(m.schema.conversation).values({
      id: conversationId,
      organizationId: ORG,
      contactId: contact.find(Boolean)!.id,
      isTest: true,
      aiEnabled: true,
    });
    await m.db.insert(m.schema.message).values({
      id: m.ids.newId("message"),
      organizationId: ORG,
      conversationId,
      direction: "in",
      type: "text",
      text: "¿Cuál es la oferta?",
      status: "delivered",
      createdAt: new Date(Date.now() - 5000),
    });
    await m.mat.enviarMaterial({
      organizationId: ORG,
      conversation: { id: conversationId, isTest: true },
      materialId: material!.id,
    });
    const chat = await getChatPrueba(ORG);
    expect(chat.lines.map((l) => [l.from, l.text, Boolean(l.imageAssetId)])).toEqual([
      ["cliente", "¿Cuál es la oferta?", false],
      ["agente", "Oferta de diciembre", true],
    ]);
  });

  it("en un chat real lo sube a WhatsApp y lo manda como IA; si Meta falla, no deja saliente fallido", async () => {
    const [material] = await m.mat.listarMateriales(ORG);
    const { saveCredentials } = await import("@/server/whatsapp/credentials");
    await saveCredentials({ organizationId: ORG, wabaId: "waba_1", phoneNumberId: "pn_1", token: "tok-falso" });
    const contactId = m.ids.newId("contact");
    await m.db.insert(m.schema.contact).values({
      id: contactId,
      organizationId: ORG,
      waIdentity: `59170000${SFX.slice(-3)}`,
      phone: "59170000001",
      name: "Diego",
    });
    const cv = m.ids.newId("conversation");
    await m.db.insert(m.schema.conversation).values({
      id: cv,
      organizationId: ORG,
      contactId,
      isTest: false,
      aiEnabled: true,
      lastInboundAt: new Date(),
    });

    const llamadas: { url: string; body: unknown }[] = [];
    let fallarEnvio = false;
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!url.startsWith("http://graph.invalid")) return realFetch(input, init);
      if (url.endsWith("/pn_1/media")) {
        llamadas.push({ url, body: "form" });
        return Response.json({ id: "wamedia_1" });
      }
      const body = JSON.parse(String(init?.body ?? "{}"));
      llamadas.push({ url, body });
      if (fallarEnvio) return Response.json({ error: { message: "caído" } }, { status: 500 });
      return Response.json({ messages: [{ id: `wamid.${llamadas.length}` }] });
    });
    try {
      const ok = await enviar({ conversationId: cv, materialId: material!.id, dispatchId: "dsp_real", seq: 1 });
      expect(ok.status).toBe(200);
      const { messageId } = (await ok.json()) as { messageId: string };
      const envio = llamadas.find((l) => l.url.endsWith("/pn_1/messages"));
      expect(envio?.body).toMatchObject({
        to: "59170000001",
        type: "image",
        image: { id: "wamedia_1", caption: "La oferta vigente de diciembre" },
      });
      const rows = await m.db.select().from(m.schema.message).where(m.eq(m.schema.message.id, messageId));
      expect(rows[0]).toMatchObject({ origin: "ai", aiGenerated: true, type: "image", status: "pending" });
      expect(rows[0]!.waMessageId).toMatch(/^wamid\./);

      // Reintento del mismo despacho: no vuelve a tocar Graph.
      const antes = llamadas.length;
      const again = await enviar({ conversationId: cv, materialId: material!.id, dispatchId: "dsp_real", seq: 1 });
      expect(((await again.json()) as { duplicate?: boolean }).duplicate).toBe(true);
      expect(llamadas.length).toBe(antes);

      fallarEnvio = true;
      const caido = await enviar({ conversationId: cv, materialId: material!.id, dispatchId: "dsp_real2", seq: 1 });
      expect(caido.status).toBe(502);
      // Sin saliente de IA `failed`: el chat conserva solo el envío bueno.
      const deEsteChat = await m.db
        .select({ status: m.schema.message.status })
        .from(m.schema.message)
        .where(m.eq(m.schema.message.conversationId, cv));
      expect(deEsteChat.map((r) => r.status)).toEqual(["pending"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("borrar quita el material del perfil y del disco, sin tocar los envíos", async () => {
    const [material] = await m.mat.listarMateriales(ORG);
    expect(await m.mat.borrarMaterial(ORG, material!.id)).toBe(true);
    expect(await m.mat.listarMateriales(ORG)).toEqual([]);
    const { buildBotProfile } = await import("@/server/bot/profile");
    expect((await buildBotProfile(ORG))?.materials).toEqual([]);
    expect(await m.mat.borrarMaterial(ORG, material!.id)).toBe(false);
    const enviados = await m.db
      .select({ id: m.schema.message.id, mediaAssetId: m.schema.message.mediaAssetId })
      .from(m.schema.message)
      .where(m.eq(m.schema.message.organizationId, ORG));
    expect(enviados.filter((e) => e.mediaAssetId).length).toBeGreaterThan(0);
  });
});
