# Tienda Solidaria · Procedimientos administrativos externos recomendados (RC5)

**Fecha:** 2026-12-03 · **Para:** administración de MCP930 y persona con permiso `store_finance.settle`.
Cubren las diferencias entre las decisiones del propietario (P01-P17) y RC5 **sin cambiar el código** (RC5 congelada).
Son **recomendaciones** pendientes de adopción por el propietario y de revisión por el profesional contable (DR-10). No sustituyen
asesoramiento fiscal. Todo registro externo debe guardarse en un lugar con acceso restringido y copia de seguridad.

## Resumen
| Proc. | Cubre | Decisión | Hallazgo | Obligatorio antes de |
|---|---|---|---|---|
| A | Acuerdo de aporte con cada vendedor | P08, P09 | — | Publicar el primer artículo del vendedor |
| V | Identificación y libro por vendedor | P03, P04, P06, P11 | I-01 | Lanzamiento web (si DR-44 = A) |
| E | Liquidar solo órdenes entregadas | P10 | I-02, I-07 | Primera liquidación |
| R | Reembolso parcial | P12 | I-03 | Primer reembolso parcial |
| C | Compensación de ajustes a favor del vendedor | P12 | I-04 | Primera liquidación tras un ajuste |
| M | Conciliación de fondos recibidos en EUR | P16 | I-05 | Primera recepción en EUR |
| L | Verificación del justificante y confirmación de la liquidación | P17 | I-06 | Primera liquidación |
| F | Comprobantes fiscales del vendedor | P06, P15 | — | Primera venta |

## A · Acuerdo de aporte
1. Antes de publicar un artículo, archivar el acuerdo de colaboración firmado con el vendedor: porcentaje(s) de aporte, frecuencia de
   liquidación (P11), forma de pago del aporte, moneda, responsabilidad fiscal del vendedor (P06) y obligación de emitir sus comprobantes (P15).
2. Quien crea el artículo comprueba que `aporte_pct` coincide con el acuerdo. Cada cambio de porcentaje queda auditado
   (`articulo.modificado`) y **no** altera órdenes ya creadas.

## V · Libro por vendedor (DR-44 opción A)
1. Código de vendedor (`V01`, `V02`…) en una lista interna (no en el sistema). SKU obligatorio con prefijo: `V01-TAZA-ROJA`.
2. Para cada orden **pagada**, abrir el detalle y anotar por línea: vendedor (prefijo del SKU), venta neta, ITBIS, total y aporte
   (todos visibles en la línea; nunca recalcularlos a mano).
3. Por vendedor y periodo: Σ total cobrado, Σ ITBIS (lo declara el vendedor), Σ aporte devengado, Σ ajustes, aporte exigible (E),
   aporte recibido (M/L), saldo.
4. **Orden con varios vendedores:** registrarla en el sistema como liquidada **solo cuando todos** sus vendedores hayan entregado su
   parte; mientras tanto, el libro externo controla los cobros parciales. Recomendación: mientras se use la opción A, evitar mezclar
   vendedores en el lanzamiento (p. ej., un solo vendedor) o asumir este control manual.

## E · Exigibilidad (P10)
Estados (glosario §5): estimado → devengado (pagado) → **exigible (pagado y Entregada)** → pendiente de liquidar → liquidado → ajustado.
1. Antes de «Registrar entrega», cruzar cada orden de la lista de aportes pendientes con «Órdenes» y seleccionar **solo** las que
   están en estado **Entregada**. La lista de pendientes del sistema incluye órdenes pagadas **no** entregadas (prueba P10-b).
2. Si por error se liquida una orden no entregada: no se puede anular (por diseño); registrarlo en el libro externo y tratarlo como
   anticipo hasta su entrega; si después se reembolsa, el sistema genera el ajuste.

## R · Reembolso parcial (P12)
El sistema solo reembolsa la **orden completa**. Para una devolución parcial:
1. **No** usar «Reembolsar» (anularía toda la venta). El vendedor devuelve el importe parcial al comprador.
2. Calcular el ajuste proporcional sobre la **base neta reembolsada** (fórmula F26; ejemplo R-1: 1 de 3 unidades de B4 → −20,94 DOP)
   y anotarlo en el libro del vendedor con: orden, línea, unidades, base neta reembolsada, ajuste, justificante del reembolso.
3. Registrar la referencia del reembolso parcial en el libro externo junto al número de orden (RC5 no tiene notas internas editables en la orden).
4. Si el aporte de esa orden **aún no** se liquidó: liquidar el aporte del sistema y descontar el ajuste en la entrega real (C).
   Si **ya** se liquidó: ajuste a favor del vendedor para la próxima liquidación (C).
