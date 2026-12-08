"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { STATE_LABEL } from "@/lib/estado";
import { AllokWordmark, StateDot } from "./mark";
import { useSystemState } from "./system-state";

/**
 * Cabecera de la barra lateral del SaaS: la casa firma arriba (`all ● k`, con
 * el punto en el estado real) y debajo el negocio con su número de WhatsApp —
 * el mismo encabezado que el centro de control de allok.fun. Si hay algo que
 * hacer, la tarjeta lleva a donde se resuelve.
 */
export function AllokNavHead({ businessName }: { businessName: string }) {
  const snapshot = useSystemState();
  if (!snapshot) return null;
  const { whatsapp, setup } = snapshot;
  // Puesta en marcha abierta y lo único que falta es la puesta en marcha misma
  // (WhatsApp sin conectar o agente apagado): la tarjeta dice qué toca, en
  // quieto. «Requiere atención» es para algo que se rompió o espera a alguien.
  const settingUp = Boolean(setup) && (whatsapp.status === "missing" || snapshot.state === "pausado");
  const state = settingUp ? "pausado" : snapshot.state;
  const reason = settingUp && setup ? `Siguiente: ${setup.label}.` : snapshot.reason;
  const href = settingUp && setup ? setup.href : snapshot.href;

  const body = (
    <>
      <span className="flex items-center gap-2" data-state={state}>
        <StateDot state={state} size={7} decorative />
        <span className="text-[12.5px] font-semibold text-[var(--st-ink)]">{settingUp ? "Puesta en marcha" : STATE_LABEL[state]}</span>
        {href && <ArrowUpRight className="ml-auto h-3.5 w-3.5 text-text-3" strokeWidth={1.8} aria-hidden />}
      </span>
      <span className="mt-2.5 block truncate text-[13.5px] font-semibold leading-tight text-foreground">
        {businessName}
      </span>
      {(whatsapp.phone || !settingUp) && (
        <span className="mt-1 block truncate font-mono text-[11px] text-text-3">
          {whatsapp.phone ?? "WhatsApp sin conectar"}
        </span>
      )}
      <span className="mt-2.5 block border-t pt-2.5 text-[12px] leading-snug text-text-2">{reason}</span>
    </>
  );

  return (
    <div className="min-w-0 flex-1">
      <AllokWordmark className="ml-0.5 text-foreground" />
      {href ? (
        <Link
          href={href}
          className="mt-6 block border bg-background p-3 transition-colors hover:border-border-strong"
        >
          {body}
        </Link>
      ) : (
        <div className="mt-6 border bg-background p-3">{body}</div>
      )}
    </div>
  );
}

/** La marca en la barra superior del móvil, y a su lado el estado en su propio punto. */
export function AllokShellBrand() {
  const snapshot = useSystemState();
  if (!snapshot) return null;
  const settingUp = Boolean(snapshot.setup) && (snapshot.whatsapp.status === "missing" || snapshot.state === "pausado");
  return (
    <span className="inline-flex items-center gap-2.5 text-foreground">
      <AllokWordmark />
      <StateDot state={settingUp ? "pausado" : snapshot.state} size={7} />
    </span>
  );
}
