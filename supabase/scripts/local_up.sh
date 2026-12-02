#!/usr/bin/env bash
# Arranque local de un solo paso (EN TU COMPUTADORA). No toca producción: solo 127.0.0.1.
# Uso:  REF_SQL=ruta/al/baseline_saneado.sql FROM=<versión primera migración posterior al baseline> bash supabase/scripts/local_up.sh
# Qué hace: comprueba Docker/CLI -> supabase start (claves locales) -> crea una BASE NUEVA dentro de la instancia local
#           -> carga el baseline -> aplica las migraciones posteriores -> ejecuta store_audit.py y rbac_audit.py.
# Nunca ejecuta `supabase link`, `db push`, `migration repair` ni `db reset`.
set -euo pipefail
cd "$(dirname "$0")/../.."
REF_SQL="${REF_SQL:?Indica REF_SQL=archivo del baseline saneado (ver docs/TIENDA-VOLCADO-ESTRUCTURAL.md)}"
FROM="${FROM:?Indica FROM=versión de la primera migración posterior al baseline (p. ej. 20261114120000)}"
[ -f "$REF_SQL" ] || { echo "No existe $REF_SQL"; exit 2; }
command -v docker >/dev/null && docker info >/dev/null 2>&1 || { echo "Docker no responde. Abre Docker Desktop."; exit 2; }
command -v supabase >/dev/null || { echo "Falta Supabase CLI (npm i -g supabase)."; exit 2; }
supabase start
HOST_PORT=$(supabase status -o env 2>/dev/null | sed -n 's/^DB_URL="\?postgresql:\/\/[^@]*@\([^\/]*\)\/.*/\1/p' | head -1)
case "$HOST_PORT" in 127.0.0.1:*|localhost:*) ;; *) echo "DB local inesperada ($HOST_PORT): abortando."; exit 2;; esac
BASE_URL="postgresql://postgres:postgres@${HOST_PORT}"
DBN="mcp_clean_$(date +%Y%m%d%H%M%S)"
psql "$BASE_URL/postgres" -v ON_ERROR_STOP=1 -c "create database $DBN;"
psql "$BASE_URL/$DBN" -v ON_ERROR_STOP=1 -q -f "$REF_SQL"
n=0
for f in supabase/migrations/*.sql; do
  v=$(basename "$f"); [[ "$v" < "$FROM" ]] && continue
  psql "$BASE_URL/$DBN" -v ON_ERROR_STOP=1 -q --single-transaction -f "$f" && n=$((n+1)) || { echo "FALLÓ $v"; exit 1; }
done
echo "OK: baseline + $n migraciones en $DBN (instancia local)"
export PSQL="psql $BASE_URL/$DBN"
(cd supabase && python3 tests/store_audit.py | tail -3)
(cd supabase && python3 tests/rbac_audit.py | tail -3)
echo "Siguiente: pruebas de Storage/Edge/cron reales (docs/TIENDA-DOCKER-DIAGNOSTICO.md). La base $DBN se puede borrar con: psql $BASE_URL/postgres -c 'drop database $DBN;'"
