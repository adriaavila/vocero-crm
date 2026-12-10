/**
 * Self-test E2E de comportamiento — Cobros (recordatorios de pago).
 * Guion: tests/e2e/cobros.md.
 *
 * El dueño pega su lista, el CRM la revisa y la guarda sin duplicar; sin
 * plantilla o con la plantilla sin aprobar el recordatorio NO sale y el error
 * queda en la fila; aprobada, sale por WhatsApp con los 4 valores; un «ya
 * pagué» con foto deja el cobro «reportado» (una negación o un contacto al
 * que nadie le recordó no tocan nada); una persona confirma el pago; y
 * «recordar a los que toca hoy» respeta las fechas.
 *
 * Uso: node --env-file=.env scripts/e2e-cobros.mjs
 * Requiere: app corriendo con WA_MOCK_ENABLED=true, COBROS=on y BD migrada.
 * Re-ejecutable: teléfonos y conceptos llevan un sello por corrida.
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

async function api(path, opts = {}, { conCookie = true } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      "content-type": "application/json",
      origin: BASE,
      ...(conCookie && cookie ? { cookie } : {}),
      ...(opts.headers ?? {}),
    },
  });
  const setCookie = res.headers.getSetCookie?.() ?? [];
  if (conCookie && setCookie.length) cookie = setCookie.map((c) => c.split(";")[0]).join("; ");
  let json = null;
  try {
    json = await res.clone().json();
  } catch {}
  return { res, json };
}

const PN = "PN-COBROS-1";
const WABA = "WABA-COBROS";
const stamp = Date.now().toString(36);
// 8 dígitos bolivianos únicos por corrida (7 + 7 dígitos del sello).
const sufijo = String(Date.now()).slice(-6);
const TEL = { ana: `7${sufijo}1`, luis: `6${sufijo}2`, carla: `7${sufijo}3` };
const concepto = `Mensualidad ${stamp}`;

function dia(offset) {
  const d = new Date(Date.now() + offset * 86_400_000);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
}

async function cobros() {
  const { json } = await api("/api/cobros");
  return json;
}
function fila(datos, tel) {
  return (datos?.cobros ?? []).find((c) => (c.telefono ?? "").endsWith(tel) && c.concepto === concepto);
}
async function outbox() {
  const { json } = await api("/api/dev/wa-mock/outbox");
  return json?.outbox ?? [];
}
async function entrante(tel, extra) {
  return api("/api/dev/wa-mock/inbound", {
    method: "POST",
    body: JSON.stringify({ phoneNumberId: PN, from: `591${tel}`, name: "Pagador", ...extra }),
  });
}

async function main() {
  console.log("== Setup: dueño + WhatsApp ==");
  const email = process.env.E2E_EMAIL ?? "e2e@vocero.test";
  const password = "password-e2e-123";
  let su = await api("/api/auth/sign-up/email", {
    method: "POST",
    body: JSON.stringify({ email, password, name: "Dueña Cobros" }),
  });
  if (!su.res.ok) {
    su = await api("/api/auth/sign-in/email", { method: "POST", body: JSON.stringify({ email, password }) });
  }
  ok("registro o login", su.res.ok, JSON.stringify(su.json));
  const conn = await api("/api/settings/whatsapp", {
    method: "PUT",
    body: JSON.stringify({ wabaId: WABA, phoneNumberId: PN, token: "tok-cobros" }),
  });
  ok("WhatsApp conectado", conn.res.ok, JSON.stringify(conn.json));

  // Re-ejecutable: una corrida anterior dejó la plantilla elegida.
  const reset = await api("/api/cobros/ajustes", {
    method: "PUT",
    body: JSON.stringify({ templateId: null, automatico: false, diasAntes: 1, cadaDias: 3, maximo: 3 }),
  });
  ok("ajustes en cero", reset.res.ok, JSON.stringify(reset.json));

  const anon = await api("/api/cobros", {}, { conCookie: false });
  ok("sin sesión: 401", anon.res.status === 401, String(anon.res.status));
  const inicial = await cobros();
  ok("la pantalla de datos responde con la bandera encendida", Array.isArray(inicial?.cobros), JSON.stringify(inicial)?.slice(0, 200));
  const antes = inicial?.cobros?.length ?? 0;

  console.log("\n== Cargar la lista: revisar primero ==");
  const texto = [
    "Nombre\tTeléfono\tConcepto\tMonto\tVence",
    `Ana Pérez\t${TEL.ana}\t${concepto}\t350\t${dia(-2)}`,
    `Luis Rojas\t+591 ${TEL.luis}\t${concepto}\t1.200,50\t${dia(0)}`,
    `Carla Vaca\t${TEL.carla}\t${concepto}\t350\t${dia(40)}`,
    `Mal Número\t12\t${concepto}\t350\t${dia(0)}`,
  ].join("\n");
  const rev = await api("/api/cobros", { method: "POST", body: JSON.stringify({ texto, soloRevisar: true }) });
  ok("revisión: 3 filas buenas", rev.json?.filas?.length === 3, JSON.stringify(rev.json));
  ok("revisión: la mala dice por qué", rev.json?.errores?.[0]?.linea === 5 && /Teléfono/.test(rev.json?.errores?.[0]?.motivo ?? ""), JSON.stringify(rev.json?.errores));
  ok("revisar no guarda nada", ((await cobros())?.cobros?.length ?? 0) === antes);

  const guardado = await api("/api/cobros", { method: "POST", body: JSON.stringify({ texto }) });
  ok("guardar: 3 nuevos", guardado.json?.creados === 3, JSON.stringify(guardado.json));
  const otraVez = await api("/api/cobros", { method: "POST", body: JSON.stringify({ texto }) });
  ok("pegar la misma lista no duplica", otraVez.json?.creados === 0 && otraVez.json?.actualizados === 3, JSON.stringify(otraVez.json));
  const vacia = await api("/api/cobros", { method: "POST", body: JSON.stringify({ texto: "nada que ver aquí" }) });
  ok("lista sin filas válidas: 400", vacia.res.status === 400, String(vacia.res.status));

  let datos = await cobros();
  const ana = fila(datos, TEL.ana);
  const luis = fila(datos, TEL.luis);
  const carla = fila(datos, TEL.carla);
  ok("Ana guardada como pendiente con el teléfono con 591", ana?.estado === "pendiente" && ana?.telefono === `591${TEL.ana}`, JSON.stringify(ana));
  ok("monto con coma decimal leído bien (1.200,50)", luis?.montoCents === 120050, String(luis?.montoCents));

  console.log("\n== Camino infeliz: sin plantilla, y plantilla sin aprobar ==");
  const sinPlantilla = await api("/api/cobros/recordar", { method: "POST", body: JSON.stringify({ ids: [ana?.id] }) });
  ok("sin plantilla elegida: 400 que lo explica", sinPlantilla.res.status === 400 && sinPlantilla.json?.error?.code === "sin_plantilla", JSON.stringify(sinPlantilla.json));

  const creada = await api("/api/cobros/ajustes", { method: "POST" });
  ok("plantilla recomendada creada y enviada a Meta", creada.res.ok && Boolean(creada.json?.plantilla?.id), JSON.stringify(creada.json));
  const remota = await api(`/api/dev/wa-mock/graph/${WABA}/message_templates`);
  const enMeta = (remota.json?.data ?? []).find((t) => t.name === "recordatorio_de_pago");
  const local = ((await api("/api/templates")).json?.templates ?? []).find((t) => t.id === creada.json?.plantilla?.id);
  ok("la plantilla es de UTILIDAD", local?.category === "UTILITY", JSON.stringify(local)?.slice(0, 200));
  // El mock guarda las plantillas en memoria: solo se ve en Meta si nació en esta corrida.
  if (creada.json?.plantilla?.status !== "approved") {
    ok("Meta la recibió como UTILITY", enMeta?.category === "UTILITY", JSON.stringify(enMeta)?.slice(0, 200));
  }

  const outAntes = (await outbox()).length;
  // En la primera corrida la plantilla nace «en revisión»; en las siguientes
  // ya viene aprobada de antes y este paso no aplica.
  if (creada.json?.plantilla?.status !== "approved") {
    const sinAprobar = await api("/api/cobros/recordar", { method: "POST", body: JSON.stringify({ ids: [ana?.id] }) });
    ok("plantilla en revisión: no sale nada", sinAprobar.json?.enviados === 0 && (await outbox()).length === outAntes, JSON.stringify(sinAprobar.json));
    datos = await cobros();
    ok("el motivo queda en la fila", /aprobadas/.test(fila(datos, TEL.ana)?.ultimoError ?? ""), fila(datos, TEL.ana)?.ultimoError);
    ok("un envío fallido no cuenta como recordatorio", fila(datos, TEL.ana)?.recordatorios === 0);
  }

  console.log("\n== Meta aprueba: el recordatorio sale ==");
  await api("/api/dev/wa-mock/template-status", {
    method: "POST",
    body: JSON.stringify({ wabaId: WABA, name: "recordatorio_de_pago", language: "es", event: "APPROVED", notify: false }),
  });
  const sync = await api("/api/templates/sync", { method: "POST" });
  ok("sync de plantillas", sync.res.ok, JSON.stringify(sync.json));

  const enviado = await api("/api/cobros/recordar", { method: "POST", body: JSON.stringify({ ids: [ana?.id] }) });
  ok("recordatorio a Ana enviado", enviado.json?.enviados === 1, JSON.stringify(enviado.json));
  const out = (await outbox()).at(-1);
  const params = out?.body?.template?.components?.find((c) => c.type === "body")?.parameters ?? [];
  ok("a WhatsApp de Ana", out?.body?.to === `591${TEL.ana}`, out?.body?.to);
  ok("plantilla recordatorio_de_pago", out?.body?.template?.name === "recordatorio_de_pago", out?.body?.template?.name);
  ok(
    "4 valores: primer nombre, concepto, monto, fecha",
    params.length === 4 && params[0]?.text === "Ana" && params[1]?.text === concepto && /350/.test(params[2]?.text ?? "") && params[3]?.text === dia(-2),
    JSON.stringify(params)
  );
  datos = await cobros();
  ok("Ana: 1 recordatorio, sin error", fila(datos, TEL.ana)?.recordatorios === 1 && !fila(datos, TEL.ana)?.ultimoError, JSON.stringify(fila(datos, TEL.ana)));

  const pagadoNoSeRecuerda = await api("/api/cobros/recordar", { method: "POST", body: JSON.stringify({ ids: [carla?.id] }) });
  ok("Carla (vence en 40 días) también se puede recordar a mano", pagadoNoSeRecuerda.json?.enviados === 1, JSON.stringify(pagadoNoSeRecuerda.json));

  console.log("\n== El cliente responde ==");
  await entrante(TEL.ana, { text: "todavía no pagué, mañana sin falta" });
  await new Promise((r) => setTimeout(r, 400));
  ok("«todavía no pagué» no cambia nada", fila(await cobros(), TEL.ana)?.estado === "pendiente");

  await entrante(TEL.luis, { type: "image", mediaId: `media-luis-${stamp}`, mimeType: "image/jpeg" });
  await new Promise((r) => setTimeout(r, 400));
  ok("foto de alguien a quien no se le recordó: no es comprobante", fila(await cobros(), TEL.luis)?.estado === "pendiente");

  const foto = await entrante(TEL.ana, { type: "image", mediaId: `media-ana-${stamp}`, mimeType: "image/jpeg", caption: "listo" });
  ok("llega la foto del comprobante", foto.res.ok, JSON.stringify(foto.json));
  await new Promise((r) => setTimeout(r, 400));
  datos = await cobros();
  ok("Ana queda «reportado» con fecha", fila(datos, TEL.ana)?.estado === "reportado" && Boolean(fila(datos, TEL.ana)?.reportadoAt), JSON.stringify(fila(datos, TEL.ana)));

  await entrante(TEL.carla, { text: "Ya pagué, le transferí ayer" });
  await new Promise((r) => setTimeout(r, 400));
  ok("«ya pagué, le transferí» en texto también reporta", fila(await cobros(), TEL.carla)?.estado === "reportado");

  console.log("\n== Una persona confirma ==");
  const confirmar = await api(`/api/cobros/${fila(datos, TEL.ana)?.id}`, { method: "PATCH", body: JSON.stringify({ accion: "pagado" }) });
  ok("confirmar pago", confirmar.res.ok, JSON.stringify(confirmar.json));
  const noEra = await api(`/api/cobros/${carla?.id}`, { method: "PATCH", body: JSON.stringify({ accion: "pendiente" }) });
  ok("«no era»: vuelve a pendiente", noEra.res.ok && fila(await cobros(), TEL.carla)?.estado === "pendiente");
  const malo = await api(`/api/cobros/cob_noexiste`, { method: "PATCH", body: JSON.stringify({ accion: "pagado" }) });
  ok("cobro inexistente: 404", malo.res.status === 404, String(malo.res.status));
  const accionMala = await api(`/api/cobros/${carla?.id}`, { method: "PATCH", body: JSON.stringify({ accion: "borrar_todo" }) });
  ok("acción inválida: rechazada", accionMala.res.status >= 400 && accionMala.res.status < 500, String(accionMala.res.status));

  datos = await cobros();
  ok("Ana pagada", fila(datos, TEL.ana)?.estado === "pagado");
  ok("el resumen cuenta lo pagado", (datos?.resumen?.pagado?.cantidad ?? 0) >= 1, JSON.stringify(datos?.resumen));

  const reimport = await api("/api/cobros", { method: "POST", body: JSON.stringify({ texto }) });
  ok("volver a pegar la lista no pisa lo pagado", reimport.json?.omitidos === 1, JSON.stringify(reimport.json));
  ok("Ana sigue pagada", fila(await cobros(), TEL.ana)?.estado === "pagado");

  console.log("\n== Recordar a los que toca hoy ==");
  datos = await cobros();
  ok("hoy toca Luis (vence hoy)", datos?.tocanHoy?.includes(luis?.id), JSON.stringify(datos?.tocanHoy));
  ok("hoy NO toca Carla (vence en 40 días)", !datos?.tocanHoy?.includes(carla?.id));
  ok("hoy NO toca Ana (pagada)", !datos?.tocanHoy?.includes(ana?.id));
  const hoy = await api("/api/cobros/recordar", { method: "POST", body: JSON.stringify({ queTocanHoy: true }) });
  ok("recordar a los de hoy: sale el de Luis", hoy.res.ok && fila(await cobros(), TEL.luis)?.recordatorios === 1, JSON.stringify(hoy.json));
  ok("recién recordado, ya no toca hoy", !(await cobros())?.tocanHoy?.includes(luis?.id));

  console.log("\n== Ajustes ==");
  const ajMalo = await api("/api/cobros/ajustes", {
    method: "PUT",
    body: JSON.stringify({ templateId: "tpl_ajeno", automatico: true, diasAntes: 1, cadaDias: 3, maximo: 3 }),
  });
  ok("plantilla ajena: 400", ajMalo.res.status === 400, JSON.stringify(ajMalo.json));
  const aj = await api("/api/cobros/ajustes", {
    method: "PUT",
    body: JSON.stringify({ templateId: creada.json?.plantilla?.id, automatico: true, diasAntes: 2, cadaDias: 4, maximo: 2 }),
  });
  ok("ajustes guardados", aj.res.ok && aj.json?.ajustes?.automatico === true && aj.json?.ajustes?.cadaDias === 4, JSON.stringify(aj.json));

  console.log(`\n${checks - failures}/${checks} verificaciones OK`);
  if (failures > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
