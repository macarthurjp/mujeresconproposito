#!/usr/bin/env bash
# Volcado ESTRUCTURAL de solo lectura (DR-14). Lo ejecuta EL PROPIETARIO en su computadora. Claude no ve la contraseña.
# - Solo estructura del esquema public (+ políticas de storage) y la lista de VERSIONES de migraciones aplicadas.
# - Sesión en solo lectura con tiempos de espera; no ejecuta INSERT/UPDATE/DELETE/DDL/migraciones.
# - La salida se guarda FUERA del repositorio, con permisos 600, y se revisa automáticamente.
# Requisitos: Supabase CLI (supabase db dump), psql (opcional, para versión de PG y migraciones), python3.
# Uso: bash supabase/scripts/volcado_estructural.sh      (te pedirá la conexión SIN eco y que escribas la referencia del proyecto)
set -euo pipefail
umask 077
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="${OUT:-$HOME/mcp930-volcado-$(date +%Y%m%d-%H%M%S)}"
REPO_TOP="$(git -C "$HERE" rev-parse --show-toplevel 2>/dev/null || true)"
mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"
case "$OUT/" in "$REPO_TOP"/*) [ -n "$REPO_TOP" ] && { echo "ERROR: la salida ($OUT) está DENTRO del repositorio. Usa OUT=/ruta/fuera."; exit 2; };; esac
limpiar() { rc=$?; unset SUPABASE_DB_URL PGPASSWORD; if [ $rc -ne 0 ] && [ "${KEEP:-0}" != 1 ]; then rm -f "$OUT"/*.sql "$OUT"/*.txt 2>/dev/null; echo "Falló (código $rc); se eliminaron los archivos parciales de $OUT."; fi; }
trap limpiar EXIT

if [ -z "${SUPABASE_DB_URL:-}" ]; then read -r -s -p "Cadena de conexión (no se muestra; no la pegues en el chat): " SUPABASE_DB_URL; echo; fi
# Identificación del entorno SIN mostrar la contraseña.
PARSED="$(python3 -I - "$SUPABASE_DB_URL" <<'PY'
import sys, re
from urllib.parse import urlsplit
u = urlsplit(sys.argv[1]); host = u.hostname or ""; user = u.username or ""
ref = ""
m = re.match(r"db\.([a-z0-9]{20})\.supabase\.co$", host)
if m: ref = m.group(1)
elif "." in user: ref = user.split(".", 1)[1]
print(f"{host}|{u.port or ''}|{user.split('.')[0]}|{ref}")
PY
)"
IFS='|' read -r H P U REF <<<"$PARSED"
echo "Host: $H  Puerto: ${P:-?}  Usuario: $U  Referencia del proyecto: ${REF:-(no detectada)}"
case "$H" in 127.0.0.1|localhost) echo "AVISO: es una base LOCAL (no producción).";; esac
if [ -z "${EXPECTED_REF:-}" ]; then read -r -p "Escribe la referencia del proyecto que quieres consultar para confirmar: " EXPECTED_REF; fi
[ -n "$REF" ] && [ "$EXPECTED_REF" = "$REF" ] || { echo "La referencia no coincide o no se pudo detectar. Abortando."; exit 3; }

# Todas las sesiones de psql/pg_dump que lance la CLI heredan estas opciones: solo lectura y tiempos de espera.
export PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=120000 -c lock_timeout=5000 -c idle_in_transaction_session_timeout=60000"

supabase db dump --db-url "$SUPABASE_DB_URL" --schema public -f "$OUT/public.sql"
supabase db dump --db-url "$SUPABASE_DB_URL" --schema storage -f "$OUT/storage-policies.sql" || echo "(storage: opcional, omitido)"
PGV="(no disponible: instala psql)"; MIG="(no disponible)"; FALTA_HISTORIAL=1
# psql de Homebrew suele no estar en el PATH (keg-only).
if ! command -v psql >/dev/null 2>&1; then
  for d in /opt/homebrew/opt/postgresql@*/bin /usr/local/opt/postgresql@*/bin; do [ -x "$d/psql" ] && { PATH="$d:$PATH"; break; }; done
