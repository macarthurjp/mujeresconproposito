# Staging Docker local — `mcp930-tienda-staging-local` (sustituye DR-23 Cloud)

| Elemento | Valor |
|---|---|
| Versión candidata | commit `67580b9` (rama `feature/tienda-solidaria`, repo privado `mcp930-development`) |
| Proyecto Docker | `mcp930-tienda-staging-local` (volúmenes `supabase_*_mcp930-tienda-staging-local`) |
| Copia aislada | `~/mcp930-tienda-staging-local` (fuera del repo; `ENTORNO=STAGING_LOCAL`) |
| Puertos | API **55321**, DB 55322, shadow 55320, pooler 55329, correo local 55324 (DEV usa 5432x; MatMax 5652x) |
| Servicios | postgres 17.6.1.127, gotrue v2.190.0, postgrest v14.5, storage-api v1.60.10 (= producción); edge-runtime v1.76.2; pg_cron 1.6.4, pg_net 0.20.3 |
| Migraciones | baseline (corte 20261130100000, con storage y extensiones) + referencia + 7 de la tienda (incluidas 20261204100000 y 20261204110000) |
| Credenciales | claves locales de Supabase (demo, no de producción); Edge: Turnstile de prueba, Brevo ficticio, `EMAIL_ALLOWLIST` |

## Operar sin afectar a otros proyectos
- **Crear** (una vez): `ENTORNO=STAGING_LOCAL PROJECT_ID=mcp930-tienda-staging-local PUERTOS_DESPLAZAMIENTO=1000 WORK=~/mcp930-tienda-staging-local BASELINE=~/MCP930-volcado/baseline-20261130100000.sql CORTE=20261130100000 bash supabase/scripts/local_up.sh`
- **Detener** (conserva datos): `supabase stop --workdir ~/mcp930-tienda-staging-local`
- **Reanudar**: `supabase start --workdir ~/mcp930-tienda-staging-local -x studio,imgproxy,vector,logflare` y Edge:
  `supabase functions serve --workdir ~/mcp930-tienda-staging-local --env-file ~/mcp930-tienda-staging-local/.env.funciones`
- **Nueva versión candidata**: tras cambiar migraciones o funciones, crear una copia NUEVA (otro `WORK` y `PROJECT_ID`), nunca editar la actual.
- Nunca `supabase stop --no-backup`, `db reset` ni borrar volúmenes. MatMax no se toca.
- Nunca `store_audit`/`rbac_audit` contra Staging: vacían datos (F-FIN-5). `validar_todo` los bloquea salvo `STAGING_REINICIO_AUTORIZADO=1`
  tras `pg_dump --data-only`. Edge con Turnstile real: `.env.funciones.turnstile-real` (lo genera `staging_turnstile_humano.sh`).

## Fase final (2026-12-02) · DR-25: preproducción definitiva
- Reanudado sin recrear (volúmenes conservados). Datos: 2 artículos publicados, órdenes sintéticas de E2E y la orden iOS MCP-2026-000360.
- Edge para E2E/móvil: `--env-file ~/mcp930-tienda-staging-local/.env.funciones.e2e` (600, fuera del repo): Turnstile secret de prueba
  `1x…AA`, `TURNSTILE_TEST_HOSTNAMES=example.com`, `EMAIL_ALLOWLIST=@example.org`, Brevo **ficticio**.
- Web local para la app: `python3 -m http.server 8090 --bind 127.0.0.1` (solo loopback).
- Casos financieros: `DB_URL=postgresql://postgres:postgres@127.0.0.1:55322/postgres python3 supabase/tests/store/casos_financieros.py`
  (transacción con ROLLBACK; no deja datos).
- **Disco**: la compilación iOS consumió ~6 GB; con < 5 GB libres no arrancar compilaciones con Staging en marcha.
