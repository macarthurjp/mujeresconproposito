# MCP930 · Inventario del hallazgo F-3F-1 (baseline) — Fase 4A

Fecha: 2026-12-02. Análisis local, sin acceso a producción. Evidencia: escaneo reproducible descrito abajo.

## 1. Conclusión
`supabase-schema.sql` es una **instantánea del estado posterior a `20260905130000`**, no un punto de partida anterior a las migraciones. Las 21 migraciones previas a `20261114120000` suponen además un **esquema histórico (prehistoria) que no está en el repositorio**. Por eso:
- Instalación limpia solo con migraciones → falla (faltan `unirse`, `galeria`, `eventos`, `user_roles`, `current_user_role()`, `is_super_admin()`).
- `supabase-schema.sql` + todas las migraciones → falla (4 migraciones ya aplicadas dentro de la instantánea).
- `supabase-schema.sql` + migraciones desde `20261114120000` → funciona (así se construyó `mcp_full`).
No se modificó ninguna migración histórica ni se propone hacerlo.

## 2. Escaneo (21 migraciones < 20261114120000)
| Escenario | OK | FAIL |
|---|---|---|
| A) solo capa Supabase (sin baseline) | 4 | 17 |
| B) capa + `supabase-schema.sql` | 17 | 4 |

Fallos en A: ausencia de `public.unirse` (5), `public.galeria` (1), `public.eventos` (1), `public.user_roles` (6), `public.devocionales` (4), `current_user_role()` (1), `is_super_admin()` (1).
Fallos en B (la instantánea ya contiene el resultado): `20260831130000_add_application_roles` y `20260831150000_add_revoked_role` y `20260903140000_add_editor_role_and_policies` y `20260904100000_add_composable_permissions` (esperan la columna `user_roles.role`, que la instantánea ya reemplazó por `roles[]`) y `20260903120000_add_devocionales` (política ya existente).
→ Diagnóstico: **las migraciones previas no son re-aplicables sobre la instantánea**; son historial. Para instalaciones nuevas deben omitirse (la instantánea las sustituye) y para producción ya están aplicadas.

## 3. Inventario de diferencias
| # | Elemento | Tipo | Naturaleza | Acción |
|---|---|---|---|---|
| 1 | Esquema previo a 2026-07 (tablas base, `current_user_role`, `is_super_admin` original) ausente del repo | Objeto ausente | **Real** | Volcado estructural del propietario (BLOCKED, ver `TIENDA-VOLCADO-ESTRUCTURAL.md`) |
| 2 | `supabase-schema.sql` desactualizado (snapshot ≈ 20260905) | Diferencia no explicada | **Real** | Reconciliar con el volcado |
| 3 | `eventos.id`: uuid en la instantánea; entero (`bigint`) en `rbac_audit.py` | Diferencia de definición | **Posiblemente real** (sin volcado no se sabe cuál es la verdad) | `baseline_fixes.sql` la parcha solo en local; confirmar con volcado |
| 4 | Roles `anon/authenticated/service_role/supabase_admin` | Dependencia | Entorno (Supabase los trae) | Shim, no migración |
| 5 | Esquemas `auth`, `storage`, `extensions`; `auth.uid/role/jwt`; `storage.foldername/filename` | Dependencia | Entorno | Shim |
| 6 | `pg_cron`, `pg_net`, `supabase_vault` (`cron.schedule`, `net.http_post`, `vault.decrypted_secrets`) | Dependencia/extensión | Entorno | Stubs en shim; reales en Supabase local |
| 7 | Privilegios de tabla sobre `storage.objects/buckets` | Permisos | Entorno | Shim (Supabase los concede) |
| 8 | Rol «Revisión App Store» asignado por la migración 20261116140000 a una cuenta existente | Dato en migración | Intencional | La prueba lo reproduce tras sembrar la cuenta |
| 9 | Versión de PostgreSQL: pruebas en **16**; Supabase CLI 3.5.0 usa imagen **17.12.0.006** | Diferencia de configuración | **Real, riesgo** | Repetir pruebas en 17 (Fase 4A real local o en equipo del propietario). Versión de producción: desconocida |
| 10 | `supabase/config.toml` solo declara funciones (`verify_jwt=false`); sin `[db]`, `[auth]`, `[storage]`, `[api]` | Configuración | Real (completitud) | El CLI aplica valores por defecto (comprobado: `supabase start` arranca la resolución de imágenes con la config actual) |
| 11 | No existe `supabase/seed.sql` | Configuración | Real | `supabase db reset` no sembrará datos; los tests crean los suyos |
| 12 | Cron: ninguna migración de la tienda programa la expiración | Intencional | Intencional | Script manual `scripts/tienda_programar_expiracion.sql` |
| 13 | Migraciones con `create extension pg_cron/pg_net/vault` | Dependencia | Entorno | Funcionan en Supabase; el escaneo local las quita (no se modifica el archivo) |
| 14 | Claves `sb_publishable_*` incrustadas en 9 migraciones | Seguridad (bajo) | Real | Son claves públicas por diseño; no son secreto. Anotado; sin cambios |
| 15 | Escaneo de secretos en repo (`revisar_volcado.py`): 0 hallazgos bloqueantes | Seguridad | — | OK |

