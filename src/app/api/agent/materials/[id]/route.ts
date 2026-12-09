import { z } from "zod";
import { apiError, parseBody, withOwner } from "@/lib/api";
import {
  MATERIAL_CAPTION_MAX,
  MATERIAL_TITLE_MAX,
  MATERIAL_WHEN_MAX,
  actualizarMaterial,
  borrarMaterial,
} from "@/server/agencia/materiales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const Patch = z
  .object({
    title: z.string().trim().min(1).max(MATERIAL_TITLE_MAX).optional(),
    whenToSend: z.string().trim().min(1).max(MATERIAL_WHEN_MAX).optional(),
    caption: z.string().trim().max(MATERIAL_CAPTION_MAX).nullable().optional(),
    enabled: z.boolean().optional(),
  })
  .strict();

/** Fork (agencia): edita o enciende/apaga un material del agente. */
export const PATCH = withOwner<[Request, Params]>(async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, Patch);
  if (!body.ok) return body.response;
  const patch = { ...body.data, caption: body.data.caption === "" ? null : body.data.caption };
  const ok = await actualizarMaterial(session.organizationId, id, patch);
  if (!ok) return apiError(404, "not_found", "Material no encontrado");
  return Response.json({ ok: true });
});

export const DELETE = withOwner<[Request, Params]>(async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const ok = await borrarMaterial(session.organizationId, id);
  if (!ok) return apiError(404, "not_found", "Material no encontrado");
  return Response.json({ ok: true });
});
