#!/usr/bin/env bash
# Arranque y validación LOCAL de un solo paso (EN TU COMPUTADORA). Solo 127.0.0.1; nunca toca producción.
# Uso:  REF_SQL=ruta/baseline_saneado.sql FROM=<versión de la 1.ª migración posterior al baseline> bash supabase/scripts/local_up.sh
# Hace: 1) verifica requisitos y entorno local  2) supabase start  3) crea una BASE NUEVA en la instancia local
#       4) carga el baseline y aplica las migraciones posteriores  5) store_audit + rbac_audit  6) validar_todo --modo real-local  7) informe.
# NO ejecuta: supabase link, db push, db reset, migration repair, drop database, ni nada contra hosts remotos.
set -euo pipefail
cd "$(dirname "$0")/../.."
REF_SQL="${REF_SQL:?Indica REF_SQL=archivo del baseline saneado (ver docs/TIENDA-VOLCADO-ESTRUCTURAL.md)}"
FROM="${FROM:?Indica FROM=versión de la primera migración posterior al baseline}"
OUT="${OUT:-$PWD/.validacion-local}"; mkdir -p "$OUT"
fallo() { echo "ABORTADO: $*" >&2; exit 2; }

# 1) Requisitos y guardas
[ -f "$REF_SQL" ] || fallo "no existe $REF_SQL"
for c in docker supabase psql python3; do command -v "$c" >/dev/null 2>&1 || fallo "falta '$c' en el PATH"; done
docker info >/dev/null 2>&1 || fallo "el daemon de Docker no responde (abre Docker Desktop)"
echo "Versiones: $(docker --version | cut -d, -f1) | supabase $(supabase --version) | $(psql --version)"
for v in $(env | cut -d= -f1); do
  case "$v" in *SUPABASE*|*DATABASE*|*PG*|*PSQL*) val="${!v}"; if [[ "$val" == *jkunywiyiyidhyodsbfh* || "$val" =~ \.supabase\.(co|com|net) || "$val" == *pooler.supabase* ]]; then fallo "la variable $v apunta a un entorno remoto/producción"; fi;; esac
done
python3 -I supabase/scripts/revisar_volcado.py "$REF_SQL" >/tmp/mcp_ref_revision.txt 2>&1 || { cat /tmp/mcp_ref_revision.txt; fallo "el baseline no supera la revisión de secretos/datos"; }
case "$FROM" in [0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]) ;; *) fallo "FROM debe ser una versión de 14 dígitos";; esac

# 2) Supabase local (idempotente) y comprobación de que es local
supabase start
ENVTXT="$(supabase status -o env)"
DB_URL="$(printf '%s\n' "$ENVTXT" | sed -n 's/^DB_URL="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' | head -1)"
API_URL="$(printf '%s\n' "$ENVTXT" | sed -n 's/^API_URL="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' | head -1)"
[[ "$DB_URL" =~ @(127\.0\.0\.1|localhost):[0-9]+/ ]] || fallo "la base no es local ($(printf '%s' "$DB_URL" | sed 's/.*@//'))"
[[ "$API_URL" =~ ^https?://(127\.0\.0\.1|localhost)[:/] ]] || fallo "la API no es local ($API_URL)"
BASE="${DB_URL%/*}"

# 3) Base NUEVA (nunca se reutiliza ni se borra una existente)
DBN="mcp_clean_$(date +%Y%m%d%H%M%S)"
[ "$(psql "$BASE/postgres" -X -A -t -c "select count(*) from pg_database where datname='$DBN'")" = "0" ] || fallo "la base $DBN ya existe"
psql "$BASE/postgres" -X -v ON_ERROR_STOP=1 -c "create database $DBN;"
T0=$(date +%s)
# 4) Baseline + migraciones posteriores (cada una en su transacción; se detiene en el primer fallo)
psql "$BASE/$DBN" -X -v ON_ERROR_STOP=1 -q -f "$REF_SQL"
n=0
for f in supabase/migrations/*.sql; do
  v=$(basename "$f"); [[ "${v%%_*}" < "$FROM" ]] && continue
  psql "$BASE/$DBN" -X -v ON_ERROR_STOP=1 -q --single-transaction -f "$f" || fallo "falló la migración $v (la base $DBN se conserva para diagnóstico)"
  n=$((n+1))
done
echo "OK: baseline + $n migraciones aplicadas en $DBN ($(( $(date +%s) - T0 )) s)"

# 5-6) Pruebas contra la instancia local real y 7) informe
export PSQL="psql $BASE/$DBN"
set +e
python3 supabase/scripts/validar_todo.py --modo real-local --json "$OUT/real-local.json" --md "$OUT/real-local.md"; RC=$?
(cd supabase && python3 tests/store_audit.py | tail -2; python3 tests/rbac_audit.py | tail -2) | tee "$OUT/auditorias-sobre-$DBN.txt"
set -e
echo "Informe: $OUT/real-local.md   (base de pruebas: $DBN; para borrarla: psql \"$BASE/postgres\" -c 'drop database $DBN;')"
exit $RC
