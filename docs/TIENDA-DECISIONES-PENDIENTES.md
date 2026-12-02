> **SUPERADO en Fase 3 por `TIENDA-DECISIONES-APROBADAS.md`.** Se conserva como histórico.

# Tienda Solidaria · Decisiones pendientes de aprobación

Nada de lo que sigue está activado. Son propuestas para que las apruebes.

## 1. Vencimiento configurable de reservas (propuesta)
**Problema:** una orden sin pagar reserva stock (`reservada`) indefinidamente; ordenes abandonadas pueden bloquear artículos.

**Propuesta (no implementada):**
- Parámetro `tienda_config.reserva_horas` (por defecto **72 h**, rango 12–720, `0` = sin vencimiento).
- Columna `tienda_ordenes.reserva_vence_en` calculada al crear la orden.
- Extensión manual por un admin con permiso `store_orders.status` (+24/48/72 h, con motivo y registro en historial).
- Liberación automática: tarea programada (pg_cron o Edge Function agendada) que, solo para órdenes `pendiente` sin pago confirmado y vencidas, ejecuta la misma función de cancelación que ya libera stock (idempotente, con bloqueo de fila). Cancela con motivo «Reserva vencida».
- Seguridad: nunca toca órdenes con pago confirmado; si el pago se confirma justo antes, la orden ya no es elegible (misma carrera ya probada en P2-4).
- Aviso al comprador (si dejó correo) 24 h antes del vencimiento; opcional.
- Pruebas a añadir: vencida/no vencida, extensión, carrera pago vs. vencimiento, idempotencia, sin permiso.

**Necesito que decidas:** ¿72 h? ¿aviso previo por correo? ¿automático o solo sugerencia al admin?

## 2. Desactivar con solo «Eliminar/desactivar» (interpretación aplicada)
Se interpretó el requisito 3 (`delete` = eliminar o desactivar) así: quien tiene `delete` puede pasar un artículo publicado a *desactivado*; retirarlo a borrador o publicarlo exige `publish`. **Confirma o corrige.**

## 3. Decisiones fiscales no confirmadas
- ITBIS: se suma sobre el precio sin ITBIS, redondeo por línea. Confirmar con tu contador que el redondeo por línea es el aceptable.
- Los documentos (PDF/correos) dicen que no son factura fiscal ni comprobante de pago. Si algún día se emite NCF, es otro módulo.
- Aportes: fórmulas aprobadas sin cambios.

## 4. Administración de artículos en la app móvil
Ver `TIENDA-PARIDAD-WEB-MOVIL.md` (propuesta técnica, sin implementar).
