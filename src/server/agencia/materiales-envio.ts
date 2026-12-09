import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { publish } from "@/server/events/bus";
import { serializeMessage } from "@/server/inbox/ingest";
import { sendMediaMessage } from "@/server/inbox/send";
import { MediaValidationError, readMediaFile, saveMediaFile } from "@/server/whatsapp/media";
import { MATERIAL_MIMES, MaterialError } from "@/server/agencia/materiales";

/**
 * Capa de agencia — el envío de un material del agente (ver
 * `materiales.ts`). Aparte del resto porque arrastra la bandeja (`send`,
 * `ingest`) y `materiales.ts` lo lee el perfil del cerebro.
 */

/** Nombre del archivo que ve el cliente (PDF) y que el agente lee en su historial. */
function nombreDeEnvio(title: string, ext: string, kind: "image" | "document"): string {
  const limpio = title.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() || "material";
  return kind === "document" ? `${limpio}.${ext}` : limpio;
}

/**
 * Manda un material a una conversación como respuesta del agente.
 *
 * - Conversación de prueba (Laboratorio / «Escríbele como cliente»): se
 *   guarda como saliente de prueba con su copia del archivo; JAMÁS toca
 *   WhatsApp.
 * - Real: `sendMediaMessage` con `aiGenerated` (gate de IA en pausa, ventana
 *   de 24 h, horario) y el id fijo del despacho para no duplicarlo.
 *
 * `messageId` fijo + mensaje ya existente → `duplicate` sin volver a mandar.
 */
export async function enviarMaterial(input: {
  organizationId: string;
  conversation: { id: string; isTest: boolean };
  materialId: string;
  messageId?: string;
}): Promise<{ messageId: string; duplicate?: boolean; title: string }> {
  const db = getDb();
  const rows = await db
    .select({ material: schema.agentMaterial, asset: schema.mediaAsset })
    .from(schema.agentMaterial)
    .innerJoin(schema.mediaAsset, eq(schema.agentMaterial.mediaAssetId, schema.mediaAsset.id))
    .where(
      scoped(
        schema.agentMaterial.organizationId,
        input.organizationId,
        and(eq(schema.agentMaterial.id, input.materialId), eq(schema.agentMaterial.enabled, true))
      )
    )
    .limit(1);
  const found = rows[0];
  if (!found) throw new MaterialError("not_found", "Ese material no existe o está apagado");
  const { material, asset } = found;

  if (input.messageId) {
    const prev = await db
      .select({ id: schema.message.id })
      .from(schema.message)
      .where(eq(schema.message.id, input.messageId))
      .limit(1);
    if (prev[0]) return { messageId: prev[0].id, duplicate: true, title: material.title };
  }

  const mimeType = asset.mimeType ?? "application/octet-stream";
  const spec = MATERIAL_MIMES[mimeType];
  if (!spec) throw new MaterialError("unsupported_type", "El archivo del material ya no es válido");
  const data = await readMediaFile(input.organizationId, asset.id);
  const fileName = nombreDeEnvio(material.title, spec.ext, spec.kind);
  const caption = material.caption?.trim() || undefined;

  if (input.conversation.isTest) {
    const copyId = newId("mediaAsset");
    const storagePath = await saveMediaFile(input.organizationId, copyId, data);
    const copy = (
      await db
        .insert(schema.mediaAsset)
        .values({
          id: copyId,
          organizationId: input.organizationId,
          kind: spec.kind,
          mimeType,
          fileName,
          fileSize: data.byteLength,
          caption: caption ?? null,
          storagePath,
          fetchStatus: "available",
        })
        .returning()
    )[0]!;
    const inserted = await db
      .insert(schema.message)
      .values({
        id: input.messageId ?? newId("message"),
        organizationId: input.organizationId,
        conversationId: input.conversation.id,
        direction: "out",
        type: spec.kind,
        text: null,
        status: "sent",
        aiGenerated: true,
        origin: "ai",
        mediaAssetId: copyId,
      })
      .onConflictDoNothing()
      .returning();
    const message = inserted[0];
    if (!message) {
      return { messageId: input.messageId!, duplicate: true, title: material.title };
    }
    await db
      .update(schema.conversation)
      .set({ lastMessageAt: new Date(), updatedAt: new Date() })
      .where(eq(schema.conversation.id, input.conversation.id));
    publish(input.organizationId, {
      type: "message.new",
      data: { conversationId: input.conversation.id, message: serializeMessage(message, copy) },
    });
    return { messageId: message.id, title: material.title };
  }

  try {
    const result = await sendMediaMessage({
      conversationId: input.conversation.id,
      organizationId: input.organizationId,
      file: { data, mimeType, fileName },
      caption,
      aiGenerated: true,
      messageId: input.messageId,
    });
    return { messageId: result.messageId, title: material.title };
  } catch (err) {
    if (err instanceof MediaValidationError) {
      throw new MaterialError(err.code, err.message);
    }
    throw err;
  }
}
