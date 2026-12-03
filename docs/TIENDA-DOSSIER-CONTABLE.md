# Tienda Solidaria · Dossier contable

> **Histórico.** Para enviar al profesional usar `TIENDA-DOSSIER-CONTABLE-DEFINITIVO-ES.md` / `-FR.md` (2026-12-03).

**Estado: PENDIENTE DE VALIDACIÓN CONTABLE EXTERNA (DR-10).** Este dossier describe cómo calcula y clasifica el sistema.
No es una opinión contable ni fiscal y no declara cumplimiento normativo. Producción: **NO-GO** hasta la firma del cuestionario.
**Actualización 2026-12-03 (RC5, sin cambios funcionales):** el propietario aprobó 17 reglas de negocio (P01-P17). §9 consolida qué es
decisión, qué está implementado y verificado, qué requiere validación profesional, qué difiere y qué se cubre con procedimientos
externos. §2-§8 se conservan como historial; donde §2-§3 describen la tienda como venta propia de la comunidad, prevalece §9
(artículos de **vendedores externos**, P03).

## 1. Contenido del dossier
| Documento | Para qué |
|---|---|
| `TIENDA-DOSSIER-CONTABLE.md` (este) | Visión general, ciclo de vida, controles, observaciones |
| `TIENDA-MATRIZ-FORMULAS.md` | Cada fórmula con su línea exacta de código (F1-F23) y orden completo de operaciones (§7, F24-F28 externas) |
| `TIENDA-CASOS-FINANCIEROS.md` | 20 casos + 39 comprobaciones P01-P17 calculados por el sistema real y verificados de forma independiente |
| `TIENDA-CUESTIONARIO-CONTABLE.md` | 17 preguntas originales + anexo R-01…R-16 para responder y firmar |
| `TIENDA-RESUMEN-CONTABLE.md` | Resumen breve anterior (Fase 4A), sigue vigente |
| `TIENDA-DECISIONES-FINANCIERAS-P01-P17.md` | Matriz de las 17 decisiones del propietario, compatibilidad con RC5, registro de riesgos, DR propuestas (2026-12-03) |
| `TIENDA-PROCEDIMIENTOS-FINANCIEROS-EXTERNOS.md` | Procedimientos A, V, E, R, C, M, L, F y glosario (2026-12-03) |
| `TIENDA-INFORME-VALIDACION-CONTABLE-RC5.md` | Informe ejecutivo de esta fase (2026-12-03) |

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

## 9. Consolidación P01-P17 (2026-12-03 · RC5 `2608169`, congelada)
Detalle y evidencia en `TIENDA-DECISIONES-FINANCIERAS-P01-P17.md`. Pruebas: 39/39 + 20/20 + 9/9 (local, sintético, ROLLBACK).

### 9.1 Decisiones aprobadas por el propietario (reglas de negocio, no validación fiscal)
P01 entidad sin fines de lucro · P02 constituida en Luxemburgo (forma jurídica según estatutos) · P03 artículos de vendedores externos ·
P04 el vendedor cobra el total y entrega después el aporte · P05 mercado inicial RD · P06 cada vendedor es responsable fiscal; MCP930
calcula con la tasa de ITBIS de cada producto · P07 aporte sobre precio tras descuento y antes de ITBIS · P08 porcentaje obligatorio,
por artículo, pactado · P09 aporte obligatorio por acuerdo, destinado a actividades; clasificación pendiente · P10 exigible con pedido
pagado y entregado · P11 frecuencia de liquidación flexible por vendedor · P12 reembolsos totales/parciales proporcionales; ajuste a favor
del vendedor si ya se liquidó; historial · P13 precios sin ITBIS, descuento antes del impuesto · P14 redondeo por línea y suma · P15 el
vendedor emite comprobantes; MCP930 solo confirmaciones sin validez fiscal ni de pago · P16 DOP; EUR con tipo efectivo, comisiones e
importe recibido documentados · P17 solo personas con permiso financiero confirman liquidaciones tras verificar justificante e importe.

