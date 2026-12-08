/**
 * Camino real de `contactosCsv` contra Postgres:
 *   REALDB_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:PUERTO/db pnpm exec vitest run tests/unit/exportar-contactos-realdb.test.ts
 * (la base ya migrada; escribe sus propias filas y las borra).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";

const URL_ = process.env.REALDB_TEST_DATABASE_URL;
const d = URL_ ? describe : describe.skip;

d("contactosCsv (BD real)", () => {
  const sql = postgres(URL_ ?? "postgres://x", { max: 1, onnotice: () => {} });
  const orgs: string[] = [];
  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: URL_,
      APP_BASE_URL: "http://localhost:3999",
      BETTER_AUTH_SECRET: "x".repeat(32),
      ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
      META_WEBHOOK_VERIFY_TOKEN: "exportar-verify-token",
    });
    const { resetEnvCacheForTests } = await import("@/lib/env");
    resetEnvCacheForTests();
  });
  afterAll(async () => {
    for (const id of orgs) await sql`delete from organization where id = ${id}`;
    await sql.end();
  });

  async function org(): Promise<string> {
    const id = `exp_${Math.random().toString(36).slice(2, 10)}`;
    orgs.push(id);
    await sql`insert into organization (id, name, slug) values (${id}, ${id}, ${id})`;
    return id;
  }

  async function contacto(orgId: string, name: string, opts: { identity?: string; archivado?: boolean; conversaciones?: boolean[] } = {}) {
    const id = `${orgId}_${name.replace(/\W/g, "").toLowerCase()}`;
    await sql`insert into contact (id, organization_id, wa_identity, phone, name, archived_at)
      values (${id}, ${orgId}, ${opts.identity ?? id}, ${opts.identity ? null : "5214620000000"}, ${name}, ${opts.archivado ? new Date() : null})`;
    for (const [i, isTest] of (opts.conversaciones ?? []).entries()) {
      await sql`insert into conversation (id, organization_id, contact_id, is_test) values (${`${id}_v${i}`}, ${orgId}, ${id}, ${isTest})`;
    }
    return id;
  }

  it("exporta a los clientes de verdad y deja fuera lo de prueba y lo de otros negocios", async () => {
    const { contactosCsv } = await import("@/server/agencia/exportar-contactos");
    const a = await org();
    const b = await org();
    const conEtapa = await contacto(a, "Cliente con chat", { conversaciones: [false] });
    await contacto(a, "Archivado sin chat", { archivado: true });
    await contacto(a, "Probo y escribio", { conversaciones: [true, false] });
    await contacto(a, "Persona del Laboratorio", { archivado: true, conversaciones: [true] });
    await contacto(a, "Tu prueba sin escribir", { identity: "prueba:dueno", archivado: true });
    await contacto(b, "Cliente de otro negocio", { conversaciones: [false] });
    const etapa = `${a}_stg`;
    await sql`insert into pipeline_stage (id, organization_id, name, position) values (${etapa}, ${a}, 'Interesado', 0)`;
    await sql`insert into lead (id, organization_id, contact_id, stage_id) values (${`${a}_lead`}, ${a}, ${conEtapa}, ${etapa})`;

    const filas = (await contactosCsv(a)).replace(/^﻿/, "").trim().split("\r\n");
    const nombres = filas.slice(1).map((f) => f.split(",")[0]);
    expect(nombres.sort()).toEqual(["Archivado sin chat", "Cliente con chat", "Probo y escribio"]);
    expect(filas.find((f) => f.startsWith("Cliente con chat"))).toContain(",Interesado,");
    expect(filas.find((f) => f.startsWith("Archivado sin chat"))?.endsWith(",Sí")).toBe(true);
  });
});
