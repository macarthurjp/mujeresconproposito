# Tienda Solidaria · Matriz de fórmulas (trazabilidad al código)

**Estado: PENDIENTE DE VALIDACIÓN CONTABLE EXTERNA (DR-10).** Fórmulas leídas del SQL real (RC1; sin cambios en RC2–RC5: migraciones idénticas, mismos hashes). Ninguna fue modificada. §7 (2026-12-03) añade el orden completo de operaciones frente a las decisiones P01-P17.
Tipos: importes `numeric(12,2)`, porcentajes `numeric(5,2)`. Moneda: `tienda_config.moneda` (por defecto `DOP`).
Redondeo: `round(x, 2)` de PostgreSQL sobre `numeric` = mitad lejos de cero (con importes positivos, «mitad hacia arriba»).

## 1. Cálculo por línea — `tienda_crear_orden` (`supabase/migrations/20261202110000_tienda_solidaria_orders.sql`, l. 243-252)
| # | Concepto | Fórmula exacta en el código | Redondeo | Caso que lo prueba |
|---|---|---|---|---|
| F1 | Subtotal de línea | `l_sub := round(precio * cantidad, 2)` | 2 dec. | C03, C10 |
| F2 | Descuento de línea | `l_des := round(l_sub * descuento_pct / 100, 2)` | 2 dec. | C02, C11 |
| F3 | Venta neta (base) | `l_net := l_sub - l_des` | exacto | C02, C09 |
| F4 | ITBIS de línea | `l_itb := round(l_net * itbis_pct / 100, 2)` | 2 dec. | C04, C07, C12 |
| F5 | Total de línea | `l_net + l_itb` | exacto | todos |
| F6 | Aporte de línea | `l_apo := round(l_net * aporte_pct / 100, 2)` (base: neta **antes** de ITBIS) | 2 dec. | C05, C06, C08 |
| F7 | Agrupación | varias entradas de la misma variante se suman en **una** línea antes de calcular | — | C13 |
| F8 | Histórico | precio y % se copian a `tienda_orden_lineas`; cambios posteriores del artículo no alteran la orden | — | store_audit (finanzas) |

## 2. Totales de la orden (mismo archivo, l. 255-265)
| # | Concepto | Fórmula | Caso |
|---|---|---|---|
| F9 | Subtotal, descuento, neta, ITBIS, aporte | suma de las líneas **ya redondeadas** | C08, C12 |
| F10 | Total | `tot := net + itb` | todos |

## 3. Restricciones de datos (`20261202100000_tienda_solidaria_core.sql`)
| Campo | Regla |
|---|---|
| `precio` | ≥ 0, registrado **sin ITBIS** (`precios_sin_itbis` = true, obligatorio) |
| `descuento_pct` | 0 – 100 |
| `itbis_pct` | 0 – 100, por artículo (por defecto 18) |
| `aporte_pct` | > 0 y ≤ 100 (siempre hay aporte) |
| cantidad por línea | 1 – 50; 1 – 30 líneas por orden |

## 4. Estados y reconocimiento (`tienda_dashboard`/`tienda_reporte`, versión vigente en `20261203100000_tienda_reservas.sql`)
| # | Indicador | Fórmula (suma de líneas filtradas) | Caso |
|---|---|---|---|
| F11 | Ventas con pago pendiente | Σ total donde `estado_pago = 'pendiente'` y estado ∉ {cancelada, expirada} | C01-C13 |
| F12 | Ventas pagadas | Σ total donde `estado_pago = 'pagado'` (reembolsadas excluidas) | C14, C15, C20 |
| F13 | Descuentos / ITBIS | Σ donde estado ∉ {cancelada, expirada} | panel |
| F14 | Aporte estimado | Σ aporte con pago pendiente y estado ∉ {cancelada, expirada} | C01-C13 |
| F15 | Aporte confirmado | Σ aporte con `estado_pago = 'pagado'` | C14, C15, C20 |
| F16 | Pendiente de entregar | confirmado y **no** incluido en ninguna liquidación | C14, C20 |
| F17 | Entregado | Σ aporte de órdenes incluidas en liquidaciones (aunque luego se reembolsen) | C15, C18 |
| F18 | Ajustes por reembolso | Σ `tienda_ajustes.importe` (negativos), **sin** filtros de fecha | C18 |
| F19 | Tipo de aporte (reporte) | cancelada/expirada → «sin aporte» (0); pendiente → «estimado»; liquidada → «entregado»; si no → «confirmado»; reembolsada → importe 0 | todos |
| F20 | Filtro de periodo | `created_at` de la orden entre `desde` y `hasta` (incluido) | — |

