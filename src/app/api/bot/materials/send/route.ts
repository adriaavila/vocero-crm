import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { apiError, parseBody } from "@/lib/api";
import { isNeaBrain } from "@/lib/env";
import { neaMessageId } from "@/lib/db/ids";
import { requireBotKey, resolveInstanceOrg } from "@/server/bot/auth";
import { SendError } from "@/server/inbox/send";
import { MaterialError } from "@/server/agencia/materiales";
import { enviarMaterial } from "@/server/agencia/materiales-envio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  conversationId: z.string().min(1),
  /** Uno de los `materials[].id` del perfil (`GET /api/bot/profile`). */
  materialId: z.string().min(1).max(64),
  /** Dispatch v2: mismo id del despacho; con `seq`, el envío no se duplica. */
  dispatchId: z.string().min(1).optional(),
  /** Va DESPUÉS del texto del turno (seq 0): Nea manda 1, 2… */
  seq: z.number().int().min(0).optional(),
});

/**
 * Fork — el cerebro externo manda un material del negocio (la imagen de la
 * oferta, un folleto en PDF) A TRAVÉS del CRM: el token de WhatsApp nunca
 * sale de aquí (`server/agencia/materiales.ts`). Mismos gates que
 * `/api/bot/messages`: con la IA en pausa → 409 `ai_paused`; ventana cerrada
 * → 409 `window_closed`; conversación de prueba → se guarda sin tocar
 * WhatsApp. 404 `material_not_found` si el material no existe o está apagado.
 */
export async function POST(req: Request) {
  const denied = requireBotKey(req);
  if (denied) return denied;

  const organizationId = await resolveInstanceOrg(req);
  if (!organizationId) {
    return apiError(409, "no_org", "La instancia aún no tiene organización");
  }

  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;

  const db = getDb();
  const convs = await db
    .select({
      id: schema.conversation.id,
      isTest: schema.conversation.isTest,
      aiEnabled: schema.conversation.aiEnabled,
      handoffAt: schema.conversation.handoffAt,
    })
    .from(schema.conversation)
    .where(
      and(
        eq(schema.conversation.organizationId, organizationId),
        eq(schema.conversation.id, body.data.conversationId)
      )
    )
    .limit(1);
  const conv = convs[0];
  if (!conv) return apiError(404, "not_found", "Conversación no encontrada");
  if (!conv.aiEnabled || conv.handoffAt) {
    return apiError(409, "ai_paused", "La IA está en pausa en esta conversación");
  }
  // Igual que el texto: sin Nea, una conversación de prueba no es alcanzable
  // desde fuera (guardarraíl del Laboratorio).
  if (conv.isTest && !isNeaBrain()) {
    return apiError(409, "sandbox_violation", "Conversación de prueba");
  }

  const messageId = body.data.dispatchId
    ? neaMessageId(organizationId, conv.id, body.data.dispatchId, body.data.seq ?? 1)
    : undefined;

  try {
    const result = await enviarMaterial({
      organizationId,
      conversation: { id: conv.id, isTest: conv.isTest },
      materialId: body.data.materialId,
      messageId,
    });
    return Response.json(
      result.duplicate
        ? { messageId: result.messageId, duplicate: true }
        : { messageId: result.messageId }
    );
  } catch (err) {
    if (err instanceof MaterialError) {
      if (err.code === "not_found") return apiError(404, "material_not_found", err.message);
      return apiError(422, err.code, err.message);
    }
    if (err instanceof SendError) {
      if (err.code === "ai_disabled") return apiError(409, "ai_paused", err.message);
      if (
        err.code === "window_closed" ||
        err.code === "sandbox_violation" ||
        err.code === "outside_hours" ||
        err.code === "send_in_progress"
      ) {
        return apiError(409, err.code, err.message);
      }
      if (err.code === "billing_inactive") return apiError(402, err.code, err.message);
      return apiError(502, err.code, err.message);
    }
    throw err;
  }
}
