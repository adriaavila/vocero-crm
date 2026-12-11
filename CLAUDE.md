# Vocero CRM — Guía para Claude

Vocero es un CRM de WhatsApp open source (MIT), self-hosted, con agente de IA y
Laboratorio de auto-evaluación. Una instancia = un negocio. Este archivo guía a
Claude Code (u otro asistente) para operar y **modificar** este repositorio —
el caso típico: una agencia adaptando Vocero para un cliente.

## Este repo es un FORK

`adriaavila/vocero-crm` sigue a `kevinrivm/vocero-crm` (remoto `upstream`) y le
suma una **capa de agencia**: aquí una instancia no la configura su dueño, se
le ENTREGA a un cliente ya montada.

La regla que hace posible seguir fusionando con upstream para siempre:

> **Todo lo del fork vive en su propio sitio. Los archivos de upstream reciben
> una línea que lo monta, no la implementación.**

| Lo del fork | Dónde |
|---|---|
| Lógica de servidor propia | `src/server/agencia/` |
| Componentes propios | `src/components/agencia/` |
| Migraciones propias | `drizzle/9xxx_*.sql` y `drizzle/meta/9xxx_snapshot.json`: el rango 9xxx es del fork, así upstream nunca choca de nombre. `pnpm db:generate` ya las nombra 9xxx solo; no renombres nada a mano (ver "Migraciones y snapshots"). |
| Pantallas propias | `/overview`, `/decisiones`, `/account`, `/solicitud-datos`, `/api/meta/*`, `/api/readiness`, `/api/provision`, `/api/centro/ask` |

Antes de tocar un archivo de upstream, pregúntate si el cambio cabe en
`agencia/`. Si no cabe, hazlo pequeño, coméntalo con el porqué, y considera
mandárselo a Kevin como PR: lo que él acepte deja de ser un conflicto futuro.

### Qué hace distinto este fork

- **Todo negocio nuevo nace con el agente en pausa** (`server/agent/
  default-profile.ts`), lo cree el alta pública o un admin; lo enciende el
  dueño en «Activar». En allok el agente se llama «Asistente» (Rei conserva
  «Rei»). Los negocios que ya existían no se tocan.
- **La puesta en marcha son cuatro pasos** (Tu negocio, Probar, Conectar
  WhatsApp, Activar: primero el valor, después Meta), derivados de la preparación en `server/agencia/
  setup-progress.ts`; `server/agencia/activacion.ts` es la ÚNICA lista de
  bloqueos para activar (la usa la ruta que enciende y la pantalla «Activar»).
  `agent_profile.updated_at` es la versión del CONTENIDO del agente: pausar o
  encender no vuelve vieja la prueba.
- **La prueba de autoservicio nace contestando «Todo el día»**
  (`server/agent/default-profile.ts`): es Completo, y quien la abre le
  escribe a su número a media tarde para probar. Las demás altas nacen en
  «Cuando no atiendes tú» (lunes a sábado, 9 a 18). El modo se elige también
  en «Activar». Inicio, «Pregúntale» y el resumen de las 19:00 cuentan como
  «te necesita» a quien escribe fuera del turno del agente
  (`agentAnswersNow` en `server/agencia/estado.ts`).
- **«Llénalo por mí»** en Tu negocio (`server/agencia/borrador-negocio*.ts`,
  `/api/agent/borrador`): del texto o la web del dueño a un borrador de los
  campos, sin inventar y sin guardar solo. Lee webs públicas con guarda de IP
  privada; Instagram/Facebook/TikTok se rechazan con un aviso.
- **«Enséñale con tus chats»** en Tu negocio (`lib/chat-exportado.ts`,
  `lib/zip-texto.ts`, `/api/agent/borrador` con `{chats}`): el dueño sube chats
  exportados de WhatsApp (.txt o el .zip del iPhone); se leen en el navegador
  y al servidor viaja solo «Negocio:»/«Cliente:» sin nombres, teléfonos ni
  correos. Del mismo borrador salen precios, preguntas y el TONO del dueño,
  que se guarda en `agent_profile.tone` con el botón de siempre.
