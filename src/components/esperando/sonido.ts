"use client";

/**
 * Upstream 077 — El sonido del aviso «un cliente lleva 15 min esperando a una
 * persona»: tres notas graves que bajan (≈ 0.7 s). El navegador no deja sonar
 * nada hasta que la persona toca la página: el contexto de audio se crea y se
 * desbloquea con el primer toque o tecla (`desbloquearAudio`). Sin eso, no
 * suena y el aviso se ve igual.
 */

let contexto: AudioContext | null = null;

function obtenerContexto(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (contexto) return contexto;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    contexto = new Ctor();
  } catch {
    return null;
  }
  return contexto;
}

/** Se llama con el primer gesto de la persona. */
export function desbloquearAudio(): void {
  const ctx = obtenerContexto();
  if (ctx && ctx.state === "suspended") void ctx.resume().catch(() => {});
}

export function reproducirAvisoEspera(): void {
  const ctx = contexto;
  if (!ctx || ctx.state !== "running") return;
  const t0 = ctx.currentTime;
  for (const [i, frecuencia] of [659, 523, 392].entries()) {
    const inicio = t0 + i * 0.22;
    const osc = ctx.createOscillator();
    const vol = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.value = frecuencia;
    vol.gain.setValueAtTime(0.0001, inicio);
    vol.gain.exponentialRampToValueAtTime(0.3, inicio + 0.02);
    vol.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.32);
    osc.connect(vol).connect(ctx.destination);
    osc.start(inicio);
    osc.stop(inicio + 0.34);
  }
}
