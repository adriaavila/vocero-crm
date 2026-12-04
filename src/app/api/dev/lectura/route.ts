import { mockGuard } from "@/lib/dev-guard";
import { barrerLecturas } from "@/server/agencia/lectura";

export const dynamic = "force-dynamic";

/**
 * Mock/E2E: corre una pasada de «leyó tu chat» sin esperar al barrido ni a
 * que la conversación lleve diez minutos callada. 404 en producción.
 */
export async function POST() {
  const guard = mockGuard();
  if (guard) return guard;
  return Response.json(await barrerLecturas(new Date(), { quietaMs: 0, limit: 50 }));
}
