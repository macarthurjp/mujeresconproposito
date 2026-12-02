# Tienda Solidaria · Validación financiera (Fase 3, lote 3E)

**Estado de la validación contable: PENDIENTE.** Lo siguiente es verificación técnica de que el sistema calcula lo que DR-10 describe; **no** es una aprobación contable ni fiscal.

## Reglas implementadas (no modificadas en esta fase)
- Importes `numeric(12,2)`; la base de datos es la fuente de verdad (el cliente no envía precios).
- Descuento → precio neto → ITBIS **sumado** sobre el neto → total de la línea, **redondeado por línea a 2 decimales**; el total de la orden es la suma de líneas.
- Aporte solidario por artículo (porcentaje) calculado sobre la venta **pagada**; ventas pendientes, canceladas y expiradas no generan aporte exigible.
- Reembolso de venta con aporte ya liquidado: ajuste, sin reescribir el historial.
- Sin factura fiscal, NCF ni e-factura: los PDF dicen «no es factura».

## Evidencia (suite `store_audit*.py`, PostgreSQL local)
8b redondeo por línea (13 comprobaciones) · 8/9 descuentos, ITBIS, aporte (17) · 20 dashboard proyectado vs pagado (41) · 20b reporte (21) · 21/22 liquidación sin duplicados (41) · 14 reembolso con aporte entregado (45) · P2-5 consistencia dashboard = reporte = líneas (varios porcentajes) · P2-6 canceladas no suman · P3-7 expiradas no suman.

## Pendiente para el contable
Confirmar: redondeo por línea frente a por total; ITBIS sobre neto con descuento; momento de reconocimiento del aporte; tratamiento de reembolsos. Hasta entonces, no declarar el cálculo como contablemente validado.
