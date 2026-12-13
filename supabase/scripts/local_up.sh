#!/usr/bin/env bash
# Supabase LOCAL real con el BASELINE de producción (estrategia A, DR-13), EN TU COMPUTADORA. Solo 127.0.0.1.
# Uso:  BASELINE=~/MCP930-volcado/baseline-<corte>.sql CORTE=<versión incluida en el baseline> bash supabase/scripts/local_up.sh
#       (REF_SQL se acepta como alias de BASELINE)
#
# Diseño (corregido en 4A-R, hallazgo F-4AR-5): `supabase start` aplica por sí mismo las migraciones de su carpeta a la base
# `postgres`, que es la que sirven Auth, PostgREST y Storage. Con el historial del repositorio eso falla desde cero (F-3F-1) y,
# además, cargar el baseline en OTRA base dejaba a la suite real probando una base vacía. Por eso se arranca desde una COPIA
# AISLADA fuera del repositorio cuyas migraciones son: baseline real + datos de referencia + migraciones posteriores al corte.
# Supabase las aplica con sus propios roles y privilegios, igual que en una instalación nueva real.
#
# Hace: 1) requisitos, guardas (remoto/producción/secretos/espacio/puertos)  2) copia aislada en $WORK (nueva; nunca reutiliza)
#       3) supabase start --workdir $WORK  4) suite real (Auth/PostgREST/Storage/Edge/cron)  5) store_audit + rbac_audit  6) informe
# NO ejecuta: supabase link, db push, db reset, migration repair, stop, drop, ni nada contra hosts remotos.
set -euo pipefail
cd "$(dirname "$0")/../.."
REPO="$PWD"
BASELINE="${BASELINE:-${REF_SQL:-}}"
fallo() { echo "ABORTADO: $*" >&2; exit 2; }
[ -n "$BASELINE" ] || fallo "indica BASELINE=archivo generado con supabase/scripts/preparar_baseline.py"
CORTE="${CORTE:-}"
WORK="${WORK:-$HOME/mcp930-local-validacion}"
OUT="${OUT:-$WORK/informe}"
MIN_GB="${MIN_GB:-8}"
# Entorno (DEV por defecto; STAGING_LOCAL = versión candidata aislada). PUERTOS_DESPLAZAMIENTO separa los puertos (p. ej. 1000 → 55321…).
ENTORNO="${ENTORNO:-DEV}"
case "$ENTORNO" in DEV|STAGING_LOCAL) ;; *) echo "ABORTADO: ENTORNO debe ser DEV o STAGING_LOCAL (nunca producción)" >&2; exit 2;; esac
DESP="${PUERTOS_DESPLAZAMIENTO:-0}"
case "$DESP" in ''|*[!0-9]*) echo "ABORTADO: PUERTOS_DESPLAZAMIENTO debe ser un número" >&2; exit 2;; esac
P_API=$((54321 + DESP)); P_DB=$((54322 + DESP)); P_SHADOW=$((54320 + DESP)); P_STUDIO=$((54323 + DESP)); P_MAIL=$((54324 + DESP)); P_LOGS=$((54327 + DESP)); P_POOL=$((54329 + DESP))
# Servicios que las pruebas no usan (ahorran disco y descargas). Vacío para arrancarlos todos.
EXCLUIR="${EXCLUIR-studio,imgproxy,vector,logflare}"

# 1) Requisitos y guardas (antes de tocar nada)
case "$CORTE" in [0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]) ;; *) fallo "CORTE debe ser una versión de 14 dígitos";; esac
[ -f "$BASELINE" ] || fallo "no existe $BASELINE"
[ -f supabase/seed_referencia.sql ] || fallo "falta supabase/seed_referencia.sql"
for c in docker supabase psql python3; do command -v "$c" >/dev/null 2>&1 || fallo "falta '$c' en el PATH"; done
for v in $(env | cut -d= -f1); do
  case "$v" in *SUPABASE*|*DATABASE*|*PG*|*PSQL*) val="${!v}"; if [[ "$val" == *jkunywiyiyidhyodsbfh* || "$val" =~ \.supabase\.(co|com|net) || "$val" == *pooler.supabase* ]]; then fallo "la variable $v apunta a un entorno remoto/producción"; fi;; esac
