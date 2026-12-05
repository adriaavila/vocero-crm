import { withAuth } from "@/lib/api";
import { esperasDelNegocio } from "@/server/agencia/estado";

export const dynamic = "force-dynamic";

/**
 * Upstream 077 — Quién espera a una persona, para el cintillo y el aviso de
 * los 15 minutos fuera de la Bandeja (el menú del fork solo pide el número de
 * no leídas, no la lista). Misma regla y misma copia que la pestaña
 * «Esperando» y el punto del logotipo: `esperasDelNegocio`.
 */
export const GET = withAuth(async (session) => {
  const esperas = await esperasDelNegocio(session.organizationId);
  return Response.json({
    esperas: [...esperas].map(([id, e]) => ({ id, nombre: e.nombre, desde: e.desde, hasta: e.hasta })),
  });
});
