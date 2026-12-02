# Tienda Solidaria · Entorno Supabase local (Fase 3, lote 3F)

> **Actualización Fase 4A:** la causa del bloqueo es la política de salida del entorno (HTTP 403 del proxy a los registros de imágenes). Ver `TIENDA-DOCKER-DIAGNOSTICO.md`, `TIENDA-BASELINE-INVENTARIO.md` y `TIENDA-VOLCADO-ESTRUCTURAL.md`.

## Estado
- **`supabase start` (Docker): BLOQUEADO en el entorno de trabajo.** El daemon Docker corre pero los registros de imágenes devuelven 403. No se puede declarar PASS de Docker. El propietario debe ejecutarlo en su máquina (procedimiento abajo).
- **Alternativa ejecutada:** PostgreSQL 16 nativo con una capa que imita Supabase (`supabase/tests/store/shim_supabase.sql`: roles `anon/authenticated/service_role`, `auth.uid()`, `storage.*`, stubs de pg_cron/pg_net/vault). Es una **emulación**, no Supabase real: Auth, Storage real, PostgREST y Edge Runtime no se probaron aquí.

## Construcción de la base completa
`bash supabase/tests/store/build_full.sh` → base `mcp_full` = shim + `supabase-schema.sql` + `tests/store/baseline_fixes.sql` + migraciones desde `20261114120000`.

## Hallazgo F-3F-1 (importante)
Una instalación limpia **solo desde las migraciones falla**: las migraciones anteriores a `20261114120000` presuponen tablas que no están en el repositorio; `supabase-schema.sql` está desactualizado y no coincide con producción (p. ej. `eventos.id` uuid frente al entero que usa `rbac_audit.py`). Por eso las migraciones previas a `20261114120000` **no están validadas** y `supabase db reset` fallará hasta resolverlo.
**Acción del propietario (solo lectura):** `supabase db dump --schema public --schema-only` de producción (o de una copia) para fijar un baseline real. `baseline_fixes.sql` es un parche local deducido, no un volcado.

## Procedimiento Docker en la máquina del propietario
```bash
cd mujeresconproposito && supabase start && supabase status      # claves LOCALES
# aplicar baseline real (dump) y luego migraciones; NO apuntar a producción
export PSQL="psql postgresql://postgres:postgres@127.0.0.1:54322/postgres"
cd supabase && PSQL="$PSQL" python3 tests/store_audit.py && PSQL="$PSQL" python3 tests/rbac_audit.py
supabase functions serve --env-file supabase/.env.local     # secretos de prueba (Turnstile de prueba de Cloudflare, Brevo ficticio)
```
Cron de expiración: NO lo crea ninguna migración; `supabase/scripts/tienda_programar_expiracion.sql` es manual (cada 15 min).

## Actualización 4A-R
- `local_up.sh` aborta ante ref de producción, host remoto o credenciales reales (7 pruebas simuladas). **Sin ejecutar contra Docker real.**
- `supabase/local/.env.local.example` y `.env.staging.example`: solo marcadores.
- `validar_todo.py --modo unit|emulacion|real-local|todo` centraliza validación; `real-local` queda BLOQUEADO sin Supabase local. `supabase/tests/real/real_local_suite.py` PREPARADA, NO PROBADA.
