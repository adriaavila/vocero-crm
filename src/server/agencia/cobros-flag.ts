/**
 * Fork (agencia) — Si esta instancia tiene Cobros o no.
 *
 * Mismo patrón que la agenda (`server/agenda/flag.ts`, ADR-001): el código
 * viaja siempre, la migración se aplica siempre (tablas vacías son inertes) y
 * lo que decide si existe para el usuario es la variable `COBROS`. Apagada,
 * no hay pestaña, las rutas responden 404 y un «ya pagué» entrante no toca
 * nada.
 */
import { parseAgendaFlag } from "@/server/agenda/flag";

export function cobrosEnabled(): boolean {
  return parseAgendaFlag(process.env.COBROS);
}

export function cobrosDisabledResponse(): Response {
  return new Response(null, { status: 404 });
}
