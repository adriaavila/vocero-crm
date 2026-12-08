import { describe, expect, it } from "vitest";
import { inPastDueGrace, pastDueGraceEndsAt } from "../../src/lib/plan-estado";
import { automationAccessFromMetadata, hasPaidSaaSPlanFromMetadata } from "../../src/server/agencia/entitlements";

describe("Allok automation entitlements", () => {
  it("preserves legacy instances", () => {
    expect(automationAccessFromMetadata(null, false).allowed).toBe(true);
  });

  it("allows only paid SaaS states", () => {
    expect(
      automationAccessFromMetadata(
        JSON.stringify({ allok: { billing: { status: "active" } } }),
        true,
      ).allowed,
    ).toBe(true);
    expect(
      automationAccessFromMetadata(
        JSON.stringify({ allok: { billing: { status: "past_due" } } }),
        true,
      ).allowed,
    ).toBe(false);
  });

  it("fails closed when billing metadata is missing or invalid", () => {
    expect(automationAccessFromMetadata(null, true).allowed).toBe(false);
    expect(automationAccessFromMetadata("not-json", true).status).toBe("inactive");
  });

  it("pauses Pro-only access on failed payment and restores it after recovery", () => {
    const paid = JSON.stringify({ allok: { billing: { plan: "pro", status: "active" } } });
    const failed = JSON.stringify({ allok: { billing: { plan: "pro", status: "past_due" } } });
    expect(hasPaidSaaSPlanFromMetadata(paid, "pro", true)).toBe(true);
    expect(hasPaidSaaSPlanFromMetadata(failed, "pro", true)).toBe(false);
  });

  it("por nivel: Agencia (inmobiliaria) también cumple el umbral 'pro', porque lo incluye", () => {
    const agencia = JSON.stringify({ allok: { billing: { plan: "inmobiliaria", status: "active" } } });
    expect(hasPaidSaaSPlanFromMetadata(agencia, "pro", true)).toBe(true);
  });

  it("por nivel: Esencial (basic) NO cumple el umbral 'pro'", () => {
    const esencial = JSON.stringify({ allok: { billing: { plan: "basic", status: "active" } } });
    expect(hasPaidSaaSPlanFromMetadata(esencial, "pro", true)).toBe(false);
  });

  it("un plan desconocido en la metadata nunca cumple ningún umbral", () => {
    const raro = JSON.stringify({ allok: { billing: { plan: "enterprise", status: "active" } } });
    expect(hasPaidSaaSPlanFromMetadata(raro, "pro", true)).toBe(false);
  });

  describe("gracia de 7 días con cobro fallido", () => {
    const since = "2026-12-01T10:00:00.000Z";
    const meta = (billing: object) => JSON.stringify({ allok: { billing } });
    const at = (iso: string) => new Date(iso);
    it("deja contestar dentro de 7 días y bloquea después", () => {
      const raw = meta({ status: "past_due", pastDueSince: new Date(Date.now() - 86_400_000).toISOString() });
      expect(automationAccessFromMetadata(meta({ status: "past_due", pastDueSince: new Date(Date.now() - 8 * 86_400_000).toISOString() }), true).allowed).toBe(false);
      expect(automationAccessFromMetadata(raw, true).allowed).toBe(true);
      expect(inPastDueGrace({ status: "past_due", pastDueSince: since }, at("2026-12-08T09:59:00.000Z"))).toBe(true);
      expect(inPastDueGrace({ status: "past_due", pastDueSince: since }, at("2026-12-08T10:00:00.000Z"))).toBe(false);
      expect(pastDueGraceEndsAt({ status: "past_due", pastDueSince: since })?.toISOString()).toBe("2026-12-08T10:00:00.000Z");
    });
    it("filas viejas sin pastDueSince parten de updatedAt", () => {
      expect(pastDueGraceEndsAt({ status: "past_due", updatedAt: since })?.toISOString()).toBe("2026-12-08T10:00:00.000Z");
    });
    it("unpaid, canceled e incomplete siguen bloqueados", () => {
      for (const status of ["unpaid", "canceled", "incomplete"]) {
        expect(automationAccessFromMetadata(meta({ status, pastDueSince: new Date().toISOString() }), true).allowed).toBe(false);
      }
    });
  });
});