done
python3 -I supabase/scripts/revisar_volcado.py "$BASELINE" >/tmp/mcp_ref_revision.txt 2>&1 || { cat /tmp/mcp_ref_revision.txt; fallo "el baseline no supera la revisión de secretos/datos"; }
case "$WORK/" in "$REPO"/*) fallo "WORK ($WORK) está dentro del repositorio; usa una ruta fuera";; esac
[ ! -e "$WORK" ] || fallo "$WORK ya existe: no se reutiliza ni se borra nada. Usa WORK=/otra/ruta o bórrala tú (y, si aplica, 'supabase stop --workdir $WORK')."
docker info >/dev/null 2>&1 || fallo "el daemon de Docker no responde (abre Docker Desktop)"
LIBRE_GB=$(df -Pk "$HOME" | awk 'NR==2 {print int($4/1048576)}')
[ "$LIBRE_GB" -ge "$MIN_GB" ] || fallo "solo ${LIBRE_GB} GB libres; se necesitan ≥ ${MIN_GB} GB (Docker sin espacio puede dañar otros volúmenes)"
for p in $P_API $P_DB $P_STUDIO $P_MAIL $P_LOGS; do
  if command -v lsof >/dev/null 2>&1 && lsof -nP -iTCP:"$p" -sTCP:LISTEN >/dev/null 2>&1; then fallo "el puerto $p está ocupado (¿otro Supabase local?)"; fi
done
echo "Versiones: $(docker --version | cut -d, -f1) | supabase $(supabase --version) | $(psql --version) | ${LIBRE_GB} GB libres"

# 2) Copia aislada: baseline + datos de referencia + SOLO migraciones posteriores al corte
mkdir -p "$WORK/supabase/migrations" "$OUT"
# project_id propio por copia: Supabase nombra el volumen de la base con él; repetir el nombre reutilizaría (no limpiaría)
# una base anterior, y los volúmenes no se borran nunca.
PID_LOCAL="${PROJECT_ID:-mcp930-$(basename "$WORK" | tr -c 'a-zA-Z0-9-' '-' | sed 's/-*$//')}"
case "$PID_LOCAL" in *jkunywiyiyidhyodsbfh*) fallo "PROJECT_ID no puede contener la referencia de producción";; esac
{ echo "project_id = \"$PID_LOCAL\""; echo
  if [ "$DESP" != 0 ]; then printf '[api]\nport = %s\n\n[db]\nport = %s\nshadow_port = %s\n\n[db.pooler]\nport = %s\n\n[studio]\nport = %s\n\n[inbucket]\nport = %s\n\n[analytics]\nport = %s\n\n' \
    "$P_API" "$P_DB" "$P_SHADOW" "$P_POOL" "$P_STUDIO" "$P_MAIL" "$P_LOGS"; fi
  cat supabase/config.toml; } > "$WORK/supabase/config.toml"
echo "ENTORNO=$ENTORNO" > "$WORK/ENTORNO"
cp -R supabase/functions "$WORK/supabase/functions"
# Mismas versiones de servicios que producción (ya descargadas). SOLO los *-version: nunca project-ref (no se enlaza a producción).
mkdir -p "$WORK/supabase/.temp"
for f in supabase/.temp/*-version; do [ -f "$f" ] && cp "$f" "$WORK/supabase/.temp/"; done
# Secretos de PRUEBA para Edge (nunca reales): clave pública de pruebas de Turnstile que SIEMPRE rechaza; Brevo ficticio (no envía).
cat > "$WORK/.env.funciones" <<'ENV'
TURNSTILE_SECRET=2x0000000000000000000000000000000AA
BREVO_API_KEY=clave-ficticia-local
EMAIL_FROM=tienda@example.org
EMAIL_FROM_NAME=Prueba local
CONTACT_EMAIL=equipo@example.org
EXPO_ACCESS_TOKEN=
ENV
chmod 600 "$WORK/.env.funciones"
cp "$BASELINE" "$WORK/supabase/migrations/00000000000000_baseline.sql"
cp supabase/seed_referencia.sql "$WORK/supabase/migrations/00000000000001_referencia.sql"
n=0
# SOLO_BASELINE=1: estado de producción ANTES de la tienda (escenario B de actualización en Supabase real).
for f in supabase/migrations/*.sql; do
  [ "${SOLO_BASELINE:-0}" = 1 ] && break
  v=$(basename "$f"); [[ "${v:0:14}" > "$CORTE" ]] || continue
  cp "$f" "$WORK/supabase/migrations/$v"; n=$((n+1))
done
echo "Copia aislada en $WORK: baseline + referencia + $n migraciones posteriores a $CORTE"

# 3) Supabase local desde la copia (aplica las migraciones con sus propios roles) y comprobación de que es local
supabase start --workdir "$WORK" ${EXCLUIR:+-x "$EXCLUIR"}
ENVTXT="$(supabase status -o env --workdir "$WORK")"
DB_URL="$(printf '%s\n' "$ENVTXT" | sed -n 's/^DB_URL="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' | head -1)"
API_URL="$(printf '%s\n' "$ENVTXT" | sed -n 's/^API_URL="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' | head -1)"
[[ "$DB_URL" =~ @(127\.0\.0\.1|localhost):[0-9]+/ ]] || fallo "la base no es local ($(printf '%s' "$DB_URL" | sed 's/.*@//'))"
[[ "$API_URL" =~ ^https?://(127\.0\.0\.1|localhost)[:/] ]] || fallo "la API no es local ($API_URL)"

if [ "${SOLO_BASELINE:-0}" = 1 ]; then
  echo "Instancia SOLO_BASELINE lista (sin tienda, sin pruebas): $API_URL — escenario B: tests/store/escenario_actualizacion.py con DB_B_URL"
  exit 0
fi

# Edge Runtime real con los secretos de prueba (en segundo plano; se detiene al final)
supabase functions serve --workdir "$WORK" --env-file "$WORK/.env.funciones" >"$OUT/functions-serve.log" 2>&1 &
SERVE_PID=$!
trap 'kill $SERVE_PID 2>/dev/null || true' EXIT
for i in $(seq 1 60); do curl -s -o /dev/null -X OPTIONS "$API_URL/functions/v1/form-fallback-token" && break; sleep 2; done
echo "Entorno $ENTORNO · proyecto $PID_LOCAL · API $API_URL"

# 4-5) Pruebas: primero la suite real (servicios), después las auditorías SQL (siembran sus propios datos sintéticos)
export SUPABASE_WORKDIR="$WORK" PSQL="psql $DB_URL"
set +e
python3 supabase/scripts/validar_todo.py --modo real-local --json "$OUT/real-local.json" --md "$OUT/real-local.md"; RC=$?
# RBAC primero: store_audit vacía auth.users y los roles de la base de pruebas al empezar.
(cd supabase && python3 tests/rbac_audit.py | tail -2; python3 tests/store_audit.py | tail -2) | tee "$OUT/auditorias-supabase-local.txt"
set -e
echo "Informe: $OUT/real-local.md"
echo "Para parar (conserva los datos locales): supabase stop --workdir \"$WORK\""
exit $RC
