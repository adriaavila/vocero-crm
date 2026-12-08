import { AccountClient } from "@/components/account/account-client";
import { requireSession } from "@/lib/auth/session";
import { isAllokSaaSMode } from "@/lib/tenant-host";
import { closeAccountUrl, contactChannelSuffix } from "@/components/agencia/allok/setup-contact";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const session = await requireSession();
  if (session.role !== "owner") return <AccountClient />;
  // Cerrar la cuenta pasa por Facturación: solo existe en el SaaS.
  const href = isAllokSaaSMode() ? closeAccountUrl() : null;
  return <AccountClient tusDatos={{ cerrar: href ? { href, canal: contactChannelSuffix() } : null }} />;
}
