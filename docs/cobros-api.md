# API de cobros para otra app del negocio

Para el negocio que ya tiene SU app de alumnos y pagos (el primer caso es la
app de clases de Mística). Esa app es la fuente de verdad de quién debe; el
CRM manda el recordatorio oficial por WhatsApp desde el número del negocio y
recibe el «ya pagué» con la foto del comprobante. **El pago se confirma en la
app del negocio**, no en el CRM.

Requiere la bandera `COBROS=on` en el CRM. Apagada, todo responde 404.

## La clave

Cobros → Ajustes de cobros → **Conectar tu app** → «Generar clave». Se
muestra una sola vez (el CRM guarda solo su sha256). La clave identifica al
negocio por sí sola: no hace falta mandar la organización. Generar otra
apaga la anterior; «Desconectar» la borra. Va en cada petición:

```
Authorization: Bearer alk_cob_…
```

Tope: 120 peticiones por minuto por clave.

## Mandar los cobros — `PUT /api/cobros/externo`

```json
{
  "codigoPais": "591",
  "cobros": [
    {
      "externoId": "pay_123",
      "nombre": "María Rojas",
      "telefono": "70012345",
      "concepto": "Mensualidad diciembre 2026 · Juan",
      "montoCents": 35000,
      "venceEl": "2026-12-10",
      "estado": "pendiente"
    }
  ]
}
```

- `externoId`: el id del pago en tu app. Es la llave: mandar el mismo otra
  vez actualiza, nunca duplica. Hasta 500 por petición, sin repetir.
- `telefono`: el de quien PAGA (no del alumno). Número local de 8 dígitos
  recibe `codigoPais` (591 por defecto); también acepta `+591…`.
- `concepto`: único por pagador. Con hermanos, incluye el nombre del alumno.
- `montoCents`: lo que falta pagar, en centavos (Bs 350 → `35000`). La
  moneda es la del negocio en el CRM.
- `estado`: `pendiente`, `pagado` o `anulado`.
  - Si en el CRM el pagador ya avisó que pagó y tu app sigue diciendo
    `pendiente`, el CRM conserva el aviso (`reportado`) hasta que tu app
    mande `pagado` o `anulado`.

Respuesta (200), una fila por cobro, en el mismo orden:

```json
{
  "ok": 1,
  "errores": 0,
  "resultados": [
    { "externoId": "pay_123", "ok": true, "id": "cob_…", "accion": "creado", "estado": "pendiente" }
  ]
}
```

Con `"completo": true` la lista trae TODOS tus cobros abiertos: lo que el CRM
tiene pendiente o avisado de tu app y ya no vino (lo borraste, p. ej. al dar
de baja a un alumno) se anula, y `anulados` dice cuántos. Si alguna fila trae
error, no se anula nada en esa petición. Solo cabe si tus cobros abiertos son
500 o menos.

`accion` es `creado`, `actualizado` o `sin_cambios`. Una fila mala trae
`{ "ok": false, "error": "Teléfono inválido" }` y no frena a las demás.
Errores de forma: 422 (campo inválido) o 400 (`externoId` repetido).

## Leer lo que pasó en el CRM — `GET /api/cobros/externo?desde=<cursor>`

Devuelve los cobros externos que cambiaron después de `desde` (fecha ISO),
en orden. Sin `desde`, desde el principio.

```json
{
  "cambios": [
    {
      "externoId": "pay_123",
      "estado": "reportado",
      "recordatorios": 1,
      "ultimoRecordatorioAt": "2026-12-09T13:00:00.000Z",
      "ultimoError": null,
      "reportadoAt": "2026-12-09T15:20:00.000Z",
      "aviso": { "tipo": "image", "texto": null },
      "updatedAt": "2026-12-09T15:20:00.000Z"
    }
  ],
  "cursor": "2026-12-09T15:20:00.000Z",
  "hayMas": false
}
```

Guarda `cursor` y mándalo en la siguiente lectura. Con `hayMas: true`, vuelve
a leer enseguida con el cursor nuevo.

- `estado: "reportado"` → el pagador mandó foto, documento o «ya pagué».
  Muéstralo para que alguien lo revise y confirme en tu app.
- `ultimoError` → el recordatorio no salió (plantilla sin aprobar, WhatsApp
  desconectado…).

## Ciclo recomendado (cada 5–10 minutos)

1. `PUT` con `completo: true`: todos los pagos abiertos más los pagados
   hace poco (así el CRM se entera de que se pagaron).
2. `GET` con el cursor guardado; marca en tu app los `reportado`.
3. Cuando alguien confirma el pago en tu app, el siguiente `PUT` lo manda
   como `pagado` y el CRM deja de recordarlo.

Los recordatorios los manda el CRM según Cobros → Ajustes (a mano, con
«Recordar a los que toca hoy», o solos en modo SaaS).