fi
if command -v psql >/dev/null 2>&1; then
  # Solo lectura DENTRO de la sesión (SET), sin PGOPTIONS: el pooler de Supabase puede rechazar opciones de arranque.
  # Un fallo aquí NO debe abortar ni borrar el volcado ya hecho (antes set -e + pipefail lo eliminaban).
  consulta() { env -u PGOPTIONS psql "$SUPABASE_DB_URL" -X -q -A -t -v ON_ERROR_STOP=1 \
    -c "SET default_transaction_read_only = on" -c "SET statement_timeout = '120s'" -c "$1"; }
  if V="$(consulta "show server_version")"; then PGV="$(printf '%s\n' "$V" | head -1)"; else PGV="(error al consultar con psql)"; fi
  # Extensiones (nombre|versión|esquema): el volcado de public no las incluye (F-4AR-6). Solo metadatos.
  consulta "select e.extname||'|'||e.extversion||'|'||n.nspname from pg_extension e join pg_namespace n on n.oid=e.extnamespace order by 1" > "$OUT/extensiones.txt" || rm -f "$OUT/extensiones.txt"
  # Solo la columna 'version' (marcas de tiempo). Nunca 'statements' ni 'name'.
  if consulta "select version from supabase_migrations.schema_migrations order by 1" > "$OUT/migraciones-aplicadas.txt"; then
    MIG="$(wc -l < "$OUT/migraciones-aplicadas.txt" | tr -d ' ') versiones"; FALTA_HISTORIAL=0
  else
    rm -f "$OUT/migraciones-aplicadas.txt"; MIG="(ERROR: no se pudo leer el historial)"
  fi
fi
unset SUPABASE_DB_URL

# Sin datos: el volcado no debe contener filas.
# (Se ignoran los `insert into` dentro de cuerpos de funciones: no son filas.)
if ! python3 -I "$HERE/revisar_volcado.py" --solo-datos "$OUT"/public.sql "$OUT"/storage-policies.sql; then echo "ERROR: el volcado contiene filas; se descarta."; exit 4; fi
set +e; python3 -I "$HERE/revisar_volcado.py" "$OUT"/public.sql "$OUT"/storage-policies.sql | tee "$OUT/revision.txt"; REV=${PIPESTATUS[0]}; set -e
chmod 600 "$OUT"/* 2>/dev/null || true
HASH="$( (cd "$OUT" && { command -v sha256sum >/dev/null && sha256sum public.sql || shasum -a 256 public.sql; }) | cut -d' ' -f1)"
{
  echo "fecha=$(date -u +%FT%TZ)"; echo "pg_version=$PGV"; echo "proyecto_ref=$REF"; echo "host=$H"
  echo "esquemas=public,storage(solo definiciones/politicas)"; echo "migraciones_aplicadas=$MIG"
  echo "excluidos=datos de todas las tablas, auth, vault, contenido de storage, roles/contraseñas"
  echo "sha256_public.sql=$HASH"; echo "revision_automatica=$([ "$REV" = 0 ] && echo APTO || echo REVISAR)"
} > "$OUT/MANIFEST.txt"
chmod 600 "$OUT/MANIFEST.txt"
cat "$OUT/MANIFEST.txt"
echo "Carpeta: $OUT   (NO la subas a Git ni la compartas completa). Revisión manual pendiente: funciones, comentarios, defaults, cron."
KEEP=1
[ "$REV" = 0 ] || { echo "REVISAR: hay hallazgos que bloquean; corrige a mano antes de entregar."; exit 5; }
# El volcado es válido, pero sin la lista de migraciones aplicadas no se puede reconciliar el baseline (DR-13).
[ "$FALTA_HISTORIAL" = 0 ] || { echo "INCOMPLETO: el volcado se conservó, pero falta migraciones-aplicadas.txt (necesario para la reconciliación). Instala/añade psql al PATH y repite."; exit 6; }