- **Lo que te trajo tu agente, en plata** (`server/agencia/lo-que-trajo.ts`,
  `lib/lo-que-trajo.ts`): el dueño dice cuánto le deja una cita
  (`agent_profile.valor_cita_cents`, `/api/agent/valor-cita`); Inicio y el
  resumen de las 19:00 cuentan las citas del agente por ese valor más las
  ventas cerradas (las mismas de Resultados). Sin valor no se inventa plata.
- **«Escríbele como cliente»** en Probar (`server/agencia/chat-prueba.ts`,
  `/api/lab/chat`): el dueño chatea con su agente con el turno real, en una
  conversación `is_test` de un contacto archivado (`prueba:dueno`): nada sale
  a WhatsApp ni cuenta para el tope de la prueba.
- **La cuenta nace de su demo** (`server/agencia/demo-importar.ts`): quien
  arma su demo en allok.fun llega a `/register?demo=<slug>&negocio=…`; el
  nombre viene puesto y «Tu negocio» abre con lo que la demo aprendió de su
  web (`/api/agent/borrador` con `{demo}`, sin modelo y sin guardar solo).
  El sitio es fijo (`ALLOK_SITE_URL`) y el slug se valida.
- **`conversation.ai_enabled` nace según el negocio**, no siempre en true
  (`server/agencia/ia-inicial.ts`): sin cerebro configurado la instancia recién
  entregada calla; con agente interno o `BOT_API_KEY`, contesta.
- **Webhooks de cumplimiento de Meta** (`server/agencia/meta-cumplimiento.ts`,
  `/api/meta/desautorizar`, `/api/meta/eliminar-datos`, `/solicitud-datos`):
  `signed_request` verificado con `META_APP_SECRET`; desautorizar deja el
  negocio en «reconectar», borrar datos se registra con código y lo cierra el
  operador. Ver docs/atribucion-capi.md.
- **`META_APP_SECRET` es obligatorio**: el webhook rechaza lo que no puede
  verificar y `/api/health` declara la instancia enferma sin él.
- **Guard `ai_disabled` al enviar**: una respuesta cuya conversación se pausó
  mientras el modelo redactaba se descarta.
- **Avisos al celular** (`server/agencia/avisos.ts`, `public/sw.js`, tarjeta
  en Inicio): Web Push cuando el agente traspasa una conversación o agenda una
  cita. Las llaves VAPID se derivan de `ENCRYPTION_KEY` (sin variable nueva);
  solo se aceptan endpoints de servicios de push conocidos. A las 19:00
  locales, un resumen del día (`server/agencia/resumen-diario.ts`, una vez por
  día gracias a `resumen_diario`; un día sin clientes no se avisa).
- **«Enséñaselo a tu agente»** en la bandeja (`lib/ensenar.ts`,
  `components/agencia/ensenar-dialog.tsx`): bajo la primera respuesta de una
  persona a un cliente, un toque la guarda como pregunta y respuesta del
  conocimiento (`/api/kb`); el agente deja de pasar esa pregunta.
- **El agente recuerda al cliente** (`server/agencia/memoria-cliente.ts`):
  nombre, notas (las suyas `[IA]` y las del equipo), ficha, su próxima cita y
  sus visitas van en un mensaje de sistema APARTE (la versión del prompt no
  cambia por cliente); Nea recibe las notas en `contact.notes` del contexto.
- **El agente oye y ve** (`server/agencia/oir-y-ver.ts`, `lib/medios-agente.ts`):
  Rei transcribe las notas de voz y describe las fotos nuevas del cliente
  antes de contestar (Gemini Flash-Lite por OpenRouter; con solo OpenAI,
  whisper y gpt-4o-mini), y lo guarda en `message.transcript` (primera
  escritura gana, como Nea). Pie de foto, documento, ubicación y contacto
  llegan como una línea entre corchetes; lo que no se pudo oír le pide al
  agente que se lo escriban. Antes, todo mensaje sin texto se descartaba.
