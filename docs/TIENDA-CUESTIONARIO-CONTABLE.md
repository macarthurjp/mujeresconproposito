# Tienda Solidaria · Cuestionario para el profesional contable

**Estado: PENDIENTE DE VALIDACIÓN CONTABLE EXTERNA (DR-10).** Ninguna fórmula se cambiará sin la respuesta firmada a este cuestionario
y una decisión aprobada del propietario. Referencias: `TIENDA-MATRIZ-FORMULAS.md` (F1-F23) y `TIENDA-CASOS-FINANCIEROS.md` (C01-C20).

Instrucciones: marque **Sí / No / Con cambios** y, si procede, indique la regla correcta. Al final, firme y feche.

| # | Pregunta | Comportamiento actual | Ref. | Respuesta |
|---|---|---|---|---|
| P-01 | ¿Es aceptable redondear **cada línea** a 2 decimales y sumar las líneas (y no redondear sobre el total de la orden)? | Por línea; diferencia máx. 0,005 DOP por línea | F1-F9, C08 | |
| P-02 | ¿El redondeo «mitad lejos de cero» (0,005 → 0,01) es el correcto? | Sí, `round(numeric)` | C07 | |
| P-03 | ¿La base imponible del ITBIS es la venta neta tras descuento, y el precio publicado se registra **sin** ITBIS? | Sí | F3-F4, C02 | |
| P-04 | ¿El aporte solidario se calcula sobre la venta neta **antes** de ITBIS? | Sí | F6, C05 | |
| P-05 | Reembolso tras liquidar: ¿basta un ajuste negativo visible (la liquidación original no se reescribe) o se requiere otro tratamiento (nota de crédito interna, devolución del aporte)? | Ajuste negativo; «entregado» conserva el importe original | F17, F18, F22, C18 | |
| P-06 | ¿El periodo de un informe debe basarse en la **fecha de la orden** o en la **fecha del pago confirmado**? | Fecha de creación de la orden | F20 | |
| P-07 | ¿Los ajustes por reembolso deben filtrarse por periodo en el panel? | Hoy se muestran todos, sin filtro de fecha | F18 | |
| P-08 | ¿Cuándo se reconoce el aporte como exigible: al confirmar el pago (actual), al entregar el artículo o al liquidar? | Al confirmar el pago | F15 | |
| P-09 | ¿Se permiten descuentos del 100 % (órdenes con total 0)? | Permitidos | C09 | |
| P-10 | ¿Son correctos los tipos de ITBIS por artículo (18 % general; 16 % u otros; 0 % exento)? ¿Quién decide el tipo de cada artículo? | Configurable por artículo, 0-100 | C04, C12 | |
| P-11 | La tienda **no emite factura fiscal** (sin NCF / e-CF); el PDF dice «no es factura». ¿Qué comprobante debe recibir el comprador y quién lo emite? | Solo comprobante interno | — | |
| P-12 | ¿Hay obligaciones de declaración del ITBIS cobrado (quién declara, con qué periodicidad)? | Fuera del sistema | — | |
| P-13 | ¿El aporte a la comunidad requiere un recibo o documento de entrega específico? | La liquidación guarda fecha, referencia, importe y órdenes | F21 | |
| P-14 | ¿Los reportes exportados (Excel/PDF) contienen los campos que usted necesita? ¿Falta alguno (p. ej. ITBIS por tipo, fecha de pago)? | Número, fecha, comprador, teléfono, estados, subtotal, descuento, ITBIS, total, aporte, tipo | F19 | |
| P-15 | ¿Las órdenes canceladas o expiradas deben aparecer en los reportes (con importe 0) o excluirse? | Aparecen con «sin aporte» | F19 | |
| P-16 | ¿Es aceptable la moneda única DOP sin conversión? | Sí, DOP | — | |
| P-17 | ¿Cuánto tiempo deben conservarse órdenes, liquidaciones y la auditoría? | Sin borrado automático | — | |

## Firma
Nombre: ______________________ Cédula/colegiatura: ______________ Fecha: ____________ Firma: ______________

Conclusión del profesional: ☐ Aprobado sin cambios ☐ Aprobado con cambios (detallados arriba) ☐ No aprobado

---

## Anexo 2026-12-03 · Decisiones del propietario (P01-P17) y preguntas residuales (R-01…R-16)
Las preguntas P-01…P-17 de arriba **se conservan sin cambios**. El propietario aprobó después 17 reglas de negocio (P01-P17, sin guion;
`TIENDA-DECISIONES-FINANCIERAS-P01-P17.md`). Son **decisiones de negocio, no validación profesional**: le pedimos que las confirme o
corrija. Correspondencia: P-01 ↔ P14 · P-03 ↔ P13 · P-04 ↔ P07 · P-05 ↔ P12 · P-08 ↔ P10 · P-10/P-12 ↔ P06 · P-11 ↔ P15 · P-13 ↔ P09 ·
P-16 ↔ P16. Sin decisión del propietario: P-02, P-06, P-07, P-09, P-14, P-15, P-17.

Resumen de las reglas: MCP930 (Mujeres con Propósito) es una organización sin fines de lucro constituida en Luxemburgo (forma jurídica
según sus estatutos); los artículos son de **vendedores externos**, que cobran el **total** al comprador y después entregan a MCP930 un
**aporte obligatorio** pactado por artículo, calculado sobre el precio tras descuento y antes de ITBIS, exigible cuando el pedido está
**pagado y entregado**; cada vendedor es responsable de su ITBIS y de sus comprobantes; ventas y aportes en DOP; MCP930 puede recibir
fondos en EUR.

