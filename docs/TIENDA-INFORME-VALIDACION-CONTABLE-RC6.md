# Tienda Solidaria · Informe de validación contable RC6

Fecha: 2026-12-03. Sustituye como referencia vigente al informe RC5 (`TIENDA-INFORME-VALIDACION-CONTABLE-RC5.md`, que se conserva
como histórico). **No es una validación fiscal profesional: DR-10 sigue PENDIENTE.** Producción: **NO-GO**.

## 1. Qué cambia en RC6 (sin tocar las fórmulas aprobadas)
- **Cálculo de cada línea, igual que en RC5** (P07, P13, P14):
  - subtotal = precio × cantidad;
  - descuento = round(subtotal × d%, 2);
  - venta neta = subtotal − descuento;
  - ITBIS = round(neta × i%, 2);
  - total = neta + ITBIS;
  - aporte = round(neta × a%, 2).

  Los importes de cada operación y del pedido son **sumas** de sus líneas. Verificado: CF 20/20, dashboard 9/9, y E2E real paso 19 frente a un cálculo independiente en céntimos.
- **Nuevo · reembolso parcial (DR-46, P12)**: proporcional por **fracción acumulada** de la línea.
  - Para el reembolso acumulado R sobre el total T, se usa `neta_reemb = round(neta × R / T, 2)`, `ITBIS = R − neta_reemb` y `aporte = round(aporte × neta_reemb / neta, 2)`.
  - Cada concepto solo crece, y el último reembolso cuadra exactamente con la línea.
  - Ejemplo real E2E: 1 de 2 unidades de una línea de 2.124,00 → 1.062,00, con neta 900,00, ITBIS 162,00 y aporte 135,00.
- **Nuevo · ajustes (DR-46)**:
  - antes de liquidar, el reembolso **reduce** el exigible;
  - después de liquidar, crea un **crédito a favor del vendedor**, que se compensa FIFO en sus siguientes liquidaciones y nunca con otro vendedor.
  - Ejemplo E2E: crédito de 135,00 compensado en la siguiente liquidación de A (bruto 235,00 → neto 100,00).
- **Nuevo · conciliación (DR-48, P16)**: el aporte se fija **en DOP** y no cambia por el tipo de cambio.
  - Se registran el bruto recibido, la comisión, el neto, el tipo de cambio efectivo y, opcionalmente, el de referencia.
  - Cálculos: `equivalente_dop = round(bruto × TC, 2)`, `neto_dop = round(neto × TC, 2)`, `comisión_dop = round(comisión × TC, 2)`; diferencia de cambio = `round(bruto × (TC − TC_ref), 2)`, separada.
  - Ejemplo E2E: 1,60 EUR con 0,05 EUR de comisión y TC 62,5 → 100,00 DOP; neto 96,88; comisión 3,13.
  - Quién asume la comisión **no** se decide en el sistema (pregunta al profesional).

## 2. Compatibilidad P01-P17 en RC6
| P | Regla del propietario | RC6 | Evidencia |
|---|---|---|---|
| P01 | Sin fines de lucro | NO APLICA (software) | — |
| P02 | Luxemburgo, sin asumir forma jurídica | NO APLICA; nada lo asume | PDF/correo |
| P03 | Artículos de vendedores externos | **COMPATIBLE** (antes: no existía vendedor) | DR-44; R6-M21; E2E-R 1-3 |
| P04 | El vendedor cobra el total y luego entrega el aporte | **COMPATIBLE**: el comprador paga a cada vendedor según sus instrucciones; MCP930 solo recibe el aporte y lo concilia | DR-47/48; E2E-R 4-16 |
| P05 | Mercado inicial RD | COMPATIBLE | DOP, ITBIS |
| P06 | Vendedor responsable fiscal; ITBIS por artículo | **COMPATIBLE** (tasa por artículo + vendedor por artículo) | E2E-R 2 (18 % y 0 %) |
| P07 | Aporte tras descuento, antes del ITBIS | COMPATIBLE (sin cambios) | CF; E2E-R 19 |
| P08 | % obligatorio por artículo, acordado | COMPATIBLE; el acuerdo puede registrarse en la ficha del vendedor (referencia, fecha, notas, condiciones) | DR-44 |
| P09 | Aporte obligatorio; clasificación pendiente | Obligatoriedad: COMPATIBLE. Clasificación: **PENDIENTE profesional** | DR-10 |
| P10 | Exigible solo pagado **y entregado** | **COMPATIBLE y forzado en el backend** (antes: difería) | DR-45; R6-M09; E2E-R 9-10 |
| P11 | Liquidación flexible por vendedor | **COMPATIBLE** (por vendedor, operaciones elegidas, frecuencia en la ficha) | R6-M09/M12; E2E-R 10, 13, 15 |
| P12 | Reembolso total o parcial proporcional; ajuste futuro si ya se liquidó; historial | **COMPATIBLE** (antes: solo total) | R6-M11/M12; E2E-R 11-13 |
| P13 | Precios sin ITBIS; descuento antes del impuesto | COMPATIBLE | CF |
| P14 | Redondeo por línea y suma | COMPATIBLE; método (mitad lejos de cero) pendiente de confirmar por el profesional | CF |
| P15 | Comprobantes del vendedor; MCP930 sin validez fiscal | COMPATIBLE («no es factura ni comprobante de pago» en web, PDF y correo) | `plantillas.ts` |
| P16 | DOP; si llegan EUR: TC efectivo, comisiones, recibido | **COMPATIBLE** (antes: no existía) | R6-M18; E2E-R 15 |
| P17 | Solo permiso financiero expreso confirma, con justificante | **COMPATIBLE y forzado** (permiso explícito; justificante obligatorio si neto > 0; superadmin solo con motivo auditado) | R6-M19/M20; E2E-R 10, permisos |

