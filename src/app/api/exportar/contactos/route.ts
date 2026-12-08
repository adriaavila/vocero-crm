import { apiError, withAuth } from "@/lib/api";
import { contactosCsv } from "@/server/agencia/exportar-contactos";

export const dynamic = "force-dynamic";

/** Fork — los contactos del negocio en CSV (Mi cuenta → Tus datos). Solo el dueño: van teléfonos de todos sus clientes. */
export const GET = withAuth(async (session) => {
  if (session.role !== "owner") {
    return apiError(403, "forbidden", "Solo el propietario puede descargar los contactos");
  }
  const csv = await contactosCsv(session.organizationId);
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="contactos-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
    },
  });
});
