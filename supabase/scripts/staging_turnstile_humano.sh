#!/usr/bin/env bash
# Prueba HUMANA del widget real de Turnstile «MCP930 Staging» contra Staging Docker (nunca producción).
#
#   bash supabase/scripts/staging_turnstile_humano.sh iniciar     # Staging + Edge con la clave secreta REAL + web local; abre tu navegador
#   bash supabase/scripts/staging_turnstile_humano.sh verificar   # tras confirmar la orden: token aceptado, 1 orden, importes, reserva
#   bash supabase/scripts/staging_turnstile_humano.sh detener     # para Edge y web de esta prueba y `supabase stop` (conserva volúmenes)
#
# No automatiza ni elude Turnstile: abre el navegador HABITUAL (`open`), no uno controlado por scripts. La persona rellena y marca.
# La clave secreta vive solo en ~/mcp930-tienda-staging-local/.env.funciones.real (600, fuera del repo); este script nunca la muestra.
set -euo pipefail

WORK="${WORK:-$HOME/mcp930-tienda-staging-local}"
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
ESTADO="$WORK/.turnstile-humano"           # PIDs, marca de inicio y registros de esta prueba (fuera del repo)
PSQL="${PSQL_BIN:-/opt/homebrew/opt/postgresql@17/bin/psql}"
DB="postgresql://postgres:postgres@127.0.0.1:55322/postgres"
API="http://127.0.0.1:55321"
mkdir -p "$ESTADO"; chmod 700 "$ESTADO"

guardas() {
  grep -qx 'ENTORNO=STAGING_LOCAL' "$WORK/ENTORNO" 2>/dev/null || { echo "ABORTADO: $WORK no es la copia de Staging local"; exit 3; }
  for v in SUPABASE_URL API_URL DB_URL DATABASE_URL; do
    case "${!v:-}" in *supabase.co*|*supabase.com*) echo "ABORTADO: $v apunta a Supabase alojado"; exit 3;; esac
  done
}
matmax() { docker ps --format '{{.Names}}' | grep -c -i matmax || true; }
psql_q() { "$PSQL" "$DB" -X -A -t -F ' | ' -c "$1"; }
parar_pid() { local f="$ESTADO/$1.pid"; [ -f "$f" ] || return 0; local p; p=$(cat "$f")
  if kill -0 "$p" 2>/dev/null; then pkill -TERM -P "$p" 2>/dev/null || true; kill "$p" 2>/dev/null || true; fi; rm -f "$f"; }

iniciar() {
  guardas
  [ -s "$WORK/.env.funciones.real" ] && grep -q '^TURNSTILE_SECRET=.' "$WORK/.env.funciones.real" \
    || { echo "Falta TURNSTILE_SECRET en $WORK/.env.funciones.real (ver docs/TIENDA-TURNSTILE-PRUEBA-HUMANA.md)"; exit 2; }
  local m0; m0=$(matmax); echo "MatMax: $m0 contenedores en marcha (no se tocan)"
  for p in 55321 55322 55324; do
    if lsof -nP -iTCP:$p -sTCP:LISTEN >/dev/null 2>&1 && ! docker ps --format '{{.Names}}' | grep -q mcp930-tienda-staging-local; then
      echo "ABORTADO: puerto $p ocupado por otro proceso"; exit 3; fi
  done
  supabase start --workdir "$WORK" -x studio,imgproxy,vector,logflare >/dev/null
  # Entorno Edge: el de E2E sin sus claves de prueba de Turnstile + la clave secreta REAL + hostnames locales del widget.
  ( umask 077; { grep -v -E '^(TURNSTILE_SECRET|TURNSTILE_TEST_HOSTNAMES)=' "$WORK/.env.funciones.e2e"
      grep '^TURNSTILE_SECRET=' "$WORK/.env.funciones.real"; echo 'TURNSTILE_TEST_HOSTNAMES=localhost,127.0.0.1'; } > "$WORK/.env.funciones.turnstile-real" )
  parar_pid edge; parar_pid web
  if pgrep -f "supabase functions serve" >/dev/null; then echo "ABORTADO: ya hay otro 'functions serve' (se matarían entre sí)"; exit 3; fi
  nohup supabase functions serve --workdir "$WORK" --env-file "$WORK/.env.funciones.turnstile-real" > "$ESTADO/edge.log" 2>&1 & echo $! > "$ESTADO/edge.pid"
  local anon; anon=$(supabase status --workdir "$WORK" -o env 2>/dev/null | sed -n 's/^ANON_KEY="\(.*\)"$/\1/p')
  SB_URL="$API" SB_ANON="$anon" nohup python3 "$RAIZ/supabase/scripts/staging_web_local.py" > "$ESTADO/web.log" 2>&1 & echo $! > "$ESTADO/web.pid"
  for _ in $(seq 1 30); do curl -sf -o /dev/null http://localhost:8090/staging-inicio && break; sleep 1; done
  for _ in $(seq 1 30); do grep -q "Serving functions" "$ESTADO/edge.log" 2>/dev/null && break; sleep 1; done
  psql_q "select now()" > "$ESTADO/inicio"
  echo "MatMax: $(matmax) contenedores (antes $m0)"
  echo "Abriendo tu navegador habitual en http://localhost:8090/staging-inicio …"
  open "http://localhost:8090/staging-inicio"
  cat <<'TXT'
Completa la compra a mano:
  Procesar orden → Nombre «Prueba», Apellido «Turnstile», Teléfono «+1 809 556 1234», correo VACÍO →
  acepta la privacidad → espera «Success!» de Cloudflare (marca la casilla si la pide) → Confirmar orden.
Luego:  bash supabase/scripts/staging_turnstile_humano.sh verificar
TXT
}

