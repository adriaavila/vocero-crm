import { z } from "zod";
import { apiError, parseBody, withAuth, withOwner } from "@/lib/api";
import { cobrosDisabledResponse, cobrosEnabled } from "@/server/agencia/cobros-flag";
import { borrarCobro, cambiarEstadoCobro } from "@/server/agencia/cobros";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const PatchBody = z.object({ accion: z.enum(["pagado", "pendiente", "anulado"]) }).strict();

/** Confirmar el pago, devolverlo a pendiente («no era») o anularlo. Todo el equipo. */
export const PATCH = withAuth(async (session, req: Request, ctx: Params) => {
  if (!cobrosEnabled()) return cobrosDisabledResponse();
  const { id } = await ctx.params;
  const body = await parseBody(req, PatchBody);
  if (!body.ok) return body.response;
  const ok = await cambiarEstadoCobro(session.organizationId, id, body.data.accion);
  if (!ok) return apiError(404, "not_found", "Cobro no encontrado");
  return Response.json({ ok: true });
});

/** Borrar una fila cargada por error. Solo el dueño. */
export const DELETE = withOwner(async (session, _req: Request, ctx: Params) => {
  if (!cobrosEnabled()) return cobrosDisabledResponse();
  const { id } = await ctx.params;
  const ok = await borrarCobro(session.organizationId, id);
  if (!ok) return apiError(404, "not_found", "Cobro no encontrado");
  return Response.json({ ok: true });
});