5. Varios reembolsos parciales: acumular las bases netas reembolsadas; nunca superar la venta neta de la línea.

## C · Compensación de ajustes (P12)
El sistema registra el ajuste (−aporte) en un reembolso total de una orden ya liquidada, pero la siguiente liquidación **no** lo resta
(prueba P12-c). En la siguiente liquidación del mismo vendedor:
importe a recibir = Σ aportes liquidados en el sistema − Σ ajustes pendientes del vendedor (sistema + parciales de R). Registrar en la
referencia de la liquidación los ajustes aplicados (p. ej. `TRF-123 · compensa AJ D04 −62,81`) y marcarlos como aplicados en el libro.
Un ajuste solo se aplica una vez.

## M · Conciliación en EUR (P16)
El sistema registra solo DOP. Por cada recepción en EUR, una fila del registro de conciliación:
| Campo | Ejemplo sintético (C-1) |
|---|---|
| Liquidación(es) del sistema y vendedor | LIQ-…, V01 |
| Importe del aporte en DOP (sistema) | 12 500,00 |
| Fecha de envío / de recepción | — |
| EUR enviados | 185,00 |
| Comisión del banco emisor / receptor (EUR) | 3,50 / 1,20 |
| EUR recibidos (extracto) | 180,30 |
| Tipo de cambio efectivo bruto = DOP / EUR enviados | 67,5676 |
| Tipo de cambio efectivo neto = DOP / EUR recibidos | 69,3289 |
| Tipo de referencia (banco central u otro, a definir por el profesional) y diferencia de cambio | — |
| Justificante (extracto, aviso de transferencia) y referencia bancaria | — |
| Diferencias y explicación | — |
Ningún importe en EUR se introduce en el sistema. La fórmula y el tipo de referencia para la diferencia de cambio los define el profesional (R-11, R-12).

## L · Confirmación de la liquidación (P17)
1. Asignar `store_finance.settle` solo a personas designadas por escrito. Los **super administradores** también pueden liquidar:
   limitar su número y no usarlos para liquidar salvo necesidad.
2. Antes de «Registrar entrega»: tener el justificante (extracto o aviso bancario), comprobar que el importe **recibido** cubre el total
   mostrado menos los ajustes de C (y, en EUR, conciliar con M). La fecha de entrega no puede ser futura (el sistema lo impide).
3. Referencia obligatoria por práctica: referencia bancaria + identificador del justificante archivado.
4. Revisión por una segunda persona (cuatro ojos) del libro y del registro de conciliación; la auditoría del sistema
   (`aportes.liquidados`) conserva quién y cuándo.
5. Una liquidación no se modifica ni se anula (por diseño, ni siquiera con acceso directo): cualquier corrección es un ajuste documentado.

## F · Comprobantes fiscales
El vendedor emite al comprador su factura o comprobante fiscal cuando corresponda (P15) y conserva copia; MCP930 solo entrega la
confirmación de orden («no es factura fiscal ni comprobante de pago»). Archivar, por orden, la referencia del comprobante del vendedor.

## 5. Glosario (evita confundir «entregado»)
| Término del sistema | Significado | Término del procedimiento |
|---|---|---|
| Orden «Entregada» | Artículo entregado al comprador | Condición de exigibilidad (P10) |
| Aporte «estimado» | Orden con pago pendiente | Estimado |
| Aporte «confirmado» | Orden pagada (entregada o no) | Devengado |
| Aporte «pendiente de entregar» | Pagado y aún no liquidado (incluye no entregadas) | Pendiente de liquidar (si además está Entregada: exigible) |
| Aporte «entregado» | Incluido en una liquidación (recibido por MCP930) | Liquidado |
| «Ajustes por reembolso» | Negativos por reembolso total tras liquidar | Ajustado (pendiente de compensar, C) |

## RC6 · qué pasa a hacer el sistema y qué sigue fuera
| Procedimiento RC5 | En RC6 |
|---|---|
| E (no liquidar lo no entregado) | Forzado por el backend (DR-45) |
| R (reembolso parcial) | En el sistema (DR-46); la **devolución del dinero** la ejecuta el vendedor y se registra con «Marcar ejecutado» + justificante |
| C (compensación de ajustes) | Automática FIFO al preparar la liquidación del vendedor |
| M (recepción en EUR) | Conciliación en el sistema; el tipo de cambio se introduce a mano (no se consulta ningún servicio) |
| L (justificante) | Obligatorio y privado para confirmar con neto > 0 |
Siguen fuera del sistema: acuerdo firmado con cada vendedor, cobro al comprador, custodia de originales, emisión de comprobantes fiscales
(vendedor), revisión periódica de saldos a favor de vendedores. Guía de uso: `TIENDA-RC6-GUIA-ADMINISTRACION.md`.
