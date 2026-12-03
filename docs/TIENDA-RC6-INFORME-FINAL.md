# Tienda Solidaria · RC6 · Informe final (§45)

Fecha: 2026-12-03 · Rama privada `feature/tienda-solidaria` · **Producción: NO-GO** (sin autorización expresa; DR-10 pendiente).

## 1. Resumen ejecutivo
RC6 añade a la tienda:
- vendedores;
- pedidos con varios vendedores, con pago, entrega, cancelación y liquidación independientes por vendedor;
- exigibilidad del aporte forzada en la base de datos (solo lo pagado **y** entregado);
- reembolsos parciales y créditos a favor del vendedor con compensación FIFO;
- liquidaciones por vendedor y conciliación DOP/EUR con justificantes privados;
- permisos financieros explícitos, con la intervención del superadministrador auditada;
- nueve informes exportables.

Las fórmulas aprobadas no cambian.

Todo se validó contra una instancia Supabase Docker desechable y real (Auth, PostgREST, Storage, Edge, base de datos) además de las pilas emuladas:
- regresión completa **20/20 pasos, 828 pruebas**;
- E2E web real multivendedor **15/15**, con los 19 pasos del directivo y casos negativos y de permisos;
- campaña de estabilidad **20/20 recorridos consecutivos (400/400 pruebas) con 5 arranques en frío**;
- recuperación **17/17**.

La prueba real encontró **5 defectos que la emulación no veía** (§14). Todos están corregidos y cubiertos por pruebas.

RC6 es **candidata web técnicamente aceptable**. El lanzamiento sigue bloqueado por DR-10 (profesional contable) y por las autorizaciones del propietario.

## 2. Estado inicial y final
| | Inicial (RC5 `2608169`) | Final (RC6 `558d9359467fbc3756d7e630c29d500b045b0858`) |
|---|---|---|
| Vendedor | No existía (I-01) | Módulo completo (DR-44) |
| Exigibilidad | Liquidable al pagar (I-02) | Pagado **y** entregado, forzado en el backend (DR-45) |
| Reembolso | Solo total (I-03) | Parcial (líneas, unidades, importe), múltiple o total (DR-46) |
| Conciliación EUR / justificante | No (I-05/I-06) | Sí, privada y obligatoria (DR-48) |
| Regresión `--modo todo` | 19/19, 723 pruebas | **20/20, 828 pruebas** |

## 3. Arquitectura implementada
- **Pedido:** un pedido (`tienda_ordenes`) contiene N operaciones (`tienda_orden_vendedores`, una por vendedor, con instantánea de nombre, teléfono e instrucciones). Las líneas apuntan a su operación. El estado del pedido se deriva de sus operaciones.
- **Liquidación:** cada liquidación de vendedor tiene ítems (operaciones exigibles), aplicaciones de ajustes (FIFO) y conciliaciones con justificantes.
- **Escrituras:** toda escritura pasa por funciones `SECURITY DEFINER` con permisos y auditoría. Las tablas no admiten escritura directa ni borrado.
- **Interfaces:**
  - **Web:** tienda (carrito agrupado, confirmación por operación, `orden.html`) y administración (operaciones, reembolsos, vendedores, liquidaciones, conciliación, justificantes, informes).
  - **Edge:** respuesta con las operaciones (sin aporte) y correos agrupados por vendedor.
  - **App:** catálogo, carrito y operaciones; el resto, en la web.

## 4. Decisiones DR-40…DR-51
Registradas y trazadas en `TIENDA-DECISIONES-APROBADAS.md` §«Fase RC6»: todas implementadas o respetadas.

## 5. Compatibilidad P01-P17
`TIENDA-INFORME-VALIDACION-CONTABLE-RC6.md` §2:
- **Compatibles:** las 8 reglas que en RC5 diferían (P03, P04, P06, P10, P11, P12, P16 y P17); P10 y P17 además forzadas en el backend.
- **Para el profesional:** P09 (clasificación) y el método de redondeo de P14.

## 6. I-01…I-11
I-01…I-10 **resueltos** y I-11 (DR-10) **pendiente**: `TIENDA-INFORME-VALIDACION-CONTABLE-RC6.md` §3.

## 7. Migraciones nuevas (incrementales; ninguna de RC5 modificada)
`20261205100000_tienda_rc6_vendedores`, `20261205110000_tienda_rc6_operaciones`, `20261205120000_tienda_rc6_finanzas`,
`20261205130000_tienda_rc6_reporte_volatil` (corrección D-RC6-1). Rollback generado: `supabase/rollbacks/tienda_rc6.down.sql`.

