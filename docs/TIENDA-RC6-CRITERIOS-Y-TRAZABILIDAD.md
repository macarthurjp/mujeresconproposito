# Tienda Solidaria · RC6 · Criterios de aceptación y matriz de trazabilidad

Rama privada `feature/tienda-solidaria`. Producción: **NO-GO** (DR-10 y clasificación fiscal pendientes; despliegue no autorizado).
Leyenda de pruebas: **SA** = `store_audit` (PostgreSQL emulado y Supabase real), **R6-xx** = prueba `RC6-xx` de `store_audit_rc6.py`,
**CF** = `casos_financieros.py`, **E2E-R** = `tests/tienda-real-rc6.spec.js` (Supabase Docker real), **E2E-R5** = `tests/tienda-real.spec.js`,
**PW** = Playwright con red simulada (`tienda-admin.spec.js`, `tienda.spec.js`), **DENO** = pruebas de Edge, **MOV** = pruebas móviles (node/jest).

## 1. Criterios de aceptación RC6
| # | Criterio | Estado |
|---|---|---|
| CA-01 | Vendedores: alta, edición, activación/desactivación con motivo; sin borrado físico; sin portal | CUMPLE (R6-M21, E2E-R paso 1, PW) |
| CA-02 | Ningún artículo publicable sin vendedor activo; artículos históricos asignables de forma segura y auditada | CUMPLE (R6-M21, E2E-R pasos 2-3, PW «artículos sin vendedor») |
| CA-03 | Carrito único; una operación por vendedor con instantánea (nombre, teléfono, instrucciones) y referencia `PEDIDO-Vnnnn` | CUMPLE (R6-M01, E2E-R pasos 4-6) |
| CA-04 | Pago, entrega, cancelación y expiración independientes por operación; estado del pedido derivado | CUMPLE (R6-M05, E2E-R pasos 7-9, 14) |
| CA-05 | Reservas atómicas, sin sobreventa; expiración independiente | CUMPLE (R6-C31, E2E-R5 concurrencia 8→3) |
| CA-06 | Solo se liquida lo pagado y entregado, del mismo vendedor y no incluido antes (backend) | CUMPLE (R6-M09, E2E-R pasos 9-10) |
| CA-07 | Fórmulas aprobadas sin cambios | CUMPLE (CF 20/20, dashboard 9/9; E2E-R paso 19 frente a cálculo independiente) |
| CA-08 | Reembolsos por línea, unidades, importe, múltiples y total; tratamiento de inventario | CUMPLE (R6-M11, E2E-R paso 11, PW) |
| CA-09 | Ajustes: reducción antes de liquidar; crédito tras liquidar; compensación FIFO; nunca entre vendedores | CUMPLE (R6-M12, E2E-R pasos 11-13) |
| CA-10 | Liquidaciones por vendedor: preparar, conciliar, confirmar, descartar; inmutables una vez confirmadas | CUMPLE (R6-M09/M12/M18, E2E-R pasos 10, 13, 15) |
| CA-11 | Conciliación DOP/EUR con tipo de cambio, comisión y diferencia de cambio separada; el aporte en DOP no cambia | CUMPLE (R6-M18, E2E-R paso 15: 1,60 EUR × 62,5 = 100,00 DOP; neto 96,88; comisión 3,13) |
| CA-12 | Justificantes privados obligatorios para confirmar una liquidación con neto > 0 | CUMPLE (R6-M19, E2E-R pasos 10, 15-16) |
| CA-13 | Permisos explícitos; superadministrador solo con motivo auditado | CUMPLE (R6-M20, E2E-R permisos) |
| CA-14 | Auditoría de cada acción sensible (incluidas exportaciones y consultas de justificantes) | CUMPLE (E2E-R paso 18: 12 tipos de acción) |
| CA-15 | Panel e informes: totales coherentes entre línea, operación, vendedor y pedido; 9 informes; Excel/PDF desde la web; Excel sin fórmulas | CUMPLE (R6-M23, E2E-R paso 17, PW §24) |
| CA-16 | Notificaciones multivendedor; el comprador nunca ve el aporte; sin envíos reales | CUMPLE (DENO `plantillas.test.ts`, `submit-store-order` RC6) |
| CA-17 | Web de administración integrada en el diseño actual | CUMPLE (PW 36/36) |
| CA-18 | Móvil adaptado; configuración, finanzas y exportaciones solo en la web | CUMPLE (MOV; ver §3) |
| CA-19 | Migraciones incrementales; actualización desde RC5 sin pérdida | CUMPLE (`escenario_rc5_rc6.py` 41/41, `escenario_actualizacion.py` 18/18, actualización real RC5→RC6) |
| CA-20 | Regresión completa (RC5 + RC6) sin pruebas eliminadas | CUMPLE (ver `TIENDA-RC6-INFORME-FINAL.md`) |
| CA-21 | ≥ 20 recorridos E2E críticos consecutivos con ≥ 5 arranques en frío, sin reintentos | ver `TIENDA-RC6-INFORME-FINAL.md` §Estabilidad |
| CA-22 | Recuperación verificada en Docker desechable (actualización, fallo controlado, respaldo, código, reaplicación) | ver `TIENDA-PLAN-ROLLBACK.md` §RC6 |