## 5. Liquidación y reembolso
| # | Operación | Regla (función) |
|---|---|---|
| F21 | Liquidar | `tienda_liquidar`: solo órdenes pagadas, no reembolsadas, no liquidadas; importe = Σ `aporte_total`; > 0; bloqueo en orden estable (dos liquidaciones simultáneas no duplican) |
| F22 | Reembolso | `tienda_reembolsar_orden`: solo pagadas; estado → cancelada/reembolsado; si ya estaba liquidada, ajuste = −aporte liquidado; la liquidación no se reescribe |
| F23 | Expiración | `tienda_expirar_reservas`: pendientes vencidas → «expirada», libera inventario reservado |

## 6. Verificación
- Independiente: `casos_financieros.py` (20/20 casos, 9/9 indicadores del panel, 0 discrepancias) — ver `TIENDA-CASOS-FINANCIEROS.md`.
- Regresión: `store_audit.py` (54 comprobaciones, incluidas finanzas) y `TIENDA-VALIDACION-FINANCIERA.md`.

## 7. Orden completo de operaciones frente a P01-P17 (validación 2026-12-03, RC5 sin cambios)
Aritmética decimal exacta (`numeric` en PostgreSQL; `Decimal` con `ROUND_HALF_UP` en la verificación). «Sistema» = calculado y guardado
por RC5; «Externo» = **no** lo calcula RC5: se aplica en un procedimiento (`TIENDA-PROCEDIMIENTOS-FINANCIEROS-EXTERNOS.md`) y debe validarlo el profesional.

| Paso | # | Concepto | Fórmula | Redondeo | Dónde | Decisión | Verificado |
|---|---|---|---|---|---|---|---|
| 1 | F1 | Subtotal | `round(precio × cantidad, 2)` (precio sin ITBIS) | línea | Sistema | P13 | C03, D04 |
| 2 | F2 | Descuento | `round(subtotal × desc% / 100, 2)` | línea | Sistema | P13 | C02, D02, D04 |
| 3 | F3 | Base neta | `subtotal − descuento` | exacto | Sistema | P07, P13 | D06 |
| 4 | F4 | ITBIS | `round(neta × itbis% / 100, 2)` (tasa del artículo; 0 = exento) | línea | Sistema | P06, P13 | C04, D02 (0 %), D04 (16 %) |
| 5 | F5 | Total de línea | `neta + ITBIS` | exacto | Sistema | P13 | todos |
| 6 | F6 | Aporte | `round(neta × aporte% / 100, 2)` (antes de ITBIS) | línea | Sistema | P07, P08 | C05, C08, D07 |
| 7 | F9-F10 | Totales de la orden | Σ de líneas ya redondeadas; `total = neta + ITBIS` | — | Sistema | P14 | C08, D06 |
| 8 | F24 | Resto del vendedor | `total cobrado − aporte` (incluye el ITBIS que declara el vendedor) | exacto | **Externo** | P04, P06 | V-1: 1 824,44 − 288,45 = 1 535,99 |
| 9 | F15-F16 | Aporte devengado / pendiente | pagado → confirmado; no liquidado → pendiente de entregar | — | Sistema | P10 (difiere: no exige entrega) | P10-a, DASH |
| 10 | F25 | Aporte exigible | pagado **y** orden «entregada» y no liquidado | — | **Externo** (procedimiento E) | P10 | P10-b (el sistema no lo distingue) |
| 11 | F21 | Liquidación | Σ `aporte_total` de las órdenes elegidas; > 0; una orden una sola vez; fecha ≤ hoy | exacto | Sistema | P11, P17 | X04, X05, X06 |
| 12 | F22 | Reembolso total | antes de liquidar: aporte deja de contar, sin ajuste; después: ajuste = −aporte liquidado | exacto | Sistema | P12 | P12-a, P12-b, X03 |
| 13 | F26 | Reembolso parcial proporcional | `ajuste = −round(aporte_línea × neta_reembolsada / neta_línea, 2)`; Σ neta reembolsada ≤ neta de la línea | 2 dec. | **Externo** (procedimiento R; método a validar, R-09) | P12 | R-1: −62,81 × 167,49 / 502,48 = −20,94 |
| 14 | F27 | Liquidación neta de ajustes | `a recibir = Σ aportes liquidados − Σ ajustes pendientes del vendedor` | exacto | **Externo** (procedimiento C) | P12 | P12-c (el sistema no compensa) |
| 15 | F28 | Conciliación EUR | `EUR recibidos = EUR enviados − comisiones`; `tipo efectivo neto = DOP liquidados / EUR recibidos` | 4 dec. (tipo), 2 dec. (importes) | **Externo** (procedimiento M; R-11, R-12) | P16 | C-1: 185,00 − 4,70 = 180,30 EUR; 69,3289 DOP/EUR |

