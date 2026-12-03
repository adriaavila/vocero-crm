import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { deleteMediaFile, saveMediaFile } from "@/server/whatsapp/media";

/**
 * Capa de agencia — materiales que el agente puede MANDAR: la imagen de la
 * oferta del mes, un folleto en PDF. El dueño los sube en «Tu agente» con un
 * título y cuándo mandarlo; el cerebro externo (Nea) los recibe en el perfil
 * (`materials`, ver `server/bot/profile.ts`) y los manda con
 * `POST /api/bot/materials/send` (`materiales-envio.ts`).
 *
 * Este módulo NO importa el envío: lo lee el perfil del cerebro
 * (`server/bot/profile.ts`), que está en la cadena del pipeline del agente, y
 * el envío arrastra a la bandeja — eso cerraría un ciclo de imports.
 *
 * El binario vive en un `media_asset` propio, en disco bajo `MEDIA_DIR`
 * (constitución II: sin terceros). Cada envío hace su propia copia, igual que
 * un adjunto del composer: el material se puede borrar sin romper el hilo.
 */

/** Imágenes que WhatsApp muestra en línea, más PDF para folletos. */
export const MATERIAL_MIMES: Record<string, { kind: "image" | "document"; ext: string; maxBytes: number }> = {
  "image/jpeg": { kind: "image", ext: "jpg", maxBytes: 5 * 1024 * 1024 },
  "image/png": { kind: "image", ext: "png", maxBytes: 5 * 1024 * 1024 },
  "image/webp": { kind: "image", ext: "webp", maxBytes: 5 * 1024 * 1024 },
  "application/pdf": { kind: "document", ext: "pdf", maxBytes: 10 * 1024 * 1024 },
};

export const MATERIALES_MAX = 12;
export const MATERIAL_TITLE_MAX = 80;
export const MATERIAL_WHEN_MAX = 300;
export const MATERIAL_CAPTION_MAX = 1024;

export class MaterialError extends Error {
  code: "unsupported_type" | "too_large" | "too_many" | "not_found";
  constructor(code: MaterialError["code"], message: string) {
    super(message);
    this.name = "MaterialError";
    this.code = code;
  }
}

/** Lo que viaja al cerebro: sin rutas ni binarios, solo para decidir. */
export type MaterialParaAgente = {
  id: string;
  title: string;
  whenToSend: string;
  kind: "image" | "document";
};

export type MaterialDto = MaterialParaAgente & {
  caption: string | null;
  enabled: boolean;
  mediaAssetId: string;
  mimeType: string | null;
  fileSize: number | null;
  createdAt: string;
};

function rowsFor(organizationId: string, onlyEnabled: boolean) {
  const db = getDb();
  const where = onlyEnabled
    ? scoped(
        schema.agentMaterial.organizationId,
        organizationId,
        eq(schema.agentMaterial.enabled, true)
      )
    : scoped(schema.agentMaterial.organizationId, organizationId);
  return db
    .select({ material: schema.agentMaterial, asset: schema.mediaAsset })
    .from(schema.agentMaterial)
    .innerJoin(schema.mediaAsset, eq(schema.agentMaterial.mediaAssetId, schema.mediaAsset.id))
    .where(where)
    .orderBy(asc(schema.agentMaterial.createdAt));
}

function kindOf(asset: typeof schema.mediaAsset.$inferSelect): "image" | "document" {
  return asset.kind === "image" ? "image" : "document";
}

export async function listarMateriales(organizationId: string): Promise<MaterialDto[]> {
  const rows = await rowsFor(organizationId, false);
  return rows.map(({ material, asset }) => ({
    id: material.id,
    title: material.title,
    whenToSend: material.whenToSend,
    kind: kindOf(asset),
    caption: material.caption,
    enabled: material.enabled,
    mediaAssetId: asset.id,
    mimeType: asset.mimeType,
    fileSize: asset.fileSize,
    createdAt: material.createdAt.toISOString(),
  }));
}

/** Los materiales encendidos, tal como los ve el cerebro en su perfil. */
export async function materialesParaElAgente(organizationId: string): Promise<MaterialParaAgente[]> {
  const rows = await rowsFor(organizationId, true);
  return rows.map(({ material, asset }) => ({
    id: material.id,
    title: material.title,
    whenToSend: material.whenToSend,
    kind: kindOf(asset),
  }));
}

