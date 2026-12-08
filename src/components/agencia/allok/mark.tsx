import { STATE_LABEL, STATE_MOTION, type SystemState } from "@/lib/estado";
import { cn } from "@/lib/utils";

type Motion = (typeof STATE_MOTION)[SystemState] | "secuencia";

/**
 * El punto de estado. El color sale de `data-state` (globals.css), así que
 * dentro de un trozo de tinta ya se pinta en su versión oscura. El punto chico
 * de una lista late solo mientras algo está en vuelo (`atendiendo`).
 *
 * Con `motion` es el punto de allok.fun: el tramo de su estado (respira, gira
 * o se cierra en punto), o `secuencia`, los tres seguidos una vez. Solo de
 * 12 px para arriba: más chico, el anillo no se lee. Cambia de estado → vuelve
 * a entrar, así que volver a «all ok» se ve: el anillo se cierra en punto.
 */
export function StateDot({
  state,
  size = 8,
  className,
  decorative = false,
  motion,
}: {
  state: SystemState;
  size?: number;
  className?: string;
  /** `true` cuando el estado ya está escrito al lado: no se anuncia dos veces. */
  decorative?: boolean;
  motion?: true | Motion;
}) {
  const a11y = {
    role: decorative ? undefined : "img",
    "aria-label": decorative ? undefined : STATE_LABEL[state],
    "aria-hidden": decorative || undefined,
  };
  if (motion) {
    const tramo = motion === true ? STATE_MOTION[state] : motion;
    return (
      <span
        key={`${state}-${tramo}`}
        data-state={state}
        data-motion={tramo}
        className={cn("ak-live", className)}
        style={{ width: size, height: size }}
        {...a11y}
      >
        <svg viewBox="0 0 64 64" aria-hidden focusable="false">
          <circle className="ak-live-ring" cx="32" cy="32" r="18" pathLength={100} />
          <circle className="ak-live-fill" cx="32" cy="32" r="18" />
        </svg>
      </span>
    );
  }
  return (
    <span
      data-state={state}
      data-live={state === "atendiendo" || undefined}
      className={cn("ak-dot", className)}
      style={{ width: size, height: size }}
      {...a11y}
    />
  );
}

/**
 * El logotipo de allok (sistema de allok.fun, «De problema a sistema»): se
 * DIBUJA con la geometría del máster (282 × 116, trazo 13), nunca se escribe
 * en Geist. Monocromo y estable en `currentColor`: tinta sobre Cloud, Cloud
 * sobre tinta. El estado ya no vive en la `o`: va en su propio punto
 * (`StateDot`) al lado de lo que describe. 96 px es su ancho mínimo.
 */
export function AllokWordmark({ width = 96, className }: { width?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 282 116"
      width={width}
      height={Math.round((width * 116) / 282)}
      role="img"
      aria-label="allok"
      className={cn("block shrink-0", className)}
    >
      <path
        d="M63 44V96 M63 70a26 26 0 1 1-52 0a26 26 0 1 1 52 0 M94 18V96 M125 18V96 M202.9 72.27A26 26 0 1 0 179.27 95.9 M231 18V96 M262 44L231 70L266 96"
        fill="none"
        stroke="currentColor"
        strokeWidth="13"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="195.38" cy="88.38" r="6.5" fill="currentColor" />
    </svg>
  );
}

/**
 * El símbolo solo: el lazo abierto abajo a la derecha (radio 24, trazo 12 en
 * una rejilla de 80) y el punto que lo cierra, en Electric Blue. 20 px mínimo.
 */
export function AllokMark({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 80 80" width={size} height={size} aria-hidden="true" className={cn("block shrink-0", className)}>
      <path d="M63.909 42.092A24 24 0 1 0 42.092 63.909" fill="none" stroke="currentColor" strokeWidth="12" strokeLinecap="round" />
      <circle cx="56.971" cy="56.971" r="6" fill="var(--signal, #315cff)" />
    </svg>
  );
}
