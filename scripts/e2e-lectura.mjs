/**
 * Self-test E2E de comportamiento — «leyó tu chat»
 * (guion tests/e2e/lectura.md).
 *
 * Lo que se prueba: una conversación que contestó una PERSONA desde la app
 * del teléfono (echo de coexistence), con el agente sin hablar, deja resumen,
 * intención, siguiente paso y la frase del cliente en la ficha, y el lead
 * avanza de etapa solo hacia adelante. Y los caminos infelices: un saludo no
 * mueve nada, releer no repite, un mensaje nuevo se vuelve a leer, y lo que
 * el dueño escribió en la ficha no se pierde.
 *
 * Necesita BRAND=rei (o LECTURA_CHATS=on con el vertical inmobiliario).
 * Uso: node --env-file=.env scripts/e2e-lectura.mjs
 */
const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const PN = "PN-LECTURA-1";
const S = Math.random().toString(36).slice(2, 6).toUpperCase();

let cookie = "";
let failures = 0;
let checks = 0;
const ok = (name, cond, extra = "") => {
  checks++;
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.log(`  ✗ ${name}${extra ? ` — ${extra}` : ""}`);
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      "content-type": "application/json",
      origin: BASE,
      ...(cookie ? { cookie } : {}),
      ...(opts.headers ?? {}),
    },
  });
  const set = res.headers.getSetCookie?.() ?? [];
  if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
  let json = null;
  try {
    json = await res.clone().json();
  } catch {}
  return { res, json };
}

const telefono = () => `52155${Math.floor(10000000 + Math.random() * 89999999)}`;
const entrante = (from, name, text) =>
  api("/api/dev/wa-mock/inbound", {
    method: "POST",
    body: JSON.stringify({ phoneNumberId: PN, from, name, text }),
  });
const echo = (to, text) =>
  api("/api/dev/wa-mock/echo", {
    method: "POST",
    body: JSON.stringify({
      phoneNumberId: PN,
      to,
      text,
      waMessageId: `wamid.e2e.lectura.${S}.${Math.random().toString(36).slice(2, 10)}`,
    }),
  });
const leer = () => api("/api/dev/lectura", { method: "POST" });
const conversacionDe = async (name) =>
  ((await api("/api/conversations")).json?.conversations ?? []).find((c) => c.contact?.name === name);
const contacto = async (id) => (await api(`/api/contacts/${id}`)).json?.contact;
const etapaDe = async (contactId) => {
  const board = (await api("/api/pipeline/board")).json;
  const lead = (board?.leads ?? []).find((l) => l.contact?.id === contactId);
  return (board?.stages ?? []).find((s) => s.id === lead?.stageId) ?? null;
};

console.log("== Setup ==");
const email = "e2e@vocero.test";
const password = "password-e2e-123";
let su = await api("/api/auth/sign-up/email", {
  method: "POST",
  body: JSON.stringify({ email, password, name: "Operador E2E" }),
});
if (!su.res.ok) {
  su = await api("/api/auth/sign-in/email", { method: "POST", body: JSON.stringify({ email, password }) });
}
ok("registro o login del operador", su.res.ok);
await api("/api/settings/whatsapp", {
  method: "PUT",
  body: JSON.stringify({ wabaId: "WABA-LE", phoneNumberId: PN, token: "tok-le" }),
});

console.log("\n== El dueño contesta desde su teléfono y el CRM se llena solo ==");
const visita = { tel: telefono(), name: `Visita${S}` };
await entrante(visita.tel, visita.name, "Hola, vi el anuncio de las casas");
await sleep(900);
await echo(visita.tel, "Hola, claro, te cuento. ¿Cuál te interesa?");
await sleep(600);
await entrante(visita.tel, visita.name, "Quisiera visitar la casa este sábado si se puede");
await sleep(1200);
const convVisita = await conversacionDe(visita.name);
ok("la conversación existe", Boolean(convVisita));
const antes = await contacto(convVisita?.contact?.id);
ok("antes de leer, la ficha no tiene nota", !antes?.ficha?.lectura_intencion, JSON.stringify(antes?.ficha));
const etapaAntes = await etapaDe(convVisita?.contact?.id);