/**
 * `agent_profile.updated_at` es la versión del CONTENIDO del agente: un
 * material nuevo cambia lo que el agente puede hacer, así que la prueba del
 * Laboratorio anterior ya no lo cubre.
 */
async function tocarPerfil(organizationId: string): Promise<void> {
  await getDb()
    .update(schema.agentProfile)
    .set({ updatedAt: new Date() })
    .where(eq(schema.agentProfile.organizationId, organizationId));
}

export async function crearMaterial(
  organizationId: string,
  input: {
    file: { data: Buffer; mimeType: string; fileName?: string };
    title: string;
    whenToSend: string;
    caption?: string | null;
  }
): Promise<MaterialDto> {
  const spec = MATERIAL_MIMES[input.file.mimeType];
  if (!spec) {
    throw new MaterialError("unsupported_type", "Sube una imagen (JPG, PNG o WebP) o un PDF");
  }
  if (input.file.data.byteLength > spec.maxBytes) {
    const mb = Math.round(spec.maxBytes / (1024 * 1024));
    throw new MaterialError("too_large", `El archivo pesa más de ${mb} MB, el límite de WhatsApp`);
  }
  const db = getDb();
  const existentes = await db
    .select({ id: schema.agentMaterial.id })
    .from(schema.agentMaterial)
    .where(scoped(schema.agentMaterial.organizationId, organizationId));
  if (existentes.length >= MATERIALES_MAX) {
    throw new MaterialError("too_many", `Tu agente puede tener hasta ${MATERIALES_MAX} materiales`);
  }

  const assetId = newId("mediaAsset");
  const storagePath = await saveMediaFile(organizationId, assetId, input.file.data);
  const now = new Date();
  await db.insert(schema.mediaAsset).values({
    id: assetId,
    organizationId,
    kind: spec.kind,
    mimeType: input.file.mimeType,
    fileName: input.file.fileName ?? null,
    fileSize: input.file.data.byteLength,
    caption: input.caption ?? null,
    storagePath,
    fetchStatus: "available",
  });
  const id = newId("agentMaterial");
  await db.insert(schema.agentMaterial).values({
    id,
    organizationId,
    mediaAssetId: assetId,
    title: input.title,
    whenToSend: input.whenToSend,
    caption: input.caption ?? null,
    createdAt: now,
    updatedAt: now,
  });
  await tocarPerfil(organizationId);
  return {
    id,
    title: input.title,
    whenToSend: input.whenToSend,
    kind: spec.kind,
    caption: input.caption ?? null,
    enabled: true,
    mediaAssetId: assetId,
    mimeType: input.file.mimeType,
    fileSize: input.file.data.byteLength,
    createdAt: now.toISOString(),
  };
}

export async function actualizarMaterial(
  organizationId: string,
  id: string,
  patch: { title?: string; whenToSend?: string; caption?: string | null; enabled?: boolean }
): Promise<boolean> {
  const updated = await getDb()
    .update(schema.agentMaterial)
    .set({ ...patch, updatedAt: new Date() })
    .where(scoped(schema.agentMaterial.organizationId, organizationId, eq(schema.agentMaterial.id, id)))
    .returning({ id: schema.agentMaterial.id });
  if (updated.length === 0) return false;
  await tocarPerfil(organizationId);
  return true;
}

export async function borrarMaterial(organizationId: string, id: string): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .select({ mediaAssetId: schema.agentMaterial.mediaAssetId })
    .from(schema.agentMaterial)
    .where(scoped(schema.agentMaterial.organizationId, organizationId, eq(schema.agentMaterial.id, id)))
    .limit(1);
  const row = rows[0];
  if (!row) return false;
  // Borrar el asset arrastra al material (FK en cascada); los envíos ya
  // hechos tienen su propia copia y no se tocan.
  await db
    .delete(schema.mediaAsset)
    .where(scoped(schema.mediaAsset.organizationId, organizationId, eq(schema.mediaAsset.id, row.mediaAssetId)));
  await deleteMediaFile(organizationId, row.mediaAssetId).catch(() => {});
  await tocarPerfil(organizationId);
  return true;
}