Notas: (1) F7 agrupa la misma variante repetida en una línea antes de redondear (D07: 2 × 0,25 → una línea de 0,50, aporte 0,05; dos
líneas darían 0,06). (2) Redondeo mitad lejos de cero: con importes positivos equivale a «mitad hacia arriba»; los ajustes negativos se
calculan como negación de un importe positivo ya redondeado.

## RC6 · fórmulas nuevas (las de línea no cambian)
| Concepto | Fórmula | Prueba |
|---|---|---|
| Reembolso por unidades u | m = total × u / cantidad (2 dec.; el último reembolso toma el resto exacto) | R6-M11 |
| Reparto del reembolso acumulado R | neta = round(neta_línea × R / total, 2); ITBIS = R − neta; descuento = round(desc × R / total, 2); aporte = round(aporte × neta / neta_línea, 2); monotonía por concepto | R6-M11; E2E-R 11 |
| Aporte vigente de una línea | aporte − aporte_reembolsado + aporte_reembolsado_ya_liquidado | R6-M23 |
| Neto de una liquidación | bruto exigible − créditos compensados (FIFO, mismo vendedor) | R6-M12; E2E-R 13 |
| Conciliación | equivalente_dop = round(bruto × TC, 2); neto_dop = round(neto × TC, 2); comisión_dop = round(comisión × TC, 2) (misma moneda) ; dif. cambio = round(bruto × (TC − TC_ref), 2) | R6-M18; E2E-R 15 |
| Recibido de una liquidación | Σ equivalente_dop de conciliaciones registradas (no anuladas) | R6-M18 |

## RC8 · moneda única y compensación simplificada (2026-12-07; las fórmulas de línea, pedido, reembolso y aporte NO cambian)
| Concepto | Fórmula vigente desde RC8 | Sustituye a | Prueba |
|---|---|---|---|
| Neto de una liquidación nueva | esperado = aporte_neto = bruto exigible (sin compensación automática) | bruto − créditos FIFO (RC6) | SA 14; E2E rc6 pasos 12-13 |
| Recibido | Σ importe de los cobros **validados** (en la moneda de la liquidación; tipo de cambio 1) | Σ equivalente_dop con tipo de cambio | SA RC6-M18, RC7-C04 |
| Comisión bancaria | se registra aparte; no reduce lo recibido | igual (sin conversión) | PW «cobro en moneda única» |
| Ajustes autorizados | Σ regularizaciones aprobadas de tipo `diferencia` + `credito_aplicado` | solo `diferencia` (RC7) | SA 14, M12 |
| Pendiente | max(esperado − recibido − ajustes, 0) | max(esperado − validado − regularizado, 0) | SA RC7-C01…C03 |
| Exceso | max(recibido + ajustes − esperado, 0); nunca es aporte; se trata con `exceso_devolucion` o `exceso_credito` | max(validado − esperado, 0) | SA RC8-M02, RC7-C02 |
| Crédito aplicado | importe ≤ min(pendiente, crédito disponible de la misma moneda); consumo del más antiguo al más reciente | consumo FIFO automático al preparar | SA RC6-C31 §6, RC8-M02 |
| Conservación de créditos | crédito disponible tras cerrar = inicial − aplicado + exceso convertido en crédito | — | SA RC8-M02 |
| Cierre | pendiente = 0 y exceso sin tratar = 0, sin cobros ni ajustes por resolver | igual | SA 14, M12; EST |

**Nota (2026-12-03, DEC-Q6):** las fórmulas no cambian. Por decisión del propietario, el «importe recibido» que entra en L2 es **lo
acreditado** a MCP930 y la comisión bancaria la asume el vendedor; ver `TIENDA-CIERRE-DOCUMENTAL-DR10.md` (incompatibilidad I-1).
