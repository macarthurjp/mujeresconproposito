# Tienda Solidaria · Casos financieros calculados por el sistema (DOP)

**Estado: PENDIENTE DE VALIDACIÓN CONTABLE EXTERNA (DR-10).** Datos 100 % sintéticos. Ningún importe fue escrito a mano:
cada fila es la salida real de las funciones de la base de datos, comparada con un cálculo independiente.

| Elemento | Valor |
|---|---|
| Entorno | Staging Docker local `mcp930-tienda-staging-local` (API 55321, DB 55322), código RC1; re-ejecutado sobre RC4 `910f324` (20/20, fórmulas y migraciones sin cambios) |
| Script | `supabase/tests/store/casos_financieros.py` (reproducible; todo en UNA transacción con ROLLBACK, no deja datos) |
| Funciones ejercitadas | `tienda_crear_orden`, `tienda_confirmar_pago`, `tienda_cancelar_orden`, `tienda_reembolsar_orden`, `tienda_liquidar`, `tienda_entregar_orden`, `tienda_expirar_reservas`, `tienda_dashboard`, `tienda_reporte` |
| Cálculo independiente | Python `Decimal`, redondeo por línea a 2 decimales, mitad lejos de cero (equivale a `round(numeric)` de PostgreSQL con importes positivos) |
| Fecha | 2026-12-02 |
| Comando | `DB_URL=postgresql://postgres:postgres@127.0.0.1:55322/postgres python3 supabase/tests/store/casos_financieros.py --salida <archivo>` |

## Artículos sintéticos usados
Precio sin ITBIS (regla aprobada). Descuento, ITBIS y aporte en %.

| Art. | Precio | Desc. % | ITBIS % | Aporte % | | Art. | Precio | Desc. % | ITBIS % | Aporte % |
|---|---:|---:|---:|---:|---|---|---:|---:|---:|---:|
| A1 | 1000.00 | 0 | 18 | 20 | | A7 | 0.05 | 0 | 18 | 10 |
| A2 | 1000.00 | 10 | 18 | 20 | | A8 (3 variantes) | 0.35 | 0 | 18 | 10 |
| A3 | 333.33 | 0 | 18 | 15 | | A9 | 750.00 | 100 | 18 | 20 |
| A4 | 850.00 | 0 | 0 | 20 | | A10 | 99999.99 | 0 | 18 | 20 |
| A5 | 500.00 | 0 | 18 | 100 | | A11 | 199.99 | 15 | 18 | 12.5 |
| A6 | 1250.00 | 5 | 18 | 1 | | A12 | 2400.00 | 25 | 16 | 30 |

## Resultados (salida del sistema, importes en DOP)
Columnas «Subtotal … Aporte» = valores guardados en la orden. «Tipo de aporte» = clasificación del reporte exportable.
En órdenes canceladas/expiradas/reembolsadas el aporte queda guardado en la fila como histórico, pero **no cuenta** (tipo «sin aporte», importe 0 en el reporte).

