import { beforeEach, describe, expect, it, vi } from "vitest";

/** Tras «Confirmar mi correo»: al negocio del dueño, al login sin sesión, y un enlace vencido pide otro. */
const { requireSession, getSession, sendVerificationEmail, slug } = vi.hoisted(() => ({
  requireSession: vi.fn(),
  getSession: vi.fn(),
  sendVerificationEmail: vi.fn(async () => ({ status: true })),
  slug: { value: "floreria" as string | null },
}));
vi.mock("@/lib/auth/session", () => ({ requireSession }));
vi.mock("@/lib/auth", () => ({ getAuth: () => ({ api: { getSession, sendVerificationEmail } }) }));
vi.mock("@/lib/db", () => ({
  schema: { organization: { slug: "slug", id: "id" } },
  getDb: () => ({ select: () => ({ from: () => ({ where: () => ({ limit: async () => [{ slug: slug.value }] }) }) }) }),
}));
vi.mock("@/server/saas/billing", () => ({ tenantOrigin: (s: string) => `https://${s}.allok.fun` }));

import { GET } from "@/app/api/saas/correo-confirmado/route";

const req = (q = "") => new Request(`http://interno:3000/api/saas/correo-confirmado${q}`);

describe("GET /api/saas/correo-confirmado", () => {
  beforeEach(() => {
    requireSession.mockReset();
    getSession.mockReset();
    sendVerificationEmail.mockClear();
    slug.value = "floreria";
  });

  it("sin sesión va al login, relativo (nunca al host interno)", async () => {
    requireSession.mockRejectedValue(new Error("401"));
    const res = await GET(req());
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("con sesión va a la Inicio de su negocio", async () => {
    requireSession.mockResolvedValue({ organizationId: "org_1" });
    const res = await GET(req());
    expect(res.headers.get("location")).toBe("https://floreria.allok.fun/overview");
    expect(sendVerificationEmail).not.toHaveBeenCalled();
  });

  it("un enlace vencido manda uno nuevo si el correo sigue sin confirmar", async () => {
    requireSession.mockResolvedValue({ organizationId: "org_1" });
    getSession.mockResolvedValue({ user: { email: "ana@x.mx", emailVerified: false } });
    await GET(req("?error=TOKEN_EXPIRED"));
    expect(sendVerificationEmail).toHaveBeenCalledOnce();
    getSession.mockResolvedValue({ user: { email: "ana@x.mx", emailVerified: true } });
    await GET(req("?error=TOKEN_EXPIRED"));
    expect(sendVerificationEmail).toHaveBeenCalledOnce();
  });
});
