import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Upstream 077 — «Esperando a una persona» contra Postgres DE VERDAD
 * (opcional — se salta sin `REALDB_TEST_DATABASE_URL`):
 *
 *   REALDB_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:PUERTO/db \
 *     pnpm exec vitest run tests/unit/esperando-realdb.test.ts
 *
 * Lo que la pestaña, el cintillo y el aviso leen sale de `esperasDelNegocio`
 * (LA regla de `prioridades.ts`). Aquí: que la despedida de la IA al
 * traspasar no cuenta como respuesta, que la espera cuenta desde el PRIMER
 * mensaje sin respuesta, que una persona que contesta la saca, que la ventana
 * cerrada no cuenta, y que un negocio no ve lo de otro. Sin perfil de agente
 * (agente apagado, como SAMER hoy) todo cliente sin respuesta le toca a una
 * persona.
 */

const REALDB_URL = process.env.REALDB_TEST_DATABASE_URL;
const describeReal = REALDB_URL ? describe : describe.skip;

const SFX = Date.now().toString(36);
const ORG_A = `org_espA_${SFX}`;
const ORG_B = `org_espB_${SFX}`;
const MIN = 60_000;
const NOW = new Date();
const hace = (minutos: number) => new Date(NOW.getTime() - minutos * MIN);

type Msg = { dir: "in" | "out"; at: Date; ai?: boolean; status?: "sent" | "failed" };

type Mod = {
  db: ReturnType<typeof import("@/lib/db").getDb>;
  schema: typeof import("@/lib/db").schema;
  eq: typeof import("drizzle-orm").eq;
  ids: typeof import("@/lib/db/ids");
  estado: typeof import("@/server/agencia/estado");
};
let m: Mod;

let seq = 0;
async function conversacion(
  org: string,
  o: { msgs: Msg[]; handoffAt?: Date; aiEnabled?: boolean }
): Promise<string> {
  const n = ++seq;
  const contactId = `ct_esp_${SFX}_${n}`;
  const convId = `cv_esp_${SFX}_${n}`;
  const entrantes = o.msgs.filter((x) => x.dir === "in").map((x) => x.at.getTime());
  const todos = o.msgs.map((x) => x.at.getTime());
  await m.db.insert(m.schema.contact).values({
    id: contactId,
    organizationId: org,
    waIdentity: `5841${SFX}${n}`.slice(0, 20),
    name: `Cliente ${n}`,
  });
  await m.db.insert(m.schema.conversation).values({
    id: convId,
    organizationId: org,
    contactId,
    aiEnabled: o.aiEnabled ?? true,
    handoffAt: o.handoffAt ?? null,
    handoffReason: o.handoffAt ? "cliente" : null,
    lastInboundAt: entrantes.length ? new Date(Math.max(...entrantes)) : null,
    lastMessageAt: todos.length ? new Date(Math.max(...todos)) : null,
  });
  for (const msg of o.msgs) {
    await m.db.insert(m.schema.message).values({
      id: m.ids.newId("message"),
      organizationId: org,
      conversationId: convId,
      direction: msg.dir,
      type: "text",
      text: "hola",
      status: msg.status ?? (msg.dir === "in" ? "delivered" : "sent"),
      origin: msg.ai ? "ai" : "operator",
      aiGenerated: msg.ai ?? false,
      createdAt: msg.at,
      waTimestamp: msg.at,
    });
  }
  return convId;
}