## 2. Matriz de trazabilidad (directiva RC6 → implementación → pruebas)
| § | Requisito | Implementación | Pruebas |
|---|---|---|---|
| 6-7 | Vendedores | `20261205100000_tienda_rc6_vendedores.sql` (`tienda_vendedores`, `tienda_vendedor_guardar`, `tienda_vendedor_activar`, `tienda_vendedores_opciones`); pestaña «Vendedores» | R6-M21, E2E-R 1, PW |
| 8 | Artículo ↔ vendedor | `tienda_validar_vendedor_articulo`, `tienda_articulos_sin_vendedor`, `tienda_asignar_vendedor_articulo`; selector en el editor (web y móvil) | R6-M21, E2E-R 2-3, PW, MOV |
| 9-12 | Pedido multivendedor, estado derivado, instantáneas, checkout por WhatsApp sin pasarela | `20261205110000_tienda_rc6_operaciones.sql` (`tienda_orden_vendedores`, `tienda_crear_orden`, `tienda_derivar_orden`, `tienda_op_*`); `tienda.js`, `orden.html`, `carrito.tsx` | R6-M01, R6-M05, R6-C31, E2E-R 4-9, PW, MOV |
| 13 | Exigibilidad en backend | `tienda_op_exigible`, `tienda_op_no_liquidable`, `tienda_liquidables`, `tienda_liquidar` inutilizada | R6-M09, E2E-R 9-10 |
| 14 | Fórmulas sin cambios | Cálculo por línea intacto; reembolsos por fracción acumulada sin redondeo nuevo de las fórmulas | CF, E2E-R 19 |
| 15-16 | Reembolsos y stock | `20261205120000_tienda_rc6_finanzas.sql` (`tienda_reembolsar`, `tienda_reembolsar_total`, `tienda_reembolso_ejecutado`, `tienda_movimientos_stock`) | R6-M11, E2E-R 11 |
| 17 | Ajustes y compensación FIFO | `tienda_ajustes_vendedor`, `tienda_ajuste_aplicaciones`, `tienda_ajuste_saldo`, `tienda_validar_aplicacion` | R6-M12, E2E-R 11-13 |
| 18 | Liquidaciones por vendedor | `tienda_liquidaciones_vendedor`, `tienda_liquidacion_items`, `tienda_liquidacion_preparar/confirmar/descartar`, `tienda_liq_inmutable` | R6-M09/M12, E2E-R 10, 13, 15 |
| 19 | Conciliación DOP/EUR | `tienda_conciliaciones`, `tienda_conciliacion_registrar/anular`, `tienda_conc_inmutable` | R6-M18, E2E-R 15 |
| 20 | Justificantes privados | bucket `tienda-justificantes`, `tienda_justificantes`, `tienda_justificante_registrar/acceso` | R6-M19, E2E-R 10, 15-16 |
| 21 | Permisos | catálogo `store_vendors.*`, `store_finance.*`; `tienda_exigir_financiero`, `tienda_permiso_explicito`, `tienda_mis_permisos_financieros`; `roles-admin.js` | R6-M20, rbac_audit 107/107, E2E-R permisos |
| 22 | Auditoría | `tienda_auditar` en cada función; `acceso_excepcional` | E2E-R 18, R6-M21 |
| 23-24 | Panel e informes; Excel/PDF; inyección de fórmulas | `tienda_dashboard`, `tienda_reporte(p_tipo)` (volátil, D-RC6-1); `celdaSegura` | R6-M23, R6-M24, E2E-R 17, PW |
| 25 | Notificaciones | `send-store-notifications/plantillas.ts`; respuesta de `submit-store-order` con `operaciones` sin aporte | DENO 36, E2E-R 12 |
| 26 | Administración web | `tienda-admin.js` (operaciones, reembolsos, liquidaciones, conciliación, justificantes, vendedores, informes) | PW 36/36, E2E-R |
| 27 | Móvil | `src/app/admin/tienda.tsx`, `tienda-articulo.tsx`, `src/app/tienda/*`, `src/lib/tienda-*.ts` | MOV node 28 + jest 8, `tsc` |
| 28 | Migraciones incrementales | `20261205100000`…`20261205130000`; rollback generado `supabase/rollbacks/tienda_rc6.down.sql` | escenarios RC5→RC6, `generar_rollback_rc6.py --comprobar` |
| 29 | Seguridad | `TIENDA-RC6-SEGURIDAD.md` | consultas de catálogo, R6-M19/M20/M24 |
| 30 | Matriz financiera | `TIENDA-CASOS-FINANCIEROS.md`, CF | CF 20/20; E2E-R 19 |
| 31 | Concurrencia | bloqueos por operación, `SKIP LOCKED` en expiración, idempotencia | R6-C31; E2E-R5 (8 simultáneas → 3) |
| 32 | E2E web real (19 pasos + negativos y permisos) | `tests/tienda-real-rc6.spec.js` | 15/15 |
| 33 | Regresión completa | `validar_todo.py` (todo + real-local), Playwright, Deno, móvil | ver informe final |
| 34 | Estabilidad | `supabase/scripts/campana_estabilidad_rc6.sh` | ver informe final |
| 35 | Rollback y recuperación | `TIENDA-PLAN-ROLLBACK.md` §RC6 | ver informe final |

## 3. Alcance móvil (§27, decisión de RC6)
La app muestra el vendedor en el catálogo y el detalle, agrupa el carrito por vendedor, lista las operaciones al confirmar y, en
administración, permite por operación: confirmar pago, cambiar estado, entregar y cancelar. **Solo en la web:** reembolsos, liquidaciones,
conciliación, justificantes, alta/edición de vendedores, permisos (DR-40), configuración y exportaciones. La app enlaza a la
administración web para esas tareas. No se publica nada (sin OTA, sin tiendas, sin compilaciones remotas).

## 4. Compatibilidad RC5
Pedidos de RC5: se convierten en una operación «legado» por pedido sin cambiar importes; la clasificación de su vendedor es manual,
auditada y no altera importes (`tienda_clasificar_operacion`). Las liquidaciones y ajustes de RC5 se conservan y se muestran como
historial («Entregado con el sistema anterior»). `tienda_liquidar` (RC5) queda inutilizable porque eludiría DR-45.
