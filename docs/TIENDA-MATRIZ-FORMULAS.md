# Tienda Solidaria · Matriz de fórmulas (trazabilidad al código)

**Estado: PENDIENTE DE VALIDACIÓN CONTABLE EXTERNA (DR-10).** Fórmulas leídas del SQL real (RC1; sin cambios en RC2–RC4: migraciones idénticas, mismos hashes). Ninguna fue modificada.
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
