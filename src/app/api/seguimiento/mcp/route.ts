import { apiError } from "@/lib/api";
import { checkRateLimit } from "@/lib/rate-limit";
import { claveValida, responderPost, seguimientoConfig } from "@/server/agencia/seguimiento-mcp";

export const dynamic = "force-dynamic";

/**
 * Fork — MCP de seguimiento, SOLO LECTURA, para un asistente externo (Hermes).
 * Apagado (404) sin `SEGUIMIENTO_MCP_KEY` + `SEGUIMIENTO_MCP_ORG`.
 * Lógica en `server/agencia/seguimiento-mcp.ts`.
 */
export async function POST(req: Request) {
  const config = seguimientoConfig();
  if (!config) return apiError(404, "not_found", "No encontrado");

  const rl = checkRateLimit("seguimiento-mcp", { windowMs: 60_000, max: 120 });
  if (!rl.allowed) return apiError(429, "rate_limited", "Demasiadas solicitudes");
  if (!claveValida(req)) return apiError(401, "unauthorized", "No autorizado");

  return responderPost(req, config.organizationId);
}

/** Sin flujo SSE del servidor: este MCP solo responde a POST. */
export async function GET() {
  if (!seguimientoConfig()) return apiError(404, "not_found", "No encontrado");
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}

export async function DELETE() {
  if (!seguimientoConfig()) return apiError(404, "not_found", "No encontrado");
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
