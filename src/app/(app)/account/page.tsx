import { cookies } from "next/headers";
import { AccountClient } from "@/components/account/account-client";
import { EsperandoCard } from "@/components/settings/esperando-card";
import { avisoEsperandoDeCookie, ESPERANDO_COOKIE } from "@/lib/esperando";

export default async function AccountPage() {
  // Upstream 077 — Lo que esta persona ve de «Esperando» es suyo, como su
  // contraseña: vive en Mi cuenta. Se lee de su cookie en el servidor.
  const avisoEsperando = avisoEsperandoDeCookie((await cookies()).get(ESPERANDO_COOKIE)?.value);
  return <AccountClient extra={<EsperandoCard inicial={avisoEsperando} />} />;
}
