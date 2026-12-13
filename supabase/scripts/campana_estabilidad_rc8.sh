#!/bin/bash
# RC8 · Campaña de estabilidad (misma mecánica que RC7 §37): N recorridos E2E críticos CONSECUTIVOS (tienda-real, tienda-real-rc6 y tienda-real-rc7) contra
# la instancia desechable, con arranques en frío (parar y arrancar la pila con staging_local.sh, conservando volúmenes).
# Sin reintentos: Playwright corre con retries 0 y cada fallo cuenta. Edge se sirve con .env.funciones.e2e (Turnstile de prueba
# que acepta; Brevo ficticio: no envía). Uso:
#   WORK=~/mcp930-rc8 bash supabase/scripts/campana_estabilidad_rc8.sh [recorridos=20] [frio_cada=4]
set -u
WORK=${WORK:?WORK obligatorio}; N=${1:-20}; CADA=${2:-4}
RAIZ=$(cd "$(dirname "$0")/../.." && pwd); OUT="${OUT_EST:-$WORK/informe/rc8/estabilidad}"; mkdir -p "$OUT"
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

# RC7/RC8: integridad al final de la campaña (sobre todo lo acumulado en los N recorridos): sin doble envío, sin duplicación financiera,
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
-- RC8-01/02/06
select 'RC8 créditos aplicados por encima de su importe: ' || count(*) from public.tienda_ajustes_vendedor a
  where (select coalesce(sum(x.importe), 0) from public.tienda_ajuste_aplicaciones x where x.ajuste_id = a.id and x.activo) > a.importe;
select 'RC8 ajustes aprobados por quien los propuso: ' || count(*) from public.tienda_regularizaciones where estado = 'aprobada' and resuelta_por = propuesta_por;
-- (la instancia de la campaña se instaló directamente en RC8: no hay cobros históricos multimoneda que excluir)
select 'RC8 cobros en moneda distinta de su liquidación o con tipo de cambio ≠ 1: ' || count(*) from public.tienda_conciliaciones c
  join public.tienda_liquidaciones_vendedor l on l.id = c.liquidacion_id where c.moneda <> l.moneda or coalesce(c.tipo_cambio, 1) <> 1;
-- RC8.1 (P3 UAT-I2): una autorización financiera EXPLÍCITA concedida por otra persona es legítima (también a una
-- superadministradora). Ilegítimo: permiso efectivo sin concesión explícita (automático), autoasignado (directa o
-- indirectamente) o, en superadministradoras, no concedido por otra persona. Controles: supabase/tests/store/integridad_rc81_controles.py
select 'RC8.1 permisos financieros efectivos sin concesión explícita (automáticos): ' || count(*) from public.user_roles u
  cross join unnest(array['store_orders.confirm_payment','store_finance.refund','store_finance.prepare','store_finance.settle','store_finance.receipts','store_finance.export']) k
  where public.admin_permiso_financiero_vigente(u.user_id, k)
    and not coalesce((select o.allowed from public.admin_user_permission_overrides o where o.user_id = u.user_id and o.permission_key = k),
                     exists (select 1 from public.admin_role_assignments a join public.admin_role_permissions p on p.role_id = a.role_id
                              where a.user_id = u.user_id and p.permission_key = k));
select 'RC8.1 permisos financieros autoasignados (excepción o asignación de rol por la propia persona): ' ||
  ((select count(*) from public.admin_user_permission_overrides o where o.allowed and public.admin_es_permiso_financiero(o.permission_key) and o.updated_by = o.user_id)
 + (select count(*) from public.admin_role_assignments a where a.assigned_by = a.user_id
      and exists (select 1 from public.admin_role_permissions p where p.role_id = a.role_id and public.admin_es_permiso_financiero(p.permission_key))));
select 'RC8.1 claves financieras añadidas por alguien a un rol que tiene asignado (historial): ' || count(*) from public.admin_permisos_historial h
  where h.evento = 'rol.permiso_anadido' and h.resultado = 'aplicado' and h.actor is not null
    and jsonb_typeof(h.permisos_despues) = 'array'
    and exists (select 1 from jsonb_array_elements_text(h.permisos_despues) e(k) where public.admin_es_permiso_financiero(e.k))
    and exists (select 1 from public.admin_role_assignments a where a.role_id = h.rol_id and a.user_id = h.actor);
select 'RC8.1 superadministradoras con permisos financieros no concedidos por otra persona: ' || count(*) from public.user_roles u
  cross join unnest(array['store_orders.confirm_payment','store_finance.refund','store_finance.prepare','store_finance.settle','store_finance.receipts','store_finance.export']) k
  where u.is_super_admin and public.admin_permiso_financiero_vigente(u.user_id, k)
    and not exists (select 1 from public.admin_user_permission_overrides o where o.user_id = u.user_id and o.permission_key = k and o.allowed
                    and o.updated_by is not null and o.updated_by <> u.user_id)
    and not exists (select 1 from public.admin_role_assignments a join public.admin_role_permissions p on p.role_id = a.role_id
                    where a.user_id = u.user_id and p.permission_key = k and a.assigned_by is not null and a.assigned_by <> u.user_id);
select 'RC8.1 liquidaciones validadas por quien las preparó: ' || count(*) from public.tienda_liquidaciones_vendedor where validada_por = preparada_por;
select 'RC8 claves financieras concedidas a sí mismo (historial): ' || count(*) from public.admin_permisos_historial h
  where h.actor is not null and h.actor = h.afectado and h.evento like 'excepcion.%' and h.resultado = 'aplicado'
    and exists (select 1 from jsonb_each_text(coalesce(h.permisos_despues, '{}'::jsonb)) e where e.value = 'true' and public.admin_es_permiso_financiero(e.key));
SQL
cat "$OUT/integridad.txt"
