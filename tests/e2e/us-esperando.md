# US — Esperando a una persona (upstream 077, adaptado al fork)

Automatizado en `scripts/e2e-esperando.mjs` (`pnpm test:e2e:esperando`).

Quién espera sale de LA regla de «esperando» del fork
(`src/server/agencia/prioridades.ts`): la misma cola que el punto del
logotipo e Inicio. Con el agente apagado (SAMER hoy), todo cliente sin
respuesta con la ventana de 24 h abierta le toca a una persona; con el agente
encendido, los primeros 10 minutos son del agente. Con un traspaso abierto, la
despedida de la IA o de Nea no cuenta como respuesta.

1. Un cliente escribe y nadie contesta: aparece en la pestaña «Esperando» de
   la Bandeja, en `/api/conversations/esperando` y en el cintillo de arriba,
   con el mismo número. Escribir otra vez no reinicia la espera.
2. Pasados 15 min: su fila dice «Espera · N min» en rojo (neutro < 5, ámbar
   5–14), la pestaña lo pone primero y sale el aviso (con sonido si la
   persona lo dejó encendido). La tarjeta flotante sale fuera de la Bandeja
   (dentro tapaba «Enviar»; ahí avisan el cintillo, la pestaña y el sonido).
   «Atender» abre la conversación o la pestaña. Al volver, el aviso no se repite.
3. Una persona contesta desde la Bandeja: sale de «Esperando».
4. En Mi cuenta → «Clientes esperando», cada persona elige cintillo y aviso,
   solo el aviso o nada, y si suena (cookie, sin migración). La pestaña queda
   siempre.
5. En el celular (390 px) las tres pestañas caben.

Camino infeliz: sin respuesta de `/api/conversations/esperando` el cintillo no
se pinta y la Bandeja sigue igual; sin audio desbloqueado (nadie tocó la
página), el aviso se ve sin sonido.
