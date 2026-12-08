import { brand } from "@/lib/brand";

/**
 * Fork (agencia): lo que comparten los términos y la privacidad del SaaS de
 * allok. El correo es el mismo de los textos legales de allok.fun; el
 * WhatsApp sale de la marca, así no hay dos números que se desincronicen.
 */
export const CORREO_LEGAL = "hi@allok.fun";
export const ACTUALIZADO = "8 de diciembre de 2026";

/** «13479745199» → «+1 347 974 5199»; otro país queda con su prefijo y sin espacios. */
export function telefonoVisible(digits: string): string {
  const nanp = /^1(\d{3})(\d{3})(\d{4})$/.exec(digits);
  return nanp ? `+1 ${nanp[1]} ${nanp[2]} ${nanp[3]}` : `+${digits}`;
}

export function AllokContacto() {
  const whatsapp = brand().contact.whatsapp;
  return (
    <>
      <a href={`mailto:${CORREO_LEGAL}`}>{CORREO_LEGAL}</a>
      {whatsapp && (
        <>
          {" "}o por WhatsApp al <a href={`https://wa.me/${whatsapp}`}>{telefonoVisible(whatsapp)}</a>
        </>
      )}
    </>
  );
}