### 9.2 Implementación técnica verificada
| Verificado y conforme | Evidencia |
|---|---|
| Orden de cálculo y redondeo (P07, P13, P14), incluidos exento, 16 %/18 %, descuentos, límites y agrupación de variantes | 28 órdenes sintéticas al céntimo |
| Aporte obligatorio por artículo, histórico congelado (P08) | `aporte_pct > 0`; auditoría de cambios |
| Textos «no es factura fiscal ni comprobante de pago» en web, app, PDF y exportación (P15) | 6 ubicaciones en código |
| Liquidación solo con `store_finance.settle`; sin escritura directa, ni modificación ni anulación, ni siquiera super admin; auditoría (P17) | X04-X20, E04, E05 |
| Reembolso total antes/después de liquidar, ajuste vinculado, sin duplicados, historial (P12 total) | P12-a/b, X01-X03 |

### 9.3 Pendiente de validación profesional (DR-10 sigue abierta)
Clasificación del aporte (R-01) · actividad económica de una entidad sin fines de lucro (R-02) · obligaciones en Luxemburgo (R-03) y en
RD (R-04) · responsabilidades fiscales del vendedor (R-05) · tratamiento del ITBIS (R-06) · método de redondeo (R-07, P-02) ·
reconocimiento del ingreso (R-08) · reembolsos parciales y ajustes (R-09, R-10) · transferencias internacionales, diferencias de cambio y
comisiones (R-11…R-13) · documentación soporte (R-14) · conservación de registros (R-15, P-17) · confirmaciones (R-16). Más las preguntas
originales sin decisión del propietario: P-02, P-06, P-07, P-09, P-14, P-15, P-17.

### 9.4 Diferencias funcionales (RC5 frente a las decisiones)
| ID | Diferencia | Decisiones | Clasificación |
|---|---|---|---|
| I-01 | Sin modelo de vendedor ni liquidación por vendedor; órdenes multivendedor indivisibles | P03, P04, P06, P11 | BW sin DR-44; PE con DR-44 A |
| I-02 | Se puede liquidar una orden pagada no entregada; no hay estado «exigible» | P10 | PE · MF |
| I-03 | Sin reembolso parcial | P12 | PE · MF |
| I-04 | Ajustes no compensados en la liquidación siguiente | P12 | PE |
| I-05 | Sin EUR, tipo de cambio, comisiones ni importe recibido | P16 | PE |
| I-06 | Justificante no adjunto; importe recibido no verificado; super admin puede liquidar | P17 | PE |
| I-07 | «Aporte entregado» ≠ orden «Entregada» | P10 | PE · MF |
| I-08 | Exportación por orden sin líneas, vendedor, liquidaciones ni ajustes | P06, P12 | PE · MF |
| I-09 | La app reproduce I-02…I-06 | P10, P12, P17 | NM |
Ninguna se corrige en RC5 (congelada; cambios funcionales solo con aprobación expresa y un RC nuevo).

### 9.5 Procedimientos administrativos externos
A (acuerdo de aporte), V (libro por vendedor), E (liquidar solo entregadas), R (reembolso parcial), C (compensación de ajustes),
M (conciliación EUR), L (verificación del justificante, cuatro ojos), F (comprobantes del vendedor): `TIENDA-PROCEDIMIENTOS-FINANCIEROS-EXTERNOS.md`.

### 9.6 Cierre de DR-10 (sin cambios respecto a §8)
Entregar al profesional: este dossier, la matriz de fórmulas, los casos, el cuestionario con su anexo, la matriz P01-P17 y los
procedimientos. DR-10 solo pasa a «VALIDADO» con ambas firmas (P-01…P-17 y anexo). Esta fase **no** simula ni sustituye esa validación.

## RC6 (2026-12-03)
Vendedores, operaciones por vendedor, exigibilidad forzada (pagado **y** entregado), reembolsos parciales, créditos a favor del vendedor
con compensación FIFO, liquidaciones por vendedor, conciliación DOP/EUR y justificantes privados. Fórmulas de línea **sin cambios**.
Estado contable vigente: `TIENDA-INFORME-VALIDACION-CONTABLE-RC6.md` (P01-P17, I-01…I-11, matriz y cuestionario residual).
DR-10 sigue **PENDIENTE**: nada de esto es una validación fiscal.
