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

## Observaciones del cierre RC4 (2026-12-03)
- Los puertos de Staging (55321/55322/55324…) se publican en `0.0.0.0`: son accesibles desde la red local mientras Staging esté en marcha.
  Solo contiene datos sintéticos; mitigación opcional: cortafuegos de macOS o mantener Staging detenido cuando no se use.
- Funciones de Staging sincronizadas con RC4 (copia previa de RC3 en `~/MCP930-respaldos-tienda/20261203-085514-cierre-rc4/`).
- Taza sintética repuesta de 5 a 10 unidades (las 5 estaban reservadas por órdenes de evidencia).
- Evidencias conservadas: órdenes 000740-000745 y 000786.

## RC5 · DR-35 (2026-12-03)
- **Arranque**: `bash supabase/scripts/staging_local.sh iniciar` (puertos solo en 127.0.0.1, verificado con `lsof`; si no, se detiene).
  Parada: `… detener` (conserva volúmenes). Verificado en Staging: API 55321, DB 55322, Studio 55323, correo 55324, analítica 55327
  en 127.0.0.1; desde la IP LAN del Mac, rechazadas.
- Funciones de Staging = RC4 = RC5 (RC5 no cambia Edge). Respaldo de datos: `~/MCP930-respaldos-tienda/20261203-101810-rc5/staging-datos-rc5.dump`.
- Evidencias 000740-000745 y 000786 intactas; cron 1; 23 usuarios; 1 bucket.
