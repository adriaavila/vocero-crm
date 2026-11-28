# «Leyó tu chat» — el CRM se llena aunque el agente no hable

Automatizado en `scripts/e2e-lectura.mjs` (entra solo en `pnpm test:e2e`).
Necesita `BRAND=rei` (o `LECTURA_CHATS=on` con el vertical inmobiliario) y los
mocks de WhatsApp y de IA.

## Historia

Soy vendedor de una constructora. Contesto a mis clientes desde la app de
WhatsApp de mi teléfono y no abro el CRM. Cuando lo abro, quiero que ya sepa
en qué quedó cada chat y a quién tengo que llamar.

## Camino feliz

1. Un cliente escribe; contesto desde el teléfono (echo de coexistence); el
   cliente pide visitar.
2. Corre la lectura (`POST /api/dev/lectura` en pruebas; en producción, el
   barrido del worker cuando la conversación lleva 10 minutos callada).
3. La ficha del contacto tiene la intención (`quiere_visitar`), el siguiente
   paso y la frase textual del cliente.
4. El lead avanzó de etapa sin que nadie lo arrastre.
5. Nada salió por WhatsApp.

## Caminos infelices

- Releer sin mensajes nuevos no cambia nada; con un mensaje nuevo, se relee y
  la etapa no retrocede.
- Lo que el dueño escribió en la ficha sigue ahí después de una lectura.
- Un «hola» no inventa una nota, no ensucia la ficha y no mueve la etapa.
- Preguntar el precio saca al lead de la primera etapa, y no más.
- Si el modelo falla, la conversación se reintenta en 30 minutos; el barrido
  no se cae (unitario: el esquema vacía lo inválido).
