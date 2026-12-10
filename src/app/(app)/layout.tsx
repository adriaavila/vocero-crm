import { notFound, redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { getAuthSession, requireSession, SaaSMemberPlanRequiredError, UnauthorizedError } from "@/lib/auth/session";
import { normalizeThemePreference, THEME_COOKIE } from "@/lib/theme";
import { getBranding } from "@/server/branding";
import { AppShell } from "@/components/app-shell";
// Capa de agencia: los avisos de las pantallas propias (Mi cuenta, Inicio).
import { ToastProvider } from "@/components/ui/toast-provider";
import { resolveBuildCommit } from "@/lib/version";
import { agendaEnabled } from "@/server/agenda/flag";
import { cobrosEnabled } from "@/server/agencia/cobros-flag";
import { isRealtyOrg } from "@/server/agencia/vertical";
import { brand } from "@/lib/brand";
import { isAllokBrand, isAllokSaaSMode, isKnownAllokHost, tenantSlugFromHost } from "@/lib/tenant-host";
import { resolveOrganizationIdForHost } from "@/server/auth/on-signup";
import { getOrganizationBilling } from "@/server/saas/billing";
import { planInForce } from "@/lib/plan-estado";
// Capa de agencia: el estado de la operación (el punto de all ● k).
import { getSystemState } from "@/server/agencia/estado";
import { avisoEsperandoDeCookie, ESPERANDO_COOKIE } from "@/lib/esperando";
import { appHelpUrl } from "@/components/agencia/allok/setup-contact";

export default async function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const saasMode = isAllokSaaSMode();
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const tenantSlug = tenantSlugFromHost(host);
  if (saasMode && !isKnownAllokHost(host)) notFound();
  if (saasMode && tenantSlug && !(await resolveOrganizationIdForHost(host))) notFound();
  let session;
  try {
    session = await requireSession();
  } catch (error) {
    if (error instanceof SaaSMemberPlanRequiredError) redirect("/member-access-paused");
    if (saasMode && tenantSlug && !(error instanceof UnauthorizedError && error.message === "No autenticado")) notFound();
    session = null;
  }
  if (!session) redirect("/login");
  const allokBrand = isAllokBrand() && brand().id === "allok";
  const branding = await getBranding(session.organizationId);
  const [billing, systemState, realty] = await Promise.all([
    saasMode ? getOrganizationBilling(session.organizationId) : null,
    // El estado de la operación: lo leen Inicio y el embudo del SaaS (también
    // en Rei) y el punto de all ● k donde va la marca allok. Rei usa el estado
    // sin el cromo de allok (`allokBrand` abajo).
    saasMode || allokBrand
      ? getSystemState(session.organizationId, session.role === "owner")
      : null,
    // Vertical inmobiliario (parte 1): por ORGANIZACIÓN, no de instancia.
    isRealtyOrg(session.organizationId),
  ]);
  const authSession = await getAuthSession();
  const theme = normalizeThemePreference(
    (await cookies()).get(THEME_COOKIE)?.value
  );
  // Upstream 077 — Qué ve esta persona de «Esperando» (cintillo, aviso,
  // sonido) se resuelve aquí para que el primer pintado ya lo sepa. Vive en su
  // cookie, como el tema; sin ella, lo de siempre: cintillo y aviso con sonido.
  const avisoEsperando = avisoEsperandoDeCookie((await cookies()).get(ESPERANDO_COOKIE)?.value);

  return (
    <AppShell
      branding={branding}
      userName={authSession?.user.name ?? "Usuario"}
      role={session.role}
      theme={theme}
      // Se resuelve aquí, en el servidor: el cliente no ve `SOURCE_COMMIT`.
      commit={resolveBuildCommit()}
      // Qué módulos opcionales existen se decide en el servidor y baja por
      // prop, igual que los canales de la Bandeja. El nav es un componente de
      // cliente: no puede —ni debe— leer variables de entorno.
      agenda={agendaEnabled()}
      cobros={cobrosEnabled()}
      realty={realty}
      saasMode={saasMode}
      saasPlan={billing && planInForce(billing) ? billing.plan : null}
      systemState={systemState}
      allokBrand={allokBrand}
      productLabel={brand().name}
      esperando={{ userId: session.userId, ...avisoEsperando }}
      helpHref={saasMode && allokBrand ? appHelpUrl() : null}
    >
      <ToastProvider>{children}</ToastProvider>
    </AppShell>
  );
}
