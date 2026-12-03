import { apiError, withAuth, withOwner } from "@/lib/api";
import {
  MATERIAL_CAPTION_MAX,
  MATERIAL_TITLE_MAX,
  MATERIAL_WHEN_MAX,
  MaterialError,
  crearMaterial,
  listarMateriales,
} from "@/server/agencia/materiales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Fork (agencia): los materiales que el agente puede mandar. */
export const GET = withAuth(async (session) => {
  return Response.json({ materials: await listarMateriales(session.organizationId) });
});

/**
 * Sube un material (multipart): `file` + `title` + `whenToSend` + `caption`
 * opcional. Imagen JPG/PNG/WebP hasta 5 MB o PDF hasta 10 MB.
 */
export const POST = withOwner<[Request]>(async (session, req: Request) => {
  const form = await req.formData().catch(() => null);
  if (!form) return apiError(400, "invalid", "Se esperaba multipart/form-data");
  const file = form.get("file");
  if (!(file instanceof File)) return apiError(422, "invalid", "Falta el archivo");
  const text = (name: string, max: number) => {
    const raw = form.get(name);
    return typeof raw === "string" ? raw.trim().slice(0, max) : "";
  };
  const title = text("title", MATERIAL_TITLE_MAX);
  const whenToSend = text("whenToSend", MATERIAL_WHEN_MAX);
  const caption = text("caption", MATERIAL_CAPTION_MAX);
  if (!title) return apiError(422, "invalid", "Ponle un nombre (p. ej. «Oferta de diciembre»)");
  if (!whenToSend) return apiError(422, "invalid", "Dile a tu agente cuándo mandarlo");

  try {
    const material = await crearMaterial(session.organizationId, {
      file: {
        data: Buffer.from(await file.arrayBuffer()),
        mimeType: file.type || "application/octet-stream",
        fileName: file.name || undefined,
      },
      title,
      whenToSend,
      caption: caption || null,
    });
    return Response.json({ material }, { status: 201 });
  } catch (err) {
    if (err instanceof MaterialError) {
      const status = err.code === "too_large" ? 413 : err.code === "unsupported_type" ? 415 : 422;
      return apiError(status, err.code, err.message);
    }
    throw err;
  }
});