- **Cobros: recordatorios de pago** (`server/agencia/cobros.ts`,
  `lib/cobros.ts`, `/cobros`, `/api/cobros/*`, bandera `COBROS`): el negocio
  pega su lista de pagadores, el CRM manda una plantilla de UTILIDAD desde su
  número (a mano o sola, con el barrido del worker en modo SaaS), y una foto o
  «ya pagué» de alguien recordado deja el cobro «reportado»; «pagado» lo marca
  siempre una persona. Se habla de «recordatorio de pago», nunca de cobranza
  ni mora (política de WhatsApp). Otra app del negocio (la de clases de
  Mística) puede ser la fuente: `server/agencia/cobros-api.ts` y
  `/api/cobros/externo` con una clave POR NEGOCIO (solo su sha256 en
  `cobro_ajustes`); esos cobros se confirman en esa app. Ver
  docs/cobros-api.md.
- **La agenda ve el Google Calendar del dueño**
  (`server/agencia/agenda-externa.ts`): los eventos se espejan como bloqueos.
- **La ficha mueve el embudo** (`server/agencia/ficha-pipeline.ts`).
- **Seguimiento de solo lectura para un asistente externo**
  (`server/agencia/seguimiento-mcp.ts`, `/api/seguimiento/mcp`): un MCP con
  clave propia (`SEGUIMIENTO_MCP_KEY`) atada a una organización
  (`SEGUIMIENTO_MCP_ORG`) para que un asistente como Hermes arme la lista de
  seguimiento del día. Solo lee, nunca envía; teléfonos con los últimos 4
  dígitos y el completo solo dentro de `wa_link` (wa.me); apagado (404) sin
  las variables. `leads_por_anuncio` da el embudo por ID de anuncio de Meta
  (`server/agencia/seguimiento-anuncios.ts`) para medir campañas; la ruta
  `/api/seguimiento/mcp/[clave]` (clave propia `SEGUIMIENTO_MCP_URL_KEY`) es
  para conectores que no dejan poner cabeceras. Ver docs/seguimiento-mcp.md.
- **Controles de piloto**: mensajes de activación, allowlist de números,
  proveedor de IA por organización, prueba real por WhatsApp (WAHA).

### Traer lo nuevo de upstream

```bash
git remote add upstream https://github.com/kevinrivm/vocero-crm.git  # una vez
git fetch upstream && git merge upstream/main
```

Al resolver: gana upstream en el núcleo, gana el fork en la capa de agencia.
Las migraciones de upstream conservan su `.sql` y su `tag`, pero no su
snapshot ni su `when`: ver "Migraciones y snapshots". Después, el gate
completo — y `pnpm test:e2e` de verdad, que es donde aparecen los fallos
silenciosos que el typecheck no ve.

### Migraciones y snapshots

`drizzle-kit generate` no lee `_journal.json` para saber contra qué diffear:
ordena como texto los archivos de `drizzle/meta/` y toma el último. Si ese no
es el snapshot más nuevo, genera DDL ya aplicado y el contenedor no arranca
("relation already exists"). Pasó con `0019`: más nueva que `9006`, pero
antes al ordenar (hoy es `9007`). Las reglas:

- **El fork escribe 9xxx, y solo.** El `idx` de la última entrada del journal
  vive en el rango 9xxx y drizzle-kit numera lo nuevo con `idx + 1`: el `.sql`
  y el snapshot nacen 9xxx y quedan últimos.
- **`pnpm db:generate` se niega con la cadena rota**: antes de generar corre
  `tests/unit/drizzle-snapshots.test.ts` (también va en `pnpm test`). No
  edites un `prevId` a mano: la SQL ya salió contra la base equivocada.
- **El `when` decide qué se aplica.** En las bases que ya existen, el migrador
  salta EN SILENCIO toda entrada cuyo `when` no supere al último aplicado.
  Cada entrada nueva va al final y con `when` mayor (la prueba lo exige). Si
  dos ramas traen migración, la segunda en fusionar borra la suya (`.sql`,
  snapshot y entrada) y la vuelve a generar sobre `main`; si esa migración ya
  corrió en alguna base, devuélvele su `when` original para que no se repita.
