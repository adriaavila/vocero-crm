import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DecisionesClient } from "@/components/agencia/centro/decisiones";
import { PrioridadesSection } from "@/components/agencia/centro/prioridades";
import { MetricasSection } from "@/components/agencia/centro/metricas";
import { buildCards, summarize, type CandidateRow } from "@/server/agencia/prioridades";
import type { CentroMetricas } from "@/server/agencia/centro-metricas";
import type { LoQueTrajo } from "@/lib/lo-que-trajo";
import type { PlanState } from "@/lib/plan-estado";
import { PlanStrip } from "@/components/agencia/allok/control-center";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

/**
 * Lo que se ve según quién mira y cuántos datos hay: un miembro no recibe
 * botones que la API le va a negar, y un negocio sin datos recibe una frase,
 * no ceros.
 */

const decision = {
  id: "dec_1",
  conversationId: "cv_1",
  contactId: "ct_1",
  contactName: "Ana",
  brain: "nea" as const,
  action: "replied",
  handoffReason: null,
  steps: [{ tool: "offer_slots", summary: "Ofreció 2 horarios", ok: true }],
  model: "m",
  promptVersion: "a1b2c3d4e5f6",
  latencyMs: 900,
  inputTokens: null,
  outputTokens: null,
  triggerMessageIds: [],
  replyMessageIds: [],
  triggerPreview: "¿tienen horario el jueves?",
  replyPreview: "Sí, tengo dos horarios",
  verdict: null,
  verdictNote: null,
  verdictBy: null,
  verdictAt: null,
  createdAt: "2026-10-03T17:00:00.000Z",
};

const render = (canJudge: boolean, initial = [decision], filter: "todas" | "sin-revisar" | "fallos" = "todas") =>
  renderToStaticMarkup(
    createElement(DecisionesClient, {
      initial,
      nextCursor: null,
      filter,
      conversationId: null,
      onFirstPage: true,
      canJudge,
      timezone: "America/Caracas",
      productLabel: "allok",
    }),
  );

describe("cómo decidió: quién califica", () => {
  it("el propietario ve Bien y Falló y los atajos de teclado", () => {
    const html = render(true);
    expect(html).toContain("Bien</button>");
    expect(html).toContain("Falló");
    expect(html).toContain("mover");
  });

  it("un miembro lee, pero no ve botones que la API le negaría", () => {
    const html = render(false);
    expect(html).not.toContain('aria-pressed');
    expect(html).not.toContain("<kbd");
    expect(html).toContain("Solo el propietario califica");
    // Lo que sí ve: el turno entero.
    expect(html).toContain("¿tienen horario el jueves?");
    expect(html).toContain("Respondió · ofreció 2 horarios");
    expect(html).toContain("prompt a1b2c3d4e5f6");
  });

  it("sin decisiones: una frase por filtro, no una tabla vacía", () => {
    expect(render(true, [], "todas")).toContain("Todavía no hay decisiones");
    expect(render(true, [], "sin-revisar")).toContain("No hay nada sin revisar");
    expect(render(true, [], "fallos")).toContain("No marcaste ningún fallo");
  });
});

const row = (over: Partial<CandidateRow> = {}): CandidateRow => ({
  conversationId: "cv_1",
  contactId: "ct_1",
  name: "Ana",
  aiEnabled: false,
  handoffAt: null,
  handoffReason: null,
  lastInboundAt: new Date(Date.now() - 3 * 3_600_000),
  pendingHandoff: false,
  hasAd: false,
  everReplied: false,
  turn: [{ text: "hola", type: "text" }],
  ...over,
});

