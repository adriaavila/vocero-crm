import { apiError, parseBody, withOwner } from "@/lib/api";
import { soldSaaSPlans } from "@/lib/saas-plans";
import {
  appOrigin,
  checkoutBlockedReason,
  getOrganizationBilling,
  getOrganizationForBilling,
  getUserEmail,
  hadPriorSubscription,
  pendingCheckoutBilling,
  priceIdForPlan,
  randomIntegrationSuffix,
  saveOrganizationBilling,
  selfServeTrialEnd,
  stripeForSaaS,
  tenantOrigin,
  trialDaysForPlan,
  type SaaSPlan,
} from "@/server/saas/billing";
import { checkoutBodySchema } from "@/server/saas/checkout";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LIVE_SUBSCRIPTION_STATUSES = new Set(["active", "trialing", "past_due", "incomplete"]);

export const POST = withOwner<[Request]>(async (session, request: Request) => {
  const parsed = await parseBody(request, checkoutBodySchema);
  if (!parsed.ok) return parsed.response;
  if (!soldSaaSPlans(process.env.SAAS_PLANS).includes(parsed.data.plan)) {
    return apiError(422, "plan_not_offered", "Este plan no está disponible en este momento.");
  }
  const stripe = stripeForSaaS();
  const price = priceIdForPlan(parsed.data.plan);
  if (!stripe || !price) {
    return apiError(503, "billing_unconfigured", "El checkout SaaS todavía no está configurado.");
  }

  const organization = await getOrganizationForBilling(session.organizationId);
  if (!organization) return apiError(404, "organization_not_found", "Negocio no encontrado.");
  const current = await getOrganizationBilling(session.organizationId);
  // Durante la prueba de autoservicio (sin Stripe) sí puede pagar: es lo que
  // se le pide. `hadPriorSubscription` ya evita una segunda prueba en Stripe.
  const blocked = checkoutBlockedReason(current);
  if (blocked === "active") {
    return apiError(409, "billing_active", "Gestiona el cambio de plan desde tu portal de facturación.");
  }
  if (blocked === "payment_failed") {
    // Es la misma suscripción: un checkout nuevo la dejaría cobrando dos veces.
    return apiError(409, "billing_payment_failed", "Tu último cobro falló. Actualiza tu método de pago desde el portal de facturación.");
  }

  // La BD puede ir atrás de Stripe (webhook perdido o aún en camino, o un
  // checkout abierto en otra pestaña): la fuente de verdad es Stripe. Una
  // suscripción viva del mismo cliente significa que un checkout nuevo cobraría
  // dos veces.
  if (current.customerId) {
    const existing = await stripe.subscriptions.list({ customer: current.customerId, status: "all", limit: 10 });
    if (existing.data.some((subscription) => LIVE_SUBSCRIPTION_STATUSES.has(subscription.status))) {
      return apiError(409, "subscription_exists", "Ya tienes una suscripción. Gestiónala en el portal.");
    }
  }

  // El recibo y las facturas de Stripe salen a este correo.
  const email = (await getUserEmail(session.userId)) ?? undefined;
  // Un cliente borrado en Stripe ya no abre checkout: se le crea uno nuevo.
  let customer: string | null = null;
  if (current.customerId) {
    const existing = await stripe.customers.retrieve(current.customerId);
    if (!existing.deleted) {
      customer = existing.id;
      if (email && !existing.email) await stripe.customers.update(existing.id, { email });
    }
  }
  customer ??= (await stripe.customers.create({
    email,
    name: organization.name,
    metadata: { organizationId: session.organizationId },
  })).id;

  const origin = appOrigin(request);
  const dashboardOrigin = organization.slug ? tenantOrigin(organization.slug, request) : origin;
  const trialEnd = selfServeTrialEnd(current);
  const checkout = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer,
    line_items: [{ price, quantity: 1 }],
    success_url: `${dashboardOrigin}/overview?billing=success`,
    cancel_url: `${dashboardOrigin}/overview?billing=cancelled`,
    allow_promotion_codes: true,
    locale: "es",
    tax_id_collection: { enabled: true },
    // Con `customer` existente, Stripe exige poder guardar lo que se capture.
    customer_update: { name: "auto", address: "auto" },
    billing_address_collection: "auto",
    integration_identifier: `allok-saas-${parsed.data.plan}-${randomIntegrationSuffix()}`,
    metadata: {
      organizationId: session.organizationId,
      plan: parsed.data.plan,
    },
    subscription_data: {
      ...(trialEnd
        ? { trial_end: trialEnd }
        : { trial_period_days: trialDaysForPlan(parsed.data.plan, hadPriorSubscription(current)) }),
      metadata: {
        organizationId: session.organizationId,
        plan: parsed.data.plan,
      },
    },
  });

  await saveOrganizationBilling(
    session.organizationId,
    pendingCheckoutBilling(current, { plan: parsed.data.plan as SaaSPlan, customerId: customer, priceId: price }),
  );
  return Response.json({ url: checkout.url });
}, { allowSaaSAppHost: true });
