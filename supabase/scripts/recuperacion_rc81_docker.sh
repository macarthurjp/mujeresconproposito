#!/bin/bash
# RC8.1 · Actualización RC8→RC8.1 y recuperación en Supabase Docker DESECHABLE (127.0.0.1). Solo bases temporales propias (rc81_rec_*);
# la base principal de la instancia solo se LEE para el respaldo. Nunca toca otros proyectos (MatMax incluido).
#   PREVIO=<pg_dump -Fc de una base RC8 CON datos> bash supabase/scripts/recuperacion_rc81_docker.sh
# a) actualización con datos: nada cambia salvo las funciones; derechos de las cuentas no superadministradoras idénticos; ninguna
#    superadministradora gana permisos sin concesión explícita; b) fallo controlado (atómico) y reaplicación; c) respaldo y
#    restauración de la base RC8.1 en uso; d) rollback NEGADO con permisos explícitos de superadministradoras y aplicado sin ellos,
#    con esquema idéntico a RC8; e) auditoría de RC8 (su commit) contra el esquema devuelto.
set -uo pipefail
RAIZ=$(cd "$(dirname "$0")/../.." && pwd); MIG="$RAIZ/supabase/migrations"
SRV=${SRV:-postgresql://postgres:postgres@127.0.0.1:58322}
case "$SRV" in postgresql://*@127.0.0.1:*) ;; *) echo "ABORTADO: servidor no local" >&2; exit 2 ;; esac
PREVIO=${PREVIO:?PREVIO (respaldo pg_dump -Fc de una base RC8 con datos) obligatorio}
RC8_SHA=${RC8_SHA:-10a0186}
OUT=${OUT:-$HOME/mcp930-rc8/informe/rc81/recuperacion}; mkdir -p "$OUT"; TMP=$(mktemp -d)
RC81=$(ls "$MIG" | grep -E '^20261208[0-9]{6}_tienda_rc81_.*\.sql$' | sort)
ok=0; ko=0
res() { if [ "$1" = 1 ]; then ok=$((ok+1)); echo "PASS  $2"; else ko=$((ko+1)); echo "FAIL  $2"; fi; }
q() { psql "$SRV/$1" -XAtqc "$2" 2>&1; }
nueva() { psql "$SRV/postgres" -Xqc "drop database if exists $1" -c "create database $1" >/dev/null 2>&1; }
restaurar() { nueva "$1"; pg_restore -d "$SRV/$1" --no-owner "$2" > "$OUT/restore-$1.log" 2>&1; }
migrar() { local db=$1; shift; for f in "$@"; do psql "$SRV/$db" -X1q -v ON_ERROR_STOP=1 -f "$MIG/$f" >> "$OUT/migrar-$db.log" 2>&1 || return 1; done; }
FIN="array['store_orders.confirm_payment','store_finance.refund','store_finance.prepare','store_finance.settle','store_finance.receipts','store_finance.export']"
HUELLA="select (select count(*) from public.tienda_ordenes)||'|'||(select coalesce(sum(total),0) from public.tienda_ordenes)||'|'||(select count(*) from public.tienda_liquidaciones_vendedor)
  ||'|'||(select coalesce(sum(aporte_neto),0) from public.tienda_liquidaciones_vendedor)||'|'||(select count(*) from public.tienda_conciliaciones)||'|'||(select count(*) from public.tienda_regularizaciones)
  ||'|'||(select count(*) from public.tienda_ajustes_vendedor)||'|'||(select count(*) from public.tienda_auditoria)||'|'||(select count(*) from public.tienda_notificaciones)
  ||'|'||(select count(*) from public.admin_user_permission_overrides)||'|'||(select count(*) from public.admin_role_assignments)||'|'||(select count(*) from public.admin_role_permissions)
  ||'|'||(select count(*) from public.user_roles)||'|'||(select count(*) from public.admin_permisos_historial)||'|'||(select string_agg(moneda, ',') from public.tienda_config)"
NO_SA="select coalesce(string_agg(u.user_id||':'||k, ',' order by u.user_id, k), '') from public.user_roles u cross join unnest($FIN) k where not u.is_super_admin and public.admin_permiso_financiero_vigente(u.user_id, k)"
SA_FIN="select count(*) from public.user_roles u cross join unnest($FIN) k where u.is_super_admin and public.admin_permiso_financiero_vigente(u.user_id, k)"
SA_EXPL="select count(*) from public.user_roles u cross join unnest($FIN) k where u.is_super_admin and not u.is_revoked and coalesce((select allowed from public.admin_user_permission_overrides o where o.user_id = u.user_id and o.permission_key = k), exists (select 1 from public.admin_role_assignments a join public.admin_role_permissions p on p.role_id = a.role_id where a.user_id = u.user_id and p.permission_key = k))"

echo "== a) Actualización RC8 → RC8.1 desde el respaldo con datos sintéticos"
restaurar rc81_rec_a "$PREVIO"
antes=$(q rc81_rec_a "$HUELLA"); nosa=$(q rc81_rec_a "$NO_SA"); expl=$(q rc81_rec_a "$SA_EXPL")
res $([ "$(q rc81_rec_a "$SA_FIN")" = 0 ] && echo 1 || echo 0) "RC8 de partida: ninguna superadministradora con permisos financieros efectivos"
migrar rc81_rec_a $RC81; res $([ $? = 0 ] && echo 1 || echo 0) "migración RC8.1 aplicada sobre el respaldo RC8 ($(echo $RC81 | wc -w | tr -d ' ') archivo)"
res $([ "$(q rc81_rec_a "$HUELLA")" = "$antes" ] && echo 1 || echo 0) "datos de la tienda, permisos, historial y moneda intactos"
res $([ "$(q rc81_rec_a "$NO_SA")" = "$nosa" ] && echo 1 || echo 0) "derechos financieros de las cuentas NO superadministradoras idénticos ($(echo "$nosa" | tr ',' '\n' | grep -c .) pares persona·clave)"
res $([ "$(q rc81_rec_a "$SA_FIN")" = "$expl" ] && echo 1 || echo 0) "superadministradoras: solo los permisos explícitos preexistentes pasan a tener efecto ($expl; ninguno implícito)"
res $([ "$(q rc81_rec_a "select count(*) from pg_trigger where tgname in ('admin_guardia_fin_rol_permiso','admin_guardia_fin_asignacion','admin_guardia_fin_excepcion','admin_permisos_historial_inmutable')")" = 4 ] && echo 1 || echo 0) \
    "guardas de autoasignación e historial inmutable presentes"

echo "== b) Fallo controlado de migración y reaplicación segura"
restaurar rc81_rec_b "$PREVIO"
{ cat "$MIG/$(echo $RC81 | awk '{print $1}')"; echo; echo "do \$\$ begin raise exception 'FALLO CONTROLADO (prueba RC8.1)'; end \$\$;"; } > "$TMP/fallida.sql"
psql "$SRV/rc81_rec_b" -X1q -v ON_ERROR_STOP=1 -f "$TMP/fallida.sql" > "$OUT/fallo-controlado.log" 2>&1; rc=$?
res $([ $rc != 0 ] && grep -q "FALLO CONTROLADO" "$OUT/fallo-controlado.log" && echo 1 || echo 0) "la migración con fallo inyectado se aborta"
res $([ "$(q rc81_rec_b "select prosrc like '%not is_super_admin%' from pg_proc where proname = 'admin_permiso_financiero_vigente'")" = t ] && echo 1 || echo 0) "atomicidad: sigue la definición de RC8"
migrar rc81_rec_b $RC81; res $([ $? = 0 ] && echo 1 || echo 0) "reaplicación limpia tras el fallo"
res $([ "$(q rc81_rec_b "$HUELLA")" = "$antes" ] && echo 1 || echo 0) "datos intactos tras la reaplicación"

echo "== c) Respaldo y restauración de la base RC8.1 en uso"
pg_dump "$SRV/postgres" -Fc -n public -n auth -n storage -f "$OUT/rc81-en-uso.dump" > "$OUT/dump.log" 2>&1
res $([ -s "$OUT/rc81-en-uso.dump" ] && echo 1 || echo 0) "respaldo de la base RC8.1 ($(du -h "$OUT/rc81-en-uso.dump" | cut -f1))"
restaurar rc81_rec_c "$OUT/rc81-en-uso.dump"
orig=$(q postgres "$HUELLA"); rest=$(q rc81_rec_c "$HUELLA")
res $([ "$orig" = "$rest" ] && [ -n "$orig" ] && echo 1 || echo 0) "datos, permisos e historial conservados en la restauración"
res $([ "$(q rc81_rec_c "select prosrc not like '%not is_super_admin%' from pg_proc where proname = 'admin_permiso_financiero_vigente'")" = t ] && echo 1 || echo 0) "la restauración conserva la lógica RC8.1"

echo "== d) Rollback de esquema RC8.1 → RC8 (generado; nunca silencioso)"
sa=$(q rc81_rec_c "select user_id from public.user_roles where is_super_admin and not is_revoked order by created_at limit 1")
q rc81_rec_c "insert into public.admin_user_permission_overrides (user_id, permission_key, allowed) values ('$sa', 'store_finance.prepare', true) on conflict (user_id, permission_key) do update set allowed = true" > /dev/null
psql "$SRV/rc81_rec_c" -X -v ON_ERROR_STOP=1 -f "$RAIZ/supabase/rollbacks/tienda_rc81.down.sql" > "$OUT/rollback-con-explicitos.log" 2>&1; rc=$?
res $([ $rc != 0 ] && grep -q "no hay rollback silencioso" "$OUT/rollback-con-explicitos.log" && echo 1 || echo 0) "con permisos explícitos de superadministradoras el rollback se NIEGA"
res $([ "$(q rc81_rec_c "select prosrc not like '%not is_super_admin%' from pg_proc where proname = 'admin_permiso_financiero_vigente'")" = t ] && echo 1 || echo 0) "tras la negativa, RC8.1 sigue intacta"
restaurar rc81_rec_ref "$PREVIO"
psql "$SRV/rc81_rec_a" -X -v ON_ERROR_STOP=1 -f "$RAIZ/supabase/rollbacks/tienda_rc81.down.sql" > "$OUT/rollback-sin-explicitos.log" 2>&1; rc=$?
res $([ $rc = 0 ] && echo 1 || echo 0) "sin permisos explícitos de superadministradoras el rollback se aplica"
python3 "$RAIZ/supabase/scripts/comparar_esquemas.py" "psql $SRV/rc81_rec_ref" "psql $SRV/rc81_rec_a" --json "$OUT/rollback-vs-rc8.json" > "$OUT/rollback-vs-rc8.txt" 2>&1
difs=$(python3 -c "import json,sys; d=json.load(open(sys.argv[1])); print('?' if any('error' in v for v in d.values()) else sum(len(l) for v in d.values() for l in v.values()))" "$OUT/rollback-vs-rc8.json" 2>/dev/null || echo "?")
res $([ "$difs" = 0 ] && echo 1 || echo 0) "esquema devuelto idéntico al de RC8 (comparar_esquemas: $difs diferencias)"
res $([ "$(q rc81_rec_a "$HUELLA")" = "$antes" ] && echo 1 || echo 0) "datos conservados tras el rollback"
python3 "$RAIZ/supabase/scripts/generar_rollback_rc81.py" --comprobar; res $([ $? = 0 ] && echo 1 || echo 0) "el rollback versionado coincide con el generado"

echo "== e) Restauración de código: auditoría de RC8 (commit $RC8_SHA) contra el esquema devuelto a RC8"
git -C "$RAIZ" worktree add --detach "$TMP/rc8" "$RC8_SHA" > /dev/null 2>&1
( cd "$TMP/rc8/supabase" && PSQL="psql $SRV/rc81_rec_a" python3 tests/store_audit.py > "$OUT/rc8-audit-tras-rollback.log" 2>&1 ); rc=$?
linea=$(grep -E "pruebas OK" "$OUT/rc8-audit-tras-rollback.log" | tail -1)
res $([ $rc = 0 ] && echo 1 || echo 0) "store_audit de RC8 sobre la base devuelta a RC8: $linea"
git -C "$RAIZ" worktree remove --force "$TMP/rc8" > /dev/null 2>&1

for db in rc81_rec_a rc81_rec_b rc81_rec_c rc81_rec_ref; do psql "$SRV/postgres" -Xqc "drop database if exists $db" >/dev/null 2>&1; done   # bases temporales propias
rm -rf "$TMP"
echo "Resultado: $ok PASS, $ko FAIL (evidencia en $OUT)"; [ $ko = 0 ]
