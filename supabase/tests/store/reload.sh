#!/usr/bin/env bash
# Recarga el entorno LOCAL de pruebas: harness + migraciones de la tienda. Nunca toca la base remota.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB="${DB:-mcp_store}"
case "$DB" in *prod*|*remote*) echo "Nombre de base sospechoso: $DB"; exit 2;; esac
# En una máquina nueva la base no existe todavía (antes fallaba en silencio con código 2).
psql -d postgres -Atc "select 1 from pg_database where datname='$DB'" | grep -q 1 || createdb "$DB"
psql -q -d "$DB" -v ON_ERROR_STOP=1 -f tests/store/harness.sql >/dev/null 2>&1
for f in migrations/2026120[23]*.sql; do psql -q -d "$DB" -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>&1 || { echo "FALLÓ $f"; psql -q -d "$DB" -v ON_ERROR_STOP=1 -f "$f" 2>&1 | grep -i error | head; exit 1; }; done
echo "entorno local recargado ($(ls migrations/2026120[23]*.sql | wc -l) migraciones)"
