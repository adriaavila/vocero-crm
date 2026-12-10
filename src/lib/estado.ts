import { brand } from "./brand";
import type { PlanKind } from "./plan-estado";

/**
 * Capa de agencia (fork) — el estado de la operación, la idea central de la
 * marca allok: **all ok = all systems OK**. El logotipo lleva el estado en la
 * `o` (`all ● k`), así que la app tiene que saberlo de verdad: un punto verde
 * decorativo miente la primera vez que algo falla. Por eso no hay estado por
 * defecto — sale de estas reglas, sobre datos reales.
 *
 * Puro y sin servidor: lo usan el cálculo (server/agencia/estado) y la UI.
 * Espejo de los cuatro estados de allok-fun/src/lib/brand.ts.
 *
 * Las frases mencionan la marca del despliegue (`brand()`, que lee
 * `process.env.BRAND`): SOLO se llama desde `server/agencia/estado.ts`
 * (server-side), nunca desde un componente cliente — ver el comentario de
 * `setup-contact.ts` para por qué eso importa.
 */

export type SystemState = "activo" | "atendiendo" | "atencion" | "pausado";

export const STATE_LABEL: Record<SystemState, string> = {
  activo: "all ok",
  atendiendo: "Atendiendo",
  atencion: "Requiere atención",
  pausado: "Pausado",
};

/**
 * Los mismos rótulos, para superficies que se comparten con Rei (control
 * center, la leyenda de estados): "all ok" es el juego de palabras de la
 * marca allok, no un estado genérico. Toma el id de marca por prop (nunca
 * `brand()` desde un componente cliente — ver setup-contact.ts) porque estos
 * componentes SÍ renderizan para Rei (a diferencia de `AllokWordmark`/
 * `AllokNavHead`, que solo existen bajo allok).
 */
export function stateLabelFor(state: SystemState, brandId: "allok" | "rei"): string {
  if (state === "activo" && brandId !== "allok") return "Todo en orden";
  return STATE_LABEL[state];
}

/**
 * El color del punto, para donde no llega el CSS (el icono de la pestaña). En
 * la página se pinta con `data-state` y los --st-* de globals.css.
 */
export const STATE_DOT: Record<SystemState, string> = {
  activo: "#20e58d",
  atendiendo: "#5b8cff",
  atencion: "#ffb020",
  pausado: "#8a9097",
};

/**
 * El tramo del punto animado de allok.fun que le toca a cada estado (espejo de
 * `STATES[].motion` en allok-fun/src/lib/brand.ts): esperando respira,
 * procesando gira, resuelto se cierra en punto una vez y se queda quieto.
 */
export const STATE_MOTION: Record<SystemState, "esperando" | "procesando" | "resuelto"> = {
  activo: "resuelto",
  atendiendo: "procesando",
  atencion: "esperando",
  pausado: "esperando",
};

/** Lo que el estado le dice a quien no lee leyendas (allok.fun, «El sistema»). */
export const STATE_HINT: Record<SystemState, string> = {
  activo: "Atendido solo",
  atendiendo: "Hay conversación viva",
  atencion: "Te toca a ti",
  pausado: "Apagado a propósito",
};

/** Un mensaje que entró hace menos que esto y que el agente tiene, se está atendiendo. */
export const LIVE_MS = 10 * 60_000;
/** La ventana de 24 h de WhatsApp: pasada, ya no es «alguien esperando». */
export const WINDOW_MS = 24 * 60 * 60_000;

export type ConversationSignals = {
  aiEnabled: boolean;
  handoffAt: string | Date | null;
  lastInboundAt: string | Date | null;
  lastMessageAt: string | Date | null;
  unreadCount: number;
};

const ms = (v: string | Date | null) => (v === null ? null : new Date(v).getTime());

/**
 * El estado de UNA conversación.
 *
 * - La última palabra fue del negocio → all ok (aunque haya un traspaso).
 * - Traspasada a una persona, el cliente esperando, ventana abierta → te toca.
 * - La última palabra es del cliente y no pasó mucho → el agente la atiende,
 *   si la tiene. Si no la tiene (o pasaron más de 10 minutos sin respuesta),
 *   y nadie la abrió, dentro de la ventana de 24 h → te toca.
 * - Sin respuesta pero ya leída, o con la ventana cerrada → quieta (gris): ni
 *   está bien ni hay nada que hacer ya desde la bandeja.
 *
 * Una conversación leída y sin responder no cuenta como pendiente a propósito:
 * el «gracias» con que cierra todo cliente dejaría la marca en ámbar para
 * siempre, y un estado que siempre avisa deja de avisar.
 */