| Caso | Descripción | Líneas | Subtotal | Descuento | Venta neta | ITBIS | Total | Aporte | Estado/pago | Tipo de aporte (reporte) | Ajuste | Verificación |
|---|---|---|---:|---:|---:|---:|---:|---:|---|---|---:|---|
| C01 | Venta simple, sin descuento, ITBIS 18 %, aporte 20 % | 1×A1 | 1000.00 | 0.00 | 1000.00 | 180.00 | 1180.00 | 200.00 | recibida/pendiente | estimado | — | OK |
| C02 | Descuento 10 % sobre el precio | 1×A2 | 1000.00 | 100.00 | 900.00 | 162.00 | 1062.00 | 180.00 | recibida/pendiente | estimado | — | OK |
| C03 | Cantidad 3 con precio periódico (333,33) y aporte 15 % | 3×A3 | 999.99 | 0.00 | 999.99 | 180.00 | 1179.99 | 150.00 | recibida/pendiente | estimado | — | OK |
| C04 | Artículo exento (ITBIS 0 %) | 2×A4 | 1700.00 | 0.00 | 1700.00 | 0.00 | 1700.00 | 340.00 | recibida/pendiente | estimado | — | OK |
| C05 | Aporte del 100 % de la venta neta | 1×A5 | 500.00 | 0.00 | 500.00 | 90.00 | 590.00 | 500.00 | recibida/pendiente | estimado | — | OK |
| C06 | Aporte mínimo 1 % con descuento 5 % | 4×A6 | 5000.00 | 250.00 | 4750.00 | 855.00 | 5605.00 | 47.50 | recibida/pendiente | estimado | — | OK |
| C07 | Redondeo en la mitad: ITBIS 0,009 → 0,01 y aporte 0,005 → 0,01 | 1×A7 | 0.05 | 0.00 | 0.05 | 0.01 | 0.06 | 0.01 | recibida/pendiente | estimado | — | OK |
| C08 | Redondeo POR LÍNEA: 3 líneas de 0,35 (aporte 0,035 → 0,04 c/u = 0,12; por orden sería 0,11) | 1×A8 + 1×A8b + 1×A8c | 1.05 | 0.00 | 1.05 | 0.18 | 1.23 | 0.12 | recibida/pendiente | estimado | — | OK |
| C09 | Descuento 100 % (regalo): neta, ITBIS y aporte 0 | 1×A9 | 750.00 | 750.00 | 0.00 | 0.00 | 0.00 | 0.00 | recibida/pendiente | estimado | — | OK |
| C10 | Importe alto: 99 999,99 × 50 | 50×A10 | 4999999.50 | 0.00 | 4999999.50 | 899999.91 | 5899999.41 | 999999.90 | recibida/pendiente | estimado | — | OK |
| C11 | Descuento 15 %, aporte 12,5 %, cantidad 7 (redondeos intermedios) | 7×A11 | 1399.93 | 209.99 | 1189.94 | 214.19 | 1404.13 | 148.74 | recibida/pendiente | estimado | — | OK |
| C12 | Orden mixta: 3 artículos con porcentajes distintos (ITBIS 18 % y 16 %) | 1×A1 + 1×A4 + 2×A12 | 6650.00 | 1200.00 | 5450.00 | 756.00 | 6206.00 | 1450.00 | recibida/pendiente | estimado | — | OK |
| C13 | Misma variante enviada dos veces en el carrito: se suma en una línea | 1×A3 + 2×A3 | 999.99 | 0.00 | 999.99 | 180.00 | 1179.99 | 150.00 | recibida/pendiente | estimado | — | OK |
| C14 | Pago confirmado: aporte confirmado y pendiente de entregar | 2×A1 | 2000.00 | 0.00 | 2000.00 | 360.00 | 2360.00 | 400.00 | recibida/pagado | confirmado | — | OK |
| C15 | Pago confirmado y aporte liquidado (entregado) | 3×A2 | 3000.00 | 300.00 | 2700.00 | 486.00 | 3186.00 | 540.00 | recibida/pagado | entregado | — | OK |
| C16 | Orden cancelada con pago pendiente: sin aporte | 1×A1 | 1000.00 | 0.00 | 1000.00 | 180.00 | 1180.00 | 200.00 | cancelada/pendiente | sin aporte | — | OK |
| C17 | Reembolso ANTES de liquidar: aporte anulado, sin ajuste | 2×A6 | 2500.00 | 125.00 | 2375.00 | 427.50 | 2802.50 | 23.75 | cancelada/reembolsado | sin aporte | — | OK |
| C18 | Reembolso DESPUÉS de liquidar: ajuste negativo visible | 1×A12 | 2400.00 | 600.00 | 1800.00 | 288.00 | 2088.00 | 540.00 | cancelada/reembolsado | sin aporte | -540.00 | OK |
| C19 | Reserva vencida (expirada): no suma ventas ni aporte estimado | 2×A5 | 1000.00 | 0.00 | 1000.00 | 180.00 | 1180.00 | 1000.00 | expirada/pendiente | sin aporte | — | OK |
| C20 | Pagada y entregada al comprador (estado entregada) sin liquidar | 2×A11 | 399.98 | 60.00 | 339.98 | 61.20 | 401.18 | 42.50 | entregada/pagado | confirmado | — | OK |

Totales del panel (dashboard) calculados por el sistema frente al cálculo independiente:

| Indicador | Sistema (DOP) | Cálculo independiente (DOP) | Coincide |
|---|---:|---:|---|
| Ventas con pago pendiente | 5920107.81 | 5920107.81 | sí |
| Ventas pagadas | 5947.18 | 5947.18 | sí |
| Descuentos (sin canceladas/expiradas) | 2869.99 | 2869.99 | sí |
| ITBIS (sin canceladas/expiradas) | 903524.49 | 903524.49 | sí |
| Aporte estimado | 1003166.27 | 1003166.27 | sí |
| Aporte confirmado | 982.50 | 982.50 | sí |
| Aporte pendiente de entregar | 442.50 | 442.50 | sí |
| Aporte entregado | 1080.00 | 1080.00 | sí |
| Ajustes por reembolso | -540.00 | -540.00 | sí |

Resultado: **20 casos, 0 discrepancias.**

## Cómo leer los casos clave
- **C07/C08 (redondeo):** el sistema redondea **cada línea** y suma las líneas ya redondeadas. En C08 el aporte es 0,12 (3 × 0,04);
  redondeando sobre el total de la orden sería 0,11. Diferencia máxima teórica: 0,005 DOP por línea. Pregunta P-01 del cuestionario.
- **C09:** un descuento del 100 % produce una orden de total 0 (permitida). Pregunta P-09.
- **C15/C18 (liquidación):** «Aporte entregado» (1 080,00) incluye C18 aunque luego se reembolsó; el reembolso aparece como **ajuste −540,00**.
  Lo realmente entregado neto es 1 080,00 − 540,00 = 540,00. La liquidación original nunca se reescribe. Pregunta P-05.
- **C16/C17/C19:** cancelada, reembolsada antes de liquidar y expirada: no suman ventas, descuentos, ITBIS ni aporte.
- **C20:** «entregada» al comprador no significa aporte entregado a la comunidad: su aporte sigue «confirmado» (pendiente de liquidar).

## Límites
- Prueba del cálculo y de la clasificación, no una opinión contable o fiscal.
- No hay facturación fiscal (NCF / e-CF): los PDF indican que no son factura.
- Los filtros de fecha del panel usan la **fecha de creación** de la orden (no la del pago) y el total de ajustes **no** se filtra por fecha (P-06, P-07).
