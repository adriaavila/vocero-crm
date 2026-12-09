import { ArrowRight, Quote } from "lucide-react";
import { lecturaDeFicha } from "@/lib/lectura";
import { cn } from "@/lib/utils";

/**
 * Fork — «leyó tu chat»: la nota que deja la lectura de la conversación
 * (`server/agencia/lectura.ts`), arriba de la ficha. Es lo primero que mira
 * quien abre un chat que no atendió: qué busca, qué tan cerca está y qué hay
 * que hacer ahora. La frase del cliente va al pie para que el dato se pueda
 * comprobar sin releer el hilo.
 *
 * No pinta nada si la conversación no se ha leído.
 */
export function LecturaCard({ ficha }: { ficha: Record<string, unknown> | null | undefined }) {
  const lectura = lecturaDeFicha(ficha);
  if (!lectura) return null;

  return (
    <section className="border-b p-4" data-testid="lectura-card">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="kicker">Resumen del chat</p>
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-[11px] font-medium",
            lectura.caliente ? "bg-brand-tint text-brand-text" : "bg-accent text-text-2"
          )}
        >
          {lectura.intencionLabel}
        </span>
      </div>

      {lectura.resumen && <p className="text-xs leading-relaxed text-foreground">{lectura.resumen}</p>}

      {lectura.casa && (
        <p className="mt-1.5 text-xs text-text-3">
          Le interesa: <span className="text-foreground">{lectura.casa}</span>
        </p>
      )}

      {lectura.paso && (
        <p className="mt-2.5 flex items-start gap-1.5 rounded-md border bg-card p-2 text-xs font-medium leading-snug text-foreground">
          <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" strokeWidth={2} />
          {lectura.paso}
        </p>
      )}

      {lectura.dijo && (
        <p className="mt-2 flex items-start gap-1.5 text-[11px] italic leading-snug text-text-3">
          <Quote className="mt-0.5 h-3 w-3 shrink-0" strokeWidth={1.7} />
          {lectura.dijo}
        </p>
      )}
    </section>
  );
}
