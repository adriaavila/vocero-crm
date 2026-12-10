import { getAuthSession, requireSession } from "@/lib/auth/session";
import { OverviewDashboard } from "@/components/overview/overview-dashboard";
import { getOverview } from "@/server/overview";
import { getReadiness } from "@/server/readiness";
import { isAllokSaaSMode } from "@/lib/tenant-host";
import { planMeetsTier } from "@/lib/saas-plans";
import { planInForce } from "@/lib/plan-estado";
import { getOrganizationBilling } from "@/server/saas/billing";
import { getBranding } from "@/server/branding";
import { brand } from "@/lib/brand";
import { agentAnswersNow, getCentro } from "@/server/agencia/estado";
import { centroPeriod, getCentroMetricas, hasAnyDecision, parsePeriod, pipelineNow } from "@/server/agencia/centro-metricas";
import { getLoQueTrajo } from "@/server/agencia/lo-que-trajo";
import { getPrioridades } from "@/server/agencia/prioridades";
import { askRemaining } from "@/server/agencia/centro-ask";
import { ControlCenter } from "@/components/agencia/allok/control-center";

export const dynamic = "force-dynamic";

export default async function OverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ billing?: string; upgrade?: string; p?: string }>;
}) {
  const params = await searchParams;
  const session = await requireSession();
  const [overview, readiness, authSession, billing] = await Promise.all([
    // En el SaaS, Inicio ya no usa este resumen: sus cifras son de agencia/centro-metricas.
    isAllokSaaSMode() ? Promise.resolve(null) : getOverview(session.organizationId),
    session.role === "owner" ? getReadiness(session.organizationId) : null,
    getAuthSession(),
    isAllokSaaSMode() ? getOrganizationBilling(session.organizationId) : null,
  ]);
  const billingNotice = params.billing === "success"
    // Fuera del SaaS (panel clásico) la nota es estática; en el SaaS Inicio
    // dibuja `CheckoutReturn`, que espera la confirmación y se actualiza sola.
    ? "Pago recibido. Estamos confirmando tu suscripción con Stripe; tu agente vuelve a contestar apenas termine."
    : params.billing === "cancelled"
      ? "No se realizó ningún cobro. Puedes retomar el checkout desde Facturación cuando quieras."
      : params.upgrade === "pro"
        ? "Ventas, Agenda, Equipo y Resultados están incluidos en Completo. Puedes comparar los planes y activar el upgrade desde Facturación."
      : params.billing === "unavailable" && isAllokSaaSMode()
        ? `Tu espacio está listo, pero Facturación todavía no está configurada. Puedes continuar preparando ${brand().Name} y volver a intentarlo desde Facturación.`
      : null;
  if (isAllokSaaSMode()) {
    // Capa de agencia: en el SaaS, Inicio es el centro de control de allok.fun.
    const orgId = session.organizationId;
    const [branding, metricas, funnel, prioridades, decisions, askLeft] = await Promise.all([
      getBranding(orgId),
      getCentroMetricas(orgId, parsePeriod(params.p)),
      pipelineNow(orgId),
      // «La tiene el agente» solo si contesta AHORA (en su turno y con plan).
      agentAnswersNow(orgId).then((answering) => getPrioridades(orgId, { agentOn: answering })),
      hasAnyDecision(orgId),
      askRemaining(orgId),
    ]);
    // La línea del día usa el estado de cada conversación de hoy según LA regla de «esperando».
    const [centro, trajo] = await Promise.all([
      getCentro(orgId, prioridades.stateById),
      // La plata del mismo periodo que las cifras: citas del agente por lo que vale una, más ventas.
      getLoQueTrajo(orgId, centroPeriod(metricas.period, metricas.timezone), branding.currency),
    ]);
    const pro = planMeetsTier(billing?.plan, "pro") && planInForce(billing);
    return (
      <ControlCenter
        centro={centro}
        prioridades={prioridades}
        metricas={metricas}
        trajo={trajo}
        funnel={funnel}
        askRemaining={askLeft}
        hasDecisions={decisions}
        readiness={readiness}
        pro={pro}
        billingNotice={params.billing === "success" ? null : billingNotice}
        checkoutReturn={params.billing === "success"}
        businessName={branding.name}
        userName={authSession?.user.name ?? ""}
        owner={session.role === "owner"}
        brandId={brand().id}
        productLabel={brand().name}
      />
    );
  }
  if (!overview) throw new Error("Inicio: falta el resumen fuera del SaaS");
  return <OverviewDashboard data={overview} readiness={readiness} billing={billing} billingNotice={billingNotice} userName={authSession?.user.name ?? ""} owner={session.role === "owner"} />;
}
