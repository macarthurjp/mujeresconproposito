# Tienda Solidaria · Matriz de trazabilidad (fase 2)

Leyenda: PASS = verificado con ejecución real local (BD/navegador simulado/unit); PARTIAL = parte verificada; NOT TESTED = sin ejecución; BLOCKED = requiere entorno que no existe. Un type-check por sí solo nunca es PASS.

| Área | Requisito | Estado | Evidencia / pendiente |
|---|---|---|---|
| Artículos | CRUD, estados, imágenes máx., variantes | PASS (BD, web admin mock) | store_audit 1–10; tienda-admin.spec |
| Artículos | Admin móvil crear/editar/imágenes | NOT TESTED (no implementado) | propuesta en PARIDAD |
| Inventario | Reserva/consolida/libera/reposición, sin sobreventa | PASS (BD) | P2-1…P2-4 |
| Inventario | Vencimiento de reservas | NOT IMPLEMENTED (pendiente aprobación) | DECISIONES-PENDIENTES |
| Órdenes | Crear, idempotencia, Turnstile, freno | PASS (BD + web mock) · BLOCKED (Turnstile/Edge real) | P2-7, tienda.spec |
| Órdenes | Estados, doble confirmar/cancelar, carrera | PASS (BD) | P2-3, P2-4 |
| Finanzas | ITBIS/descuento/aporte, liquidación única, reembolso | PASS (BD, unit) | P2-5, P2-6, tienda-pure.test |
| Finanzas | Redondeo fiscal aceptado | PARTIAL: decisión contable pendiente | |
| Permisos | 16 permisos, RLS, grants, search_path | PASS (BD local) · BLOCKED `rbac_audit.py` | P2-8; procedimiento en STAGING |
| Permisos | UI según rol | PASS (web mock) | tienda-admin.spec |
| Comprador | Flujo completo, PDF, enlace seguro | PASS (web mock) · PARTIAL en app (sin simulador) | tienda.spec |
| Comprador | Offline, precio cambiado, agotado a mitad | PARTIAL / NOT TESTED en navegador real | |
| WhatsApp | Enlace y mensaje exactos, solo con WhatsApp | PASS (web unit-browser, app unit) | tienda.spec, tienda-pure.test |
| Correos | Cola, sin duplicados, fallo no pierde orden | PASS (BD) · BLOCKED Brevo real | P2-10 |
| PDF | Leyendas, sin aporte al comprador | PASS (unit app, web mock) | |
| Excel | Export real local | PASS (descarga .xlsx válida) | tienda-admin.spec |
| Dependencias | SheetJS CDN → local fijado | PASS | assets/vendor |
| Móvil | tsc, lint, unit, expo export | PASS (iOS/Android simulador NOT TESTED) | |
| Regresión | form-fallback-token, app-verify, auth, sitio | PASS (site.spec 26) · Edge real BLOCKED | |
| Staging | Remoto | BLOCKED (sin proyecto) | procedimiento en STAGING |

## Comparación con las 78 pruebas iniciales
| Suite | Inicial | Ahora |
|---|---|---|
| BD | 31 | 41 |
| Web pública | 8 | 9 |
| Web admin | 13 | 13 (export ahora real) |
| Sitio | 26 | 26 |
| App unitarias | 0 | 6 |
| **Total** | **78** | **95** |

## Fase 3
| Lote | Resultado | Evidencia |
|---|---|---|
| 3A Expiración de reservas | Implementado; BD y web PASS | `store_audit_phase3.py` P3-1..10, `tienda-admin.spec.js` |
| 3B Admin de artículos en app | Implementado; unit/componente PASS; dispositivo NOT TESTED | `mobile/tests`, `__tests__` |
| 3C WhatsApp | PASS web (test wa.me); app por pruebas de lógica | `tienda.spec.js` |
| 3D Reportes/config | PASS web; app solo lectura | `tienda-admin.spec.js` |
| 3E Validación financiera | Técnica PASS; contable PENDIENTE | `TIENDA-VALIDACION-FINANCIERA.md` |
| 3F Docker/Supabase local | BLOCKED (registros 403); emulación nativa | `TIENDA-SUPABASE-LOCAL.md` |
| 3G RBAC | 107/107 PASS (emulado) | `rbac_audit.py` |
| 3H Edge Functions | Deno 6/6 PASS simulado; Brevo PARTIAL | `submit-store-order/index.test.ts` |
| 3I/3J Integral y regresión | PASS donde se indica en el informe final | `TIENDA-INFORME-FINAL-FASE3.md` |

## 4A-R
| Requisito | Evidencia | Estado |
|---|---|---|
| Orquestador de validación | `validar_todo.py` | Hecho (unit/emulación); real-local BLOQUEADO |
| Volcado estructural | `volcado_estructural.sh`, `selftest_volcado.py` | Preparado, probado sintético; sin ejecutar en producción |
| Supabase local | `local_up.sh`, `selftest_local_up.py` | Preparado, sin Docker real |
| Reconciliación | `comparar_esquemas.py`, `migraciones_aplicadas.py`, `selftest_reconciliacion.py` | Herramienta lista; reconciliación real pendiente |
| Edge | `index.test.ts` (6) | Emulado (mocks) |
| Imágenes huérfanas | `tienda-admin.js` + 2 pruebas | Corregido |
| Móvil | `TIENDA-CHECKLIST-MOVIL.md` | NOT TESTED en dispositivo |

