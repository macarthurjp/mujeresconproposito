#!/bin/bash
# DR-35 · Arranque y parada de Staging Docker MCP930 con los puertos publicados SOLO en 127.0.0.1.
#
#   bash supabase/scripts/staging_local.sh iniciar     # arranca y VERIFICA que nada escucha fuera de 127.0.0.1
#   bash supabase/scripts/staging_local.sh verificar   # solo comprueba (código 0 = aislado)
#   bash supabase/scripts/staging_local.sh detener     # para Staging (conserva volúmenes: nunca --no-backup ni -v)
#
# WORK (por defecto ~/mcp930-tienda-staging-local) debe contener el archivo ENTORNO creado por local_up.sh.
# Supabase CLI no permite elegir la dirección de escucha: se antepone al PATH, SOLO para este proceso, el envoltorio
# supabase/scripts/docker-loopback/docker (reescribe `-p H:C` → `-p 127.0.0.1:H:C`). Si tras arrancar algún puerto del
# proyecto queda publicado fuera de 127.0.0.1, Staging se detiene de inmediato y el script falla (nunca queda expuesto).
# No toca la configuración global de Docker, el cortafuegos ni otros proyectos (MatMax incluido).
set -euo pipefail
ACCION="${1:-}"
WORK="${WORK:-$HOME/mcp930-tienda-staging-local}"
AQUI="$(cd "$(dirname "$0")" && pwd)"
ENVOLTORIO="$AQUI/docker-loopback"

[ -f "$WORK/ENTORNO" ] || { echo "ABORTADO: $WORK/ENTORNO no existe (¿instancia creada con local_up.sh?)" >&2; exit 2; }
grep -q -E "STAGING_LOCAL|DEV" "$WORK/ENTORNO" || { echo "ABORTADO: ENTORNO no es local" >&2; exit 2; }
PROYECTO="$(sed -n 's/^project_id *= *"\(.*\)"/\1/p' "$WORK/supabase/config.toml" | head -1)"
[ -n "$PROYECTO" ] || { echo "ABORTADO: no se pudo leer project_id" >&2; exit 2; }
case "$PROYECTO" in *matmax*|*MatMax*) echo "ABORTADO: proyecto ajeno" >&2; exit 2 ;; esac

# Lista "contenedor puerto_contenedor ip:puerto_host" de todas las publicaciones del proyecto.
publicaciones() {
  docker ps --filter "name=_${PROYECTO}\$" --format '{{.Names}}' | while read -r c; do
    docker inspect "$c" --format '{{range $p, $b := .NetworkSettings.Ports}}{{range $b}}{{$.Name}} {{$p}} {{.HostIp}}:{{.HostPort}}{{"\n"}}{{end}}{{end}}' | sed 's#^/##'
  done | sed '/^$/d'
}

verificar() {
  local pubs expuestas escuchas
  pubs="$(publicaciones)"
  [ -n "$pubs" ] || { echo "Staging $PROYECTO no está en marcha."; return 3; }
  echo "$pubs" | awk '{printf "  %-45s %-10s %s\n", $1, $2, $3}'
  expuestas="$(echo "$pubs" | awk '$3 !~ /^127\.0\.0\.1:/' || true)"
  # Comprobación en el host (lo que realmente escucha), no solo la configuración de Docker.
  escuchas=""
  for hp in $(echo "$pubs" | awk -F: '{print $NF}' | sort -u); do
    escuchas+="$(lsof -nP -iTCP:"$hp" -sTCP:LISTEN 2>/dev/null | awk 'NR>1{print $9}' | grep -v -E '^127\.0\.0\.1:' || true)"$'\n'
  done
  escuchas="$(echo "$escuchas" | sed '/^$/d' | sort -u)"
  if [ -n "$expuestas" ] || [ -n "$escuchas" ]; then
    echo "EXPUESTO fuera de 127.0.0.1:"; [ -n "$expuestas" ] && echo "$expuestas"; [ -n "$escuchas" ] && echo "$escuchas"
    return 1
  fi
  echo "OK: todas las publicaciones de $PROYECTO escuchan solo en 127.0.0.1."
}

case "$ACCION" in
  iniciar)
    export MCP930_DOCKER_LOOPBACK_LOG="$WORK/.docker-loopback.log"
    # La salida de `supabase start` incluye claves locales: va a un registro privado, no a la terminal.
    ( umask 077; PATH="$ENVOLTORIO:$PATH" supabase start --workdir "$WORK" > "$WORK/.inicio.log" 2>&1 ) \
      || { echo "supabase start falló; ver $WORK/.inicio.log" >&2; exit 1; }
    if ! verificar; then
      echo "Se detiene Staging para no dejarlo expuesto." >&2
      supabase stop --workdir "$WORK" >/dev/null 2>&1 || true
      exit 1
    fi ;;
  verificar) verificar ;;
  detener) supabase stop --workdir "$WORK" ;;
  *) sed -n '2,12p' "$0"; exit 2 ;;
esac