## 3. Hallazgos I-01…I-11 (validación RC5) → estado en RC6
| ID | Hallazgo RC5 | Estado RC6 | Evidencia |
|---|---|---|---|
| I-01 | Sin vendedor ni liquidación por vendedor | **RESUELTO** | DR-44/47; E2E-R |
| I-02 | Liquidación sin entrega; sin «exigible» | **RESUELTO** (backend) | DR-45; R6-M09 |
| I-03 | Sin reembolso parcial | **RESUELTO** | R6-M11 |
| I-04 | Ajustes no compensados | **RESUELTO** (FIFO automático) | R6-M12 |
| I-05 | Sin conciliación EUR | **RESUELTO** | R6-M18 |
| I-06 | Justificante no adjunto; super admin podía liquidar | **RESUELTO** (justificante obligatorio; superadmin solo excepcional y auditado) | R6-M19/M20 |
| I-07 | Ambigüedad «entregado» | **RESUELTO**: «entregada» = entrega al comprador; la del aporte se llama «liquidado» | glosario §5 |
| I-08 | Exportación sin líneas, vendedor ni liquidaciones | **RESUELTO** (9 informes, Excel/PDF) | R6-M23; E2E-R 17 |
| I-09 | La app heredaba I-02…I-06 | **RESUELTO por alcance**: las acciones financieras solo existen en la web; la app no puede saltarse el backend | §27; MOV |
| I-10 | DR-40…DR-43 sin registrar | **RESUELTO** | `TIENDA-DECISIONES-APROBADAS.md` |
| I-11 | Validación fiscal profesional (DR-10) | **PENDIENTE** (fuera del software) | §6 |

