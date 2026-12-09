import { z } from "zod";
import { apiError, parseBody } from "@/lib/api";
import { ESTADOS_EXTERNOS } from "@/lib/cobros";
import {
  anularExternosAusentes,
  autenticarClaveCobros,
  cambiosCobrosExternos,
  sincronizarCobrosExternos,
} from "@/server/agencia/cobros-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Fork (agencia) — API de cobros para la otra app del negocio (p. ej. la app
 * de clases de Mística). Autenticada con la clave del negocio, no con sesión.
 * Contrato: docs/cobros-api.md.
 */

const Cobro = z
  .object({
    externoId: z.string().trim().min(1).max(128),
    nombre: z.string().trim().min(1).max(120),
    telefono: z.string().trim().min(5).max(32),
    concepto: z.string().trim().min(1).max(160),
    montoCents: z.number().int().min(1).max(100_000_000_00),
    venceEl: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "venceEl va como AAAA-MM-DD"),
    estado: z.enum(ESTADOS_EXTERNOS),
  })
  .strict();

const Body = z
  .object({
    cobros: z.array(Cobro).min(1).max(500),
    /** Para números locales sin código de país. Por defecto 591 (Bolivia). */
    codigoPais: z.string().regex(/^\d{1,3}$/).optional(),
    /**
     * true: la lista trae TODOS los cobros abiertos de la app. Lo externo
     * pendiente que no venga se anula (allá ya no existe).
     */
    completo: z.boolean().default(false),
  })
  .strict();

export async function PUT(req: Request): Promise<Response> {
  const auth = await autenticarClaveCobros(req);
  if ("response" in auth) return auth.response;
  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;
  const ids = new Set<string>();
  for (const c of body.data.cobros) {
    if (ids.has(c.externoId)) {
      return apiError(400, "externo_repetido", `externoId repetido en la misma lista: ${c.externoId}`);
    }
    ids.add(c.externoId);
  }
  try {
    const resultados = await sincronizarCobrosExternos(auth.organizationId, body.data.cobros, {
      codigoPais: body.data.codigoPais,
    });
    // Solo se anula lo ausente si TODA la lista entró: con una fila con error
    // (p. ej. un teléfono mal escrito) su cobro viejo no debe anularse.
    const sinErrores = resultados.every((r) => r.ok);
    const anulados =
      body.data.completo && sinErrores ? await anularExternosAusentes(auth.organizationId, [...ids]) : 0;
    return Response.json({
      ok: resultados.filter((r) => r.ok).length,
      errores: resultados.filter((r) => !r.ok).length,
      anulados,
      resultados,
    });
  } catch (err) {
    console.error("[cobros-api] PUT falló:", err);
    return apiError(500, "internal", "Error interno");
  }
}

export async function GET(req: Request): Promise<Response> {
  const auth = await autenticarClaveCobros(req);
  if ("response" in auth) return auth.response;
  const raw = new URL(req.url).searchParams.get("desde");
  const desde = raw ? new Date(raw) : new Date(0);
  if (Number.isNaN(desde.getTime())) {
    return apiError(400, "desde_invalido", "desde va como fecha ISO 8601");
  }
  try {
    return Response.json(await cambiosCobrosExternos(auth.organizationId, desde));
  } catch (err) {
    console.error("[cobros-api] GET falló:", err);
    return apiError(500, "internal", "Error interno");
  }
}
