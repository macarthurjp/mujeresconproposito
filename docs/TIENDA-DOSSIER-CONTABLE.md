# Tienda Solidaria · Dossier contable

**Estado: PENDIENTE DE VALIDACIÓN CONTABLE EXTERNA (DR-10).** Este dossier describe cómo calcula y clasifica el sistema.
No es una opinión contable ni fiscal y no declara cumplimiento normativo. Producción: **NO-GO** hasta la firma del cuestionario.

## 1. Contenido del dossier
| Documento | Para qué |
|---|---|
| `TIENDA-DOSSIER-CONTABLE.md` (este) | Visión general, ciclo de vida, controles, observaciones |
| `TIENDA-MATRIZ-FORMULAS.md` | Cada fórmula con su línea exacta de código (F1-F23) |
| `TIENDA-CASOS-FINANCIEROS.md` | 20 casos en DOP calculados por el sistema real y verificados de forma independiente |
| `TIENDA-CUESTIONARIO-CONTABLE.md` | 17 preguntas para responder y firmar |
| `TIENDA-RESUMEN-CONTABLE.md` | Resumen breve anterior (Fase 4A), sigue vigente |

## 2. Qué es la Tienda Solidaria (en términos contables)
- Venta de artículos de la comunidad. Pago **fuera del sistema** (transferencia u otro medio); administración lo confirma manualmente.
- De cada venta neta, un porcentaje (aporte, > 0 %) se destina a la comunidad y se **liquida** (entrega) por lotes.
- Moneda única: DOP. Precios registrados **sin ITBIS**; el ITBIS se suma sobre la venta neta.
- **Sin facturación fiscal** (sin NCF / e-CF). El PDF de la orden indica que no es factura.

## 3. Ciclo de vida y efecto contable
| Paso | Quién | Efecto en inventario | Efecto en importes |
|---|---|---|---|
| Orden creada (`recibida`) | Comprador (web/app) | Unidades **reservadas** | Venta y aporte **proyectados** (estimado) |
| Pago confirmado | Admin con permiso | Reserva → salida definitiva | Venta **pagada**; aporte **confirmado** |
| En proceso / completada / entregada | Admin | — | Sin cambio de importes |
| Cancelada (pago pendiente) | Admin | Reserva liberada | Sale de todos los totales |
| Expirada (reserva vencida) | Tarea programada | Reserva liberada | Sale de todos los totales |
| Reembolsada (pago confirmado) | Admin con dos permisos | Opcional: reponer unidades | Venta y aporte anulados; si ya estaba liquidada → **ajuste negativo** |
| Liquidación | Admin con permiso «settle» | — | Aportes confirmados pasan a **entregados** (una orden solo una vez) |

## 4. Controles existentes (verificados por pruebas)
| Control | Evidencia |
|---|---|
| Precios recalculados en el servidor (el navegador/app no envía importes) | `tienda_crear_orden`; store_audit |
| Histórico congelado: cambios de precio/porcentaje no alteran órdenes ya creadas | store_audit (finanzas) |
| Una orden no puede liquidarse dos veces; liquidaciones simultáneas no se duplican | store_audit, prueba de concurrencia |
| Sin sobreventa: 8 órdenes simultáneas sobre 3 unidades → exactamente 3 | E2E real en staging |
| Idempotencia: reintento de la misma orden no crea duplicado | E2E real y store_audit |
| Permisos separados: ver, confirmar pago, cancelar, entregar, liquidar, exportar | rbac_audit 107/107 |
| Auditoría de cada operación (quién, cuándo, importe) | `tienda_auditoria` |
| Los compradores nunca ven el aporte | `tienda_orden_publica` no lo devuelve |

## 5. Verificación numérica
`casos_financieros.py` en staging Docker: **20/20 casos y 9/9 indicadores del panel coinciden** con un cálculo independiente
(Decimal), 0 discrepancias. Cubre: descuentos, exento, aporte 1 % y 100 %, redondeo en la mitad, redondeo por línea, descuento
100 %, importe alto (5,9 M DOP), orden mixta 16 %/18 %, variantes duplicadas, pago, liquidación, cancelación, reembolso antes y
después de liquidar, expiración y entrega.

## 6. Observaciones para el profesional (no son defectos; las fórmulas no se han cambiado)
| ID | Observación | Pregunta |
|---|---|---|
| O-1 | Redondeo por línea: puede diferir hasta 0,005 DOP por línea del redondeo sobre el total | P-01 |
| O-2 | «Aporte entregado» conserva el importe de órdenes reembolsadas tras liquidar; el neto se obtiene sumando los ajustes | P-05 |
| O-3 | Los filtros de periodo usan la fecha de la orden, no la del pago | P-06 |
| O-4 | El total de ajustes del panel no se filtra por periodo | P-07 |
| O-5 | Se admiten descuentos del 100 % (orden de total 0) | P-09 |
| O-6 | El tipo de ITBIS es libre por artículo (0-100) | P-10 |
| O-7 | No se emite comprobante fiscal | P-11 |

## 7. Formatos
PDF y hoja de cálculo del dossier: **no generados** para no añadir dependencias pesadas. Los documentos Markdown se pueden
imprimir a PDF desde cualquier visor. El sistema ya exporta Excel (.xlsx) y PDF de los reportes de ventas/aportes desde
«Aportes y reportes» (probado en E2E real).

## 8. Qué se necesita para cerrar DR-10
1. Entregar este dossier y el cuestionario al profesional contable.
2. Recibir el cuestionario firmado.
3. Si hay cambios: decisión aprobada del propietario → cambio de fórmulas en una fase nueva, con nuevas pruebas y nuevo RC.
4. Solo entonces DR-10 puede pasar a «VALIDADO» y la validación contable a GO.
