import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Contra Postgres DE VERDAD (opcional, se salta sin `REALDB_TEST_DATABASE_URL`):
 * qué salientes cuentan como «ya dicho» para el mensaje repetido. Los filtros
 * viven en SQL, así que el mock de las pruebas de la ruta no los ve.
 *
 *   REALDB_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:PUERTO/db \
 *     pnpm exec vitest run tests/unit/guardia-repetido-realdb.test.ts
 */

const REALDB_URL = process.env.REALDB_TEST_DATABASE_URL;
const describeReal = REALDB_URL ? describe : describe.skip;

const SFX = Date.now().toString(36);
const ORG = `org_rep_${SFX}`;
const SALUDO =
  "¡Hola! Soy el asistente de SAMER 😊 Tenemos casas en Santorini y departamentos en Verona. ¿Qué buscas?";

describeReal("mensaje repetido — Postgres real", { timeout: 30_000 }, () => {
  let db: ReturnType<typeof import("@/lib/db").getDb>;
  let schema: typeof import("@/lib/db").schema;
  let newId: typeof import("@/lib/db/ids").newId;
  let revisarSalidaDe: typeof import("@/server/agencia/guardia-salida").revisarSalidaDe;
  let n = 0;

  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: REALDB_URL,
      APP_BASE_URL: "http://localhost:3999",
      BETTER_AUTH_SECRET: "x".repeat(32),
      ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
      META_WEBHOOK_VERIFY_TOKEN: "rep-verify",
    });
    (await import("@/lib/env")).resetEnvCacheForTests();
    const dbMod = await import("@/lib/db");
    db = dbMod.getDb();
    schema = dbMod.schema;
    newId = (await import("@/lib/db/ids")).newId;
    revisarSalidaDe = (await import("@/server/agencia/guardia-salida")).revisarSalidaDe;
    await db.insert(schema.organization).values({ id: ORG, name: ORG, slug: ORG });
  }, 60_000);

  afterAll(async () => {
    const { eq } = await import("drizzle-orm");
    await db.delete(schema.organization).where(eq(schema.organization.id, ORG));
  });

  /** Conversación con el saludo ya enviado `haceMs` atrás, con lo que se le pase. */
  async function conSaludo(saludo: Partial<typeof schema.message.$inferInsert>, haceMs = 60_000) {
    const contactId = newId("contact");
    const conversationId = newId("conversation");
    await db.insert(schema.contact).values({ id: contactId, organizationId: ORG, name: "Rep", waIdentity: `5910000${++n}` });
    await db.insert(schema.conversation).values({ id: conversationId, organizationId: ORG, contactId });
    await db.insert(schema.message).values({
      id: newId("message"), organizationId: ORG, conversationId, direction: "out", type: "text",
      text: SALUDO, status: "sent", aiGenerated: true, origin: "ai", createdAt: new Date(Date.now() - haceMs),
      ...saludo,
    });
    return conversationId;
  }

  it("el saludo de la IA enviado hace un minuto cuenta: pasa a una persona", async () => {
    const conv = await conSaludo({});
    expect((await revisarSalidaDe(ORG, conv, SALUDO)).motivo).toBe("mensaje_repetido");
  });

  it("después de un /reset, el saludo de antes no cuenta", async () => {
    const conv = await conSaludo({});
    const out = await revisarSalidaDe(ORG, conv, SALUDO, { memoryResetAt: new Date(Date.now() - 1000) });
    expect(out).toMatchObject({ text: SALUDO, traspaso: null });
  });

  it("un envío que falló no cuenta: el cliente no lo vio", async () => {
    const conv = await conSaludo({ status: "failed" });
    expect((await revisarSalidaDe(ORG, conv, SALUDO)).motivo).toBeUndefined();
  });

  it("lo que mandó una persona del equipo no cuenta", async () => {
    const conv = await conSaludo({ origin: "operator", aiGenerated: false });
    expect((await revisarSalidaDe(ORG, conv, SALUDO)).motivo).toBeUndefined();
  });

  it("lo enviado hace más de 24 h no cuenta", async () => {
    const conv = await conSaludo({}, 25 * 60 * 60 * 1000);
    expect((await revisarSalidaDe(ORG, conv, SALUDO)).motivo).toBeUndefined();
  });

  it("otra organización no se mira", async () => {
    const conv = await conSaludo({});
    expect((await revisarSalidaDe("org_otra", conv, SALUDO)).motivo).toBeUndefined();
  });
});
