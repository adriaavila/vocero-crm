import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { isAllokSaaSMode } from "@/lib/tenant-host";
import { InboxClient } from "@/components/inbox/inbox-client";
import { requireSession } from "@/lib/auth/session";
import { CHANNEL_ORDER } from "@/lib/channels";
import { enabledChannels } from "@/server/channels/enabled";

export const dynamic = "force-dynamic";

export default async function InboxPage() {
  const session = await requireSession();
  /**
   * 014 — Qué bandejas existen se decide en el servidor, no mirando los datos.
   * Si se dedujera de las conversaciones cargadas, la marca de canal aparecería
   * y desaparecería sola: una instancia con Instagram encendido pero sin DMs
   * todavía se vería como una instancia de un solo canal, y el primer mensaje
   * repintaría la lista entera.
   */
  const enabled = enabledChannels();
  const channels = CHANNEL_ORDER.filter((c) => enabled.has(c));

  // En el SaaS la bandeja vacía manda a probar el agente en vez de cargar datos de demostración.
  const saasMode = isAllokSaaSMode();
  const whatsappConnected = saasMode
    ? (await getDb().select({ status: schema.metaCredentials.status }).from(schema.metaCredentials)
        .where(scoped(schema.metaCredentials.organizationId, session.organizationId)).limit(1))[0]?.status === "connected"
    : true;

  return (
    <InboxClient
      channels={channels}
      owner={session.role === "owner"}
      saasMode={saasMode}
      whatsappConnected={whatsappConnected}
    />
  );
}
