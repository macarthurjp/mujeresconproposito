#!/bin/bash
# RC6 §35 · Verificación de recuperación en Supabase Docker DESECHABLE (127.0.0.1). Trabaja SOLO en bases temporales propias
# (rc6_rec_*) del mismo servidor; nunca toca la base principal de la instancia ni otros proyectos (MatMax incluido).
#   PREVIO=<pre-rc6.dump> bash supabase/scripts/recuperacion_rc6_docker.sh
# a) actualización RC5→RC6 desde el respaldo previo; b) fallo controlado de migración (atómico) y reaplicación segura;
# c) respaldo y restauración de la base RC6 en uso, con conservación de operaciones; d) rollback de esquema: permitido solo sin
# datos propios de RC6 y RECHAZADO con datos de RC6 (no hay rollback destructivo automático); e) código de RC5 (su propia auditoría
# en el commit RC5) contra el esquema devuelto a RC5.
set -uo pipefail
RAIZ=$(cd "$(dirname "$0")/../.." && pwd); MIG="$RAIZ/supabase/migrations"
SRV=${SRV:-postgresql://postgres:postgres@127.0.0.1:56322}
case "$SRV" in postgresql://*@127.0.0.1:*) ;; *) echo "ABORTADO: servidor no local" >&2; exit 2 ;; esac
PREVIO=${PREVIO:?PREVIO (respaldo pg_dump -Fc previo a RC6) obligatorio}
RC5_SHA=${RC5_SHA:-2608169}
OUT=${OUT:-$HOME/mcp930-regresion-rc4b/informe/rc6/recuperacion}; mkdir -p "$OUT"; TMP=$(mktemp -d)
RC6=$(ls "$MIG" | grep -E '^20261205[0-9]{6}_tienda_rc6_.*\.sql$' | sort)
ok=0; ko=0
res() { if [ "$1" = 1 ]; then ok=$((ok+1)); echo "PASS  $2"; else ko=$((ko+1)); echo "FAIL  $2"; fi; }
q() { psql "$SRV/$1" -XAtqc "$2" 2>&1; }
nueva() { psql "$SRV/postgres" -Xqc "drop database if exists $1" -c "create database $1" >/dev/null 2>&1; }
restaurar() { nueva "$1"; pg_restore -d "$SRV/$1" --no-owner "$2" > "$OUT/restore-$1.log" 2>&1; }
migrar() { local db=$1; shift; for f in "$@"; do psql "$SRV/$db" -X1q -v ON_ERROR_STOP=1 -f "$MIG/$f" >> "$OUT/migrar-$db.log" 2>&1 || return 1; done; }
huella() { q "$1" "select (select count(*) from public.tienda_ordenes)||'|'||(select coalesce(sum(total),0) from public.tienda_ordenes)||'|'||(select coalesce(sum(aporte_total),0) from public.tienda_ordenes)"; }

echo "== a) Actualización RC5 → RC6 desde el respaldo previo"
restaurar rc6_rec_a "$PREVIO"
antes=$(huella rc6_rec_a)
migrar rc6_rec_a $RC6; res $([ $? = 0 ] && echo 1 || echo 0) "migraciones RC6 aplicadas sobre el respaldo RC5 ($(echo $RC6 | wc -w | tr -d ' ') archivos)"
res $([ "$(huella rc6_rec_a)" = "$antes" ] && echo 1 || echo 0) "pedidos, totales y aportes intactos ($antes)"
res $([ "$(q rc6_rec_a "select (select count(*) from public.tienda_ordenes) = (select count(*) from public.tienda_orden_vendedores where legado)")" = t ] && echo 1 || echo 0) "una operación «legado» por pedido RC5"
res $([ "$(q rc6_rec_a "select count(*) from public.tienda_ordenes o where o.total <> (select coalesce(sum(total),0) from public.tienda_orden_vendedores s where s.orden_id = o.id)")" = 0 ] && echo 1 || echo 0) "total de cada pedido = suma de sus operaciones"

echo "== b) Fallo controlado de migración y reaplicación segura"
restaurar rc6_rec_b "$PREVIO"
primera=$(echo $RC6 | awk '{print $1}')
{ cat "$MIG/$primera"; echo; echo "do \$\$ begin raise exception 'FALLO CONTROLADO (prueba §35)'; end \$\$;"; } > "$TMP/fallida.sql"
psql "$SRV/rc6_rec_b" -X1q -v ON_ERROR_STOP=1 -f "$TMP/fallida.sql" > "$OUT/fallo-controlado.log" 2>&1; rc=$?
res $([ $rc != 0 ] && grep -q "FALLO CONTROLADO" "$OUT/fallo-controlado.log" && echo 1 || echo 0) "la migración con fallo inyectado se aborta"
res $([ "$(q rc6_rec_b "select to_regclass('public.tienda_vendedores') is null and not exists (select 1 from information_schema.columns where table_schema='public' and table_name='tienda_articulos' and column_name='vendedor_id')")" = t ] && echo 1 || echo 0) "atomicidad: ningún objeto de RC6 quedó a medias"
res $([ "$(huella rc6_rec_b)" = "$antes" ] && echo 1 || echo 0) "datos RC5 intactos tras el fallo"
migrar rc6_rec_b $RC6; res $([ $? = 0 ] && echo 1 || echo 0) "reaplicación limpia de RC6 tras el fallo"
res $([ "$(huella rc6_rec_b)" = "$antes" ] && echo 1 || echo 0) "datos intactos tras la reaplicación"

echo "== c) Respaldo y restauración de la base RC6 en uso (con operaciones creadas bajo RC6)"
pg_dump "$SRV/postgres" -Fc -n public -n auth -n storage -f "$OUT/rc6-en-uso.dump" > "$OUT/dump-rc6.log" 2>&1
res $([ -s "$OUT/rc6-en-uso.dump" ] && echo 1 || echo 0) "respaldo de la base RC6 ($(du -h "$OUT/rc6-en-uso.dump" | cut -f1))"
restaurar rc6_rec_c "$OUT/rc6-en-uso.dump"
CUENTA="select (select count(*) from public.tienda_orden_vendedores)||'|'||(select count(*) from public.tienda_reembolsos)||'|'||(select count(*) from public.tienda_ajustes_vendedor)||'|'||(select count(*) from public.tienda_liquidaciones_vendedor)||'|'||(select coalesce(sum(aporte_neto),0) from public.tienda_liquidaciones_vendedor where estado='confirmada')||'|'||(select count(*) from public.tienda_conciliaciones)||'|'||(select count(*) from public.tienda_justificantes)||'|'||(select count(*) from public.tienda_auditoria)"
orig=$(q postgres "$CUENTA"); rest=$(q rc6_rec_c "$CUENTA")
res $([ "$orig" = "$rest" ] && [ -n "$orig" ] && echo 1 || echo 0) "operaciones, reembolsos, ajustes, liquidaciones, conciliaciones, justificantes y auditoría conservados ($rest)"

echo "== d) Rollback de esquema RC6 → RC5 (generado y probado; nunca destructivo)"
psql "$SRV/rc6_rec_c" -X -v ON_ERROR_STOP=1 -f "$RAIZ/supabase/rollbacks/tienda_rc6.down.sql" > "$OUT/rollback-con-datos.log" 2>&1; rc=$?
res $([ $rc != 0 ] && grep -q "restaura el respaldo previo a RC6" "$OUT/rollback-con-datos.log" && echo 1 || echo 0) "con datos propios de RC6 el rollback se NIEGA (vía: restaurar respaldo)"
res $([ "$(q rc6_rec_c "$CUENTA")" = "$orig" ] && echo 1 || echo 0) "tras la negativa, todo sigue intacto"
psql "$SRV/rc6_rec_a" -X -v ON_ERROR_STOP=1 -c "set tienda.rollback_rc6_con_vendedores = 'si'" -f "$RAIZ/supabase/rollbacks/tienda_rc6.down.sql" > "$OUT/rollback-legado.log" 2>&1; rc=$?
res $([ $rc = 0 ] && echo 1 || echo 0) "sin datos propios de RC6 (solo legado) el rollback se aplica"
res $([ "$(q rc6_rec_a "select to_regclass('public.tienda_orden_vendedores') is null and to_regclass('public.tienda_vendedores') is null")" = t ] && echo 1 || echo 0) "esquema devuelto a RC5"
res $([ "$(huella rc6_rec_a)" = "$antes" ] && echo 1 || echo 0) "datos RC5 conservados tras el rollback"

echo "== e) Restauración de código: auditoría de RC5 (commit $RC5_SHA) contra el esquema devuelto a RC5"
git -C "$RAIZ" worktree add --detach "$TMP/rc5" "$RC5_SHA" > /dev/null 2>&1
( cd "$TMP/rc5" && PSQL="psql $SRV/rc6_rec_a" python3 supabase/tests/store_audit.py > "$OUT/rc5-audit-tras-rollback.log" 2>&1 ); rc=$?
linea=$(grep -E "pruebas OK|FAIL" "$OUT/rc5-audit-tras-rollback.log" | tail -1)
res $([ $rc = 0 ] && echo 1 || echo 0) "store_audit de RC5 sobre la base devuelta a RC5: $linea"
git -C "$RAIZ" worktree remove --force "$TMP/rc5" > /dev/null 2>&1

for db in rc6_rec_a rc6_rec_b rc6_rec_c; do psql "$SRV/postgres" -Xqc "drop database if exists $db" >/dev/null 2>&1; done   # bases temporales propias
rm -rf "$TMP"
echo "Resultado: $ok PASS, $ko FAIL (evidencia en $OUT)"; [ $ko = 0 ]
