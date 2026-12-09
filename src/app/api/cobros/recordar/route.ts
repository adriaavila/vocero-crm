import { z } from "zod";
import { apiError, parseBody, withOwner } from "@/lib/api";
import { cobrosDisabledResponse, cobrosEnabled } from "@/server/agencia/cobros-flag";
import { cobrosQueTocanHoy, CobrosError, recordarCobros } from "@/server/agencia/cobros";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.union([
  z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(500) }).strict(),
  z.object({ queTocanHoy: z.literal(true) }).strict(),
]);

/**
 * Manda el recordatorio por WhatsApp: a los cobros elegidos o a todos los
 * que hoy tocan según los ajustes. Cada envío es una plantilla que Meta
 * cobra, por eso es solo del dueño.
 */
export const POST = withOwner<[Request]>(async (session, req: Request) => {
  if (!cobrosEnabled()) return cobrosDisabledResponse();
  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;
  const ids = "ids" in body.data ? body.data.ids : await cobrosQueTocanHoy(session.organizationId);
  try {
    const resultados = await recordarCobros(session.organizationId, ids, { senderUserId: session.userId });
    return Response.json({
      enviados: resultados.filter((r) => r.ok).length,
      fallidos: resultados.filter((r) => !r.ok).length,
      resultados,
    });
  } catch (err) {
    if (err instanceof CobrosError) return apiError(400, err.code, err.message);
    throw err;
  }
});
