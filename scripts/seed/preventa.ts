/**
 * CLI de la demo de preventa: `pnpm seed:preventa --org <slug> [--force]`
 * (local, con el .env cargado en el shell) o `node seed-preventa.mjs --org
 * <slug>` dentro del contenedor.
 * --org es obligatorio: nunca toma la primera organización de la base.
 * --force recarga solo lo de la demo en ESA organización.
 */
import { eq } from "drizzle-orm";
import { getDb, getSql, schema } from "@/lib/db";
import { seedPreventaDemo } from "@/server/seed/preventa-demo";
import { setOrgVertical } from "@/server/agencia/vertical";

const i = process.argv.indexOf("--org");
const slug = i > 0 ? process.argv[i + 1] : undefined;
if (!slug || slug.startsWith("--")) {
  console.error("[seed] Falta --org <slug>: dime en qué organización cargar la demo de preventa");
  process.exit(1);
}

const db = getDb();
const [org] = await db
  .select({ id: schema.organization.id, name: schema.organization.name })
  .from(schema.organization)
  .where(eq(schema.organization.slug, slug))
  .limit(1);
if (!org) {
  console.error(`[seed] No existe la organización «${slug}»`);
  await getSql().end();
  process.exit(1);
}

await setOrgVertical(org.id, "inmobiliario");
const result = await seedPreventaDemo(db, org.id, { force: process.argv.includes("--force") });
await getSql().end();
if (result === "ya_cargada") {
  console.error(`[seed] «${org.name}» ya tiene la demo de preventa. Usa --force para recargarla.`);
  process.exit(1);
}
console.log(
  `[seed] Mirador del Valle (ejemplo) cargado en «${org.name}»: ${result.unidades} casas, ${result.conocimiento} entradas de conocimiento`
);
process.exit(0);
