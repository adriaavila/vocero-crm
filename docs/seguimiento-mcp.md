# Seguimiento de solo lectura (MCP) para un asistente externo

`POST /api/seguimiento/mcp` es un servidor MCP (JSON-RPC 2.0 sobre HTTP, respuestas
JSON, sin sesión) pensado para un asistente que **no le habla a los clientes**: lee el
CRM, arma la lista de seguimiento del día y le redacta borradores a la persona que
vende, que los manda desde su propio teléfono. Caso de uso original: Hermes Agent
(Nous Research) como asistente del vendedor, con resumen por Telegram.

## Encender

```bash
SEGUIMIENTO_MCP_KEY=$(openssl rand -base64 32)   # mínimo 24 caracteres
SEGUIMIENTO_MCP_ORG=org_...                       # la organización que puede leer
```

Sin las dos variables la ruta responde 404. La clave va en `Authorization: Bearer …`
(o `X-API-Key`). **No reutilices `BOT_API_KEY`**: esa sí puede enviar mensajes por
`/api/bot/messages`.

## Herramientas (todas de solo lectura)

| Herramienta | Qué devuelve |
|---|---|
| `pendientes_de_seguimiento` `{limite?, horas_silencio?}` | Contactos a los que una persona debería escribir: `cliente_espera` (lo último lo dijo el cliente y nadie contestó; si el agente atiende, cuenta a los 30 min) y `silencio` (lo último fue nuestro y el cliente lleva `horas_silencio`, 24 por defecto, sin escribir). Sin ganados ni perdidos. Ordenada: espera → prioridad → más reciente. |
| `conversacion` `{contact_id, mensajes?}` | Ficha, notas, etapa y los últimos mensajes con quién habló (cliente, agente, persona). |
| `visitas_proximas` `{dias?}` | Citas agendadas de los próximos días con la zona horaria del negocio. |
| `resumen_pipeline` | Leads por etapa y prioridad. |
| `leads_por_anuncio` `{desde?, hasta?}` | Embudo por anuncio de Meta: por `source_id` del referral (el ID del anuncio en Meta Ads), cuántas personas llegaron entre `desde` y `hasta` (AAAA-MM-DD inclusivas, en la zona del negocio; por defecto 30 días), nuevas y que volvieron, en qué etapa están hoy (por nombre), ganados, perdidos y cuántas agendaron o hicieron una visita desde que llegaron. Solo conteos. |

Teléfonos: los últimos 4 dígitos en `tel_ultimos4`, y el número completo solo dentro de
`wa_link` (`https://wa.me/<número>`) para abrir el chat de un toque (decisión del operador,
2026-12-04); `null` para contactos `bsuid:` sin teléfono. Todo pasa por `scoped()` con la organización de
la variable, nunca con un dato que mande el cliente MCP.

`leads_por_anuncio` cuenta la fila de `ad_attribution` cuya fecha cae en el rango. Esa
fecha es la del anuncio que la conversación enseña hoy: quien escribió en octubre y vuelve
en diciembre por otro anuncio cuenta para el de diciembre y sale en `volvieron`. Las
visitas cuentan solo las creadas desde esa llegada; las canceladas no.

## Conector personalizado de Claude (clave en la URL)

Los conectores personalizados de Claude no dejan poner cabeceras. Para ellos existe
`POST /api/seguimiento/mcp/<SEGUIMIENTO_MCP_URL_KEY>`: el mismo MCP, con una clave
**distinta** de la de cabecera (una URL termina en logs e historiales; así se rota sola
sin tocar a Hermes). Sin esa variable, o con una clave equivocada, responde 404.

```bash
SEGUIMIENTO_MCP_URL_KEY=$(openssl rand -hex 32)
# En Claude: Ajustes → Conectores → Agregar conector personalizado
#   URL: https://<tu-crm>/api/seguimiento/mcp/<SEGUIMIENTO_MCP_URL_KEY>
```

## Hermes Agent

```yaml
# ~/.hermes/config.yaml
mcp_servers:
  crm:
    url: "https://<tu-crm>/api/seguimiento/mcp"
    headers:
      Authorization: "Bearer ${SEGUIMIENTO_MCP_KEY}"
```

## Pruebas

- `tests/unit/seguimiento-mcp.test.ts`: protocolo, clave, reglas y orden.
- `tests/unit/seguimiento-anuncios-realdb.test.ts`: `leads_por_anuncio` contra Postgres
  real (día local del negocio, laboratorio, otra organización, visitas previas).
- `tests/unit/seguimiento-mcp-realdb.test.ts`: consultas contra Postgres real
  (`REALDB_TEST_DATABASE_URL=…`), incluido el aislamiento entre organizaciones.
