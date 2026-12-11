/**
 * `leads_por_anuncio` contra Postgres real:
 *   REALDB_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:PUERTO/db pnpm exec vitest run tests/unit/seguimiento-anuncios-realdb.test.ts
 * (la base ya migrada; escribe sus propias filas y las borra).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";

const URL_ = process.env.REALDB_TEST_DATABASE_URL;
const d = URL_ ? describe : describe.skip;

d("leads por anuncio (BD real)", () => {
  const sql = postgres(URL_ ?? "postgres://x", { max: 1, onnotice: () => {} });
  const sfx = Math.random().toString(36).slice(2, 8);
  const org = `ads_${sfx}`;
  const otra = `ads_otra_${sfx}`;
  // 11-dic-2026 12:00 en La Paz (UTC-4).
  const now = new Date("2026-12-11T16:00:00Z");
  const en = (iso: string) => new Date(iso);

  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: URL_,
      APP_BASE_URL: "http://localhost:3999",
      BETTER_AUTH_SECRET: "x".repeat(32),
      ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
      META_WEBHOOK_VERIFY_TOKEN: "ads-verify-token",
    });
    const { resetEnvCacheForTests } = await import("@/lib/env");
    resetEnvCacheForTests();

    for (const o of [org, otra]) {
      await sql`insert into organization (id, name, slug) values (${o}, ${o}, ${o})`;
      await sql`insert into pipeline_stage (id, organization_id, name, position, kind) values
        (${`st_nuevo_${o}`}, ${o}, 'Nuevo', 0, 'open'),
        (${`st_int_${o}`}, ${o}, 'Interesado', 1, 'open'),
        (${`st_won_${o}`}, ${o}, 'Ganado', 8, 'won')`;
    }
    await sql`insert into calendar_settings (id, organization_id, timezone, weekly_hours) values (${`cal_${org}`}, ${org}, 'America/La_Paz', ${sql.json({})})`;

    // [clave, anuncio, etapa, contacto creado, llegó por el anuncio, conversación de prueba]
    const filas: [string, string | null, string, string, string, boolean][] = [
      ["a1", "ad_A3", "nuevo", "2026-12-10T17:00:00Z", "2026-12-10T17:00:00Z", false],
      ["a2", "ad_A3", "int", "2026-12-10T18:00:00Z", "2026-12-10T18:00:00Z", false],
      // Escribió en octubre y volvió por el anuncio de diciembre.
      ["a3", "ad_A3", "int", "2026-10-05T15:00:00Z", "2026-12-10T19:00:00Z", false],
      ["b1", "ad_B4", "won", "2026-12-10T20:00:00Z", "2026-12-10T20:00:00Z", false],
      // Fuera del rango (9-dic 23:00 en La Paz = 10-dic 03:00 UTC).
      ["fuera", "ad_A3", "nuevo", "2026-12-10T03:00:00Z", "2026-12-10T03:00:00Z", false],
      // Laboratorio: no cuenta.
      ["lab", "ad_A3", "nuevo", "2026-12-10T17:30:00Z", "2026-12-10T17:30:00Z", true],
      // Sin source_id (publicación sin anuncio): no entra.
      ["sin", null, "nuevo", "2026-12-10T17:40:00Z", "2026-12-10T17:40:00Z", false],
    ];
    for (const [k, ad, st, creado, llego, test] of filas) {
      const ct = `ct_${k}_${org}`;
      const cv = `cv_${k}_${org}`;
      await sql`insert into contact (id, organization_id, wa_identity, phone, name, created_at)
        values (${ct}, ${org}, ${`5917000${k}`}, ${`5917000${k}`}, ${`Persona ${k}`}, ${en(creado)})`;
      await sql`insert into lead (id, organization_id, contact_id, stage_id) values (${`ld_${k}_${org}`}, ${org}, ${ct}, ${`st_${st}_${org}`})`;
      await sql`insert into conversation (id, organization_id, contact_id, is_test, created_at) values (${cv}, ${org}, ${ct}, ${test}, ${en(creado)})`;
      await sql`insert into ad_attribution (id, organization_id, contact_id, conversation_id, source_id, headline, raw, created_at)
        values (${`aa_${k}_${org}`}, ${org}, ${ct}, ${cv}, ${ad}, ${ad ? `Titulo ${ad}` : null}, ${sql.json({})}, ${en(llego)})`;
    }
    // Visitas: a2 agendó; a3 agendó en octubre (antes del anuncio: no cuenta) y realizó una nueva.
    await sql`insert into booking (id, organization_id, kind, status, source, contact_id, duration_minutes, scheduled_at, created_at) values
      (${`bk1_${org}`}, ${org}, 'session', 'agendada', 'ai', ${`ct_a2_${org}`}, 60, ${en("2026-12-12T14:00:00Z")}, ${en("2026-12-10T19:00:00Z")}),
      (${`bk2_${org}`}, ${org}, 'session', 'realizada', 'manual', ${`ct_a3_${org}`}, 60, ${en("2026-10-08T14:00:00Z")}, ${en("2026-10-06T14:00:00Z")}),
      (${`bk3_${org}`}, ${org}, 'session', 'realizada', 'manual', ${`ct_a3_${org}`}, 60, ${en("2026-12-11T13:00:00Z")}, ${en("2026-12-10T21:00:00Z")}),
      (${`bk4_${org}`}, ${org}, 'session', 'cancelada', 'manual', ${`ct_a1_${org}`}, 60, ${en("2026-12-12T15:00:00Z")}, ${en("2026-12-10T21:00:00Z")})`;

    // Otra organización con el mismo anuncio: jamás debe sumarse.
    await sql`insert into contact (id, organization_id, wa_identity, name, created_at) values (${`ct_x_${otra}`}, ${otra}, '59179999999', 'Ajeno', ${en("2026-12-10T17:00:00Z")})`;
    await sql`insert into conversation (id, organization_id, contact_id, created_at) values (${`cv_x_${otra}`}, ${otra}, ${`ct_x_${otra}`}, ${en("2026-12-10T17:00:00Z")})`;
    await sql`insert into ad_attribution (id, organization_id, contact_id, conversation_id, source_id, raw, created_at)
      values (${`aa_x_${otra}`}, ${otra}, ${`ct_x_${otra}`}, ${`cv_x_${otra}`}, 'ad_A3', ${sql.json({})}, ${en("2026-12-10T17:00:00Z")})`;
  });

  afterAll(async () => {
    await sql`delete from organization where id in (${org}, ${otra})`;
    await sql.end();
  });

  it("cuenta por anuncio en el día local del negocio, sin laboratorio ni otra organización", async () => {
    const { leadsPorAnuncio } = await import("@/server/agencia/seguimiento-anuncios");
    const r = await leadsPorAnuncio(org, { desde: "2026-12-10", hasta: "2026-12-10", now });
    expect(r.zona_horaria).toBe("America/La_Paz");
    expect(r.total_llegadas).toBe(4);
    const a3 = r.anuncios.find((a) => a.anuncio_id === "ad_A3")!;
    expect(a3).toEqual({
      anuncio_id: "ad_A3",
      titulo: "Titulo ad_A3",
      llegadas: 3,
      nuevos: 2,
      volvieron: 1,
      por_etapa: { Nuevo: 1, Interesado: 2 },
      ganados: 0,
      perdidos: 0,
      con_visita_agendada: 2,
      con_visita_realizada: 1,
    });
    const b4 = r.anuncios.find((a) => a.anuncio_id === "ad_B4")!;
    expect(b4.ganados).toBe(1);
    expect(r.anuncios.map((a) => a.anuncio_id)).toEqual(["ad_A3", "ad_B4"]);
  });

  it("por defecto, los últimos 30 días hasta hoy", async () => {
    const { leadsPorAnuncio } = await import("@/server/agencia/seguimiento-anuncios");
    const r = await leadsPorAnuncio(org, { now });
    expect(r.hasta).toBe("2026-12-11");
    expect(r.desde).toBe("2026-11-12");
    expect(r.total_llegadas).toBe(5);
  });

  it("fechas inválidas lanzan PeriodError", async () => {
    const { leadsPorAnuncio } = await import("@/server/agencia/seguimiento-anuncios");
    const { PeriodError } = await import("@/server/analytics/period");
    await expect(leadsPorAnuncio(org, { desde: "10-12-2026", now })).rejects.toBeInstanceOf(PeriodError);
  });
});
