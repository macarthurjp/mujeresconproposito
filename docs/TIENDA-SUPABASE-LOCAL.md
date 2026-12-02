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

## Actualización 4A-R (2026-12-02)
- **Diseño corregido (F-4AR-5)**: `supabase start` aplica las migraciones de su carpeta a la base `postgres` (la que sirven Auth,
  PostgREST y Storage). El `local_up.sh` anterior habría fallado (historial F-3F-1) y cargaba el baseline en otra base, dejando a la
  suite real probando una base vacía. Ahora crea una **copia aislada** fuera del repo (`$WORK`, por defecto `~/mcp930-local-validacion`)
  con `project_id = "mcp930-validacion"` y migraciones = baseline + `seed_referencia.sql` + migraciones posteriores al corte, y arranca
  con `supabase start --workdir $WORK`. Guardas nuevas: espacio libre (≥ 8 GB por defecto), puertos 54321-54327, copia ya existente
  o dentro del repo. `selftest_local_up.py` 13/13 (CLI simulada).
- **Comando**: `BASELINE=~/MCP930-volcado/baseline-20261130100000.sql CORTE=20261130100000 bash supabase/scripts/local_up.sh`
- **Estado: BLOCKED por espacio en disco** (≈1 GB libre en el Mac; Docker sin espacio puede dañar los volúmenes de otros proyectos,
  y hay otro Supabase local en marcha en 5652x). Ya NO es un problema de registros: las imágenes necesarias están descargadas
  (incluida `postgres:17.6.1.127`, la versión de producción). Con ≥ 8 GB libres se puede ejecutar.
- Validación estructural real hecha sin Docker: `validar_todo.py --modo baseline` (store 53/53, RBAC 107/107 sobre la estructura de producción).

## Actualización Fase 4A-FINAL (2026-12-02): EJECUTADO
Supabase local real funcionando con `local_up.sh` (copia aislada). Cambios: `project_id` propio por copia (Supabase nombra el volumen con él;
repetirlo reutilizaría una base anterior), versiones de servicio = producción (solo `supabase/.temp/*-version`, nunca `project-ref`),
servicios no usados excluidos (`EXCLUIR`), Edge Runtime servido con secretos de prueba, RBAC antes que store_audit.
Resultados y límites: `TIENDA-VALIDACION-SUPABASE-REAL.md`. Instancias de prueba detenidas (volúmenes conservados):
`~/mcp930-local-validacion` y `~/mcp930-local-validacion-2`.

## Fase 4A-CLOSE (2026-12-02)
`local_up.sh` admite `SOLO_BASELINE=1` (estado anterior a la tienda, para el escenario de actualización). `functions serve --workdir` sirve
la COPIA de las funciones hecha al crear la instancia: tras cambiar código, recopiar `supabase/functions` a `$WORK/supabase/functions`.
Instancias de prueba detenidas (18 volúmenes `*mcp930*`): `~/mcp930-local-validacion{,-2,-3}`, `~/mcp930-local-actualizacion{,-2,-3}`.
