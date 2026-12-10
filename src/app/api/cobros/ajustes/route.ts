import { z } from "zod";
import { apiError, parseBody, withOwner } from "@/lib/api";
import { cobrosDisabledResponse, cobrosEnabled } from "@/server/agencia/cobros-flag";
import { CobrosError, crearPlantillaRecomendada, guardarAjustesCobros } from "@/server/agencia/cobros";
import { TemplateError } from "@/server/whatsapp/templates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Ajustes = z
  .object({
    templateId: z.string().min(1).max(64).nullable(),
    automatico: z.boolean(),
    diasAntes: z.number().int().min(0).max(30),
    cadaDias: z.number().int().min(1).max(30),
    maximo: z.number().int().min(1).max(10),
  })
  .strict();

export const PUT = withOwner<[Request]>(async (session, req: Request) => {
  if (!cobrosEnabled()) return cobrosDisabledResponse();
  const body = await parseBody(req, Ajustes);
  if (!body.ok) return body.response;
  try {
    return Response.json({ ajustes: await guardarAjustesCobros(session.organizationId, body.data) });
  } catch (err) {
    if (err instanceof CobrosError) return apiError(400, err.code, err.message);
    throw err;
  }
});

/** Crea en Meta la plantilla recomendada de recordatorio y la deja elegida. */
export const POST = withOwner<[Request]>(async (session) => {
  if (!cobrosEnabled()) return cobrosDisabledResponse();
  try {
    const t = await crearPlantillaRecomendada(session.organizationId);
    return Response.json({ plantilla: { id: t.id, name: t.name, status: t.status } });
  } catch (err) {
    if (err instanceof TemplateError) {
      const status = err.code === "not_connected" || err.code === "reconnect_required" ? 409 : 502;
      return apiError(err.code === "invalid" ? 400 : status, err.code, err.message);
    }
    throw err;
  }
});