describeReal("Esperando a una persona — Postgres real", { timeout: 30_000 }, () => {
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: REALDB_URL,
      APP_BASE_URL: "http://localhost:3999",
      BETTER_AUTH_SECRET: "x".repeat(32),
      ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
      META_WEBHOOK_VERIFY_TOKEN: "esperando-verify-token",
    });
    const { resetEnvCacheForTests } = await import("@/lib/env");
    resetEnvCacheForTests();
    const dbMod = await import("@/lib/db");
    const orm = await import("drizzle-orm");
    m = {
      db: dbMod.getDb(),
      schema: dbMod.schema,
      eq: orm.eq,
      ids: await import("@/lib/db/ids"),
      estado: await import("@/server/agencia/estado"),
    };
    for (const org of [ORG_A, ORG_B]) {
      await m.db.insert(m.schema.organization).values({ id: org, name: org, slug: org });
    }

    // Escribió tres veces y nadie contestó: espera desde el PRIMERO.
    ids.tresSeguidos = await conversacion(ORG_A, {
      msgs: [
        { dir: "in", at: hace(40) },
        { dir: "in", at: hace(30) },
        { dir: "in", at: hace(20) },
      ],
    });
    // La IA lo pasó a una persona con su despedida: sigue esperando.
    ids.despedida = await conversacion(ORG_A, {
      handoffAt: hace(17),
      aiEnabled: false,
      msgs: [
        { dir: "in", at: hace(25) },
        { dir: "out", at: hace(24), ai: true },
        { dir: "in", at: hace(18) },
        { dir: "out", at: hace(17), ai: true },
      ],
    });
    // Traspaso y una persona ya le contestó: no espera.
    ids.contestado = await conversacion(ORG_A, {
      handoffAt: hace(17),
      aiEnabled: false,
      msgs: [
        { dir: "in", at: hace(18) },
        { dir: "out", at: hace(17), ai: true },
        { dir: "out", at: hace(10) },
      ],
    });
    // Sin traspaso, la IA contestó: no espera.
    ids.iaContesto = await conversacion(ORG_A, {
      msgs: [
        { dir: "in", at: hace(18) },
        { dir: "out", at: hace(17), ai: true },
      ],
    });
    // Un saliente que falló no es respuesta.
    ids.fallo = await conversacion(ORG_A, {
      msgs: [
        { dir: "in", at: hace(12) },
        { dir: "out", at: hace(11), status: "failed" },
      ],
    });
    // Ventana de 24 h cerrada: ya no se le contesta sin plantilla.
    ids.ventanaCerrada = await conversacion(ORG_A, { msgs: [{ dir: "in", at: hace(25 * 60) }] });
    // De otro negocio.
    ids.otroNegocio = await conversacion(ORG_B, { msgs: [{ dir: "in", at: hace(30) }] });
  });

  afterAll(async () => {
    if (!m) return;
    for (const org of [ORG_A, ORG_B]) {
      await m.db.delete(m.schema.organization).where(m.eq(m.schema.organization.id, org));
    }
  });

  it("cuenta desde el primer mensaje sin respuesta, no desde el último", async () => {
    const esperas = await m.estado.esperasDelNegocio(ORG_A, NOW);
    const e = esperas.get(ids.tresSeguidos!);
    expect(e).toBeDefined();
    expect(Math.abs(Date.parse(e!.desde) - hace(40).getTime())).toBeLessThan(1000);
    // Hasta: 24 h desde el ÚLTIMO entrante.
    expect(Math.abs(Date.parse(e!.hasta) - (hace(20).getTime() + 24 * 60 * MIN))).toBeLessThan(1000);
  });

  it("la despedida de la IA al traspasar no cuenta como respuesta", async () => {
    const esperas = await m.estado.esperasDelNegocio(ORG_A, NOW);
    const e = esperas.get(ids.despedida!);
    expect(e).toBeDefined();
    // Desde el mensaje que la hizo escalar (la respuesta de la IA de antes sí cuenta).
    expect(Math.abs(Date.parse(e!.desde) - hace(18).getTime())).toBeLessThan(1000);
  });

  it("una persona que contesta, o la IA sin traspaso, la saca", async () => {
    const esperas = await m.estado.esperasDelNegocio(ORG_A, NOW);
    expect(esperas.has(ids.contestado!)).toBe(false);
    expect(esperas.has(ids.iaContesto!)).toBe(false);
  });

  it("un saliente fallido no es respuesta; la ventana cerrada no espera", async () => {
    const esperas = await m.estado.esperasDelNegocio(ORG_A, NOW);
    expect(esperas.has(ids.fallo!)).toBe(true);
    expect(esperas.has(ids.ventanaCerrada!)).toBe(false);
  });

  it("un negocio no ve lo de otro", async () => {
    const a = await m.estado.esperasDelNegocio(ORG_A, NOW);
    const b = await m.estado.esperasDelNegocio(ORG_B, NOW);
    expect(a.has(ids.otroNegocio!)).toBe(false);
    expect([...b.keys()]).toEqual([ids.otroNegocio]);
  });

  it("el punto del logotipo cuenta lo mismo que la pestaña", async () => {
    const esperas = await m.estado.esperasDelNegocio(ORG_A, NOW);
    const estado = await m.estado.getSystemState(ORG_A, true);
    expect(estado.waiting).toBe(esperas.size);
  });
});
