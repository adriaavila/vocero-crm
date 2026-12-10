/**
 * Self-test E2E de comportamiento — upstream 077 en el fork: esperando a una
 * persona. Guion tests/e2e/us-esperando.md.
 *
 * Con el agente apagado (como SAMER hoy) todo cliente sin respuesta, con la
 * ventana de 24 h abierta, le toca a una persona: es LA regla de «esperando»
 * del fork (`prioridades.ts`), la misma del punto del logotipo e Inicio. El
 * paso del tiempo se simula moviendo minutos en la base: nadie espera 15.
 *
 *   1. Un cliente nuevo aparece en «Esperando» (API, pestaña y cintillo dicen
 *      lo mismo); escribir otra vez no reinicia la espera.
 *   2. Pasados 15 min: la fila va en rojo, la pestaña lo ordena primero y sale
 *      el aviso; «Atender» abre su conversación. Al recargar no se repite.
 *   3. El equipo contesta desde la Bandeja: sale de «Esperando».
 *   4. Cada persona elige en Mi cuenta: con «Nada» no hay cintillo.
 *   5. Celular (390 px): las tres pestañas caben.
 *
 * Uso: node --env-file=.env scripts/e2e-esperando.mjs (o pnpm test:e2e:esperando)
 * Requiere: app viva con WA_MOCK_ENABLED=true y META_GRAPH_BASE_URL → wa-mock,
 * DATABASE_URL de esa app y Playwright. Deja el agente como lo encontró.
 */
import postgres from "postgres";
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const PN = "PN-ESPERA-1";
const S = Math.random().toString(36).slice(2, 6).toUpperCase();
const DIGITOS = String(Date.now() % 1_000_000).padStart(6, "0");
const tel = (n) => `52155${DIGITOS}${String(n).padStart(2, "0")}`;
let checks = 0;
let failures = 0;
const ok = (name, cond, extra = "") => {
  checks++;
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.log(`  ✗ ${name}${extra ? ` — ${extra}` : ""}`);
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await fn().catch(() => false)) return true;
    await sleep(400);
  }
  return false;
}

if (!process.env.DATABASE_URL) {
  console.error("Falta DATABASE_URL: este guion mueve minutos en la base.");
  process.exit(2);
}
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const req = ctx.request;

console.log("== Setup ==");
let r = await req.post(`${BASE}/api/auth/sign-up/email`, {
  headers: { origin: BASE },
  data: { email: "e2e@vocero.test", password: "password-e2e-123", name: "Operador E2E" },
});
if (!r.ok())
  r = await req.post(`${BASE}/api/auth/sign-in/email`, {
    headers: { origin: BASE },
    data: { email: "e2e@vocero.test", password: "password-e2e-123" },
  });
ok("login", r.ok(), String(r.status()));
r = await req.put(`${BASE}/api/settings/whatsapp`, {
  headers: { origin: BASE },
  data: { wabaId: "WABA-ESPERA", phoneNumberId: PN, token: "tok-espera" },
});
ok("WhatsApp conectado (wa-mock)", r.ok(), String(r.status()));
const [{ organization_id: ORG }] = await sql`
  select m.organization_id from member m join "user" u on u.id = m.user_id
  where u.email = 'e2e@vocero.test' limit 1`;
// Agente apagado durante el guion (como SAMER); se devuelve como estaba.
const [perfil] = await sql`select enabled from agent_profile where organization_id = ${ORG}`;
await sql`update agent_profile set enabled = false where organization_id = ${ORG}`;

const entra = (n, text) =>
  req.post(`${BASE}/api/dev/wa-mock/inbound`, {
    data: { phoneNumberId: PN, from: tel(n), name: `Espera${n} ${S}`, text, waMessageId: `wamid.espera.${S}.${n}.${Date.now()}` },
  });
const lista = async () => ((await (await req.get(`${BASE}/api/conversations`)).json()).conversations ?? []);
const esperasApi = async () => ((await (await req.get(`${BASE}/api/conversations/esperando`)).json()).esperas ?? []);
const de = (convs, n) => convs.find((c) => c.contact.name === `Espera${n} ${S}`);

/** Mueve hacia atrás `min` minutos todo lo de la conversación. */
async function envejecer(convId, min) {
  const iv = `${min} minutes`;
  await sql`update message set created_at = created_at - ${iv}::interval, wa_timestamp = wa_timestamp - ${iv}::interval where conversation_id = ${convId}`;
  await sql`update conversation set last_inbound_at = last_inbound_at - ${iv}::interval, last_message_at = last_message_at - ${iv}::interval where id = ${convId}`;
}

