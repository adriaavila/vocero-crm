import { cookies } from "next/headers";
import { AccountClient } from "@/components/account/account-client";
import { EsperandoCard } from "@/components/settings/esperando-card";
import { avisoEsperandoDeCookie, ESPERANDO_COOKIE } from "@/lib/esperando";
import { requireSession } from "@/lib/auth/session";
import { isAllokSaaSMode } from "@/lib/tenant-host";
import { closeAccountUrl, contactChannelSuffix } from "@/components/agencia/allok/setup-contact";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const session = await requireSession();
  // Upstream 077 — Lo que esta persona ve de «Esperando» es suyo, como su
  // contraseña: vive en Mi cuenta. Se lee de su cookie en el servidor.
  const avisoEsperando = avisoEsperandoDeCookie((await cookies()).get(ESPERANDO_COOKIE)?.value);
  const extra = <EsperandoCard inicial={avisoEsperando} />;
  if (session.role !== "owner") return <AccountClient extra={extra} />;
  // Cerrar la cuenta pasa por Facturación: solo existe en el SaaS.
  const href = isAllokSaaSMode() ? closeAccountUrl() : null;
  return (
    <AccountClient
      extra={extra}
      tusDatos={{ cerrar: href ? { href, canal: contactChannelSuffix() } : null }}
    />
  );
}
