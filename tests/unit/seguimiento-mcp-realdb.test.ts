/**
 * Consultas del MCP de seguimiento contra Postgres real:
 *   REALDB_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:PUERTO/db pnpm exec vitest run tests/unit/seguimiento-mcp-realdb.test.ts
 * (la base ya migrada; escribe sus propias filas y las borra).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";

const URL_ = process.env.REALDB_TEST_DATABASE_URL;
const d = URL_ ? describe : describe.skip;

d("seguimiento MCP (BD real)", () => {
  const sql = postgres(URL_ ?? "postgres://x", { max: 1, onnotice: () => {} });
  const sfx = Math.random().toString(36).slice(2, 8);
  const org = `seg_${sfx}`;
  const otra = `seg_otra_${sfx}`;
  const now = new Date();
  const hAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);

  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: URL_,
      APP_BASE_URL: "http://localhost:3999",
      BETTER_AUTH_SECRET: "x".repeat(32),
      ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
      META_WEBHOOK_VERIFY_TOKEN: "seg-verify-token",
    });
    const { resetEnvCacheForTests } = await import("@/lib/env");
    resetEnvCacheForTests();

    for (const o of [org, otra]) {
      await sql`insert into organization (id, name, slug) values (${o}, ${o}, ${o})`;
      await sql`insert into pipeline_stage (id, organization_id, name, position, kind) values
        (${`st_open_${o}`}, ${o}, 'Interesado', 1, 'open'),
        (${`st_lost_${o}`}, ${o}, 'Perdido', 9, 'lost')`;
    }
    await sql`insert into calendar_settings (id, organization_id, timezone, weekly_hours) values (${`cal_${org}`}, ${org}, 'America/La_Paz', ${sql.json({})})`;

    // [id, nombre, teléfono, etapa, prioridad, ia, último mensaje: [dir, origin, horas atrás]]
    const filas: [string, string, string, string, string | null, boolean, ["in" | "out", string, number]][] = [
      ["espera", "Ada", "59170000001", "open", "alta", false, ["in", "operator", 1]],
      ["silencio", "Maureen", "59170000002", "open", "media", true, ["out", "ai", 30]],
      ["reciente", "Vio", "59170000003", "open", "alta", true, ["out", "manual", 2]],
      ["perdido", "Pintor", "59170000004", "lost", null, false, ["in", "operator", 5]],
    ];
    for (const [k, name, phone, st, prio, ia, [dir, origin, h]] of filas) {
      const ct = `ct_${k}_${org}`;
      await sql`insert into contact (id, organization_id, wa_identity, phone, name, notes, ficha)
        values (${ct}, ${org}, ${phone}, ${phone}, ${name}, ${"Nota de " + name}, ${sql.json({ temperatura: "caliente" })})`;
      await sql`insert into lead (id, organization_id, contact_id, stage_id, priority)
        values (${`ld_${k}_${org}`}, ${org}, ${ct}, ${`st_${st}_${org}`}, ${prio})`;
      await sql`insert into conversation (id, organization_id, contact_id, ai_enabled, last_inbound_at, last_message_at)
        values (${`cv_${k}_${org}`}, ${org}, ${ct}, ${ia}, ${hAgo(h + 1)}, ${hAgo(h)})`;
      await sql`insert into message (id, organization_id, conversation_id, direction, origin, text, status, created_at)
        values (${`m1_${k}_${org}`}, ${org}, ${`cv_${k}_${org}`}, 'in', 'operator', 'Hola, precio?', 'delivered', ${hAgo(h + 1)}),
               (${`m2_${k}_${org}`}, ${org}, ${`cv_${k}_${org}`}, ${dir}, ${origin}, ${"Último de " + name}, 'delivered', ${hAgo(h)})`;
    }
    // Otra organización: jamás debe aparecer.
    await sql`insert into contact (id, organization_id, wa_identity, phone, name) values (${`ct_x_${otra}`}, ${otra}, '59179999999', '59179999999', 'Ajeno')`;
    await sql`insert into conversation (id, organization_id, contact_id, ai_enabled, last_message_at) values (${`cv_x_${otra}`}, ${otra}, ${`ct_x_${otra}`}, false, ${hAgo(1)})`;
    await sql`insert into message (id, organization_id, conversation_id, direction, text, status, created_at) values (${`m_x_${otra}`}, ${otra}, ${`cv_x_${otra}`}, 'in', 'hola', 'delivered', ${hAgo(1)})`;

    await sql`insert into booking (id, organization_id, kind, status, source, contact_id, duration_minutes, scheduled_at)
      values (${`bk1_${org}`}, ${org}, 'session', 'agendada', 'ai', ${`ct_silencio_${org}`}, 60, ${new Date(now.getTime() + 20 * 3_600_000)}),
             (${`bk2_${org}`}, ${org}, 'session', 'cancelada', 'manual', ${`ct_espera_${org}`}, 60, ${new Date(now.getTime() + 10 * 3_600_000)})`;
  });

  afterAll(async () => {
    await sql`delete from organization where id in (${org}, ${otra})`;
    await sql.end();
  });

  it("pendientes: espera primero, silencio después, sin perdidos ni otra organización", async () => {
    const { pendientesDeSeguimiento } = await import("@/server/agencia/seguimiento-mcp");
    const r = await pendientesDeSeguimiento(org, { limite: 25, horasSilencio: 24, now });
    expect(r.pendientes.map((p) => [p.nombre, p.motivo])).toEqual([
      ["Ada", "cliente_espera"],
      ["Maureen", "silencio"],
    ]);
    const ada = r.pendientes[0]!;
    expect(ada.tel_ultimos4).toBe("0001");
    expect(ada.wa_link).toBe("https://wa.me/59170000001");
    // El número completo solo viaja dentro del link.
    expect(JSON.stringify({ ...r, pendientes: r.pendientes.map((p) => ({ ...p, wa_link: null })) })).not.toContain("59170000001");
    expect(ada.etapa).toBe("Interesado");
    expect(ada.ultimo_habla).toBe("cliente");
    expect(ada.ventana_24h_abierta).toBe(true);
    expect(r.pendientes[1]!.ia_atiende).toBe(true);
    expect(JSON.stringify(r)).not.toContain("Ajeno");
  });

  it("conversación: mensajes en orden y contacto de otra organización = null", async () => {
    const { conversacionDeContacto } = await import("@/server/agencia/seguimiento-mcp");
    const c = await conversacionDeContacto(org, `ct_silencio_${org}`, 10);
    expect(c?.mensajes.map((m) => m.habla)).toEqual(["cliente", "agente"]);
    expect(c?.notas).toBe("Nota de Maureen");
    expect(c?.wa_link).toBe("https://wa.me/59170000002");
    expect(await conversacionDeContacto(org, `ct_x_${otra}`, 10)).toBeNull();
  });

  it("visitas: solo agendadas, con zona horaria", async () => {
    const { visitasProximas } = await import("@/server/agencia/seguimiento-mcp");
    const v = await visitasProximas(org, 2, now);
    expect(v.zona_horaria).toBe("America/La_Paz");
    expect(v.visitas.map((x) => [x.nombre, x.agendo])).toEqual([["Maureen", "agente"]]);
  });

  it("resumen del embudo por etapa y prioridad", async () => {
    const { resumenPipeline } = await import("@/server/agencia/seguimiento-mcp");
    const r = await resumenPipeline(org);
    const interesado = r.etapas.find((e) => e.etapa === "Interesado");
    expect(interesado?.total).toBe(3);
    expect(interesado?.por_prioridad).toEqual({ alta: 2, media: 1 });
  });
});