- **No uses `drizzle-kit drop`**: busca el snapshot por el prefijo del `tag`,
  que aquí no siempre coincide. Para deshacer una migración sin aplicar, borra
  a mano su `.sql`, su snapshot y su entrada.
- **De upstream se toma la `.sql`, nunca el snapshot**: el suyo describe un
  esquema sin la capa del fork y choca con esta cadena.
  1. `git rm -f` de sus `drizzle/meta/00xx_snapshot.json` nuevos; en
     `_journal.json` quedan solo las entradas del fork.
  2. Con `package.json` ya resuelto (si no, ni vitest ni pnpm cargan),
     `pnpm db:generate`: sale un `9xxx_*.sql` con el mismo DDL de upstream y
     el `9xxx_snapshot.json` que lo absorbe.
  3. Borra ese `.sql` y pon el `tag` de upstream en su entrada, conservando
     su `idx` y su `when` (el de upstream suele ser más viejo que lo ya
     aplicado: con él se saltaría). Si upstream trae varias, una entrada por
     cada una, con `idx` y `when` creciendo.
  4. Otro `pnpm db:generate` debe decir "No schema changes", y
     `node scripts/verify-migraciones.mjs` debe pasar.

## Stack

**Next.js 15 (App Router) + React 19** en monolito · TypeScript estricto
(`strict` + `noUncheckedIndexedAccess`) · Tailwind CSS (sistema de diseño de la
marca Vocero, el mismo de vocerocrm.com: tokens en `src/app/globals.css`, tema
claro/oscuro, acento white-label por defecto `#0d5bff`, fuentes Archivo +
Instrument Serif + IBM Plex Mono self-hosted vía `next/font`; el logo vive en
`src/lib/brand.ts` y se dibuja con `src/components/brand-mark.tsx`) ·
**PostgreSQL + Drizzle ORM** (migraciones versionadas en
`drizzle/`, aplicadas al ARRANCAR el contenedor) · **Better Auth** + plugin
organization · **Zod** en todo input externo · nanoid con prefijos (`ct_`,
`cv_`, `msg_`…) · pnpm · Vitest (unit) + guiones E2E en `tests/e2e/`
conducidos con Playwright · Docker multi-stage (standalone, healthcheck
`/api/health`) · deploy en Coolify (Ruta A) o docker compose + Caddy (Ruta B).

Tiempo real por **SSE** (`/api/events`): heartbeat `: ping` ~25s, headers
anti-buffering, catch-up por refetch con `since=`. Sin WebSockets, sin colas
externas: el trabajo en segundo plano (agente, Laboratorio) es in-process.

## Mapa del código (fronteras de modificación)

