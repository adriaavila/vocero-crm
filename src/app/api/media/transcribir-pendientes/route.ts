import { withAuth } from "@/lib/api";
import { transcribirAudiosPendientes } from "@/server/agencia/transcribir-al-llegar";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * `POST /api/media/transcribir-pendientes?limite=50` — transcribe las notas
 * de voz de clientes que quedaron sin texto en esta organización.
 * Devuelve `{ revisados, transcritos }`.
 */
export const POST = withAuth(async (session, req: Request) => {
  const limite = Number(new URL(req.url).searchParams.get("limite") ?? "50");
  const r = await transcribirAudiosPendientes(
    session.organizationId,
    Number.isFinite(limite) ? limite : 50
  );
  return Response.json(r);
});