## 8. Tablas y funciones
- **11 tablas nuevas:**
  - vendedores y operaciones: `tienda_vendedores`, `tienda_orden_vendedores`;
  - reembolsos y ajustes: `tienda_reembolsos`, `tienda_reembolso_lineas`, `tienda_movimientos_stock`, `tienda_ajustes_vendedor`, `tienda_ajuste_aplicaciones`;
  - liquidación y conciliación: `tienda_liquidaciones_vendedor`, `tienda_liquidacion_items`, `tienda_conciliaciones`, `tienda_justificantes`.
- **Columnas nuevas:** `vendedor_id` en artículos; en líneas, la operación y los importes reembolsados.
- **Funciones:** 54 creadas o redefinidas (lista en `TIENDA-RC6-CRITERIOS-Y-TRAZABILIDAD.md` §2). `tienda_liquidar` (RC5) queda inutilizada porque eludiría DR-45.

## 9. Permisos y seguridad
Ver `TIENDA-RC6-SEGURIDAD.md`:
- **Controles:** todos en PASS. RLS en todas las tablas; `anon` solo puede usar 3 funciones públicas; no hay escritura directa; `search_path` fijado en todas las funciones `SECURITY DEFINER`; bucket privado.
- **Permisos nuevos:** `store_vendors.view/manage`, `store_finance.refund/prepare/settle/receipts/adjust`.
- **Pruebas de permisos:** `rbac_audit` 107/107 en las pilas emulada, baseline real y Supabase real.

## 10. Funcionalidades web
- **Tienda:**
  - vendedor en la tarjeta y el detalle;
  - carrito agrupado por vendedor, con aviso multivendedor;
  - confirmación con una referencia por vendedor;
  - PDF y `orden.html` por operación, sin aporte.
- **Administración:**
  - pestaña Vendedores;
  - vendedor obligatorio en los artículos, con asignación de artículos históricos;
  - tarjetas por operación (pago, estados, entrega, cancelación, reembolso, «Marcar ejecutado», justificantes);
  - liquidaciones por vendedor (preparar, conciliar DOP/EUR, adjuntar, confirmar, descartar, anular);
  - 9 informes con exportación Excel/PDF;
  - campo de intervención excepcional (DR-49).

## 11. Funcionalidades móviles (§27)
- **Tienda:** vendedor en catálogo y detalle, carrito agrupado y operaciones al confirmar.
- **Administración:** acciones por operación (pago, estado, entrega, cancelación) y selector de vendedor en el artículo.
- **Solo web:** reembolsos, liquidaciones, conciliación, justificantes, vendedores, permisos y exportaciones; la app enlaza a la web.
- **Pruebas:** node 28, jest 8, `tsc` y lint sin errores.
- **Sin validar en dispositivos:** sin compilación nativa en RC6.

## 12. Resultados financieros
- `casos_financieros` **20/20** y dashboard **9/9**, en las pilas emulada y real.
- E2E paso 19: todos los importes iguales al cálculo independiente en céntimos:
  - pedido 4.414,00;
  - operaciones 2.714,00, 1.700,00 y 2.242,00;
  - aportes 320,00, 510,00 y 235,00;
  - reembolso 1.062,00, con ITBIS 162,00 y aporte 135,00;
  - crédito de 135,00 compensado → neto 100,00;
  - 1,60 EUR × 62,5 = 100,00 DOP; neto 96,88; comisión 3,13;
  - saldos por vendedor en 0.
- RC5: las 39 comprobaciones de decisiones dan **39/39** sobre la base RC5 restaurada, así que la referencia RC5 se conserva. En RC6 esas conductas quedan sustituidas por DR-45/46 y cubiertas por R6-M09/M11/M12 y CF.

## 13. Pruebas ejecutadas (finales)
| Suite | Resultado |
|---|---|
| `validar_todo --modo todo` (emulada + baseline real + web simulada + Supabase real) | **20/20 pasos, 828 pruebas** |
| `store_audit` (RC5 54 + RC6 12) | 66/66 (emulada y real) |
| `rbac_audit` | 107/107 (emulada, baseline real, real) |
| E2E real RC6 / RC5 | 15/15 · 5/5 |
| Playwright simulado (admin 36 · tienda 12 · sitio 26) | 74/74 |
| Deno (Edge) | 36 |
| Escenarios RC5→RC6 / actualización / recuperación Docker | 41/41 · 18/18 · 17/17 |
| Decisiones RC5 sobre base RC5 | 39/39 |
| Móvil node / jest / tsc / lint | 28 · 8 · limpio · 0 errores |

Ninguna prueba se eliminó ni se relajó. Ejecuciones fallidas durante la fase (todas por defectos reales o de prueba, corregidos y reejecutados): ver §14.