| # | Tema | Pregunta | Contexto en RC5 | Respuesta |
|---|---|---|---|---|
| R-01 | Clasificación del aporte | ¿Cómo se califica el aporte obligatorio pactado (donación, contraprestación por servicios de intermediación/plataforma, comisión, cuota de colaboración u otra) a efectos contables y fiscales, en Luxemburgo y, si aplica, en RD? | P09; `aporte_pct > 0` obligatorio | |
| R-02 | Actividad económica | ¿La tienda constituye una actividad económica de MCP930 (y no solo de los vendedores)? ¿Afecta a su condición de entidad sin fines de lucro o a sus exenciones? | P01, P03 | |
| R-03 | Obligaciones en Luxemburgo | Según su forma jurídica (estatutos adjuntos), ¿qué obligaciones contables, de IVA luxemburgués, de declaración y de registro genera recibir los aportes? | P02 | |
| R-04 | Obligaciones en RD | ¿Genera MCP930 alguna obligación en República Dominicana (registro, RNC, retenciones, establecimiento permanente) al facilitar ventas allí y recibir aportes? | P05 | |
| R-05 | Responsabilidad del vendedor | ¿Qué debe acreditar cada vendedor (RNC/cédula, régimen, comprobantes) y qué debe conservar MCP930 de cada uno? | P06, P15; el sistema no tiene vendedores (I-01) | |
| R-06 | ITBIS | ¿Es correcto que MCP930 calcule y muestre el ITBIS con la tasa que indica cada vendedor por producto? ¿Debe MCP930 verificar la tasa o el régimen del vendedor (p. ej. no inscrito → sin ITBIS)? ¿Necesita el vendedor el ITBIS separado por tasa? | P06; tasa 0-100 por artículo | |
| R-07 | Redondeo | ¿Es aceptable el redondeo por línea (P14) con el método mitad lejos de cero (P-02)? ¿Exige la normativa del comprobante del vendedor otro método (por documento)? | F1-F10; C07, C08 | |
| R-08 | Reconocimiento del ingreso | ¿En qué momento reconoce MCP930 el aporte: devengo al quedar exigible (pagado y entregado, P10), al recibir los fondos, o al liquidar? ¿Cómo se tratan los aportes estimados de órdenes pendientes? | P10; el sistema permite liquidar al confirmar el pago (I-02) | |
| R-09 | Reembolsos parciales | ¿Es correcto el ajuste proporcional sobre la base neta reembolsada (F26; ejemplo −20,94) o debe recalcularse la línea con las unidades restantes? ¿Qué documento soporta el ajuste a favor del vendedor? | P12; reembolso parcial fuera del sistema (I-03) | |
| R-10 | Ajustes tras liquidar | ¿Basta compensar el ajuste en una liquidación futura (P12) o debe devolverse/documentarse de otra forma (nota de abono)? ¿Qué ocurre si el vendedor no tiene liquidaciones futuras? | F27; I-04 | |
| R-11 | Transferencias internacionales | Para fondos recibidos en EUR: ¿qué tipo de cambio de referencia usar (fecha de la operación, de recepción, oficial) y qué documentar? | P16; procedimiento M | |
| R-12 | Diferencias de cambio | ¿Cómo registrar la diferencia entre el aporte en DOP y lo recibido en EUR (ingreso/gasto financiero, ajuste del aporte)? ¿Quién asume la diferencia: MCP930 o el vendedor? | P16; F28 | |
| R-13 | Comisiones bancarias | ¿Las comisiones de envío y de recepción se cargan al vendedor (aporte íntegro) o son gasto de MCP930? | P16; ejemplo C-1 (4,70 EUR) | |
| R-14 | Documentación soporte | ¿Qué documentos necesita MCP930 por liquidación (acuerdo, detalle por orden/línea, justificante bancario, conciliación)? ¿Son suficientes los reportes actuales (por orden, sin líneas, sin vendedor, sin liquidaciones ni ajustes; venta neta = subtotal − descuento)? | P17; I-08 | |
| R-15 | Conservación de registros | ¿Cuánto tiempo conservar órdenes, liquidaciones, auditoría, acuerdos y justificantes según la normativa de Luxemburgo y, si aplica, RD? (amplía P-17) | Sin borrado automático | |
| R-16 | Confirmación de comprobantes | ¿Es suficiente que MCP930 entregue solo una confirmación de pedido «sin validez fiscal ni de pago» (P15)? ¿Debe identificar en ella al vendedor responsable? | P15; el PDF no identifica al vendedor | |

## Firma del anexo
Nombre: ______________________ Colegiatura / registro: ______________ Jurisdicción: ______________ Fecha: ____________ Firma: ______________

Conclusión sobre P01-P17 y R-01…R-16: ☐ Conforme ☐ Conforme con cambios (detallados) ☐ No conforme

## Cuestionario residual RC6
Sustituido por la versión actualizada en `TIENDA-INFORME-VALIDACION-CONTABLE-RC6.md` §6 (7 preguntas: clasificación del aporte,
redondeo, reparto proporcional del reembolso, créditos a favor del vendedor, tipo de cambio, comisiones y conservación).