## 4A-R (continuación, 2026-12-02, en el computador del propietario)
| Requisito | Evidencia | Estado |
|---|---|---|
| Volcado estructural de producción | `~/MCP930-volcado/MANIFEST.txt` (fuera del repo) | **Hecho** (lectura, APTO) |
| Reconciliación del baseline (DR-13) | `TIENDA-RECONCILIACION-BASELINE.md`, `comparar_esquemas.py` | **Hecho en local** (PG17 + shim); pendiente en Supabase real |
| Instalación nueva con baseline real | `build_full.sh BASELINE=… CORTE=…`, `validar_todo --modo baseline` | **PASS**: store 53/53, RBAC 107/107 |
| Privilegios del baseline (F-4AR-2) | `preparar_baseline.py`, `selftest_baseline.py` 10/10 | Corregido |
| Detección de datos en volcados (F-4AR-3) | `revisar_volcado.py`, `selftest_volcado.py` 18/18 | Corregido |
| Datos de referencia (F-4AR-4) | `seed_referencia.sql` | Hecho (bucket a verificar) |
| Supabase local real (F-4AR-5) | `local_up.sh`, `selftest_local_up.py` 13/13 | Diseño corregido; **BLOCKED por disco** |
| Web e2e en máquina nueva | `tests/preparar-deps-web.sh` | 54/54 |
| Orquestador | `validar_todo.py --modo todo` | 14 PASS, 0 FAIL, 1 BLOCKED; 465 pruebas superadas |

## Fase 4A-FINAL (2026-12-02)
| Requisito | Evidencia | Estado |
|---|---|---|
| Espacio y protección de proyectos | `TIENDA-LIMPIEZA-ALMACENAMIENTO.md`, `TIENDA-PROTECCION-PROYECTOS-MATMAX.md` | Hecho (13 GB; 0 volúmenes/imágenes/redes ajenas eliminadas) |
| GitHub / visibilidad (DR-18) | `TIENDA-AUDITORIA-GITHUB.md` | Repo sigue público (riesgo para Pages); push pendiente |
| Bucket (DR-20) | metadatos | Confirmado público, sin límites |
| Supabase local real: Auth, PostgREST, Storage, Edge, cron | `real_local_suite.py` 30/30 | **PASS** |
| RBAC real | `rbac_audit.py` 107/107 (re-ejecutable) | **PASS** |
| Tienda real (BD) | `store_audit.py` 53/53 | **PASS** |
| Instalación limpia / actualización | `local_up.sh` / `escenario_actualizacion.py` 18/18 | **PASS** |
| Extensiones en el baseline (F-4AR-6) | `preparar_baseline.py --extensiones`, `selftest_baseline` 11/11 | Corregido |
| E2E por interfaz contra Supabase real | — | NOT TESTED (partes cubiertas por separado) |

## Fase 4A-CLOSE + 4B (2026-12-02)
| Requisito | Evidencia | Estado |
|---|---|---|
| Preservación privada | `TIENDA-PRESERVACION-GITHUB-PRIVADO.md` | GO |
| Flujo web real | `tests/tienda-real.spec.js` 4/4 ×3 | PASS |
| Actualización en Supabase real | `escenario_actualizacion.py` (DB_B_URL) 20/20 | PASS |
| F-4F-1..4 | `TIENDA-CIERRE-DEFINITIVO-FASE4A.md` | Corregidos |
| Staging | `TIENDA-STAGING-COSTES.md` | BLOQUEADO |

## Fase final (2026-12-02)
| Requisito | Evidencia | Estado |
|---|---|---|
| DR-25 Staging Docker definitivo | `TIENDA-STAGING-DOCKER.md` | GO |
| DR-26 iOS nativo | `TIENDA-VALIDACION-IOS.md` (build local, compra real en simulador) | GO CON SALVEDADES |
| DR-26 Android nativo | `TIENDA-VALIDACION-ANDROID.md` | BLOCKED (disco) |
| DR-27 Brevo / Turnstile | `TIENDA-INTEGRACIONES-ESTADO-FINAL.md`, `email.test.ts` 8/8 | GO CON SALVEDADES (envío y widget reales bloqueados) |
| DR-28 Dossier contable | `TIENDA-DOSSIER-CONTABLE.md`, `TIENDA-CASOS-FINANCIEROS.md` (20/20, 9/9), `TIENDA-MATRIZ-FORMULAS.md`, `TIENDA-CUESTIONARIO-CONTABLE.md` | Entregado; DR-10 PENDIENTE |
| DR-29 Rollback | `tienda_solidaria_completa.down.sql`, `TIENDA-PLAN-ROLLBACK.md` (esquema idéntico, 0 diferencias) | PASS (sintético) |
| DR-29 RC1 / auditoría | `TIENDA-RELEASE-CANDIDATE.md`, `TIENDA-AUDITORIA-FINAL.md` | Hecho |

## RC4 (2026-12-03)
| Requisito / decisión | Código | Prueba |
|---|---|---|
| DR-30 estado real de los correos | `tienda-admin.js` (estado «aceptada por Brevo» + aviso) | Playwright 54/54; procedimiento operativo |
| F-RC4-1 409 solo 23505 | `send-store-notifications/index.ts` | Verificación PostgREST 23505/23503; suite real 33 |
| SEC cross-spawn | `mobile/package-lock.json` | `npm audit` 0 críticas/altas; tsc/jest OK |
| DR-33 regresión | — | `validar_todo --modo todo` 19/19, 722 |