## 4. Qué corresponde solo al entorno emulado
Filas 4–7, 13 y el parche 3 (provisional). **No deben convertirse en migraciones.** Filas 1, 2, 9, 10 y 11 son diferencias reales del proyecto.

## 5. Estrategia de reconciliación recomendada (sin decisión irreversible tomada)
| Opción | Ventajas | Riesgos |
|---|---|---|
| **A. Baseline estructural nuevo + migraciones desde la fecha del volcado** (recomendada) | Instalación nueva reproducible; producción no se toca; historial intacto | Requiere volcado; el baseline y las migraciones ya aplicadas deben quedar alineados |
| B. Migración correctiva incremental | Segura para entornos desplegados | No arregla la instalación limpia por sí sola |
| C. Compactar/reescribir historial | Repo más limpio | **Prohibido sin aprobación**: riesgo de divergencia con `schema_migrations` remoto |

Recomendación: A (+ B solo si el volcado revela diferencias en producción). Mantener `supabase-schema.sql` actual como baseline de referencia histórico hasta contar con el volcado. Nunca `migration repair` remoto.

## 6. Actualización 4A-R
- **F-4AR-1**: el snapshot no incluye `increment_devocional_share`, `mcp_keepalive` ni el índice `galeria_categoria_texto_portada_idx`. Mitigado solo en emulación (`EARLY=1`); no se convierte en migración sin volcado de producción.
- `supabase/scripts/migraciones_aplicadas.py` estima por migración APLICADA/PARCIAL/NO_APLICADA/SIN_OBJETOS contra una BD de referencia (solo lectura, heurístico; ignora objetos eliminados por migraciones posteriores). Es una **estimación**; el estado real lo da el volcado.
- Herramientas probadas con esquemas sintéticos: `selftest_reconciliacion.py` (12 pruebas). Reconciliación real: PENDIENTE del volcado.

## 7. Actualización 4A-R (2026-12-02): reconciliación con el volcado REAL
Ver `TIENDA-RECONCILIACION-BASELINE.md`. Respuestas a las filas del §3:
- Fila 1-2 (prehistoria / instantánea desactualizada): **confirmado**; el repo no reproduce producción. Resuelto por la estrategia A
  (baseline real con corte `20261130100000`), validada: instala limpio y pasa store 53/53 y RBAC 107/107.
- Fila 3 (`eventos.id`): en producción es `bigint` **identity** (no uuid). También `contact_messages.id` es `bigint`.
- Fila 9 (versión PG): producción 17.6.1.127; las pruebas reales se hicieron en PostgreSQL 17.
- Nuevas: ~19 diferencias de NOT NULL/DEFAULT, 6 índices únicos solo en producción, tabla de respaldo `user_roles_role_backup_20260904`.
- `baseline_fixes.sql` y `EARLY=1` quedan como emulación **histórica**; el camino recomendado es `BASELINE=… CORTE=…` en `build_full.sh`.
