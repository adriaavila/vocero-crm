import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getAiRuntimeConfig } from "@/server/ai/credentials";
import { guardarTranscripcion, oirOVer } from "@/server/agencia/oir-y-ver";

/**
 * Toda nota de voz que manda un cliente se transcribe al llegar, esté el
 * agente encendido o no.
 *
 * Antes solo se transcribía dentro de un turno del agente (Rei u Nea): las
 * notas de voz de chats que atiende una persona (IA apagada, traspaso, pausa
 * por respuesta manual) o que llegaron antes de encender el agente quedaban
 * sin texto, y en la bandeja había que escucharlas una por una.
 *
 * Usa el mismo `oirOVer` del agente y la misma escritura "primera gana", así
 * que si el agente la transcribe a la vez no se pisa nada. Nunca lanza.
 */
export async function transcribirAudioEntrante(
  organizationId: string,
  messageId: string
): Promise<string | null> {
  try {
    const db = getDb();
    const rows = await db
      .select()
      .from(schema.message)
      .where(and(eq(schema.message.organizationId, organizationId), eq(schema.message.id, messageId)))
      .limit(1);
    const m = rows[0];
    if (!m || m.direction !== "in" || m.type !== "audio" || m.transcript || !m.mediaAssetId) {
      return m?.transcript ?? null;
    }
    const assets = await db
      .select()
      .from(schema.mediaAsset)
      .where(and(eq(schema.mediaAsset.organizationId, organizationId), eq(schema.mediaAsset.id, m.mediaAssetId)))
      .limit(1);
    const asset = assets[0];
    if (!asset || asset.kind !== "audio") return null;

    const proveedores = await getAiRuntimeConfig(organizationId)
      .then((c) => c.providers)
      .catch(() => ({}));
    const texto = await oirOVer(organizationId, asset, proveedores);
    if (!texto) return null;
    return await guardarTranscripcion(organizationId, m.conversationId, m, texto);
  } catch (err) {
    console.warn(`[transcribir] no se pudo con ${messageId}: ${err instanceof Error ? err.message : err}`);
    return null;
  }
}

/**
 * Pone al día las notas de voz viejas que quedaron sin texto: las más
 * recientes primero, de a una (para no saturar al proveedor).
 */
export async function transcribirAudiosPendientes(
  organizationId: string,
  limite = 50
): Promise<{ revisados: number; transcritos: number }> {
  const pendientes = await getDb()
    .select({ id: schema.message.id })
    .from(schema.message)
    .where(
      and(
        eq(schema.message.organizationId, organizationId),
        eq(schema.message.direction, "in"),
        eq(schema.message.type, "audio"),
        isNull(schema.message.transcript),
        isNotNull(schema.message.mediaAssetId)
      )
    )
    .orderBy(desc(schema.message.createdAt))
    .limit(Math.min(Math.max(limite, 1), 200));
  let transcritos = 0;
  for (const p of pendientes) {
    if (await transcribirAudioEntrante(organizationId, p.id)) transcritos++;
  }
  return { revisados: pendientes.length, transcritos };
}