## 14. Defectos detectados
| ID | Defecto | Dónde se vio | Severidad |
|---|---|---|---|
| D-RC6-1 | `tienda_reporte` STABLE con auditoría → toda exportación web fallaba vía PostgREST («read-only transaction») | E2E real paso 17 | Alta |
| D-RC6-2 | Render tardío de una pestaña sobrescribía la pestaña actual (finanzas sobre «Órdenes») | E2E real pasos 15-16 | Media |
| D-RC6-3 | Avisos antes de recargar (liquidación, vendedores, artículos), patrón F-RC4-2 | Análisis de D-RC6-2 | Media |
| D-RC6-4 | Detalle del pedido obsoleto tras «Marcar ejecutado» o adjuntar un justificante de reembolso | E2E real | Baja |
| D-RC6-5 | Rollback RC6 bloqueado por `storage.protect_delete` en Supabase real | Recuperación Docker | Media (herramienta) |
| D-RC6-6 | Prueba M19 con supuestos no válidos en Supabase real | Real-local | Prueba |
| D-RC6-7 | `rbac_audit`: aislamiento (super admins residuales de un E2E previo) — 1 fallo aislado reproducido con el respaldo | Real-local | Prueba |
| (anterior) | Diálogo cerrado con × dejaba la administración bloqueada; envío de reembolso ignorado | PW | Media |

## 15. Defectos corregidos
Todos los de §14, con su prueba:
- D-RC6-1: migración `20261205130000` + RC6-M24.
- D-RC6-2: turno de pintado + prueba de regresión, que falla con el código anterior y pasa con el nuevo.
- D-RC6-3 y D-RC6-4: aviso tras recargar; el E2E real lo exige.
- D-RC6-5: `storage.allow_delete_query` local a la transacción; recuperación 17/17.
- D-RC6-6 y D-RC6-7: pruebas corregidas sin rebajar lo que exigen.

## 16. Defectos pendientes
Ninguno abierto en web ni backend.

Observación: en una de las 3 ejecuciones de real-local, el paso RBAC salió BLOCKED porque la comprobación de requisitos `supabase status` devolvió error de forma transitoria. No es un fallo de prueba; se documenta y no se reintenta automáticamente.

## 17. Concurrencia
- **RC6-C31:**
  - última unidad;
  - reintentos idempotentes;
  - pagos, reembolsos, liquidaciones y compensaciones simultáneos;
  - pago contra expiración, en 3 rondas.
- **E2E real:** 8 pedidos simultáneos por 3 unidades → exactamente 3, sin sobreventa; además, doble clic en confirmar → un solo pedido.

## 18. Pruebas E2E
`tests/tienda-real-rc6.spec.js`: los 19 pasos del directivo, más estos casos.

| Tipo | Casos |
|---|---|
| Negativos | vendedor sin nombre; artículo sin vendedor (interfaz y API); borrado de vendedor; liquidar B sin pagar ni entregar; cruce de vendedores (×2); confirmar sin conciliación; confirmar sin justificante; archivo no admitido; reembolso sin líneas; reembolso con exceso de unidades |
| Permisos | usuario de consulta (interfaz y 7 operaciones de API, incluidas la subida y la lectura de justificantes); anónimo; superadministrador sin permiso (sin motivo, motivo corto, motivo válido auditado) |

## 19. Campaña de estabilidad
`supabase/scripts/campana_estabilidad_rc6.sh`:
- **Recorrido:** `tienda-real.spec.js` + `tienda-real-rc6.spec.js` (20 pruebas).
- **Resultado:** **20/20 recorridos consecutivos, 400/400 pruebas, 0 fallos, 0 reintentos.**
- **Arranques en frío:** 5 (recorridos 1, 5, 9, 13 y 17; 33-50 s cada uno).
- **Duración por recorrido:** 59-100 s (media 67 s).

Verificado sin avisos prematuros, estados obsoletos, doble envío, botones bloqueados ni acciones perdidas: las pruebas esperan el aviso nuevo de cada acción y el estado en la base.

## 20. Actualización y recuperación
Ver `TIENDA-PLAN-ROLLBACK.md` §RC6. Los cinco aspectos se verificaron en Docker desechable con 17/17:
- actualización RC5→RC6;
- fallo controlado y reaplicación;
- respaldo y restauración, conservando las operaciones RC6;
- rollback, que se niega si hay datos RC6;
- restauración del código RC5 (54/54).

## 21. Almacenamiento
- **Disco:** 12 GiB libres (98 % usado).
- **Limpiezas:** ninguna global (sin `prune`); los volúmenes se conservan.
- **Android:** sin compilación nativa (requiere ≥ 25 GB).

