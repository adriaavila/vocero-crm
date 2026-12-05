"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  cookieDeAvisoEsperando,
  esperasDe,
  ESPERANDO_COOKIE,
  ESPERANDO_COOKIE_MAX_AGE,
  RELOJ_MS,
  RESPALDO_MS,
  type AvisoEsperandoDto,
  type Espera,
  type EsperaDto,
} from "@/lib/esperando";

/**
 * Upstream 077 — De dónde sacan el cintillo y el aviso quién espera.
 *
 * En upstream leen la lista que el menú ya mantiene; el menú del fork solo
 * pide el número de no leídas, así que aquí se pide `/api/conversations/
 * esperando` (la misma regla y la misma copia en caché que la pestaña). No
 * abre otra conexión en vivo: el menú, que ya escucha `/api/events`, avisa
 * con `EVENTO_REFRESCAR_ESPERANDO` (una conexión más por pestaña agota las 6
 * que el navegador permite por sitio).
 */

/** El menú avisa que llegó un evento en vivo (mensaje, cambio de conversación). */
export const EVENTO_REFRESCAR_ESPERANDO = "vocero:refrescar-esperando";

export function pedirRefrescarEsperando(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENTO_REFRESCAR_ESPERANDO));
}

/**
 * Lo que cada persona eligió ver de «Esperando» cambia desde Mi cuenta o
 * desde el cintillo, y el cintillo de arriba ya está pintado: este evento le
 * avisa sin recargar.
 */
const EVENTO_AJUSTE = "vocero:aviso-esperando";

/** Guarda la elección de esta persona (cookie) y la avisa. */
export function guardarAvisoEsperando(a: AvisoEsperandoDto): void {
  try {
    document.cookie = `${ESPERANDO_COOKIE}=${cookieDeAvisoEsperando(a)};path=/;max-age=${ESPERANDO_COOKIE_MAX_AGE};samesite=lax`;
  } catch {
    // Sin cookies vale lo de esta pestaña hasta recargar; nada se rompe.
  }
  window.dispatchEvent(new CustomEvent<AvisoEsperandoDto>(EVENTO_AJUSTE, { detail: a }));
}

export function useCambiosDeAjuste(alCambiar: (a: AvisoEsperandoDto) => void): void {
  const ref = useRef(alCambiar);
  ref.current = alCambiar;
  useEffect(() => {
    const oir = (e: Event) => ref.current((e as CustomEvent<AvisoEsperandoDto>).detail);
    window.addEventListener(EVENTO_AJUSTE, oir);
    return () => window.removeEventListener(EVENTO_AJUSTE, oir);
  }, []);
}

/** La hora, refrescada cada `RELOJ_MS`: los minutos avanzan sin pedir nada. */
export function useReloj(ms: number = RELOJ_MS): number {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return ahora;
}

type EsperaRemota = EsperaDto & { id: string; nombre: string };

/** Quién espera ahora, de la que más lleva a la que menos (null = sin lista aún). */
export function useEsperas(): Espera[] | null {
  const [lista, setLista] = useState<EsperaRemota[] | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pedir = useCallback(async () => {
    const res = await fetch("/api/conversations/esperando").catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json().catch(() => null)) as { esperas?: EsperaRemota[] } | null;
    if (data?.esperas) setLista(data.esperas);
  }, []);

  useEffect(() => {
    void pedir();
    // Una ráfaga de eventos es UNA consulta.
    const programar = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void pedir(), 800);
    };
    window.addEventListener(EVENTO_REFRESCAR_ESPERANDO, programar);
    // Respaldo de baja frecuencia por si se perdió un evento; solo con la
    // página al frente: una pestaña olvidada no consulta nada.
    const respaldo = setInterval(() => {
      if (document.visibilityState === "visible") void pedir();
    }, RESPALDO_MS);
    const alVolver = () => {
      if (document.visibilityState === "visible") programar();
    };
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      window.removeEventListener(EVENTO_REFRESCAR_ESPERANDO, programar);
      document.removeEventListener("visibilitychange", alVolver);
      clearInterval(respaldo);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [pedir]);

  const ahora = useReloj();
  // La misma lista y la misma hora dan el mismo arreglo: el aviso solo
  // reevalúa cuando de verdad cambió algo.
  return useMemo(
    () =>
      lista
        ? esperasDe(
            lista.map((e) => ({ id: e.id, contact: { name: e.nombre }, espera: { desde: e.desde, hasta: e.hasta } })),
            ahora
          )
        : null,
    [lista, ahora]
  );
}
