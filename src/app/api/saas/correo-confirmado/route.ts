import { eq } from "drizzle-orm";
import { getAuth } from "@/lib/auth";
import { requireSession } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { tenantOrigin } from "@/server/saas/billing";
import { CORREO_CONFIRMADO_PATH, reenvioDeConfirmacion } from "@/server/agencia/verificar-correo";

export const dynamic = "force-dynamic";

/** Relativo a propósito: detrás del proxy `request.url` puede traer el host interno. */
function irA(location: string): Response {
  return new Response(null, { status: 303, headers: { Location: location } });
}

/**
 * Fork (agencia): a donde vuelve el enlace de «Confirma tu correo». Better
 * Auth confirma en el host de alta y deja la sesión; de aquí el dueño sigue a
 * su negocio. Sin sesión (abrió el enlace en otro navegador), al login. Con
 * un enlace vencido o inválido (`?error=`) y sesión, sale uno nuevo solo.
 */
export async function GET(request: Request): Promise<Response> {
  const session = await requireSession({ allowSaaSAppHost: true }).catch(() => null);
  if (!session) return irA("/login");
  if (new URL(request.url).searchParams.get("error")) {
    const auth = getAuth();
    const actual = await auth.api.getSession({ headers: request.headers }).catch(() => null);
    if (actual && !actual.user.emailVerified) {
      await reenvioDeConfirmacion.run(true, () =>
        auth.api
          .sendVerificationEmail({ body: { email: actual.user.email, callbackURL: CORREO_CONFIRMADO_PATH }, headers: request.headers })
          .catch(() => null),
      );
    }
  }
  const rows = await getDb()
    .select({ slug: schema.organization.slug })
    .from(schema.organization)
    .where(eq(schema.organization.id, session.organizationId))
    .limit(1);
  const origin = rows[0]?.slug ? tenantOrigin(rows[0].slug, request) : null;
  return irA(origin ? `${origin}/overview` : "/overview");
}
