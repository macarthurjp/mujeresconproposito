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