| Quieres cambiar… | Toca… |
|---|---|
| El cerebro/proveedor LLM | `src/lib/ai/` (adaptador OpenRouter-compatible, `chatJson<T>`) |
| El comportamiento/prompt del agente | `src/server/ai/prompts.ts` |
| Las acciones que puede tomar el agente | `src/server/ai/actions.ts` + ejecución en `src/server/ai/pipeline.ts` |
| Las personas o el juez del Laboratorio | `src/server/lab/personas.ts` · `src/server/lab/judge.ts` |
| El canal WhatsApp (Graph API) | `src/lib/meta/` (cliente único) + `src/server/whatsapp/` |
| Los canales opcionales (Instagram, Messenger; ADR-001) | `src/lib/channels.ts` (catálogo) · `src/server/channels/` (capacidades y bandera `CHANNELS`) · `src/server/instagram/` · `src/server/messenger/` · `src/server/zernio/` (transporte y firma de la API unificada, compartido) |
| Campos/tablas | `src/lib/db/schema.ts` → `pnpm db:generate` → migración nueva en `drizzle/` |
| La ingesta/envío de mensajes | `src/server/inbox/` (ingest idempotente, send con guard de sandbox, ventana 24h) |
| Cómo se identifica a un contacto | `src/server/inbox/identity.ts` (teléfono normalizado o `bsuid:<id>`) |
| Conectar TU propio bot en vez del agente | `src/app/api/bot/*` + `src/server/bot/auth.ts` (X-API-Key) |
| La agenda (horarios, huecos, citas) | `src/server/agenda/` — detrás de la bandera `AGENDA` (`flag.ts`) |
| Cómo se entrega la reunión (Zoom, Meet…) | `src/server/agenda/connectors/` + catálogo en `src/lib/agenda-connectors.ts` · guía: [docs/agenda-conectores.md](docs/agenda-conectores.md) |
| De qué anuncio llegó cada conversación (siempre visible) | `src/server/attribution/referral.ts` (normalización) · `creativo.ts` (copia de la imagen, solo hosts de Meta) · `store.ts` · tarjeta en `src/components/anuncio-origen.tsx` |
| Los números de Resultados (ventas, agente, origen y anuncios, higiene) | `src/server/analytics/` (un módulo por sección; periodo en la zona del negocio en `period.ts`; exclusión del Laboratorio en `shared.ts`) · contratos y tasas en `src/lib/analytics.ts` · UI en `src/components/results/` · spec [019](specs/019-resultados/spec.md) |
| La atribución de anuncios y el reporte a Meta | `src/server/attribution/` — el `ctwa_clid`, la CAPI y Ajustes → Anuncios detrás de la bandera `ATRIBUCION` (`flag.ts`) + `src/lib/meta/capi.ts` · guía: [docs/atribucion-capi.md](docs/atribucion-capi.md) |
| El correo saliente (conector opcional Resend; hoy solo "olvidé mi contraseña") | `src/server/agencia/email.ts` (apagado sin `RESEND_API_KEY` + `EMAIL_FROM`) · `restablecer-contrasena.ts` · pantallas `src/app/(auth)/forgot-password` y `reset-password` · guía de encendido: [docs/autoservicio.md](docs/autoservicio.md) |
| Datos durables del webhook (`raw_event`, replay) y decisiones del agente (`agent_decision`, veredicto) | `src/server/agencia/raw-events*.ts` · `decisions*.ts` · guía: [docs/data-spine.md](docs/data-spine.md) |
| Inicio del SaaS (centro de mando): «Por dónde arrancar», cifras por periodo, «Pregúntale a allok» y «Cómo decidió el agente» | `src/server/agencia/prioridades.ts` (qué conversaciones esperan por una persona y en qué orden) · `centro-metricas.ts` (Hoy / 7 / 30 / 90 días en la zona del negocio, `?p=`) · `centro-ask.ts` + `/api/centro/ask` (resumen de la organización → `chatJson`, 20 al día) · `lib/centro.ts` y `lib/decisiones.ts` (frases puras) · UI en `src/components/agencia/centro/` y `allok/control-center.tsx` · `/decisiones` |
| UI | `src/components/` + `src/app/(app)/` |
| **Cualquier cosa propia del fork** | `src/server/agencia/` · `src/components/agencia/` (ver arriba) |

Los mocks del entorno de pruebas viven en `src/app/api/dev/` (wa-mock +
ai-mock) tras un gate único (`src/lib/dev-guard.ts`): 404 incondicional en
producción.

**Identidad de contacto**: Meta está migrando de teléfono a Business-Scoped
User IDs, así que `from` puede no venir. La llave estable es
`contact.wa_identity` (teléfono normalizado 521→52, o `bsuid:<id>`); `phone` es
un atributo OPCIONAL. Nunca asumas que un contacto tiene teléfono.

**Cerebro externo**: `/api/bot/*` (autenticada por `BOT_API_KEY`) deja que un
microservicio propio conduzca la conversación sin que el token de WhatsApp
salga del CRM: marcar leído + "escribiendo…", descargar adjuntos y reiniciar la
conversación de pruebas. Respeta `conversation.ai_enabled`/`handoff_at` igual
que el agente in-process. Sin la key, esa superficie responde 401 y el CRM
funciona igual.

