/**
 * Self-test E2E de comportamiento — API de cobros para otra app del negocio
 * (la app de clases de Mística). Guion: tests/e2e/cobros-api.md.
 *
 * El dueño genera la clave; la otra app manda sus mensualidades (crea, no
 * duplica, actualiza); el CRM recuerda; el pagador manda la foto; la app lee
 * el aviso con su cursor; aquí no se puede confirmar un cobro externo; la
 * app lo confirma allá y el CRM lo refleja; rotar la clave apaga la vieja.
 *
 * Uso: node --env-file=.env scripts/e2e-cobros-api.mjs
 * Requiere: app corriendo con WA_MOCK_ENABLED=true, COBROS=on y BD migrada.
 */

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";

let cookie = "";
let failures = 0;
let checks = 0;

function ok(name, cond, extra = "") {
  checks++;
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.log(`  ✗ ${name}${extra ? ` — ${extra}` : ""}`);
  }
}

async function api(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}), ...(opts.headers ?? {}) },
  });
  const setCookie = res.headers.getSetCookie?.() ?? [];
  if (setCookie.length) cookie = setCookie.map((c) => c.split(";")[0]).join("; ");
  let json = null;
  try {
    json = await res.clone().json();
  } catch {}
  return { res, json };
}

/** La otra app: sin cookie, con su clave. */
async function app(path, clave, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: { "content-type": "application/json", authorization: `Bearer ${clave}`, ...(opts.headers ?? {}) },
  });
  let json = null;
  try {
    json = await res.clone().json();
  } catch {}
  return { res, json };
}

const PN = "PN-COBROS-1";
const WABA = "WABA-COBROS";
const stamp = Date.now().toString(36);
const sufijo = String(Date.now()).slice(-6);
const TEL = { mama: `7${sufijo}4`, papa: `6${sufijo}5` };
const pago = (n) => `pay_${stamp}_${n}`;
const hoy = new Date().toISOString().slice(0, 10);

