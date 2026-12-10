import { z } from "zod";
import { apiError, parseBody, withAuth, withOwner } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { CODIGO_PAIS_DEFECTO, ESTADOS_COBRO, MAX_FILAS_LISTA, parseListaCobros } from "@/lib/cobros";
import { todayInTz } from "@/lib/time/slots";
import { getBusinessHours } from "@/server/business-hours";
import { getBranding } from "@/server/branding";
import { cobrosDisabledResponse, cobrosEnabled } from "@/server/agencia/cobros-flag";
import {
  cobrosQueTocanHoy,
  getAjustesCobros,
  importarCobros,
  listarCobros,
  resumenCobros,
} from "@/server/agencia/cobros";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Fork (agencia) — Cobros. GET: la lista, el resumen, los ajustes, las
 * plantillas para elegir y a quién le toca recordatorio hoy. Cualquiera del
 * equipo la ve; cargar la lista es del dueño.
 */
export const GET = withAuth(async (session, req: Request) => {
  if (!cobrosEnabled()) return cobrosDisabledResponse();
  const orgId = session.organizationId;
  const raw = new URL(req.url).searchParams.get("estado");
  const estado = ESTADOS_COBRO.find((e) => e === raw);

  const [cobros, resumen, ajustes, tocanHoy, branding, plantillas] = await Promise.all([
    listarCobros(orgId, { estado }),
    resumenCobros(orgId),
    getAjustesCobros(orgId),
    cobrosQueTocanHoy(orgId),
    getBranding(orgId),
    getDb()
      .select({
        id: schema.template.id,
        name: schema.template.name,
        language: schema.template.language,
        category: schema.template.category,
        status: schema.template.status,
        body: schema.template.body,
      })
      .from(schema.template)
      .where(scoped(schema.template.organizationId, orgId)),
  ]);

  return Response.json({ cobros, resumen, ajustes, tocanHoy, moneda: branding.currency, plantillas });
});

const ImportBody = z
  .object({
    texto: z.string().min(1).max(500_000),
    /** true: solo lee y devuelve la vista previa, sin guardar nada. */
    soloRevisar: z.boolean().default(false),
    codigoPais: z.string().regex(/^\d{1,3}$/).optional(),
  })
  .strict();

/** POST: pega la lista (de Excel o Sheets). Primero se revisa, luego se guarda. */
export const POST = withOwner<[Request]>(async (session, req: Request) => {
  if (!cobrosEnabled()) return cobrosDisabledResponse();
  const body = await parseBody(req, ImportBody);
  if (!body.ok) return body.response;

  const { timezone } = await getBusinessHours(session.organizationId);
  const { filas, errores } = parseListaCobros(body.data.texto, {
    hoy: todayInTz(new Date(), timezone),
    codigoPais: body.data.codigoPais ?? CODIGO_PAIS_DEFECTO,
  });
  if (body.data.soloRevisar) return Response.json({ filas, errores, maximo: MAX_FILAS_LISTA });
  if (filas.length === 0) {
    return apiError(400, "lista_vacia", "No hay ninguna fila válida para guardar");
  }
  const resultado = await importarCobros(session.organizationId, filas);
  return Response.json({ ...resultado, errores });
});
