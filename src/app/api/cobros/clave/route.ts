import { withOwner } from "@/lib/api";
import { cobrosDisabledResponse, cobrosEnabled } from "@/server/agencia/cobros-flag";
import { estadoClaveCobros, generarClaveCobros, revocarClaveCobros } from "@/server/agencia/cobros-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Fork (agencia) — La clave con la que otra app del negocio usa la API de cobros. */
export const GET = withOwner(async (session) => {
  if (!cobrosEnabled()) return cobrosDisabledResponse();
  return Response.json({ clave: await estadoClaveCobros(session.organizationId) });
});

/** Genera una clave nueva (la anterior deja de servir). Se muestra UNA vez. */
export const POST = withOwner(async (session) => {
  if (!cobrosEnabled()) return cobrosDisabledResponse();
  return Response.json(await generarClaveCobros(session.organizationId));
});

export const DELETE = withOwner(async (session) => {
  if (!cobrosEnabled()) return cobrosDisabledResponse();
  await revocarClaveCobros(session.organizationId);
  return Response.json({ ok: true });
});