verificar() {
  guardas
  [ -f "$ESTADO/inicio" ] || { echo "No hay prueba iniciada"; exit 2; }
  local t0 n fallo=0 hasta="${HASTA:-infinity}"; t0=$(cat "$ESTADO/inicio")
  grep -q -- "--env-file $WORK/.env.funciones.turnstile-real" <(ps -o args= -p "$(cat "$ESTADO/edge.pid" 2>/dev/null || echo 0)" 2>/dev/null) \
    && echo "OK   Edge servido con la clave secreta REAL (solo tokens reales de Cloudflare pueden crear órdenes)" \
    || { echo "FAIL Edge no está servido con .env.funciones.turnstile-real"; fallo=1; }
  n=$(psql_q "select count(*) from tienda_ordenes where created_at >= '$t0' and created_at < '$hasta'")
  [ "$n" = "1" ] && echo "OK   Exactamente 1 orden nueva desde el inicio" || { echo "FAIL Órdenes nuevas desde el inicio: $n (se esperaba 1)"; fallo=1; }
  echo "--- Orden";  psql_q "select numero, estado, estado_pago, subtotal, descuento_total, itbis_total, total, aporte_total, reserva_vence_at - created_at from tienda_ordenes where created_at >= '$t0' and created_at < '$hasta' order by created_at"
  echo "--- Líneas (sku | cant | precio | desc% | itbis% | aporte% | subtotal | desc | neto | itbis | total | aporte)"
  psql_q "select l.sku, l.cantidad, l.precio_unitario, l.descuento_pct, l.itbis_pct, l.aporte_pct, l.subtotal, l.descuento, l.venta_neta, l.itbis, l.total, l.aporte from tienda_orden_lineas l join tienda_ordenes o on o.id=l.orden_id where o.created_at >= '$t0' and o.created_at < '$hasta'"
  local f; f=$(psql_q "select count(*) from tienda_orden_lineas l join tienda_ordenes o on o.id=l.orden_id where o.created_at >= '$t0' and o.created_at < '$hasta' and not (
      l.subtotal = round(l.precio_unitario*l.cantidad,2) and l.descuento = round(l.subtotal*l.descuento_pct/100,2) and l.venta_neta = l.subtotal-l.descuento
      and l.itbis = round(l.venta_neta*l.itbis_pct/100,2) and l.aporte = round(l.venta_neta*l.aporte_pct/100,2) and l.total = l.venta_neta+l.itbis)")
  [ "$f" = "0" ] && echo "OK   Importes por línea conformes a las fórmulas (F1-F6)" || { echo "FAIL $f líneas con importes no conformes"; fallo=1; }
  f=$(psql_q "select count(*) from tienda_ordenes o where o.created_at >= '$t0' and o.created_at < '$hasta' and o.total <> (select sum(total) from tienda_orden_lineas where orden_id=o.id)")
  [ "$f" = "0" ] && echo "OK   Total de la orden = suma de líneas" || { echo "FAIL total de orden distinto de la suma de líneas"; fallo=1; }
  f=$(psql_q "select count(*) from tienda_variantes v where v.id in (select l.variante_id from tienda_orden_lineas l join tienda_ordenes o on o.id=l.orden_id where o.created_at >= '$t0' and o.created_at < '$hasta')
      and (v.reservada > v.cantidad or v.reservada < (select coalesce(sum(l.cantidad),0) from tienda_orden_lineas l join tienda_ordenes o on o.id=l.orden_id where l.variante_id=v.id and o.created_at >= '$t0' and o.created_at < '$hasta'))")
  [ "$f" = "0" ] && echo "OK   Inventario: reserva cubre la orden y sin sobreventa" || { echo "FAIL inventario/reserva"; fallo=1; }
  f=$(psql_q "select count(*) from (select idempotency_key from tienda_ordenes where idempotency_key is not null group by 1 having count(*)>1) x")
  [ "$f" = "0" ] && echo "OK   Idempotencia: ninguna clave con más de una orden" || { echo "FAIL $f claves de idempotencia duplicadas"; fallo=1; }
  echo "INFO Rechazos de Cloudflare en el registro Edge (invalid-input-response): $(grep -c invalid-input-response "$ESTADO/edge.log" || true)"
  echo "INFO Peticiones a *.supabase.co en la web local: $(grep -c 'supabase\.co' "$ESTADO/web.log" || true)"
  [ $fallo = 0 ] && echo "RESULTADO: PASS" || { echo "RESULTADO: FAIL"; exit 1; }
}

detener() {
  guardas
  local m0; m0=$(matmax)
  parar_pid edge; parar_pid web
  supabase stop --workdir "$WORK" >/dev/null   # sin --no-backup: volúmenes y datos se conservan
  echo "Staging MCP930 detenido (volúmenes conservados). MatMax: $(matmax) contenedores (antes $m0)"
}

case "${1:-}" in iniciar) iniciar;; verificar) verificar;; detener) detener;;
  *) echo "Uso: $0 iniciar|verificar|detener"; exit 64;; esac
