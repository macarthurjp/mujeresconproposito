#!/bin/bash
# RC7 §37 · Campaña de estabilidad: N recorridos E2E críticos CONSECUTIVOS (tienda-real, tienda-real-rc6 y tienda-real-rc7) contra
# la instancia desechable, con arranques en frío (parar y arrancar la pila con staging_local.sh, conservando volúmenes).
# Sin reintentos: Playwright corre con retries 0 y cada fallo cuenta. Edge se sirve con .env.funciones.e2e (Turnstile de prueba
# que acepta; Brevo ficticio: no envía). Uso:
#   WORK=~/mcp930-rc7 bash supabase/scripts/campana_estabilidad_rc7.sh [recorridos=20] [frio_cada=4]
set -u
WORK=${WORK:?WORK obligatorio}; N=${1:-20}; CADA=${2:-4}
RAIZ=$(cd "$(dirname "$0")/../.." && pwd); OUT="$WORK/informe/rc7/estabilidad"; mkdir -p "$OUT"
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
      npx playwright test tests/tienda-real.spec.js tests/tienda-real-rc6.spec.js tests/tienda-real-rc7.spec.js --workers=1 --retries=0 --reporter=line ) > "$OUT/recorrido-$i.log" 2>&1
  rc=$?; dur=$(( $(date +%s) - t0 ))
  ok=$(grep -Eo '[0-9]+ passed' "$OUT/recorrido-$i.log" | tail -1 | grep -Eo '[0-9]+'); ko=$(grep -Eo '[0-9]+ failed' "$OUT/recorrido-$i.log" | tail -1 | grep -Eo '[0-9]+')
  echo "{\"recorrido\":$i,\"arranque_frio_s\":$frio,\"codigo\":$rc,\"pasadas\":${ok:-0},\"fallidas\":${ko:-0},\"duracion_s\":$dur}" >> "$RES"
  echo "recorrido $i: código $rc · ${ok:-0} pasadas · ${ko:-0} fallidas · ${dur}s · frío ${frio}s"
done

# RC7: integridad al final de la campaña (sobre todo lo acumulado en los N recorridos): sin doble envío, sin duplicación financiera,
# sin operaciones perdidas y con la doble validación respetada en cada cierre.
DBU=$(supabase status --workdir "$WORK" -o env 2>/dev/null | sed -n 's/^DB_URL="\(.*\)"$/\1/p')
case "$DBU" in *@127.0.0.1:*) ;; *) echo "ABORTADO: base no local" >&2; exit 2 ;; esac
psql "$DBU" -XAt > "$OUT/integridad.txt" 2>&1 <<'SQL'
select 'avisos aceptados por Brevo (debe ser 0: ningún envío real): ' || count(*) from public.tienda_notificaciones where estado = 'enviada';
select 'claves de aviso duplicadas: ' || count(*) from (select clave from public.tienda_notificaciones where clave is not null group by clave having count(*) > 1) x;
select 'cierres auditados ≠ 1 por liquidación: ' || count(*) from public.tienda_liquidaciones_vendedor lv where lv.estado = 'confirmada' and lv.doble_validacion
  and (select count(*) from public.tienda_auditoria a where a.accion = 'liquidacion.confirmada' and a.entidad_id = lv.id::text) <> 1;
select 'cierres por quien preparó: ' || count(*) from public.tienda_liquidaciones_vendedor where estado = 'confirmada' and doble_validacion and confirmada_por = preparada_por;
select 'cobros validados por quien los registró: ' || count(*) from public.tienda_conciliaciones where validada_por = created_by;
select 'pedidos cuyo total ≠ suma de operaciones: ' || count(*) from public.tienda_ordenes o where o.total <> (select coalesce(sum(total), 0) from public.tienda_orden_vendedores s where s.orden_id = o.id);
select 'operaciones en dos liquidaciones vivas: ' || count(*) from (select orden_vendedor_id from public.tienda_liquidacion_items where activo group by 1 having count(*) > 1) x;
select 'liquidaciones cerradas con pendiente o exceso: ' || count(*) from public.tienda_liquidaciones_vendedor where estado = 'confirmada' and doble_validacion
  and ((public.tienda_liquidacion_saldo(id) ->> 'pendiente')::numeric > 0 or (public.tienda_liquidacion_saldo(id) ->> 'exceso_pendiente')::numeric > 0);
SQL
cat "$OUT/integridad.txt"
