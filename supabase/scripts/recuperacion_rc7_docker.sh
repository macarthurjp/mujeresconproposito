#!/bin/bash
# RC7 §38 · Verificación de recuperación en Supabase Docker DESECHABLE (127.0.0.1). Trabaja SOLO en bases temporales propias
# (rc7_rec_*) del mismo servidor; nunca toca la base principal de la instancia ni otros proyectos (MatMax incluido).
#   PREVIO=<respaldo pg_dump -Fc de una base RC6 CON datos> bash supabase/scripts/recuperacion_rc7_docker.sh
# a) actualización RC6→RC7 desde el respaldo (datos conservados, históricos sin aprobaciones inventadas, claves financieras retiradas
#    de los roles y registradas en el historial); b) fallo controlado (atómico) y reaplicación; c) respaldo y restauración de la base
#    RC7 en uso; d) rollback de esquema: RECHAZADO con datos de RC7 y aplicado sin ellos (conservando el historial); e) código RC6
#    (su auditoría en el commit RC6) contra el esquema devuelto a RC6.
set -uo pipefail
RAIZ=$(cd "$(dirname "$0")/../.." && pwd); MIG="$RAIZ/supabase/migrations"
SRV=${SRV:-postgresql://postgres:postgres@127.0.0.1:57322}
case "$SRV" in postgresql://*@127.0.0.1:*) ;; *) echo "ABORTADO: servidor no local" >&2; exit 2 ;; esac
PREVIO=${PREVIO:?PREVIO (respaldo pg_dump -Fc de una base RC6 con datos) obligatorio}
RC6_SHA=${RC6_SHA:-558d935}
OUT=${OUT:-$HOME/mcp930-rc7/informe/rc7/recuperacion}; mkdir -p "$OUT"; TMP=$(mktemp -d)
RC7=$(ls "$MIG" | grep -E '^20261206[0-9]{6}_tienda_rc7_.*\.sql$' | sort)
ok=0; ko=0
res() { if [ "$1" = 1 ]; then ok=$((ok+1)); echo "PASS  $2"; else ko=$((ko+1)); echo "FAIL  $2"; fi; }
q() { psql "$SRV/$1" -XAtqc "$2" 2>&1; }
nueva() { psql "$SRV/postgres" -Xqc "drop database if exists $1" -c "create database $1" >/dev/null 2>&1; }
restaurar() { nueva "$1"; pg_restore -d "$SRV/$1" --no-owner "$2" > "$OUT/restore-$1.log" 2>&1; }
migrar() { local db=$1; shift; for f in "$@"; do psql "$SRV/$db" -X1q -v ON_ERROR_STOP=1 -f "$MIG/$f" >> "$OUT/migrar-$db.log" 2>&1 || return 1; done; }
HUELLA="select (select count(*) from public.tienda_ordenes)||'|'||(select coalesce(sum(total),0) from public.tienda_ordenes)||'|'||(select count(*) from public.tienda_orden_vendedores)
  ||'|'||(select count(*) from public.tienda_reembolsos)||'|'||(select count(*) from public.tienda_ajustes_vendedor)||'|'||(select count(*) from public.tienda_liquidaciones_vendedor)
  ||'|'||(select coalesce(sum(aporte_neto),0) from public.tienda_liquidaciones_vendedor where estado='confirmada')||'|'||(select count(*) from public.tienda_conciliaciones)
  ||'|'||(select count(*) from public.tienda_justificantes)||'|'||(select count(*) from public.tienda_auditoria)"
huella() { q "$1" "$HUELLA"; }

echo "== a) Actualización RC6 → RC7 desde el respaldo con datos"
restaurar rc7_rec_a "$PREVIO"
antes=$(huella rc7_rec_a)
fin_roles=$(q rc7_rec_a "select count(*) from public.admin_role_permissions where permission_key in ('store_orders.confirm_payment','store_finance.refund','store_finance.prepare','store_finance.settle','store_finance.receipts','store_finance.export')")
conf=$(q rc7_rec_a "select count(*) from public.tienda_liquidaciones_vendedor where estado='confirmada'")
activa_antes=$(q rc7_rec_a "select activa from public.tienda_config")
migrar rc7_rec_a $RC7; res $([ $? = 0 ] && echo 1 || echo 0) "migraciones RC7 aplicadas sobre el respaldo RC6 ($(echo $RC7 | wc -w | tr -d ' ') archivos)"
res $([ "$(huella rc7_rec_a)" = "$antes" ] && echo 1 || echo 0) "pedidos, operaciones, reembolsos, ajustes, liquidaciones, cobros, justificantes y auditoría intactos ($antes)"
res $([ "$(q rc7_rec_a "select count(*) from public.tienda_liquidaciones_vendedor where estado='confirmada' and not doble_validacion and validada_por is null")" = "$conf" ] && echo 1 || echo 0) \
    "las $conf liquidaciones confirmadas en RC6 quedan como históricas sin doble validación (sin aprobaciones inventadas)"
res $([ "$(q rc7_rec_a "select count(*) from public.admin_role_permissions where public.admin_es_permiso_financiero(permission_key)")" = 0 ] \
      && [ "$(q rc7_rec_a "select count(*) from public.admin_permisos_historial where evento='rol.permiso_retirado' and origen='migracion_rc7'")" = "$fin_roles" ] && echo 1 || echo 0) \
    "$fin_roles claves financieras retiradas de los roles y registradas en el historial (origen migracion_rc7)"
res $([ "$(q rc7_rec_a "select count(*) from public.admin_permisos_financieros")" = 0 ] && echo 1 || echo 0) "ninguna autorización financiera inventada"
res $([ "$(q rc7_rec_a "select count(*) from public.admin_roles where es_plantilla")" = 6 ] && echo 1 || echo 0) "seis plantillas de perfil"
res $([ "$(q rc7_rec_a "select activa from public.tienda_config")" = "$activa_antes" ] && echo 1 || echo 0) "la migración no cambia la activación de la tienda (activa=$activa_antes)"

echo "== b) Fallo controlado de migración y reaplicación segura"
restaurar rc7_rec_b "$PREVIO"
primera=$(echo $RC7 | awk '{print $1}')
{ cat "$MIG/$primera"; echo; echo "do \$\$ begin raise exception 'FALLO CONTROLADO (prueba §38)'; end \$\$;"; } > "$TMP/fallida.sql"
psql "$SRV/rc7_rec_b" -X1q -v ON_ERROR_STOP=1 -f "$TMP/fallida.sql" > "$OUT/fallo-controlado.log" 2>&1; rc=$?
res $([ $rc != 0 ] && grep -q "FALLO CONTROLADO" "$OUT/fallo-controlado.log" && echo 1 || echo 0) "la migración con fallo inyectado se aborta"
res $([ "$(q rc7_rec_b "select to_regclass('public.admin_permisos_financieros') is null and not exists (select 1 from information_schema.columns where table_schema='public' and table_name='admin_roles' and column_name='es_plantilla')")" = t ] && echo 1 || echo 0) "atomicidad: ningún objeto de RC7 quedó a medias"
res $([ "$(huella rc7_rec_b)" = "$antes" ] && echo 1 || echo 0) "datos RC6 intactos tras el fallo"
migrar rc7_rec_b $RC7; res $([ $? = 0 ] && echo 1 || echo 0) "reaplicación limpia de RC7 tras el fallo"
res $([ "$(huella rc7_rec_b)" = "$antes" ] && echo 1 || echo 0) "datos intactos tras la reaplicación"

echo "== c) Respaldo y restauración de la base RC7 en uso (con datos creados bajo RC7)"
pg_dump "$SRV/postgres" -Fc -n public -n auth -n storage -f "$OUT/rc7-en-uso.dump" > "$OUT/dump-rc7.log" 2>&1
res $([ -s "$OUT/rc7-en-uso.dump" ] && echo 1 || echo 0) "respaldo de la base RC7 ($(du -h "$OUT/rc7-en-uso.dump" | cut -f1))"
restaurar rc7_rec_c "$OUT/rc7-en-uso.dump"
CUENTA="$HUELLA||'|'||(select count(*) from public.admin_permiso_solicitudes)||'|'||(select count(*) from public.admin_permisos_financieros)
  ||'|'||(select count(*) from public.admin_permisos_historial)||'|'||(select count(*) from public.tienda_regularizaciones)||'|'||(select count(*) from public.tienda_notificaciones)"
orig=$(q postgres "$CUENTA"); rest=$(q rc7_rec_c "$CUENTA")
res $([ "$orig" = "$rest" ] && [ -n "$orig" ] && echo 1 || echo 0) "operaciones, cobros, regularizaciones, autorizaciones, historial y avisos conservados ($rest)"
res $([ "$(q rc7_rec_c "select count(*) from pg_trigger where tgname = 'admin_permisos_historial_inmutable'")" = 1 ] && echo 1 || echo 0) "la protección del historial se restaura con la base"

echo "== d) Rollback de esquema RC7 → RC6 (generado; nunca destructivo)"
psql "$SRV/rc7_rec_c" -X -v ON_ERROR_STOP=1 -f "$RAIZ/supabase/rollbacks/tienda_rc7.down.sql" > "$OUT/rollback-con-datos.log" 2>&1; rc=$?
res $([ $rc != 0 ] && grep -q "no hay rollback destructivo" "$OUT/rollback-con-datos.log" && echo 1 || echo 0) "con datos propios de RC7 el rollback se NIEGA"
res $([ "$(q rc7_rec_c "$CUENTA")" = "$orig" ] && echo 1 || echo 0) "tras la negativa, todo sigue intacto"
hist_a=$(q rc7_rec_a "select count(*) from public.admin_permisos_historial")
psql "$SRV/rc7_rec_a" -X -v ON_ERROR_STOP=1 -f "$RAIZ/supabase/rollbacks/tienda_rc7.down.sql" > "$OUT/rollback-sin-datos.log" 2>&1; rc=$?
res $([ $rc = 0 ] && echo 1 || echo 0) "sin datos propios de RC7 el rollback se aplica"
res $([ "$(q rc7_rec_a "select to_regclass('public.admin_permisos_financieros') is null and to_regclass('public.tienda_regularizaciones') is null and not exists (select 1 from information_schema.columns where table_name='admin_roles' and column_name='es_plantilla')")" = t ] && echo 1 || echo 0) "esquema devuelto a RC6"
res $([ "$(huella rc7_rec_a)" = "$antes" ] && echo 1 || echo 0) "datos RC6 conservados tras el rollback"
res $([ "$(q rc7_rec_a "select count(*) from public.admin_permisos_historial")" = "$hist_a" ] && echo 1 || echo 0) "el historial de permisos se conserva ($hist_a filas)"
python3 "$RAIZ/supabase/scripts/generar_rollback_rc7.py" --comprobar; res $([ $? = 0 ] && echo 1 || echo 0) "el rollback versionado coincide con el generado"

echo "== e) Restauración de código: auditoría de RC6 (commit $RC6_SHA) contra el esquema devuelto a RC6"
git -C "$RAIZ" worktree add --detach "$TMP/rc6" "$RC6_SHA" > /dev/null 2>&1
( cd "$TMP/rc6/supabase" && PSQL="psql $SRV/rc7_rec_a" python3 tests/store_audit.py > "$OUT/rc6-audit-tras-rollback.log" 2>&1 ); rc=$?
linea=$(grep -E "pruebas OK" "$OUT/rc6-audit-tras-rollback.log" | tail -1)
res $([ $rc = 0 ] && echo 1 || echo 0) "store_audit de RC6 sobre la base devuelta a RC6: $linea"
git -C "$RAIZ" worktree remove --force "$TMP/rc6" > /dev/null 2>&1

for db in rc7_rec_a rc7_rec_b rc7_rec_c; do psql "$SRV/postgres" -Xqc "drop database if exists $db" >/dev/null 2>&1; done   # bases temporales propias
rm -rf "$TMP"
echo "Resultado: $ok PASS, $ko FAIL (evidencia en $OUT)"; [ $ko = 0 ]
