#!/usr/bin/env bash
# Construye una base LOCAL completa: shim de Supabase + esquema base del repo + TODAS las migraciones, en orden.
# Las extensiones que un Postgres nativo no trae (pg_cron, pg_net, vault) se sustituyen por stubs; las migraciones no se modifican.
# Uso: DB=mcp_full bash tests/store/build_full.sh      (nunca apunta a una base remota)
set -uo pipefail
cd "$(dirname "$0")/../.."
DB="${DB:-mcp_full}"
case "$DB" in *prod*|*remote*) echo "Nombre de base sospechoso: $DB"; exit 2;; esac
[ -z "${PGHOST:-}" ] || case "$PGHOST" in /*|localhost|127.0.0.1) ;; *) echo "PGHOST no es local: $PGHOST"; exit 2;; esac
dropdb --if-exists "$DB" && createdb "$DB"
psql -q -d "$DB" -v ON_ERROR_STOP=1 -f tests/store/shim_supabase.sql >/dev/null || exit 1
psql -q -d "$DB" -v ON_ERROR_STOP=1 -f ../supabase-schema.sql >/tmp/full-base.log 2>&1 || { echo "FALLÓ supabase-schema.sql"; grep -i error /tmp/full-base.log | head -3; exit 1; }
psql -q -d "$DB" -v ON_ERROR_STOP=1 -f tests/store/baseline_fixes.sql >/tmp/full-fixes.log 2>&1 || { echo "FALLÓ baseline_fixes.sql"; grep -i error /tmp/full-fixes.log | head -3; exit 1; }
fail=0
# supabase-schema.sql refleja el estado posterior a las migraciones hasta 20260905130000 (incluye devocionales, site_banner,
# user_roles con permisos...). Las migraciones anteriores presuponen un esquema previo que NO está en el repositorio, así que
# se aplican solo las posteriores (ver docs/TIENDA-SUPABASE-LOCAL.md, hallazgo F-3F-1).
FROM="${FROM:-20261114120000}"
# EARLY=1 (hallazgo F-4AR-1): la instantánea NO contiene increment_devocional_share, mcp_keepalive ni un índice de galería que crean
# migraciones tempranas. Con EARLY=1 se aplican también las migraciones < FROM, una a una y TOLERANDO fallos (las que ya están
# reflejadas en la instantánea fallan de forma esperada y se listan). Es una estrategia PROVISIONAL de emulación, no definitiva.
if [ "${EARLY:-1}" = "1" ]; then
  for f in migrations/*.sql; do
    [[ "$(basename "$f")" < "$FROM" ]] || continue
    if sed -E 's/^\s*create extension if not exists (pg_cron|pg_net|supabase_vault)[^;]*;//I' "$f" | psql -q -d "$DB" -v ON_ERROR_STOP=1 --single-transaction >/tmp/full-early.log 2>&1; then echo "early OK       $(basename "$f")"; else echo "early omitida  $(basename "$f"): $(grep -m1 -i error /tmp/full-early.log | cut -c1-90)"; fi
  done
fi
for f in migrations/*.sql; do
  [[ "$(basename "$f")" < "$FROM" ]] && continue
  sed -E 's/^\s*create extension if not exists (pg_cron|pg_net|supabase_vault)[^;]*;//I' "$f" | psql -q -d "$DB" -v ON_ERROR_STOP=1 --single-transaction >/tmp/full-mig.log 2>&1
  if [ $? -ne 0 ]; then echo "FALLÓ $(basename "$f"): $(grep -m1 -i error /tmp/full-mig.log)"; fail=1; fi
done
[ $fail -eq 0 ] && echo "OK: migraciones desde $FROM aplicadas sobre $DB" || exit 1
