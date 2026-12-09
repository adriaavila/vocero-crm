import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth/session";
import { CobrosClient } from "@/components/agencia/cobros/cobros-client";
import { cobrosEnabled } from "@/server/agencia/cobros-flag";

export const dynamic = "force-dynamic";

/** Fork (agencia) — Cobros: recordatorios de pago por WhatsApp. Bandera `COBROS`. */
export default async function CobrosPage() {
  if (!cobrosEnabled()) notFound();
  const session = await requireSession();
  return (
    <div className="flex h-full flex-col">
      <header className="border-b px-4 py-3 sm:px-6 sm:py-4">
        <h2 className="page-title text-[17px] font-bold tracking-tight">Cobros</h2>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <CobrosClient esDueno={session.role === "owner"} />
      </div>
    </div>
  );
}