## Reglas de la constitución (no negociables)

Ver [.specify/memory/constitution.md](.specify/memory/constitution.md).

- **Soberanía (II, endurecida — 1.4.0)**: el NÚCLEO depende solo de WhatsApp
  Cloud API + proveedor LLM OpenRouter-compatible opcional; prohibido meterle
  S3/R2, email, billing u otros terceros. Un servicio de terceros solo entra
  como **conector opcional**: apagado por defecto tras bandera (patrón
  ADR-001), aislado tras adaptador con contrato público, con camino sin
  dependencia externa y degradación definida (su fallo jamás bloquea la
  operación core), credenciales del negocio cifradas, y CI que lo prueba
  apagado y encendido. Auth y BD self-hosted. Excepción acotada (VIII, 1.5.0):
  un **módulo vertical** opcional por organización puede traer infraestructura
  del OPERADOR (no de cada negocio) cuando la necesita — así las fotos del
  vertical inmobiliario en un bucket R2 del operador, con disco local bajo
  `MEDIA_DIR` cuando no está configurado.
- **Seguridad (I)**: secretos cifrados en reposo (AES-256-GCM, `lib/crypto`);
  jamás al cliente ni a logs. El token de WhatsApp solo muestra sus últimos 4.
- **Multi-tenancy (III)**: `organization_id` NOT NULL en toda tabla de dominio;
  toda query pasa por `scoped()` de `src/lib/db/tenant.ts`.
- **Idempotencia (IV)**: webhooks dedup por `wa_message_id` UNIQUE; estados
  monotónicos; seeds y migraciones re-ejecutables.
- **Sandbox del Laboratorio**: las conversaciones `is_test` JAMÁS tocan la API
  real — el sender lanza excepción (no lo "arregles": es un guardrail). Lo
  mismo vale para la agenda: una cita de prueba nunca llega a un conector.
- **Módulos opcionales (015, 016)**: lo que no usa toda instancia va detrás de una
  bandera de despliegue, apagado por defecto, con su superficie en 404 y la
  migración aplicada igual. Nunca en una rama aparte
  ([ADR-001](docs/adr-001-canales-opcionales.md),
  [ADR-002](docs/adr-002-conectores-de-agenda.md)).

## Variables de entorno

Ver `.env.example` (cada una con guía inline). Las claves: `APP_BASE_URL`,
`DATABASE_URL`, `BETTER_AUTH_SECRET`, `ENCRYPTION_KEY` (32 bytes base64),
`META_WEBHOOK_VERIFY_TOKEN` (segmento secreto del webhook), `META_APP_SECRET`
(obligatorio para eventos reales), y para IA:

```bash
OPENAI_API_KEY=sk-proj-...
OPENAI_MODEL=gpt-4o-mini
OPENAI_JUDGE_MODEL=   # opcional: modelo más barato solo para el juez del Laboratorio
OPENAI_BASE_URL=https://api.openai.com   # opcional, este es el default

# Alterno (modelo gratuito): fallback automático si el preferido falla o no
# está configurado; elegible como preferido por org en Configuración → Agente.
OPENROUTER_API_TOKEN=sk-or-...
OPENROUTER_MODEL=meta-llama/llama-3.1-8b-instruct:free
OPENROUTER_BASE_URL=https://openrouter.ai/api   # opcional, este es el default
```

Para el self-test local existe además el modo de pruebas interno (mocks) —
ver `specs/001-vocero-core/quickstart.md`. Nunca actives mocks en producción.

## Manejo de credenciales (obligatorio)

Cuando una feature necesite una variable/credencial nueva: (1) agrégala a
`.env` como placeholder `REEMPLAZA_...` (append), (2) deja guía inline `#` de
cómo obtenerla, (3) resume en el chat y sigue. `.env` está gitignored; para
deploy, las vars van también en la plataforma de hosting (runtime, no build).

## Definición de Hecho REFORZADA (obligatoria)

