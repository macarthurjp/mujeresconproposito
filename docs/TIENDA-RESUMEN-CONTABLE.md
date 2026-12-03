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

## RC8 (2026-12-07) · Moneda única y conciliación simplificada
**Descripción del cálculo del sistema, no opinión fiscal.** Pendiente de la validación contable DR-10.

- **Una sola moneda operativa** (DOP o EUR) configurada por la administración. Todos los pedidos, liquidaciones, cobros, créditos y
  ajustes nuevos están en esa moneda. **No hay tipos de cambio ni conversiones**. Lo anterior a RC8 conserva su moneda y sus importes.
  El cambio de moneda solo es posible sin operaciones financieras pendientes.
- **Conciliación por liquidación:** esperado (aporte de las operaciones pagadas y entregadas) − recibido (cobros validados por una
  segunda persona) − ajustes autorizados = pendiente. Se admiten cobros parciales.
- **Ajustes autorizados:** «diferencia» (justificada y con evidencia) y «crédito a favor aplicado» (un crédito del vendedor
  nacido de un reembolso tras liquidar o de un exceso anterior). Ambos los propone una persona y los aprueba otra. Ya no hay
  compensación automática.
- **Exceso:** si lo recibido más los ajustes supera lo esperado, la diferencia **no es aporte**: se devuelve al vendedor o queda
  como crédito a su favor. Sin tratarla, la liquidación no se cierra.
- **Comisión bancaria:** se registra aparte; no reduce el importe recibido.
- **Preguntas para el contable (añadidas a DR-10):** (1) ¿es correcto tratar la comisión bancaria como gasto separado y no como
  menor aporte? (2) ¿Qué soporte documental basta para un ajuste «diferencia»? (3) ¿Cómo se deben reflejar los créditos a favor
  del vendedor pendientes al cierre de un periodo?

## Decisiones del propietario sobre DR-10 (2026-12-03) y dossier definitivo
El propietario aprobó **decisiones de gestión** (no dictámenes) para Q3, Q4, Q5, Q6, Q7 y RC8-2: moneda **DOP**; comisiones bancarias
**a cargo del vendedor** (MCP930 recibe el aporte íntegro); revisión **mensual** de créditos con aviso manual a los **90 días** y sin
caducidad; reembolsos **totales** por defecto y parciales solo excepcionales con revisión contable previa; conservación con plazos
diferenciados pendientes del profesional; ajustes **por diferencia** solo con **acuerdo escrito + evidencia**. Detalle: `TIENDA-DECISIONES-APROBADAS.md`.

**Consecuencia para el registro de cobros:** se anota como «importe recibido» **lo efectivamente acreditado** a MCP930; el campo de
comisión no se usa para absorber comisiones (procedimiento P-COB en `TIENDA-PROCEDIMIENTOS-FINANCIEROS-EXTERNOS.md`).

**Documento para el profesional:** `TIENDA-DOSSIER-CONTABLE-DEFINITIVO-ES.md` (y su versión francesa `-FR.md`), con las 13 cuestiones
(Q1-Q7, RC8-1…3, H-1…H-3: base del ITBIS, base del aporte y momento de reconocimiento, que corresponden a las preguntas 2-4 de este
documento), ejemplos en DOP y espacios de respuesta y firma. Sustituye, para el envío, a `TIENDA-DOSSIER-CONTABLE.md` (histórico).
**DR-10 sigue abierto.**
