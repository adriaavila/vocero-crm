import { z } from "zod";
import { apiError, parseBody } from "@/lib/api";
import { FUENTES_TC, PlanPreventaSchema } from "@/lib/realty/cotizador";
import { guardarPrecios, leerPrecios } from "@/server/agencia/precios-preventa";
import { withRealty } from "@/server/realty/guard";

export const dynamic = "force-dynamic";

/**
 * Fork — el cambio del día y el plan de preventa de la desarrolladora
 * (`lib/realty/cotizador`). El agente cotiza en Bs solo con un cambio fijado
 * hace menos de 24 h: fijarlo lo vuelve a poner en hora.
 */
export const GET = withRealty(async (session) => {
  return Response.json({ precios: await leerPrecios(session.organizationId) });
});

const PutSchema = z.object({
  /** Sin `fijadoEn`: lo pone el servidor, así «fijar» siempre es «ahora». */
  tc: z
    .object({
      bobPorUsd: z.number().positive().max(1000),
      fuente: z.enum(FUENTES_TC),
    })
    .nullable(),
  plan: PlanPreventaSchema.nullable(),
});

export const PUT = withRealty(async (session, req: Request) => {
  // Como el conocimiento y la marca: lo que cotiza el agente lo decide el dueño.
  if (session.role !== "owner") {
    return apiError(403, "forbidden", "Solo el propietario puede fijar el cambio y el plan");
  }
  const parsed = await parseBody(req, PutSchema);
  if (!parsed.ok) return parsed.response;
  const precios = {
    tc: parsed.data.tc ? { ...parsed.data.tc, fijadoEn: new Date().toISOString() } : null,
    plan: parsed.data.plan,
  };
  await guardarPrecios(session.organizationId, precios);
  return Response.json({ precios });
});
