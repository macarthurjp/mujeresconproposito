#!/bin/bash
# DR-35 · Modo TEMPORAL para probar Staging con un dispositivo físico en la misma red local.
#
#   DISPOSITIVO_IP=192.168.1.35 bash supabase/scripts/staging_dispositivo.sh abrir [minutos]
#   bash supabase/scripts/staging_dispositivo.sh estado
#   bash supabase/scripts/staging_dispositivo.sh cerrar
#
# Abre SOLO la API de Supabase (Kong: Auth, PostgREST, Storage, Edge) y, si está en marcha, la web local (8090), en la IP de
# la interfaz indicada (INTERFAZ, por defecto en0), nunca en 0.0.0.0. PostgreSQL, Studio, correo y analítica NO se abren.
# Staging sigue publicado solo en 127.0.0.1 (staging_local.sh): esto es un reenvío aparte, con caducidad (por defecto
# 120 min) y, con DISPOSITIVO_IP, limitado a ese teléfono. Sin túneles públicos, DNS ni cambios en el cortafuegos.
# Datos sintéticos; la app usa la clave anónima (nunca la service role).
set -euo pipefail
ACCION="${1:-}"; MIN="${2:-120}"
WORK="${WORK:-$HOME/mcp930-tienda-staging-local}"
AQUI="$(cd "$(dirname "$0")" && pwd)"
EST="$WORK/.dispositivo"; mkdir -p "$EST"
INTERFAZ="${INTERFAZ:-en0}"
API_PUERTO="$(sed -n '/^\[api\]/,/^\[/s/^port *= *\([0-9]*\)/\1/p' "$WORK/supabase/config.toml" | head -1)"
WEB_PUERTO="${WEB_PUERTO:-8090}"

cerrar() {
  for f in "$EST"/*.pid; do [ -e "$f" ] || continue
    pid="$(cat "$f")"
    # Solo se detiene el proceso propio (comprobado por su línea de órdenes), nunca un pkill amplio.
    if ps -p "$pid" -o command= 2>/dev/null | grep -q "reenvio_lan.py"; then kill "$pid"; fi
    rm -f "$f"
  done
  echo "Reenvíos cerrados."
}

estado() {
  local n=0
  for f in "$EST"/*.pid; do [ -e "$f" ] || continue
    pid="$(cat "$f")"; ps -p "$pid" -o command= 2>/dev/null | grep -q reenvio_lan.py && { echo "activo: $(basename "$f" .pid) (pid $pid)"; n=$((n+1)); }
  done
  [ "$n" -eq 0 ] && echo "Sin reenvíos activos (Staging solo en 127.0.0.1)."
  lsof -nP -iTCP -sTCP:LISTEN 2>/dev/null | awk -v a=":$API_PUERTO" -v w=":$WEB_PUERTO" 'NR>1 && ($9 ~ a"$" || $9 ~ w"$") {print "  escucha:", $1, $9}'
}

case "$ACCION" in
  abrir)
    [ -n "$API_PUERTO" ] || { echo "ABORTADO: puerto de la API no encontrado" >&2; exit 2; }
    cerrar >/dev/null   # primero se cierra cualquier reenvío anterior: la verificación debe ver Staging solo en 127.0.0.1
    bash "$AQUI/staging_local.sh" verificar >/dev/null || { echo "ABORTADO: Staging no está en marcha o no está aislado (staging_local.sh iniciar)" >&2; exit 2; }
    IP="$(ipconfig getifaddr "$INTERFAZ" || true)"
    [ -n "$IP" ] || { echo "ABORTADO: la interfaz $INTERFAZ no tiene IP" >&2; exit 2; }
    CL=(); [ -n "${DISPOSITIVO_IP:-}" ] && CL=(--cliente "$DISPOSITIVO_IP")
    nohup python3 -I "$AQUI/reenvio_lan.py" --escucha "$IP" --puerto "$API_PUERTO" --minutos "$MIN" ${CL[@]+"${CL[@]}"} > "$EST/api.log" 2>&1 &
    echo $! > "$EST/api.pid"
    if lsof -nP -iTCP:"$WEB_PUERTO" -sTCP:LISTEN >/dev/null 2>&1; then
      nohup python3 -I "$AQUI/reenvio_lan.py" --escucha "$IP" --puerto "$WEB_PUERTO" --minutos "$MIN" ${CL[@]+"${CL[@]}"} > "$EST/web.log" 2>&1 &
      echo $! > "$EST/web.pid"
    fi
    sleep 1; estado
    echo "En la app (compilación de desarrollo): EXPO_PUBLIC_SUPABASE_URL=http://$IP:$API_PUERTO  ·  web: http://$IP:$WEB_PUERTO"
    echo "Al terminar: bash supabase/scripts/staging_dispositivo.sh cerrar (o caduca solo en $MIN min)." ;;
  cerrar) cerrar; estado ;;
  estado) estado ;;
  *) sed -n '2,13p' "$0"; exit 2 ;;
esac