export function conversationState(
  c: ConversationSignals,
  agentOn: boolean,
  now = Date.now(),
): SystemState {
  const inbound = ms(c.lastInboundAt);
  const last = ms(c.lastMessageAt);
  if (inbound === null || (last !== null && last > inbound)) return "activo";
  const age = now - inbound;
  // Un traspaso espera por una persona mientras el cliente tenga la última
  // palabra y la ventana siga abierta. Contestado (también desde el teléfono)
  // o frío, deja de avisar: si no, el ámbar no se iría nunca.
  if (c.handoffAt && age < WINDOW_MS) return "atencion";
  if (agentOn && c.aiEnabled && !c.handoffAt && age < LIVE_MS) return "atendiendo";
  if (c.unreadCount > 0 && age < WINDOW_MS) return "atencion";
  return "pausado";
}

/** Por qué una conversación está como está, en palabras (Inicio, «Lo último»). */
export function conversationNote(
  c: ConversationSignals,
  state: SystemState,
  now = Date.now(),
): string {
  if (state === "activo") return "Respondida";
  if (state === "atendiendo") return `${brand().name} está respondiendo`;
  if (state === "atencion") return "Sin responder";
  const inbound = ms(c.lastInboundAt);
  return inbound !== null && now - inbound >= WINDOW_MS ? "Se cerró la ventana de 24 h" : "Leída, sin respuesta";
}

export type WhatsAppLink = "connected" | "reconnect_required" | "missing";

export type SystemInput = {
  whatsapp: WhatsAppLink;
  /** El plan deja automatizar (fuera del SaaS, siempre). */
  billingActive: boolean;
  /** En qué punto del plan está: cambia las palabras cuando `billingActive` es false. */
  plan?: PlanKind;
  agentOn: boolean;
  /** Conversaciones en `atencion`. */
  waiting: number;
  /** Conversaciones en `atendiendo` + turnos del agente en cola. */
  working: number;
  /** Los enlaces a Configuración y Agente son del propietario. */
  owner: boolean;
};

export type SystemVerdict = {
  state: SystemState;
  /** Una frase: por qué está así. */
  reason: string;
  /** Dónde se resuelve, si hay algo que hacer y quien mira puede hacerlo. */
  href: string | null;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Por qué el agente no contesta cuando el plan no lo deja, en la voz del dueño. */
function billingReason(plan: PlanKind | undefined): string {
  const name = brand().name;
  switch (plan) {
    case "trial_cap":
      return `Usaste las respuestas de la prueba: elige un plan para que ${name} siga contestando.`;
    case "trial_ended":
      return `Tu prueba terminó: elige un plan para que ${name} siga contestando.`;
    case "payment_failed":
      return `No pudimos cobrar tu plan: actualiza el pago para que ${name} siga contestando.`;
    case "canceled":
      return `Tu plan está cancelado: elige uno para que ${name} vuelva a contestar.`;
    default:
      return `Reactiva tu plan para que ${name} siga contestando.`;
  }
}

/**
 * El estado del negocio entero. Primero lo que impide funcionar (WhatsApp, el
 * plan), después quien espera, después si está apagado a propósito, y recién
 * entonces si está trabajando o todo en orden.
 */
export function systemState(i: SystemInput): SystemVerdict {
  const own = (href: string) => (i.owner ? href : null);
  if (i.whatsapp === "missing") {
    return { state: "atencion", reason: "Conecta tu WhatsApp para empezar a atender.", href: own("/settings/whatsapp") };
  }
  if (i.whatsapp === "reconnect_required") {
    return { state: "atencion", reason: "Meta cortó el acceso: reconecta tu WhatsApp.", href: own("/settings/whatsapp") };
  }
  if (!i.billingActive) {
    return { state: "atencion", reason: billingReason(i.plan), href: own("/settings/billing") };
  }
  if (i.waiting > 0) {
    return {
      state: "atencion",
      reason: `${plural(i.waiting, "conversación espera", "conversaciones esperan")} por ti.`,
      href: "/inbox",
    };
  }
  // En la gracia de un cobro fallido el agente sigue: que se vea antes de que se pause.
  if (i.plan === "payment_failed") {
    return {
      state: "atencion",
      reason: `No pudimos cobrar tu plan: actualiza el pago antes de que ${brand().name} se pause.`,
      href: own("/settings/billing"),
    };
  }
  if (!i.agentOn) {
    return { state: "pausado", reason: "El agente está apagado: contestas tú.", href: own("/agent#activar") };
  }
  if (i.working > 0) {
    return {
      state: "atendiendo",
      reason: `Respondiendo ${plural(i.working, "conversación", "conversaciones")} ahora.`,
      href: "/inbox",
    };
  }
  return { state: "activo", reason: `Todo en orden. ${brand().name} contesta por ti.`, href: null };
}

export type SystemSnapshot = SystemVerdict & {
  /**
   * El paso que toca de la puesta en marcha mientras sigue abierta (el agente
   * no está activo), para que la barra lateral diga «Siguiente: Tu negocio» y
   * no «Requiere atención» a quien todavía no ha tenido tiempo de conectar
   * nada. null con el agente activo, o para quien no es dueño.
   */
  setup?: { label: string; href: string } | null;
  whatsapp: { status: WhatsAppLink; phone: string | null };
  waiting: number;
  working: number;
};
