import { apiError } from "@/lib/api";
import { checkRateLimit } from "@/lib/rate-limit";
import { atenderMcp, claveValida, seguimientoConfig } from "@/server/agencia/seguimiento-mcp";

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

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON inválido" } },
      { status: 400 },
    );
  }
  if (Array.isArray(body)) {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Lotes no soportados" } },
      { status: 400 },
    );
  }

  const respuesta = await atenderMcp(body as Parameters<typeof atenderMcp>[0], config.organizationId);
  if (!respuesta) return new Response(null, { status: 202 });
  return Response.json(respuesta);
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