async function main() {
  console.log("== Setup: dueña + WhatsApp + plantilla aprobada ==");
  const email = process.env.E2E_EMAIL ?? "e2e@vocero.test";
  const password = "password-e2e-123";
  let su = await api("/api/auth/sign-up/email", { method: "POST", body: JSON.stringify({ email, password, name: "Mística E2E" }) });
  if (!su.res.ok) su = await api("/api/auth/sign-in/email", { method: "POST", body: JSON.stringify({ email, password }) });
  ok("registro o login", su.res.ok, JSON.stringify(su.json));
  await api("/api/settings/whatsapp", { method: "PUT", body: JSON.stringify({ wabaId: WABA, phoneNumberId: PN, token: "tok-api" }) });
  const tpl = await api("/api/cobros/ajustes", { method: "POST" });
  await api("/api/dev/wa-mock/template-status", {
    method: "POST",
    body: JSON.stringify({ wabaId: WABA, name: "recordatorio_de_pago", language: "es", event: "APPROVED", notify: false }),
  });
  await api("/api/templates/sync", { method: "POST" });
  await api("/api/cobros/ajustes", {
    method: "PUT",
    body: JSON.stringify({ templateId: tpl.json?.plantilla?.id, automatico: false, diasAntes: 1, cadaDias: 3, maximo: 3 }),
  });

  console.log("\n== La clave del negocio ==");
  const sinClave = await app("/api/cobros/externo", "alk_cob_inventada_000000000000000000");
  ok("clave inventada: 401", sinClave.res.status === 401, String(sinClave.res.status));
  const gen = await api("/api/cobros/clave", { method: "POST" });
  const clave = gen.json?.clave ?? "";
  ok("la dueña genera la clave", clave.startsWith("alk_cob_") && gen.json?.ultimos4 === clave.slice(-4), JSON.stringify(gen.json));
  const estado = await api("/api/cobros/clave");
  ok("después solo se ven los últimos 4", estado.json?.clave?.ultimos4 === clave.slice(-4) && !JSON.stringify(estado.json).includes(clave));

  console.log("\n== La app de clases manda sus mensualidades ==");
  const lista = [
    { externoId: pago(1), nombre: "Mamá de Juan", telefono: TEL.mama, concepto: `Mensualidad ${stamp} · Juan`, montoCents: 35000, venceEl: hoy, estado: "pendiente" },
    // Hermanos: mismo pagador, concepto distinto por alumno.
    { externoId: pago(2), nombre: "Mamá de Juan", telefono: TEL.mama, concepto: `Mensualidad ${stamp} · Sofía`, montoCents: 35000, venceEl: hoy, estado: "pendiente" },
    { externoId: pago(3), nombre: "Papá de Lía", telefono: `+591 ${TEL.papa}`, concepto: `Mensualidad ${stamp} · Lía`, montoCents: 40000, venceEl: hoy, estado: "pagado" },
    { externoId: pago(4), nombre: "Sin número", telefono: "12345", concepto: `Mensualidad ${stamp} · X`, montoCents: 1000, venceEl: hoy, estado: "pendiente" },
  ];
  const put = await app("/api/cobros/externo", clave, { method: "PUT", body: JSON.stringify({ cobros: lista }) });
  ok("3 guardados, 1 con error", put.json?.ok === 3 && put.json?.errores === 1, JSON.stringify(put.json));
  ok("el error dice por qué", put.json?.resultados?.[3]?.error === "Teléfono inválido", JSON.stringify(put.json?.resultados?.[3]));
  const r = Object.fromEntries((put.json?.resultados ?? []).filter((x) => x.ok).map((x) => [x.externoId, x]));
  ok("los nuevos nacen «creado»", r[pago(1)]?.accion === "creado" && r[pago(3)]?.estado === "pagado");

  const otraVez = await app("/api/cobros/externo", clave, { method: "PUT", body: JSON.stringify({ cobros: lista.slice(0, 3) }) });
  ok("mandar lo mismo otra vez: sin cambios", otraVez.json?.resultados?.every((x) => x.accion === "sin_cambios"), JSON.stringify(otraVez.json));
  const cambioMonto = await app("/api/cobros/externo", clave, {
    method: "PUT",
    body: JSON.stringify({ cobros: [{ ...lista[1], montoCents: 30000 }] }),
  });
  ok("cambia el monto: se actualiza", cambioMonto.json?.resultados?.[0]?.accion === "actualizado", JSON.stringify(cambioMonto.json));
  const repetido = await app("/api/cobros/externo", clave, { method: "PUT", body: JSON.stringify({ cobros: [lista[0], lista[0]] }) });
  ok("externoId repetido en la lista: 400", repetido.res.status === 400, String(repetido.res.status));
  const malo = await app("/api/cobros/externo", clave, { method: "PUT", body: JSON.stringify({ cobros: [{ ...lista[0], venceEl: "10/12/2026" }] }) });
  ok("fecha en otro formato: 422", malo.res.status === 422, String(malo.res.status));

  const enCrm = (await api("/api/cobros")).json?.cobros ?? [];
  const juan = enCrm.find((c) => c.concepto === lista[0].concepto);
  const sofia = enCrm.find((c) => c.concepto === lista[1].concepto);
  ok("en la pantalla de Cobros, marcados como externos", juan?.externo === true && sofia?.montoCents === 30000, JSON.stringify(sofia));

  console.log("\n== El CRM recuerda y el pagador avisa ==");
  const { json: cursor0 } = await app("/api/cobros/externo", clave);
  const desde = cursor0?.cursor;
  ok("la app lee el estado inicial con cursor", Array.isArray(cursor0?.cambios) && Boolean(desde), JSON.stringify(cursor0)?.slice(0, 200));
  const rec = await api("/api/cobros/recordar", { method: "POST", body: JSON.stringify({ ids: [juan?.id, sofia?.id] }) });
  ok("recordatorios enviados a la mamá (2 alumnos)", rec.json?.enviados === 2, JSON.stringify(rec.json));
  await api("/api/dev/wa-mock/inbound", {
    method: "POST",
    body: JSON.stringify({ phoneNumberId: PN, from: `591${TEL.mama}`, name: "Mamá", type: "image", mediaId: `m-${stamp}`, mimeType: "image/jpeg", caption: "pagué los dos" }),
  });
  await new Promise((res) => setTimeout(res, 500));

  const cambios = await app(`/api/cobros/externo?desde=${encodeURIComponent(desde)}`, clave);
  const cJuan = cambios.json?.cambios?.find((c) => c.externoId === pago(1));
  ok("la app ve el aviso de pago de Juan", cJuan?.estado === "reportado" && cJuan?.aviso?.tipo === "image", JSON.stringify(cJuan));
  ok("con su recordatorio contado", cJuan?.recordatorios === 1);
  ok("y el de Sofía (mismo pagador)", cambios.json?.cambios?.find((c) => c.externoId === pago(2))?.estado === "reportado");
  const nada = await app(`/api/cobros/externo?desde=${encodeURIComponent(cambios.json?.cursor)}`, clave);
  ok("con el cursor nuevo no repite nada", nada.json?.cambios?.length === 0, JSON.stringify(nada.json)?.slice(0, 200));
  const fechaMala = await app("/api/cobros/externo?desde=ayer", clave);
  ok("cursor inválido: 400", fechaMala.res.status === 400);

  console.log("\n== Se confirma en la app, no aquí ==");
  const aqui = await api(`/api/cobros/${juan?.id}`, { method: "PATCH", body: JSON.stringify({ accion: "pagado" }) });
  ok("confirmar aquí un cobro externo: 409 que lo explica", aqui.res.status === 409 && /app de clases/.test(aqui.json?.error?.message ?? ""), JSON.stringify(aqui.json));
  const borrar = await api(`/api/cobros/${juan?.id}`, { method: "DELETE" });
  ok("borrarlo aquí: 409", borrar.res.status === 409);

  const sigue = await app("/api/cobros/externo", clave, { method: "PUT", body: JSON.stringify({ cobros: [lista[0]] }) });
  ok("si allá sigue «pendiente», aquí no se pierde el aviso", sigue.json?.resultados?.[0]?.estado === "reportado", JSON.stringify(sigue.json));
  const confirmado = await app("/api/cobros/externo", clave, {
    method: "PUT",
    body: JSON.stringify({ cobros: [{ ...lista[0], estado: "pagado" }, { ...lista[1], montoCents: 30000, estado: "pagado" }] }),
  });
  ok("la app confirma los dos: pagados", confirmado.json?.resultados?.every((x) => x.estado === "pagado"), JSON.stringify(confirmado.json));
  const final = (await api("/api/cobros")).json?.cobros ?? [];
  ok("la pantalla del CRM los muestra pagados", final.find((c) => c.id === juan?.id)?.estado === "pagado");

  const pegada = await api("/api/cobros", {
    method: "POST",
    body: JSON.stringify({ texto: `Mamá de Juan\t${TEL.mama}\t${lista[0].concepto}\t999\t${hoy.split("-").reverse().join("/")}` }),
  });
  ok("pegar una lista no pisa un cobro de la app", pegada.json?.omitidos === 1, JSON.stringify(pegada.json));

  console.log("\n== Lista completa: lo que allá se borró, aquí se anula ==");
  const p5 = { externoId: pago(5), nombre: "Papá de Lía", telefono: TEL.papa, concepto: `Mensualidad ${stamp} · Lía 2`, montoCents: 40000, venceEl: hoy, estado: "pendiente" };
  const p6 = { ...p5, externoId: pago(6), concepto: `Mensualidad ${stamp} · Lía 3` };
  await app("/api/cobros/externo", clave, { method: "PUT", body: JSON.stringify({ cobros: [p5, p6] }) });
  const conError = await app("/api/cobros/externo", clave, {
    method: "PUT",
    body: JSON.stringify({ completo: true, cobros: [p5, { ...lista[3] }] }),
  });
  ok("con una fila mala no se anula nada", conError.json?.anulados === 0, JSON.stringify(conError.json));
  const completo = await app("/api/cobros/externo", clave, { method: "PUT", body: JSON.stringify({ completo: true, cobros: [p5] }) });
  ok("el que ya no vino queda anulado", completo.json?.anulados >= 1, JSON.stringify(completo.json));
  const tras = (await api("/api/cobros")).json?.cobros ?? [];
  ok("Lía 3 anulada, Lía 2 sigue pendiente", tras.find((c) => c.concepto === p6.concepto)?.estado === "anulado" && tras.find((c) => c.concepto === p5.concepto)?.estado === "pendiente");
  ok("lo pagado no se toca", tras.find((c) => c.id === juan?.id)?.estado === "pagado");

  console.log("\n== Rotar la clave ==");
  const nueva = (await api("/api/cobros/clave", { method: "POST" })).json?.clave;
  const vieja = await app("/api/cobros/externo", clave);
  ok("la clave vieja deja de servir", vieja.res.status === 401, String(vieja.res.status));
  const conNueva = await app("/api/cobros/externo", nueva);
  ok("la nueva sí", conNueva.res.ok);
  await api("/api/cobros/clave", { method: "DELETE" });
  ok("desconectada: 401", (await app("/api/cobros/externo", nueva)).res.status === 401);

  console.log(`\n${checks - failures}/${checks} verificaciones OK`);
  if (failures > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