try {
  // ---------- 1 ----------
  console.log("\n== 1 · Un cliente nuevo espera a una persona ==");
  await entra(1, `hola, ¿tienen casas? ${S}`);
  ok("entra a la Bandeja", await until(async () => Boolean(de(await lista(), 1))));
  // Con un agente contestando (p. ej. un cerebro externo legado con
  // BOT_API_KEY), los primeros 10 minutos son suyos (LIVE_MS). Con la IA en
  // pausa para este chat, le toca a una persona en cualquier configuración.
  await req.patch(`${BASE}/api/conversations/${de(await lista(), 1).id}`, {
    headers: { origin: BASE },
    data: { aiEnabled: false },
  });
  // La cola se guarda hasta 15 s por negocio si no hay eventos: se espera a que relea.
  await until(async () => Boolean(de(await lista(), 1)?.espera), 20000);
  const c1 = de(await lista(), 1);
  ok("la lista lo marca como esperando (espera.desde/hasta)", Boolean(c1?.espera?.desde && c1?.espera?.hasta), JSON.stringify(c1?.espera));
  ok("y /api/conversations/esperando también", (await esperasApi()).some((e) => e.id === c1?.id));
  const desde1 = c1?.espera?.desde;
  await sleep(1200);
  await entra(1, `¿y precios? ${S}`);
  await until(async () => (de(await lista(), 1)?.preview ?? "").includes("precios"));
  ok("escribir otra vez no reinicia la espera", de(await lista(), 1)?.espera?.desde === desde1, `${desde1} → ${de(await lista(), 1)?.espera?.desde}`);

  // ---------- 2 ----------
  console.log("\n== 2 · Pasados 15 minutos ==");
  await envejecer(c1.id, 20);
  // Otro cliente nuevo: su evento renueva la copia de la cola en el servidor.
  await entra(2, `buenas ${S}`);
  await until(async () => Boolean(de(await lista(), 2)));
  await req.patch(`${BASE}/api/conversations/${de(await lista(), 2).id}`, {
    headers: { origin: BASE },
    data: { aiEnabled: false },
  });
  ok("el segundo también espera", await until(async () => Boolean(de(await lista(), 2)?.espera), 20000));
  const api = await esperasApi();
  const page = await ctx.newPage();
  const errores = [];
  page.on("pageerror", (e) => errores.push(e.message));
  // El aviso flotante sale FUERA de la Bandeja: dentro tapaba «Enviar».
  await page.goto(`${BASE}/account`, { waitUntil: "domcontentloaded" });
  const aviso = page.locator("[data-esperando-aviso]");
  ok("sale el aviso de los 15 min", await until(async () => aviso.isVisible(), 20000));
  ok("y nombra a quien espera", /Espera1|clientes llevan/.test(await aviso.innerText().catch(() => "")), await aviso.innerText().catch(() => ""));
  await page.screenshot({ path: ".tmp/e2e-esperando-aviso.png" }).catch(() => {});
  await aviso.locator("[data-esperando-atender]").click();
  // Con varias esperas «Atender» abre la pestaña; con una, la conversación.
  ok("«Atender» lleva a la pestaña o al chat", await until(async () => /\/inbox.*vista=esperando/.test(page.url())), page.url());
  const pestana = page.getByRole("button", { name: /^Esperando/ });
  await pestana.waitFor({ timeout: 30000 });
  ok(
    "la pestaña cuenta lo mismo que la API",
    await until(async () => (await page.locator('[data-pestana-count="esperando"]').innerText()).trim() === String(api.length)),
    `${await page.locator('[data-pestana-count="esperando"]').innerText()} vs ${api.length}`
  );
  const cintillo = page.locator("[data-esperando-cintillo]");
  ok("el cintillo sale con el mismo número", await until(async () => (await cintillo.getAttribute("data-total")) === String(api.length)), await cintillo.getAttribute("data-total").catch(() => "sin cintillo"));
  await pestana.click();
  const filas = page.locator("[data-lista-chats] > li");
  const posicion = async (n) => (await filas.allInnerTexts()).findIndex((t) => t.includes(`Espera${n} ${S}`));
  ok("en «Esperando» el que más lleva va antes", await until(async () => (await posicion(1)) >= 0 && (await posicion(1)) < (await posicion(2))), `${await posicion(1)} / ${await posicion(2)}`);
  const marca1 = filas.filter({ hasText: `Espera1 ${S}` }).locator("[data-espera]");
  ok(
    "su fila dice «Espera · 20 min» (o más)",
    /Espera · \d+ min/.test(await marca1.innerText().catch(() => "")) && Number(await marca1.getAttribute("data-espera")) >= 20,
    await marca1.innerText().catch(() => "sin marca")
  );
  ok("y va en rojo", /danger/.test((await marca1.getAttribute("class")) ?? ""));
  ok("en la Bandeja no flota el aviso (no tapa «Enviar»)", !(await aviso.isVisible().catch(() => false)));
  await page.screenshot({ path: ".tmp/e2e-esperando-escritorio.png" }).catch(() => {});
  await page.goto(`${BASE}/account`, { waitUntil: "domcontentloaded" });
  await cintillo.waitFor({ timeout: 30000 });
  await sleep(2500);
  ok("al volver el aviso no se repite", !(await aviso.isVisible().catch(() => false)));
  await page.goto(`${BASE}/inbox?vista=esperando`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /^Esperando/ }).waitFor({ timeout: 30000 });

  // ---------- 3 ----------
  console.log("\n== 3 · El equipo contesta desde la Bandeja ==");
  const fila1 = page.locator("[data-lista-chats] > li", { hasText: `Espera1 ${S}` }).locator("button").first();
  await fila1.click();
  const caja = page.getByPlaceholder(/Escribe/);
  await caja.waitFor({ timeout: 20000 });
  await caja.fill(`Hola, sí tenemos ${S}`);
  await page.getByRole("button", { name: "Enviar", exact: true }).click();
  ok("sale de la API", await until(async () => !(await esperasApi()).some((e) => e.id === c1.id), 30000));
  ok("y de la pestaña «Esperando»", await until(async () => (await posicion(1)) === -1, 20000), String(await posicion(1)));

  // ---------- 4 ----------
  console.log("\n== 4 · Cada persona elige qué ve ==");
  await page.goto(`${BASE}/account`, { waitUntil: "domcontentloaded" });
  const ajuste = page.locator("[data-ajuste-esperando]");
  await ajuste.waitFor({ timeout: 30000 });
  // Con el cintillo pintado, la página ya hidrató y el ajuste escucha.
  await cintillo.waitFor({ timeout: 30000 });
  ok("Mi cuenta tiene «Clientes esperando»", await ajuste.isVisible());
  await ajuste.locator('[data-modo="nada"]').click();
  ok("con «Nada» el cintillo se va al momento", await until(async () => !(await cintillo.isVisible().catch(() => false)), 5000));
  await page.goto(`${BASE}/inbox`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /^Esperando/ }).waitFor({ timeout: 30000 });
  await sleep(2000);
  ok("y no vuelve al recargar (cookie)", !(await cintillo.isVisible().catch(() => false)));
  ok("la pestaña sigue ahí", await page.getByRole("button", { name: /^Esperando/ }).isVisible());
  await page.goto(`${BASE}/account`, { waitUntil: "domcontentloaded" });
  await ajuste.waitFor({ timeout: 30000 });
  await page.waitForLoadState("load");
  await sleep(1500);
  await page.locator('[data-modo="todo"]').click();
  ok("de vuelta a «Cintillo y aviso»", await until(async () => cintillo.isVisible(), 10000));

  // ---------- 5 ----------
  console.log("\n== 5 · Celular (390 px) ==");
  const movil = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await ctx.storageState() });
  const pm = await movil.newPage();
  await pm.goto(`${BASE}/inbox`, { waitUntil: "domcontentloaded" });
  const pestanaMovil = pm.getByRole("button", { name: /^Esperando/ });
  await pestanaMovil.waitFor({ timeout: 30000 });
  const caja390 = await pestanaMovil.boundingBox();
  ok("«Esperando» cabe en la pantalla", caja390 !== null && caja390.x + caja390.width <= 390, JSON.stringify(caja390));
  await pm.screenshot({ path: ".tmp/e2e-esperando-movil.png" }).catch(() => {});
  await movil.close();

  ok("sin errores de página", errores.length === 0, errores.slice(0, 3).join(" | "));
} finally {
  if (perfil) await sql`update agent_profile set enabled = ${perfil.enabled} where organization_id = ${ORG}`;
  await browser.close();
  await sql.end();
}

console.log(`\n${checks - failures}/${checks} comprobaciones en verde`);
process.exit(failures ? 1 : 0);
