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

Con «Leyó tu chat» encendido (`LECTURA_CHATS`), `pendientes_de_seguimiento` y `conversacion`
traen además `lectura`: `intencion`, `intencion_texto`, `caliente` (pidió visitar o preguntó
cómo pagar), `resumen`, `casa`, `siguiente_paso` y `dijo` (la frase textual del cliente). A
igual motivo y prioridad, los `caliente` van primero. `ficha` ya no repite esas claves.

Teléfonos: los últimos 4 dígitos en `tel_ultimos4`, y el número completo solo dentro de
`wa_link` (`https://wa.me/<número>`) para abrir el chat de un toque (decisión del operador,
2026-12-04); `null` para contactos `bsuid:` sin teléfono. Todo pasa por `scoped()` con la organización de
la variable, nunca con un dato que mande el cliente MCP.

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
- `tests/unit/seguimiento-mcp-realdb.test.ts`: consultas contra Postgres real
  (`REALDB_TEST_DATABASE_URL=…`), incluido el aislamiento entre organizaciones.
