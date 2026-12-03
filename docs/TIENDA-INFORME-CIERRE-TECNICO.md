# Tienda Solidaria · Informe de cierre técnico definitivo (2026-12-03)

**RC4 `910f324b6e0dd2a74d6ff7a400ba25bdecdff648`** · rama `feature/tienda-solidaria` (repo privado `mcp930-development`) · **Producción: NO-GO**.

## 1. Pruebas
| Bloque | Entorno | Resultado | Evidencia |
|---|---|---|---|
| Regresión integral `validar_todo --modo todo` | PG17 temporal + instancia desechable | **19/19 PASS · 722** | `TIENDA-REGRESION-DEFINITIVA.md` |
| RBAC | emulado · baseline · Supabase real | 107 · 107 · 107 | ídem |
| Tienda (store_audit) | emulado · baseline · Supabase real | 54 · 54 · 54 | ídem |
| Suite real (Auth/PostgREST/Storage/Edge/cron) | Supabase real | 33 | ídem |
| Casos financieros + indicadores del panel | Supabase real | 20 (+9) | `TIENDA-CASOS-FINANCIEROS.md` |
| Web Playwright | red simulada | 54 | ídem |
| E2E web real | instancia desechable | 5/5 (F-RC4-2 intermitente) | ídem |
| Migraciones + rollback + re-aplicación | instancia desechable | PASS; luego 4/4 (214) | `TIENDA-PLAN-ROLLBACK.md` |
| Turnstile real web (humano) | Staging | PASS (000596, 000740; RC2) | `TIENDA-TURNSTILE-PRUEBA-HUMANA.md` |
| Turnstile real nativo | — | NOT TESTED (clic humano pendiente) | — |
| Brevo real | Staging | 7/7 entregados (RC3); lógica RC4 re-verificada | `TIENDA-BREVO-VALIDACION.md` |
| iOS simulador (compilación reutilizada) | Staging RC4 | PASS · orden **000786** | `TIENDA-VALIDACION-IOS.md` |
| iPhone físico | — | BLOCKED (no disponible) | — |
| Android emulador / físico | — | BLOCKED (disco) / NOT TESTED | `TIENDA-ALMACENAMIENTO-CIERRE.md` |
| Seguridad dirigida | Staging | PASS | `TIENDA-AUDITORIA-FINAL.md` |
| `npm audit` móvil | — | 0 críticas/altas | — |

## 2. Cambios RC3 → RC4
F-RC4-1 (409 solo 23505), DR-30 (texto del panel), `cross-spawn` 7.1.2. Después de RC4: solo documentación y la prueba Maestro (F-RC4-3).

## 3. Veredictos independientes
| # | Área | Veredicto |
|---|---|---|
| 1 | Staging Docker como preproducción | GO |
| 2 | Base de datos y migraciones | GO |
| 3 | Seguridad y permisos (RBAC, RLS, columnas) | GO |
| 4 | Edge Functions | GO |
| 5 | Web comprador | GO |
| 6 | Web administración | GO |
| 7 | App iOS simulador | GO CON SALVEDADES |
| 8 | App iOS iPhone físico | BLOCKED |
| 9 | App Android emulador | BLOCKED |
| 10 | App Android físico | NOT TESTED |
| 11 | Paridad web/móvil | GO CON SALVEDADES |
| 12 | Turnstile web | GO |
| 13 | Turnstile nativo | GO CON SALVEDADES (clave de prueba OK; real sin clic humano) |
| 14 | Brevo | GO CON SALVEDADES (DR-30 manual) |
| 15 | Procedimiento operativo Brevo | GO |
| 16 | Cálculo financiero (técnico) | GO |
| 17 | Validación contable (DR-10) | BLOCKED |
| 18 | Concurrencia, inventario e idempotencia | GO |
| 19 | Rollback | GO CON SALVEDADES (probado fuera de Cloud) |
| 20 | Respaldo de producción | NOT TESTED |
| 21 | Regresión definitiva | GO CON SALVEDADES (F-RC4-2) |
| 22 | Dependencias / seguridad de cadena | GO CON SALVEDADES (17 moderadas, 1 baja) |
| 23 | Almacenamiento | GO CON SALVEDADES (Android sin espacio) |
| 24 | Respaldos de código y Staging | GO |
| 25 | Documentación y trazabilidad | GO |
| 26 | Release Candidate RC4 | GO CON SALVEDADES |
| 27 | Producción | **NO-GO** |

