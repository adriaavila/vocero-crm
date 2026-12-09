import { and, eq, ilike, inArray, or } from "drizzle-orm";
import type { getDb } from "@/lib/db";
import { schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { bumpCatalogVersion } from "@/server/realty/properties";
import type { Amenity } from "@/lib/realty/catalog";

/**
 * Demo de preventa para el hackathon: «Condominio Mirador del Valle
 * (ejemplo)», 5 casas INVENTADAS en Tarija, su conocimiento y el perfil del
 * agente. Ningún dato es real (regla del hackathon).
 *
 * Convive con lo que ya tenga la organización: solo crea, y con `force`
 * borra, lo suyo (títulos y entradas que llevan `MARCA`). El perfil del
 * agente sí se reescribe, como en `realty-demo.ts`.
 */

type Db = ReturnType<typeof getDb>;

export const MARCA = "Mirador del Valle";
const TITULO = `${MARCA} (ejemplo)`;
const ENTREGA = "Entrega: diciembre de 2027 (ejemplo).";

export const UNIDADES: {
  casa: string;
  bedrooms: number;
  bathrooms: string;
  builtArea: string;
  price: string;
  amenities: Amenity[];
  detalle: string;
}[] = [
  { casa: "A1", bedrooms: 2, bathrooms: "1.5", builtArea: "78", price: "98000", amenities: ["cocina_integral", "seguridad"], detalle: "Casa de dos plantas con patio." },
  { casa: "A2", bedrooms: 2, bathrooms: "2", builtArea: "84", price: "104000", amenities: ["cocina_integral", "seguridad", "estacionamiento"], detalle: "Casa de esquina, dos plantas, con garaje." },
  { casa: "B1", bedrooms: 3, bathrooms: "2", builtArea: "112", price: "126000", amenities: ["cocina_integral", "seguridad", "estacionamiento", "jardin"], detalle: "Tres dormitorios, jardín al fondo y garaje." },
  { casa: "B2", bedrooms: 3, bathrooms: "2.5", builtArea: "118", price: "134000", amenities: ["cocina_integral", "seguridad", "estacionamiento", "jardin"], detalle: "Dormitorio principal con baño propio y jardín." },
  { casa: "C1", bedrooms: 3, bathrooms: "2.5", builtArea: "132", price: "146000", amenities: ["cocina_integral", "seguridad", "estacionamiento", "terraza", "jardin"], detalle: "La más grande: esquina, terraza en la planta alta." },
];

export const CONOCIMIENTO: { question?: string; answer?: string; content?: string }[] = [
  { content: `Condominio ${TITULO}: preventa de 5 casas de 2 y 3 dormitorios en la zona San Luis de Tarija, con portería. ${ENTREGA} Proyecto inventado para la demo: ningún dato es real.` },
  { question: `¿Cómo va la obra del ${MARCA}?`, answer: `Las fundaciones están terminadas y se levanta la estructura de la primera fila de casas. ${ENTREGA} Cada mes mandamos fotos del avance.` },
  { question: `¿Qué papeles tiene el ${MARCA}?`, answer: "El terreno está a nombre de la desarrolladora y el folio en Derechos Reales está en trámite (ejemplo). El detalle legal te lo explica una persona del equipo." },
  { question: `¿Qué incluye una casa del ${MARCA}?`, answer: "Cocina con mesón de granito, baños completos, piso cerámico, calefón a gas y patio. No incluye muebles ni electrodomésticos." },
  { question: `¿Cómo visito el showroom del ${MARCA}?`, answer: "El showroom está en la obra y abre de lunes a sábado. Se agenda con un día de anticipación y te acompaña un asesor." },
  { question: `¿Cómo reservo una casa del ${MARCA}?`, answer: "Con una reserva de US$2.000 (ejemplo) que se descuenta del precio. El documento de reserva lo firmas con una persona del equipo; por WhatsApp no se reserva." },
];

export async function seedPreventaDemo(
  db: Db,
  organizationId: string,
  opts: { force?: boolean } = {}
): Promise<{ unidades: number; conocimiento: number } | "ya_cargada" | "catalogo_real"> {
  const todas = await db
    .select({ id: schema.property.id, title: schema.property.title })
    .from(schema.property)
    .where(eq(schema.property.organizationId, organizationId));
  const previas = todas.filter((p) => p.title?.startsWith(`${TITULO} · `));
  // Una organización con catálogo propio es un cliente: la demo no se mezcla.
  if (todas.some((p) => !p.title?.startsWith(`${TITULO} · `) && !p.title?.startsWith("[Demo]"))) return "catalogo_real";
  if (previas.length > 0 && !opts.force) return "ya_cargada";

  if (previas.length > 0) {
    const ids = previas.map((p) => p.id);
    // Igual que realty-demo: match y fotos primero; booking_property es restrict.
    await db.delete(schema.propertyMatch).where(inArray(schema.propertyMatch.propertyId, ids));
    await db.delete(schema.propertyPhoto).where(inArray(schema.propertyPhoto.propertyId, ids));
    await db.delete(schema.property).where(inArray(schema.property.id, ids));
  }
  await db
    .delete(schema.kbEntry)
    .where(
      and(
        eq(schema.kbEntry.organizationId, organizationId),
        or(ilike(schema.kbEntry.question, `%${MARCA}%`), ilike(schema.kbEntry.content, `%${MARCA}%`))
      )
    );

  for (const u of UNIDADES) {
    await db.insert(schema.property).values({
      id: newId("property"),
      organizationId,
      operation: "venta",
      kind: "casa",
      title: `${TITULO} · Casa ${u.casa}, ${u.bedrooms} dormitorios`,
      price: u.price,
      currency: "USD",
      neighborhood: "San Luis",
      city: "Tarija",
      bedrooms: u.bedrooms,
      bathrooms: u.bathrooms,
      builtArea: u.builtArea,
      parking: u.amenities.includes("estacionamiento") ? 1 : null,
      amenities: u.amenities,
      acceptedPayments: ["contado", "credito_bancario"],
      status: "disponible",
      description: `Preventa en el Condominio ${TITULO}. ${u.detalle} ${ENTREGA}`,
    });
  }
  for (const k of CONOCIMIENTO) {
    await db.insert(schema.kbEntry).values({
      id: newId("kbEntry"),
      organizationId,
      kind: k.content ? "block" : "qa",
      question: k.question ?? null,
      answer: k.answer ?? null,
      content: k.content ?? null,
    });
  }

  await bumpCatalogVersion(organizationId);

  // Sin montos a propósito: el cortafuegos permite lo que diga el perfil.
  await db
    .update(schema.agentProfile)
    .set({
      name: "Rei",
      tone: "Cercana, con trato boliviano y en tú. Asesora de preventa que conoce la obra y va al grano.",
      instructions:
        "Averigua qué busca (dormitorios, presupuesto, forma de pago y para cuándo) y guárdalo. Ofrece SOLO casas del catálogo, con su precio exacto en dólares, y agenda visitas al showroom SOLO en los horarios disponibles. No calcules cuotas, montos en bolivianos ni descuentos. Nunca inventes precios, fechas de entrega ni lo que incluye la casa.",
      escalationRules:
        "Pasa a una persona si piden descuento, negocian el precio o preguntan por el tipo de cambio; si preguntan por papeles, contrato o garantías de entrega; si hay una queja, o si lo piden.",
      greeting: "¡Hola! Soy Rei 🏡 ¿Te cuento de las casas en preventa del Mirador del Valle, en Tarija?",
      updatedAt: new Date(),
    })
    .where(eq(schema.agentProfile.organizationId, organizationId));

  return { unidades: UNIDADES.length, conocimiento: CONOCIMIENTO.length };
}
