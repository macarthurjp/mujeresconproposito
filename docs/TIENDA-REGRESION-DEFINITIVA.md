# Tienda Solidaria · Regresión definitiva sobre RC4 (2026-12-03, DR-33)

Código probado: **RC4 `910f324b6e0dd2a74d6ff7a400ba25bdecdff648`** (árbol limpio salvo documentación sin código).

## 1. Entornos
| Entorno | Uso | Aislamiento |
|---|---|---|
| PostgreSQL 17 temporal (127.0.0.1:55440, solo TCP, datos en el scratchpad, eliminado al final) | Modos emulación y baseline | Clúster propio de la sesión |
| **Instancia desechable** `mcp930-regresion-rc4` (`~/mcp930-regresion-rc4b`, API 56321, DB 56322) creada con `local_up.sh` desde el baseline real + 7 migraciones | Suites destructivas (`store_audit`, `rbac_audit`), suite real, E2E real, rollback | Proyecto Docker propio; sin evidencias; detenida al final (3 volúmenes conservados) |
| Staging Docker `mcp930-tienda-staging-local` | Solo pruebas NO destructivas (iOS nativo, comprobaciones de seguridad) | Nunca se vació: la guarda de `validar_todo` bloquea `store_audit`/`rbac_audit` contra Staging |

Para crear la instancia desechable hubo que liberar un rango de red de Docker (todos ocupados, casi todos por MatMax): se aplicó
`supabase stop --project-id mcp930-devocional-isolated` a una instancia de pruebas **de MCP930** detenida desde el 29-11
(contenedores detenidos y red eliminados; **sus 3 volúmenes conservados**; se recrea con `supabase start`).

## 2. `validar_todo --modo todo` — 19 PASS / 0 FAIL / 0 BLOCKED · **722 pruebas**
| Paso | Entorno | Resultado | RC1 |
|---|---|---|---|
| Lógica móvil (node) | unitaria | 24 | 24 |
| Componentes (jest-expo) | componente | 8 | 8 |
| TypeScript / Lint móvil | estática | PASS / PASS (0 errores) | PASS |
| Edge (Deno) | simulada | **25** (+2 `site.test.ts`) | 23 |
| Volcado / local_up / reconciliación / baseline | sintética | 18 / 16 / 12 / 11 | igual |
| store_audit emulada · baseline real · **Supabase real** | 3 entornos | 54 · 54 · **54** | 54 ×3 |
| rbac_audit emulada · baseline real · **Supabase real** | 3 entornos | 107 · 107 · **107** | 107 ×3 |
| Escenario B (actualización sobre baseline real) | baseline | 18 | 18 |
| Web Playwright (red simulada) | e2e | 54 | 54 |
| Casos financieros DOP / panel | Supabase real | 20 (+9 indicadores dentro del paso) | 20 |
| Suite real (Auth, PostgREST, Storage, Edge, cron) | Supabase real | 33 | 33 |
| **Total** | | **722** | 720 |

Evidencia: `~/MCP930-respaldos-tienda/20261203-085514-cierre-rc4/regresion-rc4.{json,md,log}`.

## 3. Pruebas fuera del orquestador (no se suman al total)
| Prueba | Resultado |
|---|---|
| E2E web real (`tienda-real.spec.js`) en la instancia desechable | 5/5. Total de ejecuciones en la jornada: 9, con 7 pasadas; 2 fallos intermitentes, ver F-RC4-2 |
| Rollback completo (desechable, 27 órdenes sintéticas) | Guarda bloquea sin autorización (sin cambios); con autorización: 0 tablas/funciones/permisos/cron de la tienda; restricciones restauradas; re-aplicación OK; luego real-local **4/4 (214)** |
| iOS nativo (simulador «MCP930 QA», compilación RC1 reutilizada) contra Staging RC4 | Compra **MCP-2026-000786** (590,00); notificaciones comprador + administración creadas (F-BRV-1 verificado en el flujo móvil); 0 peticiones a `*.supabase.co` |
| Seguridad dirigida (Staging) | 27 SECURITY DEFINER con `search_path` fijo; `anon` solo ejecuta 3 RPC públicas y no tiene privilegios sobre tablas; RLS en 13/13 tablas (22 políticas); columnas `token_publico`/`idempotency_key` ocultas; 16 permisos |
| PostgREST 409 | Duplicado → 23505; clave foránea → 23503 (motiva F-RC4-1) |
| `npm audit` móvil | 0 críticas/altas (antes 1 crítica `cross-spawn`) |

## 4. Defectos
| ID | Severidad | Descripción | Estado |
|---|---|---|---|
| F-RC4-1 | Baja | El alta de la notificación de administración trataba **cualquier** 409 como «ya existe», también una violación de clave foránea (23503) | Corregido en RC4 (solo 23505) |
| F-RC4-2 | Baja (fiabilidad de prueba) | E2E real: 2 fallos intermitentes en la primera ejecución tras cambiar de entorno (paso «administración: confirmar pago…», ~40 s); no reproducido en 5 arranques en frío posteriores; Playwright borró el detalle | **Abierto**, causa raíz no determinada. No se relajó la prueba. Siguiente vez: `--reporter=list` + guardar `test-results` |
| F-RC4-3 | Baja (prueba) | Maestro `02-compra` exigía ver la Taza sin desplazarse; el catálogo de Staging acumula artículos sintéticos | Corregido: la prueba usa el buscador |
| SEC cross-spawn | Crítica (solo Windows, herramientas) | GHSA-ghv9-86vm-4v8m | Corregido en RC4 (7.1.2; solo cambia ese paquete en el lockfile) |

## 5. Comando exacto (instancia desechable)
```
PATH=/opt/homebrew/opt/postgresql@17/bin:$PATH PGHOST=127.0.0.1 PGPORT=55440 PGUSER=postgres \
SUPABASE_WORKDIR=$HOME/mcp930-regresion-rc4b BASELINE=$HOME/MCP930-volcado/baseline-20261130100000.sql CORTE=20261130100000 \
python3 supabase/scripts/validar_todo.py --modo todo --json regresion.json --md regresion.md
```
El PostgreSQL 17 temporal se arranca con `initdb -U postgres -A trust` y
`pg_ctl -o "-p 55440 -c listen_addresses=127.0.0.1 -c unix_socket_directories=''"`.

## 6. RC5 (2026-12-03)
`validar_todo --modo todo` sobre `2608169` (instancia desechable): **19/19 PASS, 723** (722 + 1 prueba de regresión F-RC4-2 en la web
simulada: 55). Estabilidad del E2E real: `TIENDA-ESTABILIDAD-F-RC4-2.md`. F-RC4-2 **cerrado**.
