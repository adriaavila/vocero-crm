import { and, asc, eq, ne, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { businessTimezone } from "@/server/analytics/period";
import { CHAT_PRUEBA_IDENTITY } from "./chat-prueba";

/**
 * Fork — «Tus datos» en Mi cuenta: los contactos del negocio en un CSV que
 * abre Excel, Sheets o el importador de otro CRM. Sin esto, irse era pedirlo
 * por correo.
 */

const COLUMNAS = ["Nombre", "Teléfono", "Canal", "Etapa", "Origen", "Notas", "Ficha", "Alta", "Archivado"];

/**
 * Una celda que la hoja de cálculo muestra y no ejecuta: el nombre lo pone el
 * cliente en su perfil de WhatsApp, y un «=HYPERLINK(…)» ahí sería una
 * fórmula en la computadora del dueño. Un teléfono (+ y dígitos) no es fórmula.
 */
export function celdaCsv(value: string): string {
  const formula = /^[=@\t\r]/.test(value) || (/^[+-]/.test(value) && !/^[+-][\d ]+$/.test(value));
  const safe = formula ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** La ficha (objeto libre) como texto legible: «tratamiento: limpieza · presupuesto: 500». */
export function fichaTexto(ficha: Record<string, unknown> | null | undefined): string {
  if (!ficha) return "";
  return Object.entries(ficha)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
    .join(" · ");
}

export type FilaContacto = {
  name: string;
  phone: string | null;
  channel: string;
  stage: string | null;
  source: string | null;
  notes: string | null;
  ficha: Record<string, unknown> | null;
  createdAt: Date;
  archivedAt: Date | null;
};

const ORIGEN: Record<string, string> = {
  anuncio: "Anuncio",
  organico: "Orgánico",
  referido: "Referido",
  conocido: "Conocido",
  otro: "Otro",
};

/**
 * El CSV entero, con BOM: sin él, Excel abre «Muñoz» como «MuÃ±oz». Comas y no
 * punto y coma: es lo que leen Sheets y los importadores de otros CRM. La fecha
 * de alta va en la zona del negocio, como el resto de la app.
 */
export function armarCsv(filas: FilaContacto[], timeZone: string): string {
  const dia = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const lineas = [COLUMNAS, ...filas.map((f) => [
    f.name,
    f.phone ? `+${f.phone}` : "",
    f.channel === "whatsapp" ? "WhatsApp" : f.channel === "instagram" ? "Instagram" : "Messenger",
    f.stage ?? "",
    f.source ? ORIGEN[f.source] ?? f.source : "",
    f.notes ?? "",
    fichaTexto(f.ficha),
    dia.format(f.createdAt),
    f.archivedAt ? "Sí" : "",
  ])];
  return `\uFEFF${lineas.map((l) => l.map(celdaCsv).join(",")).join("\r\n")}\r\n`;
}

export async function contactosCsv(organizationId: string): Promise<string> {
  const db = getDb();
  const [contactos, etapas, zona] = await Promise.all([
    db
      .select({
        id: schema.contact.id,
        name: schema.contact.name,
        phone: schema.contact.phone,
        channel: schema.contact.channel,
        source: schema.contact.source,
        notes: schema.contact.notes,
        ficha: schema.contact.ficha,
        createdAt: schema.contact.createdAt,
        archivedAt: schema.contact.archivedAt,
      })
      .from(schema.contact)
      .where(
        and(
          scoped(schema.contact.organizationId, organizationId),
          // Fuera quien solo existe para pruebas: el chat «Escríbele como
          // cliente» (nace al abrir Probar, aun sin conversación) y las personas
          // del Laboratorio (todas sus conversaciones son `is_test`).
          ne(schema.contact.waIdentity, CHAT_PRUEBA_IDENTITY),
          sql`not (
            exists (select 1 from ${schema.conversation} c where c.organization_id = ${organizationId} and c.contact_id = ${schema.contact.id} and c.is_test)
            and not exists (select 1 from ${schema.conversation} c where c.organization_id = ${organizationId} and c.contact_id = ${schema.contact.id} and not c.is_test)
          )`
        )
      )
      .orderBy(asc(schema.contact.createdAt)),
    db
      .select({ contactId: schema.lead.contactId, stage: schema.pipelineStage.name })
      .from(schema.lead)
      .innerJoin(schema.pipelineStage, eq(schema.pipelineStage.id, schema.lead.stageId))
      .where(scoped(schema.lead.organizationId, organizationId)),
    businessTimezone(organizationId),
  ]);
  const etapa = new Map(etapas.map((e) => [e.contactId, e.stage]));
  return armarCsv(contactos.map((c) => ({ ...c, stage: etapa.get(c.id) ?? null })), zona);
}
