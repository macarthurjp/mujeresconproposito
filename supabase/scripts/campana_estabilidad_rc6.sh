#!/bin/bash
# RC6 §34 · Campaña de estabilidad: N recorridos E2E críticos CONSECUTIVOS (tienda-real.spec.js + tienda-real-rc6.spec.js) contra
# la instancia desechable, con arranques en frío (parar y arrancar la pila con staging_local.sh, conservando volúmenes).
# Sin reintentos: Playwright corre con retries 0 y cada fallo cuenta. Edge se sirve con .env.funciones.e2e (Turnstile de prueba
# que acepta; Brevo ficticio: no envía). Uso:
#   WORK=~/mcp930-regresion-rc4b bash supabase/scripts/campana_estabilidad_rc6.sh [recorridos=20] [frio_cada=4]
set -u
WORK=${WORK:?WORK obligatorio}; N=${1:-20}; CADA=${2:-4}
RAIZ=$(cd "$(dirname "$0")/../.." && pwd); OUT="$WORK/informe/rc6/estabilidad"; mkdir -p "$OUT"
RES="$OUT/resultados.jsonl"; : > "$RES"; SERVE_PID=""
case "$WORK" in *matmax*|*MatMax*) echo "ABORTADO: proyecto ajeno" >&2; exit 2 ;; esac
parar_edge() { [ -n "$SERVE_PID" ] && kill "$SERVE_PID" 2>/dev/null; wait "$SERVE_PID" 2>/dev/null; SERVE_PID=""; }
servir_edge() {
  supabase functions serve --workdir "$WORK" --env-file "$WORK/.env.funciones.e2e" > "$OUT/edge-$1.log" 2>&1 & SERVE_PID=$!
  for _ in $(seq 1 60); do grep -q "Using supabase-edge-runtime" "$OUT/edge-$1.log" 2>/dev/null && return 0; sleep 1; done; return 1
}
trap parar_edge EXIT
for i in $(seq 1 "$N"); do
  frio=0
  if [ $(( (i - 1) % CADA )) -eq 0 ]; then
    libre=$(df -g "$HOME" | awk 'NR==2{print $4}')
    [ "${libre:-0}" -lt 5 ] && { echo "{\"recorrido\":$i,\"bloqueado\":\"espacio libre ${libre} GiB < 5\"}" >> "$RES"; exit 3; }
    parar_edge; t0=$(date +%s)
    WORK="$WORK" bash "$RAIZ/supabase/scripts/staging_local.sh" detener > "$OUT/frio-$i.log" 2>&1
    WORK="$WORK" bash "$RAIZ/supabase/scripts/staging_local.sh" iniciar >> "$OUT/frio-$i.log" 2>&1 || { echo "{\"recorrido\":$i,\"bloqueado\":\"arranque\"}" >> "$RES"; exit 4; }
    frio=$(( $(date +%s) - t0 ))
  fi
  [ -z "$SERVE_PID" ] && { servir_edge "$i" || { echo "{\"recorrido\":$i,\"bloqueado\":\"edge\"}" >> "$RES"; exit 5; }; }
  eval "$(supabase status --workdir "$WORK" -o env 2>/dev/null | grep -E '^(API_URL|ANON_KEY|SERVICE_ROLE_KEY)=')"
  case "$API_URL" in http://127.0.0.1:*) ;; *) echo "ABORTADO: API no local" >&2; exit 2 ;; esac
  t0=$(date +%s)
  ( cd "$RAIZ" && MCP_E2E_REAL=1 SB_URL="$API_URL" SB_ANON="$ANON_KEY" SB_SERVICE="$SERVICE_ROLE_KEY" \
      npx playwright test tests/tienda-real.spec.js tests/tienda-real-rc6.spec.js --workers=1 --retries=0 --reporter=line ) > "$OUT/recorrido-$i.log" 2>&1
  rc=$?; dur=$(( $(date +%s) - t0 ))
  ok=$(grep -Eo '[0-9]+ passed' "$OUT/recorrido-$i.log" | tail -1 | grep -Eo '[0-9]+'); ko=$(grep -Eo '[0-9]+ failed' "$OUT/recorrido-$i.log" | tail -1 | grep -Eo '[0-9]+')
  echo "{\"recorrido\":$i,\"arranque_frio_s\":$frio,\"codigo\":$rc,\"pasadas\":${ok:-0},\"fallidas\":${ko:-0},\"duracion_s\":$dur}" >> "$RES"
  echo "recorrido $i: código $rc · ${ok:-0} pasadas · ${ko:-0} fallidas · ${dur}s · frío ${frio}s"
done
