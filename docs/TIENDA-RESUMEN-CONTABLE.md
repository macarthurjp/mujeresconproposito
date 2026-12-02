# Tienda Solidaria · Resumen para el responsable contable (Fase 4A-13)

**Estado: validación contable PENDIENTE. Este documento describe cómo calcula el sistema; no es una opinión fiscal ni una declaración de cumplimiento.** No hay facturación fiscal, NCF ni e-factura: los PDF indican «no es factura». Las fórmulas no se modificaron.

## Reglas (por línea de artículo; la base de datos es la fuente de verdad)
1. **Subtotal** = precio unitario sin ITBIS × cantidad → redondeo a 2 decimales.
2. **Descuento** = subtotal × % descuento → redondeo a 2 decimales.
3. **Venta neta (base imponible)** = subtotal − descuento.
4. **ITBIS** = venta neta × % ITBIS → redondeo a 2 decimales (se **suma** sobre el neto; el precio publicado no lo incluye).
5. **Total de la línea** = venta neta + ITBIS.
6. **Aporte solidario** = venta neta × % aporte → redondeo a 2 decimales. **Base del aporte: venta neta, antes de ITBIS.**
7. **Total de la orden** = suma de las líneas ya redondeadas (redondeo por línea, DR-10). Redondeo: mitad hacia arriba (numeric de PostgreSQL).
8. Un artículo cambia de precio/porcentaje después: la orden conserva los valores originales (histórico congelado en la línea).

## Cuándo cuenta cada importe
| Situación | Venta | Aporte exigible |
|---|---|---|
| Orden pendiente (reservada) | proyectada, no pagada | No |
| Pago confirmado | pagada | Sí |
| Cancelada / expirada | no cuenta | No |
| Reembolso de orden pagada | se revierte | Se revierte; si el aporte ya estaba liquidado queda un **ajuste** (el historial no se reescribe) |
| Liquidación | agrupa aportes de órdenes pagadas; una orden no se liquida dos veces | — |

## Ejemplo A (una línea)
Precio 1 500,00 × 2; descuento 10 %; ITBIS 18 %; aporte 15 %.
Subtotal 3 000,00 → descuento 300,00 → **neta 2 700,00** → ITBIS 486,00 → **total 3 186,00** → **aporte 405,00**.

## Ejemplo B (tres líneas, con redondeos)
| Línea | Subtotal | Desc. | Neta | ITBIS | Total | Aporte |
|---|---|---|---|---|---|---|
| 33,33 × 3, desc 5 %, aporte 10 % | 99,99 | 5,00 (4,9995) | 94,99 | 17,10 (17,0982) | 112,09 | 9,50 (9,499) |
| 19,99 × 1, desc 0 %, aporte 10 % | 19,99 | 0,00 | 19,99 | 3,60 | 23,59 | 2,00 |
| 250,50 × 1, desc 12,5 %, aporte 20 % | 250,50 | 31,31 (31,3125) | 219,19 | 39,45 | 258,64 | 43,84 |
| **Orden** | **370,48** | **36,31** | **334,17** | **60,15** | **394,32** | **55,34** |
Comprobado con aritmética decimal independiente y con las mismas expresiones en PostgreSQL (coinciden).

## Preguntas para el contable
1. ¿Es aceptable el redondeo **por línea** frente al redondeo sobre el total?
2. ¿La base imponible del ITBIS es la venta neta tras descuento?
3. ¿El aporte debe calcularse sobre la venta neta (como hoy) o sobre otra base?
4. ¿En qué momento se reconoce el aporte (pago confirmado) y cómo se trata un reembolso posterior a una liquidación (ajuste)?
5. ¿Qué documento debe acompañar a la venta, dado que el sistema no emite factura fiscal?
