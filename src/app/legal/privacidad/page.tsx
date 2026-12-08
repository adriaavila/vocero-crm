import type { Metadata } from "next";
import { LegalPage } from "@/app/(marketing)/legal-page";
import { ACTUALIZADO, AllokContacto } from "../legal-allok";

export const metadata: Metadata = {
  title: "Política de privacidad de allok",
  description: "Qué datos trata allok, para qué, con quién los comparte y cómo pedir que se borren.",
};

/**
 * Tiene que decir lo que el producto hace de verdad: Meta la revisa, y un
 * negocio la lee antes de conectar el WhatsApp de sus clientes. Si cambia un
 * proveedor o un plazo en el código, cambia aquí.
 */
export default function AllokPrivacidadPage() {
  return (
    <LegalPage title="Política de privacidad" updated={ACTUALIZADO}>
      <p>
        Esta política explica qué datos trata <strong>ALLOK LLC</strong> al
        prestar allok, para qué, con quién los comparte y qué puedes hacer con
        ellos.
      </p>

      <h2>Dos tipos de datos</h2>
      <ul>
        <li>
          <strong>Los de tu cuenta</strong>: los tuyos, los de tu equipo y los
          de tu negocio. Sobre estos decide y responde allok.
        </li>
        <li>
          <strong>Los de tus clientes</strong>: las personas que le escriben a
          tu negocio por WhatsApp. Son de tu negocio; allok los trata solo para
          prestarte el servicio y según tus instrucciones. Si uno de tus
          clientes pregunta por sus datos, le responde tu negocio, y nosotros te
          ayudamos.
        </li>
      </ul>

      <h2>Qué datos tratamos</h2>
      <ul>
        <li>
          <strong>Cuenta</strong>: nombre, correo y contraseña (guardada de
          forma que nadie puede leerla), el nombre de tu negocio y de dónde
          llegaste a registrarte, por ejemplo un anuncio.
        </li>
        <li>
          <strong>Tu negocio</strong>: lo que le enseñas al agente (servicios,
          precios, horarios, preguntas y tono), también lo que sale de tu web o
          de los chats que subes para enseñarle. De esos chats solo llega a
          nuestro servidor el texto, sin nombres, teléfonos ni correos.
        </li>
        <li>
          <strong>WhatsApp</strong>: el número conectado, los identificadores de
          tu cuenta de WhatsApp Business y el permiso de acceso, que guardamos
          cifrado.
        </li>
        <li>
          <strong>Conversaciones</strong>: los mensajes con tus clientes, sus
          fotos y notas de voz, y lo que el agente entiende de ellas (la
          transcripción de un audio o la descripción de una foto).
        </li>
        <li>
          <strong>Contactos y ventas</strong>: nombre y teléfono de cada
          cliente, las notas, su ficha, la etapa de venta y sus citas.
        </li>
        <li>
          <strong>Pago</strong>: tu plan y el estado del cobro. La tarjeta la
          procesa Stripe; allok no la ve ni la guarda.
        </li>
        <li>
          <strong>Datos técnicos</strong>: los registros del servidor que hacen
          falta para que allok funcione, protegerlo y corregir errores.
        </li>
      </ul>

      <h2>Para qué los usamos</h2>
      <ul>
        <li>Para que el agente conteste, agende y te pase las conversaciones que necesitan a una persona.</li>
        <li>Para mostrarte tu bandeja, tus contactos, tus ventas, tus resultados y tus avisos.</li>
        <li>Para cobrar, darte soporte, cuidar la seguridad y mejorar allok.</li>
      </ul>
      <p>No vendemos datos, no los usamos para publicidad y no entrenamos modelos propios con ellos.</p>

      <h2>Con quién los compartimos</h2>
      <p>Solo con los proveedores que hacen falta para prestar el servicio, cada uno con sus propias condiciones de privacidad:</p>
      <ul>
        <li><strong>Meta</strong> (WhatsApp Business Platform), para recibir y enviar los mensajes.</li>
        <li>
          <strong>Proveedores de modelos de IA</strong> (hoy, OpenAI y
          OpenRouter), que reciben lo necesario para redactar cada respuesta,
          transcribir un audio o describir una foto.
        </li>
        <li><strong>Stripe</strong>, para los pagos.</li>
        <li><strong>Resend</strong>, para los correos de tu cuenta, como recuperar tu contraseña.</li>
        <li><strong>Hostinger</strong>, donde están los servidores de allok.</li>
        <li>
          Si los conectas: <strong>Google Calendar</strong> (tu agenda) y{" "}
          <strong>Zoom</strong> o <strong>Google Meet</strong> (las citas por
          videollamada). Si activas los avisos en tu celular, los entrega el
          servicio de notificaciones de tu navegador.
        </li>
      </ul>
      <p>
        Estos proveedores pueden tratar los datos en Estados Unidos y otros
        países. También podemos entregar datos si una ley o una autoridad
        competente nos lo exige.
      </p>

      <h2>Cuánto tiempo los guardamos</h2>
      <p>
        Mientras tu cuenta exista. Si cancelas el plan, se guardan para que
        puedas volver donde lo dejaste, hasta que nos pidas borrarlos. Lo
        borrado puede quedar un tiempo en las copias de seguridad, hasta que
        esas copias se renueven.
      </p>

      <h2>Seguridad</h2>
      <p>
        El permiso de WhatsApp y las demás llaves se guardan cifrados, las
        contraseñas no se pueden leer y cada negocio ve solo lo suyo. Ningún
        sistema es infalible: si un incidente afectara tus datos, te avisamos.
      </p>

      <h2 id="tus-derechos">Tus derechos y cómo borrar tus datos</h2>
      <ul>
        <li>
          Puedes pedir ver, corregir, recibir una copia o borrar tus datos
          escribiéndonos a <AllokContacto />. Respondemos en un máximo de 7
          días hábiles.
        </li>
        <li>Tus contactos los descargas tú mismo, en un CSV, desde Mi cuenta → Tus datos.</li>
        <li>
          Para cerrar tu cuenta, cancela el plan en Facturación y escríbenos
          pidiendo que borremos tu negocio. Lo hacemos en un máximo de 7 días
          hábiles, con sus conversaciones, contactos y el resto de sus datos.
        </li>
        <li>
          Si le escribiste a un negocio que usa allok y quieres que se borren
          tus datos, pídeselo a ese negocio. Si no te responde, escríbenos y lo
          resolvemos con él.
        </li>
      </ul>

      <h2>Menores de edad</h2>
      <p>allok es para negocios y no está dirigido a menores de 18 años.</p>

      <h2>Cambios</h2>
      <p>Si esta política cambia en algo importante, te avisamos antes de que aplique.</p>

      <h2>Contacto</h2>
      <p>Responsable: ALLOK LLC (Wyoming, Estados Unidos). Escríbenos a <AllokContacto />.</p>
    </LegalPage>
  );
}
