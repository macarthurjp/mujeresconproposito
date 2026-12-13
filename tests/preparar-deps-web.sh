#!/usr/bin/env bash
# Prepara (una vez) las librerías que las pruebas web de la tienda sirven en lugar de los CDN, en una caché
# FUERA del repositorio. Mismas versiones que cargan las páginas: jspdf 2.5.1, jspdf-autotable 3.8.4, supabase-js 2.
# Uso: bash tests/preparar-deps-web.sh      (idempotente; DEPS_WEB=/otra/ruta para cambiar la caché)
set -euo pipefail
DEPS="${DEPS_WEB:-$HOME/.cache/mcp930-test-deps}"
if [ -f "$DEPS/node_modules/jspdf/dist/jspdf.umd.min.js" ] && [ -f "$DEPS/node_modules/jspdf-autotable/dist/jspdf.plugin.autotable.min.js" ] \
   && [ -f "$DEPS/node_modules/@supabase/supabase-js/dist/umd/supabase.js" ]; then echo "dependencias web listas en $DEPS"; exit 0; fi
mkdir -p "$DEPS"
npm install --prefix "$DEPS" --no-save --no-audit --no-fund jspdf@2.5.1 jspdf-autotable@3.8.4 "@supabase/supabase-js@2" >/dev/null
echo "dependencias web instaladas en $DEPS"
