#!/usr/bin/env bash
# Volcado ESTRUCTURAL (solo esquema, sin datos) de la base de PRODUCCIÓN. Lo ejecuta EL PROPIETARIO en su computadora.
# Es de solo lectura. NO guarda ni imprime la contraseña. Claude no tiene ni necesita acceso a producción.
#
# Requisitos: Supabase CLI instalado y con sesión iniciada (`supabase login`) y el proyecto enlazado (`supabase link`),
# o bien la cadena de conexión en la variable SUPABASE_DB_URL (se pide sin eco; nunca la pegues en el chat).
# Resultado: ./volcado-estructural/{public.sql,roles.sql} y un informe de revisión. NO subas esos archivos a Git.
set -euo pipefail
OUT="${OUT:-./volcado-estructural}"
mkdir -p "$OUT"
if [ -z "${SUPABASE_DB_URL:-}" ]; then
  read -r -s -p "Cadena de conexión (postgresql://…, no se muestra): " SUPABASE_DB_URL; echo
fi
export SUPABASE_DB_URL
# --schema-only: sin filas. Solo esquema public (lo que construye MCP930). Auth/Storage los crea Supabase.
supabase db dump --db-url "$SUPABASE_DB_URL" --schema public -f "$OUT/public.sql"
# Roles: solo nombres/atributos, sin contraseñas (--role-only no incluye datos de tablas).
supabase db dump --db-url "$SUPABASE_DB_URL" --role-only -f "$OUT/roles.sql" || echo "(roles opcional)"
# Políticas y configuración de Storage (estructura): se obtienen del esquema storage SOLO como definición de políticas.
supabase db dump --db-url "$SUPABASE_DB_URL" --schema storage -f "$OUT/storage-policies.sql" || echo "(storage opcional)"
unset SUPABASE_DB_URL
echo "Revisando el volcado…"
python3 "$(dirname "$0")/revisar_volcado.py" "$OUT"/*.sql
echo "Si el informe dice APTO, comprime y entrega SOLO public.sql (y storage-policies.sql); si dice REVISAR, corrige a mano antes."
