"use client";

import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { lecturaDeFicha, type LecturaVista } from "@/lib/lectura";
import { cn } from "@/lib/utils";

/**
 * Fork — «leyó tu chat», en una franja bajo la cabecera del hilo. En el
 * celular el panel de detalles está cerrado, y quien abre un chat que no
 * atendió necesita ver en qué quedó antes de leerlo entero. La nota completa
 * (con la frase del cliente) vive en el panel: `LecturaCard`.
 *
 * `version` cambia cuando llega un mensaje: la nota se vuelve a pedir.
 */
export function LecturaBanner({ contactId, version }: { contactId: string; version: string | null }) {
  const [lectura, setLectura] = useState<LecturaVista | null>(null);

  useEffect(() => {
    let vivo = true;
    setLectura(null);
    fetch(`/api/contacts/${contactId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { contact?: { ficha?: Record<string, unknown> | null } } | null) => {
        if (vivo) setLectura(lecturaDeFicha(json?.contact?.ficha));
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [contactId, version]);

  if (!lectura || (!lectura.paso && !lectura.resumen)) return null;

  return (
    <div className="flex items-start gap-2 border-b bg-card px-3 py-2 md:px-5" data-testid="lectura-banner">
      <span
        className={cn(
          "mt-px shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
          lectura.caliente ? "bg-brand-tint text-brand-text" : "bg-accent text-text-2"
        )}
      >
        {lectura.intencionLabel}
      </span>
      <p className="min-w-0 flex-1 text-xs leading-snug text-foreground">
        {lectura.paso ? (
          <>
            <ArrowRight className="mr-1 inline h-3.5 w-3.5 -translate-y-px text-brand" strokeWidth={2} />
            {lectura.paso}
          </>
        ) : (
          lectura.resumen
        )}
      </p>
    </div>
  );
}