## 4. Matriz de trazabilidad contable (§41)
| Ref. | Requisito | Tablas | RPC | Permisos | Interfaz | Pruebas / evidencia | Resultado | Riesgo residual |
|---|---|---|---|---|---|---|---|---|
| DR-44 · P03 · I-01 | Vendedores | `tienda_vendedores`, `tienda_articulos.vendedor_id` | `tienda_vendedor_guardar/activar`, `tienda_vendedores_opciones`, `tienda_asignar_vendedor_articulo` | `store_vendors.view/manage`, `store_articles.edit` | web «Vendedores», editor de artículo; app (selector) | R6-M21; E2E-R 1-3 | VERIFICADO | Bajo |
| DR-45 · P10 · I-02 | Exigibilidad | `tienda_orden_vendedores`, `tienda_liquidacion_items` | `tienda_liquidables`, `tienda_liquidacion_preparar`, `tienda_op_exigible` | `store_finance.prepare` | «Preparar liquidación» | R6-M09; E2E-R 9-10 (3 intentos API rechazados) | VERIFICADO | Bajo |
| DR-46 · P12 · I-03/I-04 | Reembolsos y ajustes | `tienda_reembolsos`, `tienda_reembolso_lineas`, `tienda_ajustes_vendedor`, `tienda_ajuste_aplicaciones`, `tienda_movimientos_stock` | `tienda_reembolsar`, `tienda_reembolsar_total`, `tienda_reembolso_ejecutado`, `tienda_ajuste_saldo` | `store_finance.refund`, `adjust` | detalle del pedido → «Reembolsar» | R6-M11/M12; E2E-R 11-13 | VERIFICADO | Medio: método de redondeo (P-02) pendiente profesional |
| DR-47 · P04/P11 | Pedido multivendedor | `tienda_orden_vendedores` | `tienda_crear_orden`, `tienda_op_*`, `tienda_derivar_orden` | `store_orders.*` | carrito, confirmación, `orden.html`, detalle admin, app | R6-M01/M05/C31; E2E-R 4-9, 14 | VERIFICADO | Bajo |
| DR-48 · P16 · I-05/I-06 | Conciliación y justificantes | `tienda_conciliaciones`, `tienda_justificantes`, bucket `tienda-justificantes` | `tienda_conciliacion_registrar/anular`, `tienda_justificante_registrar/acceso`, `tienda_liquidacion_confirmar` | `store_finance.settle`, `receipts` | fila de liquidación | R6-M18/M19; E2E-R 10, 15-16 | VERIFICADO | Medio: quién asume la comisión (profesional) |
| DR-49 · P17 · I-06 | Autorización explícita | `admin_role_permissions`, `tienda_auditoria` | `tienda_exigir_financiero`, `tienda_permiso_explicito`, `tienda_mis_permisos_financieros` | todos `store_finance.*` | campo de motivo excepcional | R6-M20; E2E-R permisos | VERIFICADO | Bajo; acción del propietario: asignar permisos |
| DR-50 · I-08 | Informes | — | `tienda_dashboard`, `tienda_reporte` | `store_finance.view/export` | «Aportes y reportes» | R6-M23/M24; E2E-R 17 | VERIFICADO | Bajo; no son documentos fiscales |
| DR-51 | Preservar RC5 | legado | `tienda_clasificar_operacion` | `store_vendors.manage` | «Asignar vendedor» | escenario RC5→RC6 41/41; recuperación 17/17 | VERIFICADO | Bajo |
| P07/P13/P14 | Fórmulas | `tienda_orden_lineas` | `tienda_crear_orden` | — | — | CF 20/20; E2E-R 19 | VERIFICADO (sin cambios) | P-02 profesional |
| P09 · I-11 · DR-10 | Clasificación fiscal | — | — | — | — | — | **PENDIENTE** | Alto hasta dictamen profesional |

## 5. Distinciones exigidas (§40)
- **Decisiones aprobadas:** DR-01…DR-51, P01-P17 (`TIENDA-DECISIONES-APROBADAS.md`, `TIENDA-DECISIONES-FINANCIERAS-P01-P17.md`).
- **Implementación verificada:** §2-§4 de este informe (cada fila con prueba).
- **Procedimientos administrativos** (fuera del sistema): acuerdo con cada vendedor; cobro al comprador por el vendedor; la devolución
  del dinero al comprador la ejecuta el vendedor (el sistema solo la registra con «Marcar ejecutado»); custodia de los justificantes
  originales; revisión periódica de saldos. Ver `TIENDA-PROCEDIMIENTOS-FINANCIEROS-EXTERNOS.md` §RC6.
  - *Glosario I-07:* «entregada» = artículo entregado al comprador; «liquidado» = aporte recibido por MCP930.
- **Cuestiones fiscales pendientes:** ver §6.
- **Riesgos residuales:** ver `TIENDA-RC6-INFORME-FINAL.md` §29.

## 6. Cuestionario residual para el profesional contable (actualizado)
1. Clasificación del aporte (donación, comisión, cuota u otra) y documento que debe emitir MCP930 al recibirlo (DR-10, P09).
2. Método de redondeo (mitad lejos de cero) y redondeo por línea: ¿aceptable? (P-02, P14).
3. Reembolso parcial: ¿es correcto el reparto proporcional de ITBIS y aporte por fracción acumulada?
4. Crédito a favor del vendedor: ¿tratamiento contable de la compensación en liquidaciones futuras y su plazo máximo?
5. Recepción en EUR: tipo de cambio a usar para el registro (efectivo, de referencia u oficial) y tratamiento de la diferencia de cambio.
6. Comisiones bancarias: ¿quién las asume y cómo se registran?
7. Conservación: plazo y formato de custodia de justificantes y exportaciones.
