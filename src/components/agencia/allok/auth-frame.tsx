import { AllokWordmark } from "./mark";

/**
 * Entrada del SaaS allok, en el sistema de allok.fun («De problema a
 * sistema»): a la izquierda, en tinta, el logotipo y una sola frase con su
 * resultado en Electric Blue; a la derecha, en Cloud, el formulario. Nada más:
 * sin tablero animado ni puntos de estado, que acá todavía no hay negocio del
 * que contar nada.
 */
export function AllokAuthFrame({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh bg-subtle lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <aside className="ak-ink relative hidden flex-col justify-between overflow-hidden bg-[var(--ground)] px-12 py-11 lg:flex xl:px-16">
        <AllokWordmark width={112} />

        <div className="max-w-[34rem]">
          <p className="kicker">Recepcionista con IA para tu WhatsApp</p>
          <h2 className="mt-7 text-[clamp(2.75rem,4.4vw,4.25rem)] font-semibold leading-[0.95] tracking-[-0.05em]">
            <span className="block">Te fuiste a dormir.</span>
            <span className="block text-[var(--signal)]">Tu WhatsApp no.</span>
          </h2>
          <p className="mt-8 max-w-[27rem] text-[16px] leading-relaxed text-text-2">
            allok contesta con lo que de verdad vendes, pregunta lo que hay que preguntar y
            agenda la cita. Tú ves lo que pasó y decides cuándo entrar.
          </p>
        </div>

        <p className="kicker">Configurar nunca le escribe a tus clientes</p>
      </aside>

      <div className="flex min-h-dvh flex-col items-center justify-center px-5 py-10 sm:px-8">
        <div className="mb-10 flex flex-col items-center gap-4 text-center lg:hidden">
          <AllokWordmark width={112} className="text-foreground" />
          <p className="max-w-xs text-[15px] text-text-2">Te fuiste a dormir. Tu WhatsApp no.</p>
        </div>
        {/* Plano: la tarjeta del formulario no flota sobre Cloud, se asienta con su línea. */}
        <div className="w-full max-w-sm [&>*]:shadow-none">{children}</div>
      </div>
    </main>
  );
}
