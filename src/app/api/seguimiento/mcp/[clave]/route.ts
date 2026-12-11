import { apiError } from "@/lib/api";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  claveDeUrlValida,
  responderPost,
  seguimientoConfig,
  urlKeyConfigurada,
} from "@/server/agencia/seguimiento-mcp";

export const dynamic = "force-dynamic";

/**
 * Fork — el mismo MCP de seguimiento (solo lectura) con la clave en la URL:
 * `/api/seguimiento/mcp/<SEGUIMIENTO_MCP_URL_KEY>`. Para conectores que no
 * dejan poner cabeceras (conector personalizado de Claude). 404 si falta el
 * módulo o su clave propia; 404 también con una clave equivocada, para no
 * confirmar que la ruta existe.
 */
type Ctx = { params: Promise<{ clave: string }> };

async function autorizado(ctx: Ctx): Promise<string | null> {
  const config = seguimientoConfig();
  if (!config || !urlKeyConfigurada()) return null;
  const { clave } = await ctx.params;
  return claveDeUrlValida(clave) ? config.organizationId : null;
}

export async function POST(req: Request, ctx: Ctx) {
  const rl = checkRateLimit("seguimiento-mcp-url", { windowMs: 60_000, max: 120 });
  if (!rl.allowed) return apiError(429, "rate_limited", "Demasiadas solicitudes");
  const org = await autorizado(ctx);
  if (!org) return apiError(404, "not_found", "No encontrado");
  return responderPost(req, org);
}

export async function GET(_req: Request, ctx: Ctx) {
  if (!(await autorizado(ctx))) return apiError(404, "not_found", "No encontrado");
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  if (!(await autorizado(ctx))) return apiError(404, "not_found", "No encontrado");
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
