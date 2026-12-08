import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/app/(marketing)/legal-page";
import { PAST_DUE_GRACE_DAYS, TRIAL_AI_REPLIES } from "@/lib/plan-estado";
import { PLAN_CATALOG } from "@/lib/saas-plans";
import { SELF_SERVE_TRIAL_DAYS } from "@/server/saas/billing";
import { ACTUALIZADO, AllokContacto } from "../legal-allok";

export const metadata: Metadata = {
  title: "Términos del servicio de allok",
  description: "Las condiciones de allok: la prueba gratis, el cobro, cómo cancelar, el agente de IA y el uso de WhatsApp.",
};

/** Las cifras salen de las mismas constantes que usa el producto: si cambian allí, cambian aquí. */
export default function AllokTerminosPage() {
  const completo = PLAN_CATALOG.pro;
  return (
    <LegalPage title="Términos del servicio" updated={ACTUALIZADO}>
      <p>
        Estos términos regulan el uso de allok: un agente de IA que contesta el
        WhatsApp de tu negocio, con bandeja, ventas por etapas y agenda. Lo
        ofrece <strong>ALLOK LLC</strong>, una sociedad de responsabilidad
        limitada de Wyoming (Estados Unidos). Al crear tu cuenta los aceptas en
        nombre de tu negocio.
      </p>

      <h2>La prueba gratis</h2>
      <ul>
        <li>Tienes {SELF_SERVE_TRIAL_DAYS} días gratis del plan {completo.name}, sin tarjeta.</li>
        <li>Durante la prueba el agente contesta hasta {TRIAL_AI_REPLIES} mensajes.</li>
        <li>Si la prueba termina o llega a ese tope, el agente se pausa hasta que elijas un plan. No se borra nada.</li>
        <li>
          Si eliges pagar al registrarte, igual tienes tus {SELF_SERVE_TRIAL_DAYS} días
          gratis: el primer cobro llega cuando terminan.
        </li>
      </ul>

      <h2>Precio y cobro</h2>
      <ul>
        <li>{completo.name} cuesta US${completo.priceUsd} al mes. Antes de pagar siempre ves el precio vigente.</li>
        <li>Se cobra por mes adelantado, con tarjeta, a través de Stripe. allok no ve ni guarda los datos de tu tarjeta.</li>
        <li>
          Si un cobro falla, tienes {PAST_DUE_GRACE_DAYS} días para resolverlo; después,
          el agente se pausa hasta que se pague. Tus conversaciones y datos se mantienen.
        </li>
        <li>Si el precio cambia, te avisamos con 30 días de anticipación y el cambio aplica desde la renovación siguiente.</li>
        <li>Si en tu país corresponde algún impuesto sobre el servicio, corre por tu cuenta.</li>
        <li>
          Los mensajes que cobra Meta (por ejemplo, las plantillas que se envían
          fuera de la ventana de 24 horas) los factura Meta a la cuenta de
          WhatsApp Business de tu negocio, aparte del plan. Hoy, contestarle a
          quien te escribió en las últimas 24 horas no tiene costo de Meta.
        </li>
      </ul>

      <h2>Cancelar</h2>
      <p>
        Cancelas cuando quieras desde Facturación, sin permanencia ni
        penalidad. El plan sigue activo hasta el final del mes que ya pagaste y
        no se renueva; cancelar no devuelve lo que ya pagaste de ese mes.
      </p>
      <p>
        Cancelar no borra nada: si vuelves, tu agente y tus conversaciones
        siguen ahí. Antes de irte puedes descargar tus contactos desde Mi
        cuenta, y si quieres que borremos tu negocio y sus datos, lo explica la{" "}
        <Link href="/legal/privacidad#tus-derechos">política de privacidad</Link>.
      </p>

      <h2>Tu cuenta y tu WhatsApp</h2>
      <ul>
        <li>Respondes por lo que hagan las personas a las que les das acceso.</li>
        <li>
          Tienes que tener derecho a usar el número que conectas y cumplir las
          políticas de WhatsApp Business y de comercio de Meta. Meta puede
          limitar o dar de baja un número que no las cumpla; eso no depende de
          allok.
        </li>
        <li>Lo que le enseñas al agente (servicios, precios, horarios, textos) es tuyo, y respondes por que sea cierto.</li>
      </ul>

      <h2>Qué no se puede hacer</h2>
      <ul>
        <li>Mandar mensajes que la gente no pidió, spam o mensajes a listas compradas.</li>
        <li>Usar allok para engañar o estafar, o para ofrecer lo que prohíben la ley o las políticas de Meta.</li>
        <li>Intentar entrar a los datos de otro negocio o a la infraestructura, o saltarse sus límites.</li>
        <li>Revender el acceso sin un acuerdo por escrito.</li>
      </ul>
      <p>Si pasa, podemos pausar o cerrar la cuenta.</p>

      <h2>El agente de IA</h2>
      <p>
        El agente contesta con lo que le enseñaste y está hecho para pasarte la
        conversación cuando no sabe algo. Aun así, <strong>es un sistema
        automático y puede equivocarse</strong>: revisa las conversaciones y
        corrige lo que haga falta. Lo que se le dice a tu cliente sigue siendo
        responsabilidad de tu negocio. El agente no firma ni cierra nada por
        ti, y lo pausas cuando quieras. Lo que pruebas en «Probar» nunca sale a
        WhatsApp.
      </p>

      <h2>Disponibilidad</h2>
      <p>
        Trabajamos para que allok funcione siempre, pero no podemos garantizar
        que no haya cortes, incluidos los de WhatsApp, Meta o los proveedores de
        IA. Si un mantenimiento necesita un corte, avisamos antes cuando se puede.
      </p>

      <h2>Responsabilidad</h2>
      <p>
        allok se ofrece tal como está. En la medida en que la ley lo permita,
        ALLOK LLC no responde por pérdidas indirectas, como ventas o clientes
        perdidos, y su responsabilidad total se limita a lo que pagaste en los
        últimos 12 meses.
      </p>

      <h2>Cambios</h2>
      <p>
        Si estos términos cambian en algo importante, te avisamos por correo o
        dentro de allok antes de que apliquen. Seguir usando allok después
        significa que aceptas el cambio.
      </p>

      <h2>Ley aplicable</h2>
      <p>Estos términos se rigen por las leyes del estado de Wyoming, Estados Unidos.</p>

      <h2>Contacto</h2>
      <p>Para cualquier duda, escríbenos a <AllokContacto />.</p>
    </LegalPage>
  );
}