## 22. MatMax
6 contenedores en ejecución, sin cambios. No se detuvieron, consultaron ni modificaron; solo se contaron los nombres.

## 23. Evidencias y respaldos
Todo fuera del repositorio y con datos sintéticos, en `~/mcp930-regresion-rc4b/informe/rc6/`:
- `pre-rc6.dump` (respaldo previo a RC6);
- `recuperacion/` (`rc6-en-uso.dump` y registros);
- `estabilidad/` (`resultados.jsonl` y un registro por recorrido);
- informes `real-local-final*` y `todo-final.*`;
- `casos-decisiones-rc5-sobre-rc5.md`.

## 24. SHA funcional RC6
**`558d9359467fbc3756d7e630c29d500b045b0858`**. Commits de RC6: `375d355` (base de datos), `ba688b4` (web, móvil y notificaciones), `3e7909c`, `c9ca203`, `558d935` (correcciones de la validación real).

## 25. SHA documental
Commit(s) posteriores a `558d935` que solo tocan `docs/`. Comprobación: `git diff --stat 558d935 HEAD -- . ':!docs'` → vacío.

## 26. Push privado
Solo a `macarthurjp/mcp930-development` (privado, Actions desactivado), rama `feature/tienda-solidaria`, tras verificar el diff, `git diff --check` y la auditoría de secretos. La igualdad local/remoto consta en la sesión de entrega.

## 27. Acciones pendientes del propietario
Ver `TIENDA-ACCIONES-PENDIENTES-PROPIETARIO.md`:
- asignar los permisos financieros explícitos;
- entregar el informe contable RC6 y el cuestionario al profesional (DR-10);
- C-1/C-2;
- revisión de Brevo (DR-43, aplazada);
- revocar la clave Brevo de Staging;
- autorizaciones de producción.

## 28. Acciones pendientes del profesional contable
Responder el cuestionario residual (`TIENDA-INFORME-VALIDACION-CONTABLE-RC6.md` §6): clasificación del aporte, redondeo, reparto proporcional del reembolso, créditos a favor del vendedor, tipo de cambio, comisiones y conservación.

## 29. Riesgos residuales
| Riesgo | Nivel | Mitigación |
|---|---|---|
| DR-10 sin dictamen fiscal | Alto (bloquea el lanzamiento) | Profesional contable |
| Permisos financieros sin asignar → todo pasa por intervención excepcional del superadmin | Medio | Acción del propietario |
| Tratamiento de comisiones y tipo de cambio sin decidir | Medio | Cuestionario §6 |
| Apps publicadas con versión anterior (C-1/C-2) | Medio | Sin OTA; permisos solo desde la web |
| URL firmada de justificante reenviable durante 60 s | Bajo | Aceptado |
| Validación nativa iOS/Android no realizada en RC6 | Medio (solo móvil) | Fases M1-M4 |

## 30. Tiempo real invertido
Fase RC6: de 2026-12-03 10:15 UTC a ~12:45 UTC (≈ 2 h 30 min de reloj, con trabajo continuo, incluida la campaña de estabilidad de ~25 min).

## Veredictos
| Área | Veredicto | Motivo |
|---|---|---|
| Backend | **GO** | 828 pruebas; real-local 4/4; recuperación 17/17 |
| Base de datos | **GO** | Migraciones incrementales; actualización y rollback verificados |
| Seguridad | **GO CON SALVEDADES** | Controles en PASS; falta asignar los permisos explícitos (acción del propietario) |
| Vendedores | **GO** | R6-M21; E2E real |
| Pedidos multivendedor | **GO** | R6-M01/M05/C31; E2E real; estabilidad 20/20 |
| Reembolsos | **GO CON SALVEDADES** | Verificados; reparto proporcional pendiente de confirmación profesional |
| Liquidaciones | **GO** | DR-45 forzado; FIFO; justificante obligatorio |
| Conciliación | **GO CON SALVEDADES** | Implementada; tratamiento de comisiones y TC pendiente profesional |
| Informes | **GO CON SALVEDADES** | Coherentes y exportables (D-RC6-1 corregido); no son documentos fiscales |
| Web | **GO** | PW 74/74; E2E real 20/20 × 20 recorridos |
| Aplicación iOS | **NOT TESTED** | Lógica y tipos verificados; sin compilación ni dispositivo en RC6 |
| Aplicación Android | **BLOCKED** | Almacenamiento insuficiente para compilar (≥ 25 GB) |
| Preparación financiera | **BLOCKED** | DR-10 (profesional contable) |
| Preparación para lanzamiento web | **BLOCKED** | Candidata técnicamente aceptable; faltan DR-10, respaldo de producción y autorización |
| Producción | **NO-GO** | Sin autorización expresa |
