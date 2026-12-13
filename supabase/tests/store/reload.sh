#!/usr/bin/env bash
# Recarga el entorno LOCAL de pruebas: harness + migraciones de la tienda. Nunca toca la base remota.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB="${DB:-mcp_store}"
case "$DB" in *prod*|*remote*) echo "Nombre de base sospechoso: $DB"; exit 2;; esac
# En una máquina nueva la base no existe todavía (antes fallaba en silencio con código 2).
psql -d postgres -Atc "select 1 from pg_database where datname='$DB'" | grep -q 1 || createdb "$DB"
psql -q -d "$DB" -v ON_ERROR_STOP=1 -f tests/store/harness.sql >/dev/null 2>&1
# Todas las migraciones desde la tienda (antes el patrón 2026120[23]* ignoraba en silencio las posteriores).
for f in migrations/*.sql; do [[ "$(basename "$f" | cut -c1-14)" < "20261202000000" ]] && continue; psql -q -d "$DB" -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>&1 || { echo "FALLÓ $f"; psql -q -d "$DB" -v ON_ERROR_STOP=1 -f "$f" 2>&1 | grep -i error | head; exit 1; }; done
echo "entorno local recargado ($(ls migrations/*.sql | awk -F/ '{print substr($2,1,14)}' | awk '$1 >= "20261202000000"' | wc -l | tr -d ' ') migraciones)"