## 4. Acciones del propietario
Tabla única en `TIENDA-ACCIONES-PENDIENTES-PROPIETARIO.md`.

## 5. Estabilización web RC5 (2026-12-03, DR-34…DR-39) — veredictos vigentes
RC5 `260816978aae1f0f436e3e668f5e43e2145cf03b`.

| Ámbito | Veredicto | Evidencia |
|---|---|---|
| F-RC4-2 | GO | Causa raíz demostrada (a) + b, c, d; determinista antes 8/8 fallan, después 8/8 pasan; campaña final 20/20 (`TIENDA-ESTABILIDAD-F-RC4-2.md`) |
| Estabilidad web | GO CON SALVEDADES | 20/20 final, pero 4 fallos en campañas intermedias (todos con causa corregida); el Docker local puede ralentizarse |
| Seguridad Staging | GO | Todas las publicaciones en 127.0.0.1 (configuración + `lsof`), LAN rechazada, verificado en Staging y desechable |
| Acceso temporal dispositivos | GO CON SALVEDADES | Probado contra la IP del propio Mac; falta probarlo con un teléfono real |
| Historial de migraciones | GO | Ninguna migración histórica modificada; política DR-36 documentada |
| Tabla antigua de roles | GO | Sin referencias en código ni scripts; no consultada |
| Compatibilidad aplicaciones existentes | GO CON SALVEDADES | Contratos reales 51/51, cambios aditivos, tienda cerrada por defecto; controles C-1 y C-2; sin el binario exacto publicado (se usó el código) |
| Estrategia web primero | GO | W1-W3 / M1-M4 documentadas; sin ejecutar |
| Brevo | GO CON SALVEDADES | DR-30 vigente; panel distingue «aceptada por Brevo»; sin envíos reales en esta fase |
| Clave Brevo Staging | BLOCKED | Ya innecesaria; la revocación requiere a la propietaria en el panel de Brevo |
| Regresión dirigida | GO | Campañas E2E, prueba de regresión, aislamiento, contratos |
| Regresión integral | GO | 19/19 PASS, 723 sobre RC5 |
| Release Candidate | GO CON SALVEDADES | RC5 candidata técnica web |
| Preservación Git | GO | Repo privado, Actions desactivado, push solo a `feature/tienda-solidaria` |
| Protección MatMax | GO | 6 contenedores en marcha todo el tiempo; nada detenido ni consultado |
| Preparación técnica web | GO CON SALVEDADES | Pendientes humanos A1-A3 y D1 |
| Validación contable | BLOCKED | DR-10 |
| Respaldo producción | NOT TESTED | Requiere autorización (D1) |
| Aceptación móvil | NOT TESTED | Turnstile nativo, iPhone, Android (no bloquean la web) |
| Producción | **NO-GO** | Sin autorización ni criterios satisfechos |

## 6. Validación contable y financiera de RC5 frente a P01-P17 (2026-12-03) — veredictos vigentes
RC5 sin cambios funcionales. Informe: `TIENDA-INFORME-VALIDACION-CONTABLE-RC5.md`.

| Ámbito | Veredicto | Evidencia |
|---|---|---|
| Cálculo financiero frente a P07/P13/P14 | GO | 28 órdenes sintéticas al céntimo (39/39 + 20/20 + 9/9) |
| Permisos financieros (P17) | GO CON SALVEDADES | X04-X20 denegados; justificante y super admin: procedimiento L |
| Compatibilidad con las 17 decisiones | GO CON SALVEDADES | 6 compatibles, 7 parciales, 2 no compatibles (P03, P12 parcial), 3 no aplican |
| Modelo de vendedor (P03) | BLOCKED | Pendiente DR-44 (propietario) |
| Preparación financiera web | BLOCKED | DR-10, DR-44, procedimientos A5 |
| Validación contable (DR-10) | BLOCKED | Cuestionario + anexo R-01…R-16 sin firmar |
| Producción | **NO-GO** | Sin autorización |