"Typecheck + lint + build (+ tests)" es el piso, NO el techo. Una feature no
está "Hecha" hasta correr el **self-test de COMPORTAMIENTO de punta a punta**
(Playwright + mocks: `WA_MOCK_ENABLED=true`, `META_GRAPH_BASE_URL` → wa-mock,
`OPENAI_BASE_URL` → ai-mock) y dejarlo verde: flujo real como usuario,
resultado observable, y el camino infeliz degradando sin colgarse. Prohibido
delegar la prueba al usuario. Si algo depende de un LLM/proveedor externo,
todo turno tolera formato inesperado con extracción robusta + reintentos — un
hipo del proveedor nunca tumba el turno. Al detectar un fallo: diagnostica,
corrige y re-verifica tú mismo hasta verde (loop de auto-corrección).

Gate técnico:

```bash
pnpm typecheck && pnpm lint && pnpm build && pnpm test
```

Guiones E2E por historia en `tests/e2e/*.md`, automatizados en
`scripts/e2e-*.mjs`. Con la app viva y los mocks encendidos, `pnpm test:e2e`
corre **todos** (glob, no lista: un guion nuevo entra solo) y sale distinto de
cero si alguno falla. Los guiones son RE-EJECUTABLES: nada de ids ni correos
fijos que hagan que la segunda corrida falle sola. Al agregar una historia,
extiende el arnés en vez de dejar solo el `.md`.

El primero que corre es `e2e-selftest.mjs`: es el que registra la organización
y conecta WhatsApp, así que el resto depende de él y si falla, el arnés para
ahí. Los demás van en orden alfabético.

Arranca el servidor con memoria de sobra —
`NODE_OPTIONS="--max-old-space-size=8192" pnpm dev` — o `next dev` se
reinicia solo a mitad de la suite ("approaching the used memory threshold") y
tira las peticiones en vuelo: se lee como fallos del producto repartidos al
azar. Aun con 8 GB pasa cuando la suite compila muchas rutas: con
`E2E_NEXT_LOG` apuntando al log de `pnpm dev`, `scripts/correr-e2e.mjs` espera
a que la app vuelva y repite UNA vez el guion que cayó durante ese reinicio
(un fallo sin reinicio no se repite). Y no corras `pnpm build` con el `dev` levantado: comparten `.next` y el
servidor se queda sin archivos.

Para correrlo hace falta el `.env` de pruebas completo: mocks de WhatsApp y de
IA, y además `ZERNIO_BASE_URL`, `ZOOM_*` y `GOOGLE_*` apuntando a sus mocks
(ver `.env.example`). El límite de intentos de login se levanta solo en ese
entorno; en producción sigue puesto.

Las migraciones tienen su propio arnés: `node scripts/verify-migraciones.mjs`
las aplica contra un Postgres real por los dos caminos que existen —base nueva
y base del piloto, la que ya traía las migraciones viejas del fork.

## Modo Objetivo — Loop SDD

Cuando el dueño da una META (no prompts paso a paso): Discover → Plan →
Execute → Verify → Iterate, de forma autónoma, volviendo solo con el objetivo
verificado en vivo o con un bloqueo real (decisión de producto, credenciales,
acción irreversible/costosa). Agrupa TODAS las preguntas bloqueantes al inicio.
El estado durable son los artefactos SDD en `specs/` (spec/plan/tasks) —
manténlos al día. Invocable como `/loop-sdd <objetivo>`.

## Memoria persistente

Memoria de archivos en `memory/` (índice `memory/MEMORY.md`, cargado por
sesión). Persiste decisiones, gotchas y correcciones; no dupliques lo que el
repo ya registra. Los subagentes con `memory: project` usan
`.claude/agent-memory/`.

## Arquitectura de agentes

1. **Orquestador** = la sesión principal de Claude Code (este CLAUDE.md + skill
   `loop-sdd`).
2. **Subagentes** (`.claude/agents/`): `deploy-ops` (deploy/logs/healthchecks,
   no escribe código de app) · `public-site-builder` (páginas públicas/legales
   y config de paneles externos).