const pasada = await leer();
ok("la pasada de lectura responde", pasada.res.ok, JSON.stringify(pasada.json));
ok("leyó al menos una conversación", (pasada.json?.leidas ?? 0) >= 1, JSON.stringify(pasada.json));
const despues = await contacto(convVisita?.contact?.id);
ok("intención: quiere visitar", despues?.ficha?.lectura_intencion === "quiere_visitar", JSON.stringify(despues?.ficha));
ok("deja un siguiente paso", typeof despues?.ficha?.lectura_paso === "string" && despues.ficha.lectura_paso.length > 3);
ok(
  "cita la frase del cliente, tal cual",
  despues?.ficha?.lectura_dijo === "Quisiera visitar la casa este sábado si se puede",
  JSON.stringify(despues?.ficha?.lectura_dijo)
);
const etapaDespues = await etapaDe(convVisita?.contact?.id);
ok(
  "el lead avanzó de etapa sin que nadie lo arrastre",
  Boolean(etapaAntes && etapaDespues && etapaDespues.id !== etapaAntes.id && etapaDespues.kind === "open"),
  `${etapaAntes?.name} → ${etapaDespues?.name}`
);
const salientes = (await api("/api/dev/wa-mock/outbox")).json?.outbox ?? [];
ok(
  "la lectura no le escribió nada al cliente",
  !salientes.some((m) => String(m.to ?? "").includes(visita.tel)),
  JSON.stringify(salientes.length)
);

console.log("\n== Releer no repite; un mensaje nuevo sí se lee ==");
const marca = despues?.ficha?.lectura_al;
await leer();
const igual = await contacto(convVisita?.contact?.id);
ok("sin mensajes nuevos, la marca no cambia", igual?.ficha?.lectura_al === marca);
await entrante(visita.tel, visita.name, "¿A las 10 está bien?");
await sleep(1200);
await leer();
const releida = await contacto(convVisita?.contact?.id);
ok("con un mensaje nuevo, se vuelve a leer", releida?.ficha?.lectura_al > marca, `${marca} → ${releida?.ficha?.lectura_al}`);
const etapaReleida = await etapaDe(convVisita?.contact?.id);
ok("y la etapa no retrocede", etapaReleida?.id === etapaDespues?.id, `${etapaDespues?.name} → ${etapaReleida?.name}`);

console.log("\n== Lo que escribió el dueño no se pierde ==");
await api(`/api/contacts/${convVisita.contact.id}`, {
  method: "PATCH",
  body: JSON.stringify({ ficha: { presupuesto: 120000 } }),
});
await entrante(visita.tel, visita.name, "Gracias");
await sleep(1200);
await leer();
const conDato = await contacto(convVisita?.contact?.id);
ok("el dato del dueño sigue en la ficha", conDato?.ficha?.presupuesto === 120000, JSON.stringify(conDato?.ficha));
ok("y la nota anterior también", conDato?.ficha?.lectura_intencion === "quiere_visitar");

console.log("\n== Un saludo no mueve nada ==");
const saludo = { tel: telefono(), name: `Saludo${S}` };
await entrante(saludo.tel, saludo.name, "Hola");
await sleep(1200);
const convSaludo = await conversacionDe(saludo.name);
const etapaSaludoAntes = await etapaDe(convSaludo?.contact?.id);
await leer();
const fichaSaludo = (await contacto(convSaludo?.contact?.id))?.ficha;
ok("no se inventa una nota ni se ensucia la ficha", !fichaSaludo || Object.keys(fichaSaludo).length === 0, JSON.stringify(fichaSaludo));
const etapaSaludoDespues = await etapaDe(convSaludo?.contact?.id);
ok("sigue en la misma etapa", etapaSaludoAntes?.id === etapaSaludoDespues?.id);

console.log("\n== Preguntó el precio: sale de la primera etapa, y no más ==");
const precio = { tel: telefono(), name: `Precio${S}` };
await entrante(precio.tel, precio.name, "Buenas, ¿cuánto cuesta la casa?");
await sleep(1200);
const convPrecio = await conversacionDe(precio.name);
await leer();
const fichaPrecio = (await contacto(convPrecio?.contact?.id))?.ficha;
ok("intención: preguntó el precio", fichaPrecio?.lectura_intencion === "pide_precio", JSON.stringify(fichaPrecio));

console.log(`\n${failures === 0 ? "OK" : "FALLÓ"} — ${checks - failures}/${checks} verificaciones`);
process.exit(failures === 0 ? 0 : 1);
