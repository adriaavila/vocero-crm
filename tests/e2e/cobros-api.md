# API de cobros para otra app del negocio

Automatizado en `scripts/e2e-cobros-api.mjs`. Contrato: docs/cobros-api.md.

1. Una clave inventada responde 401. La dueña genera la clave; después solo
   se ven sus últimos 4.
2. La otra app manda 4 mensualidades (dos hermanos con el mismo pagador, una
   ya pagada, una sin número): guarda 3 y explica la mala.
3. Mandar lo mismo otra vez no cambia nada; cambiar un monto lo actualiza;
   un `externoId` repetido o una fecha mal escrita se rechazan.
4. La pantalla de Cobros los muestra como «Desde tu app».
5. El CRM recuerda a la mamá (2 alumnos); ella manda la foto; la app lee los
   dos avisos con su cursor y el cursor nuevo no repite nada.
6. Confirmar o borrar aquí un cobro externo responde 409. Si la app vuelve a
   decir «pendiente», el aviso se conserva; cuando la app manda «pagado», el
   CRM lo muestra pagado. Pegar una lista no pisa un cobro de la app.
7. Rotar la clave apaga la vieja; desconectar apaga todo.
