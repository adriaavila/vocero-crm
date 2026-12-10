# Cobros — recordatorios de pago por WhatsApp

Automatizado en `scripts/e2e-cobros.mjs` (requiere `COBROS=on` y los mocks).

1. El dueño pega su lista (nombre, teléfono, concepto, monto, vencimiento).
   «Revisar» muestra las filas buenas y explica cada mala; no guarda nada.
   «Guardar» crea los cobros; pegar la misma lista otra vez no duplica.
2. Sin plantilla elegida, «Recordar» responde que falta la plantilla.
3. «Crear plantilla recomendada» la manda a Meta como UTILITY. Mientras está
   en revisión, el recordatorio no sale y el motivo queda en la fila.
4. Aprobada, el recordatorio sale al número del pagador con 4 valores:
   primer nombre, concepto, monto y fecha.
5. El pagador responde:
   - «todavía no pagué» → sigue pendiente;
   - foto de alguien a quien no se le recordó → no cambia;
   - foto o «ya pagué» de alguien recordado → «Avisó que pagó».
6. Una persona confirma el pago, o lo devuelve a pendiente («No era»).
   Volver a pegar la lista no pisa lo pagado.
7. «Recordar a los que toca hoy» respeta las fechas (días antes, cada cuántos
   días, máximo) y no repite el mismo día.
