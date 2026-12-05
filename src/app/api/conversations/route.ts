import { withAuth } from "@/lib/api";
import { listConversations } from "@/server/inbox/queries";
import { withPins } from "@/server/inbox/pins";
import { esperasDelNegocio } from "@/server/agencia/estado";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session, req: Request) => {
  const url = new URL(req.url);
  const sinceParam = url.searchParams.get("since");
  const since = sinceParam ? new Date(sinceParam) : undefined;
  const conversations = await listConversations(
    session.organizationId,
    since && !Number.isNaN(since.getTime()) ? since : undefined
  );
  // 070 — Los fijados son de cada persona del equipo.
  // 077 — Y quién espera a una persona, con LA regla de «esperando».
  const [conPins, esperas] = await Promise.all([
    withPins(conversations, session.organizationId, session.userId),
    esperasDelNegocio(session.organizationId),
  ]);
  return Response.json({
    conversations: conPins.map((c) => {
      const e = esperas.get(c.id);
      return { ...c, espera: e ? { desde: e.desde, hasta: e.hasta } : null };
    }),
  });
});