describe("por dónde arrancar", () => {
  it("cada tarjeta tiene una sola acción y abre su conversación", () => {
    // `now` fijo: con el reloj real, un milisegundo entre `row()` y `buildCards` da «20 h 59 min».
    const r = row();
    const data = summarize(buildCards([r], false, r.lastInboundAt.getTime() + 3 * 3_600_000));
    const html = renderToStaticMarkup(createElement(PrioridadesSection, { data, productLabel: "allok", connected: true, hasDecisions: true }));
    expect(html).toContain('href="/inbox?contact=ct_1"');
    expect(html).toContain(">Responder<");
    // La tarjeta es tuya: no hace falta decirlo. Solo se rotula si allok la está contestando.
    expect(html).not.toContain("Tú atiendes");
    expect(html).not.toContain("la está contestando");
    expect(html).toContain("Quedan 21 h");
    expect(html).toContain('href="/decisiones"');
  });

  it("la primera tarjeta lleva el botón principal y las demás van en contorno", () => {
    const data = summarize(buildCards([row({ conversationId: "cv_1", contactId: "ct_1" }), row({ conversationId: "cv_2", contactId: "ct_2", lastInboundAt: new Date(Date.now() - 5 * 3_600_000) })], false));
    const html = renderToStaticMarkup(createElement(PrioridadesSection, { data, productLabel: "allok", connected: true, hasDecisions: true }));
    const buttons = html.match(/<a aria-label="Responder a[^>]*class="[^"]*"/g) ?? [];
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toContain("bg-primary");
    expect(buttons[1]).not.toContain("bg-primary");
    expect(buttons[1]).toContain("border-border-strong");
  });

  it("con menos de una hora, el aviso cambia de verbo y pesa más", () => {
    const data = summarize(buildCards([row({ lastInboundAt: new Date(Date.now() - (24 * 3_600_000 - 7 * 60_000)) })], false));
    const html = renderToStaticMarkup(createElement(PrioridadesSection, { data, productLabel: "allok", connected: true, hasDecisions: true }));
    expect(html).toMatch(/Se cierra en [67] min/);
    expect(html).toContain("font-bold");
  });

  it("allok se rotula solo cuando la está contestando", () => {
    const data = summarize(buildCards([row({ aiEnabled: true, lastInboundAt: new Date(Date.now() - 60_000) })], true));
    const html = renderToStaticMarkup(createElement(PrioridadesSection, { data, productLabel: "allok", connected: true, hasDecisions: true }));
    expect(html).toContain("allok la está contestando");
  });

  it("«Ver cómo decidió el agente» no aparece si el agente no ha decidido nada", () => {
    const data = summarize(buildCards([row()], false));
    const con = renderToStaticMarkup(createElement(PrioridadesSection, { data, productLabel: "allok", connected: true, hasDecisions: true }));
    const sin = renderToStaticMarkup(createElement(PrioridadesSection, { data, productLabel: "allok", connected: true, hasDecisions: false }));
    expect(con).toContain('href="/decisiones"');
    expect(sin).not.toContain("/decisiones");
  });

  it("no repite la razón: «Pidió una persona» no lleva debajo «Pidió hablar con alguien»", () => {
    const data = summarize(buildCards([row({ pendingHandoff: true, handoffAt: new Date(), handoffReason: "cliente" })], false));
    const html = renderToStaticMarkup(createElement(PrioridadesSection, { data, productLabel: "allok", connected: true, hasDecisions: true }));
    expect(html).toContain("Pidió una persona");
    expect(html).not.toContain("Pidió hablar");
  });

  it("sin nada por atender, una frase; sin WhatsApp, otra", () => {
    const empty = summarize([]);
    expect(renderToStaticMarkup(createElement(PrioridadesSection, { data: empty, productLabel: "allok", connected: true, hasDecisions: true }))).toContain("Nada por atender");
    expect(renderToStaticMarkup(createElement(PrioridadesSection, { data: empty, productLabel: "allok", connected: false, hasDecisions: true }))).toContain("Conecta tu WhatsApp");
  });

  it("una ventana cerrada lo dice con la frase de la plantilla", () => {
    const data = summarize(buildCards([row({ lastInboundAt: new Date(Date.now() - 30 * 3_600_000) })], false));
    const html = renderToStaticMarkup(createElement(PrioridadesSection, { data, productLabel: "allok", connected: true, hasDecisions: true }));
    expect(html).toContain("Ventana cerrada: solo con plantilla");
  });
});

const metricas = (over: Partial<CentroMetricas> = {}): CentroMetricas => ({
  period: "7d",
  from: "2026-09-27",
  to: "2026-10-03",
  timezone: "America/Caracas",
  granularity: "day",
  current: "2026-10-03",
  hasActivity: true,
  conversations: { total: 0, series: [] },
  leads: { total: 0 },
  replies: { ai: 0, owner: 0 },
  ...over,
});

describe("cómo va", () => {
  const html = (m: CentroMetricas) =>
    renderToStaticMarkup(createElement(MetricasSection, { metricas: m, trajo: null, funnel: [], pro: true, owner: true, productLabel: "allok" }));

  it("un negocio sin un solo mensaje no recibe ceros: recibe una frase y sin selector de periodo", () => {
    const out = html(metricas({ hasActivity: false }));
    expect(out).toContain("Todavía no hay datos que contar");
    expect(out).not.toContain('aria-label="Periodo"');
    expect(out).not.toContain(">0<");
  });

  it("con actividad pero un periodo en silencio, cada cifra lo dice con palabras", () => {
    const out = html(metricas());
    expect(out).toContain("Nadie escribió en este periodo");
    expect(out).toContain("Sin leads nuevos en este periodo");
    expect(out).toContain("Todavía no hay respuestas en este periodo");
  });

  it("en «Hoy» no hay barras por hora, y el embudo dice que es de ahora", () => {
    const out = html(metricas({ period: "hoy", granularity: "hour", current: "13", conversations: { total: 5, series: [{ label: "13", count: 5 }] } }));
    expect(out).not.toContain("ak-grow-y");
    expect(out).toContain("Ahora");
  });

  it("el periodo vive en la URL y marca el activo", () => {
    const out = html(metricas({ period: "30d" }));
    expect(out).toContain('href="/overview?p=hoy"');
    expect(out).toContain('href="/overview?p=90d"');
    expect(out).toMatch(/aria-current="true"[^>]*>30 días</);
  });

  it("IA y tú, con miles en punto", () => {
    const out = html(metricas({ replies: { ai: 35, owner: 2145 } }));
    expect(out).toContain("allok 35");
    expect(out).toContain("tú 2.145");
  });
});

describe("cómo va: lo que te trajo tu agente", () => {
  const trajo = (over: Partial<LoQueTrajo> = {}): LoQueTrajo => ({
    currency: "MXN",
    agenda: true,
    citas: 4,
    valorCitaCents: 45_000,
    ventas: { count: 0, cents: 0 },
    ...over,
  });
  const html = (t: LoQueTrajo | null, pro = true) =>
    renderToStaticMarkup(
      createElement(MetricasSection, {
        metricas: metricas({ hasActivity: true, period: "7d" }),
        trajo: t,
        funnel: [],
        pro,
        owner: true,
        productLabel: "allok",
      }),
    );

  it("con lo que vale una cita, la plata va primero", () => {
    const out = html(trajo({ ventas: { count: 1, cents: 1_000_000 } }));
    expect(out).toContain("Lo que te trajo tu agente");
    expect(out).toContain("$11,800");
    expect(out).toContain("4 citas × $450 = $1,800");
    expect(out).toContain("1 venta cerrada = $10,000");
    expect(out).toContain("en 7 días");
  });

  it("sin valor por cita cuenta las citas y pregunta cuánto vale una", () => {
    const out = html(trajo({ valorCitaCents: null }));
    expect(out).toContain("citas agendadas");
    expect(out).toContain("¿Cuánto te deja una cita, en promedio?");
    expect(out).not.toContain("$");
  });

  it("sin agenda y sin ventas no se dibuja", () => {
    expect(html(trajo({ agenda: false, citas: 0 }))).not.toContain("Lo que te trajo tu agente");
    expect(html(null)).not.toContain("Lo que te trajo tu agente");
  });
});

describe("la línea del plan", () => {
  const plan = (over: Partial<PlanState>): PlanState => ({
    kind: "paid", agentAllowed: true, plan: "pro", endsAt: null, hasSubscription: true, replies: null, daysLeft: null, ...over,
  });
  const strip = (p: PlanState, owner = true) =>
    renderToStaticMarkup(createElement(PlanStrip, { plan: p, timezone: "America/La_Paz", owner }));

  it("en la gracia de un cobro fallido avisa, dice hasta cuándo y lleva a actualizar el pago", () => {
    const html = strip(plan({ kind: "payment_failed", endsAt: "2026-12-15T15:00:00.000Z" }));
    expect(html).toContain("Pago pendiente");
    expect(html).toMatch(/sigue contestando hasta el/);
    expect(html).toContain("Actualizar pago");
    expect(strip(plan({ kind: "payment_failed", endsAt: "2026-12-15T15:00:00.000Z" }), false)).not.toContain("Actualizar pago");
  });

  it("sin gracia (el agente ya se pausó) o al día, no se dibuja: lo dice el estado de arriba", () => {
    expect(strip(plan({ kind: "payment_failed", agentAllowed: false }))).toBe("");
    expect(strip(plan({ kind: "paid" }))).toBe("");
  });

  it("la prueba y el plan por cancelarse conservan su botón", () => {
    expect(strip(plan({ kind: "trial", daysLeft: 5, hasSubscription: false }))).toContain("Elegir plan");
    expect(strip(plan({ kind: "cancelling", endsAt: "2026-12-20T15:00:00.000Z", daysLeft: 12 }))).toContain("Gestionar plan");
  });
});
