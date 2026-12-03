#!/bin/bash
# RC8 · Verificación de actualización y recuperación en Supabase Docker DESECHABLE (127.0.0.1). Trabaja SOLO en bases temporales
# propias (rc8_rec_*) del mismo servidor; nunca modifica la base principal de la instancia (solo la lee para el respaldo) ni otros
# proyectos (MatMax incluido).
#   PREVIO=<pg_dump -Fc de una base RC7 CON datos> LIMPIA=<pg_dump -Fc de una instalación limpia RC7> \
#     bash supabase/scripts/recuperacion_rc8_docker.sh
# a) actualización RC7→RC8 con datos sintéticos: datos, créditos e historial conservados; autorizaciones vigentes convertidas en
#    excepciones del sistema central (sin inventar ni ampliar derechos; superadministradoras sin claves financieras); solicitudes
#    pendientes canceladas; plantillas retiradas; moneda de cada liquidación rellenada sin convertir importes;
# b) fallo controlado (atómico) y reaplicación; c) respaldo y restauración de la base RC8 en uso; d) rollback de esquema: RECHAZADO
#    con datos de RC8 y aplicado sin ellos, con comparación estructural contra RC7; e) auditoría de RC7 (su commit) contra el esquema
#    devuelto a RC7.
set -uo pipefail
RAIZ=$(cd "$(dirname "$0")/../.." && pwd); MIG="$RAIZ/supabase/migrations"
SRV=${SRV:-postgresql://postgres:postgres@127.0.0.1:58322}
case "$SRV" in postgresql://*@127.0.0.1:*) ;; *) echo "ABORTADO: servidor no local" >&2; exit 2 ;; esac
PREVIO=${PREVIO:?PREVIO (respaldo pg_dump -Fc de una base RC7 con datos) obligatorio}
LIMPIA=${LIMPIA:?LIMPIA (respaldo pg_dump -Fc de una instalación limpia RC7) obligatorio}
RC7_SHA=${RC7_SHA:-3bef61c}
OUT=${OUT:-$HOME/mcp930-rc8/informe/rc8/recuperacion}; mkdir -p "$OUT"; TMP=$(mktemp -d)
RC8=$(ls "$MIG" | grep -E '^20261207[0-9]{6}_tienda_rc8_.*\.sql$' | sort)
ok=0; ko=0
res() { if [ "$1" = 1 ]; then ok=$((ok+1)); echo "PASS  $2"; else ko=$((ko+1)); echo "FAIL  $2"; fi; }
q() { psql "$SRV/$1" -XAtqc "$2" 2>&1; }
nueva() { psql "$SRV/postgres" -Xqc "drop database if exists $1" -c "create database $1" >/dev/null 2>&1; }
restaurar() { nueva "$1"; pg_restore -d "$SRV/$1" --no-owner "$2" > "$OUT/restore-$1.log" 2>&1; }
migrar() { local db=$1; shift; for f in "$@"; do psql "$SRV/$db" -X1q -v ON_ERROR_STOP=1 -f "$MIG/$f" >> "$OUT/migrar-$db.log" 2>&1 || return 1; done; }
HUELLA="select (select count(*) from public.tienda_ordenes)||'|'||(select coalesce(sum(total),0) from public.tienda_ordenes)||'|'||(select count(*) from public.tienda_orden_vendedores)
  ||'|'||(select count(*) from public.tienda_reembolsos)||'|'||(select count(*) from public.tienda_ajustes_vendedor)||'|'||(select coalesce(sum(importe),0) from public.tienda_ajustes_vendedor)
  ||'|'||(select coalesce(sum(importe),0) from public.tienda_ajuste_aplicaciones where activo)||'|'||(select count(*) from public.tienda_liquidaciones_vendedor)
  ||'|'||(select coalesce(sum(aporte_neto),0) from public.tienda_liquidaciones_vendedor where estado='confirmada')||'|'||(select count(*) from public.tienda_conciliaciones)
  ||'|'||(select coalesce(sum(importe_bruto),0) from public.tienda_conciliaciones)||'|'||(select count(*) from public.tienda_regularizaciones)
  ||'|'||(select count(*) from public.tienda_justificantes)||'|'||(select count(*) from public.tienda_auditoria)||'|'||(select count(*) from public.tienda_notificaciones)"
ESTADOS="select coalesce(string_agg(numero||':'||estado, ',' order by numero), '') from public.tienda_liquidaciones_vendedor"
huella() { q "$1" "$HUELLA"; }

echo "== a) Actualización RC7 → RC8 desde el respaldo con datos sintéticos"
restaurar rc8_rec_a "$PREVIO"
antes=$(huella rc8_rec_a); estados=$(q rc8_rec_a "$ESTADOS")
hist_antes=$(q rc8_rec_a "select count(*) from public.admin_permisos_historial")
vig=$(q rc8_rec_a "select count(*) from public.admin_permisos_financieros f join public.user_roles u on u.user_id=f.user_id and not u.is_revoked and not u.is_super_admin where f.revocado_at is null")
vig_super=$(q rc8_rec_a "select count(*) from public.admin_permisos_financieros f join public.user_roles u on u.user_id=f.user_id where f.revocado_at is null and (u.is_super_admin or u.is_revoked)")
pend=$(q rc8_rec_a "select count(*) from public.admin_permiso_solicitudes where estado='pendiente'")
plant_asig=$(q rc8_rec_a "select count(*) from public.admin_roles r where r.es_plantilla and exists (select 1 from public.admin_role_assignments a where a.role_id=r.id)")
activa_antes=$(q rc8_rec_a "select activa||'|'||moneda from public.tienda_config")
# Derechos efectivos de las cuentas NO superadministradoras (las superadministradoras pierden toda clave financiera: GOB-1).
DERECHOS="select coalesce(string_agg(u.user_id||':'||k, ',' order by u.user_id, k), '') from public.user_roles u cross join unnest(array['store_orders.confirm_payment','store_finance.refund','store_finance.prepare','store_finance.settle','store_finance.receipts','store_finance.export']) k where not u.is_super_admin and public.admin_permiso_financiero_vigente(u.user_id, k)"
SUPER_FIN="select count(*) from public.user_roles u cross join unnest(array['store_orders.confirm_payment','store_finance.refund','store_finance.prepare','store_finance.settle','store_finance.receipts','store_finance.export']) k where u.is_super_admin and public.admin_permiso_financiero_vigente(u.user_id, k)"
super_antes=$(q rc8_rec_a "$SUPER_FIN")
derechos_antes=$(q rc8_rec_a "$DERECHOS")
migrar rc8_rec_a $RC8; res $([ $? = 0 ] && echo 1 || echo 0) "migración RC8 aplicada sobre el respaldo RC7 ($(echo $RC8 | wc -w | tr -d ' ') archivo)"
res $([ "$(huella rc8_rec_a)" = "$antes" ] && echo 1 || echo 0) "pedidos, operaciones, reembolsos, créditos y aplicaciones, liquidaciones, cobros, ajustes, justificantes, auditoría y avisos intactos"
res $([ "$(q rc8_rec_a "$ESTADOS")" = "$estados" ] && echo 1 || echo 0) "ninguna liquidación cambia de estado ($(echo "$estados" | tr ',' '\n' | grep -c .) liquidaciones)"
res $([ "$(q rc8_rec_a "select count(*) from public.tienda_liquidaciones_vendedor where moneda is null or moneda !~ '^[A-Z]{3}$'")" = 0 ] && echo 1 || echo 0) \
    "moneda rellenada en todas las liquidaciones históricas ($(q rc8_rec_a "select coalesce(string_agg(moneda||'='||n, ','), '-') from (select moneda, count(*) n from public.tienda_liquidaciones_vendedor group by 1 order by 1) x"))"
res $([ "$(q rc8_rec_a "select count(*) from public.admin_permisos_financieros where revocado_at is null")" = 0 ] \
      && [ "$(q rc8_rec_a "select count(*) from public.admin_permisos_financieros where revocacion_motivo like 'Convertida en permiso granular central%'")" = "$((vig + vig_super))" ] && echo 1 || echo 0) \
    "$((vig + vig_super)) autorizaciones RC7 vigentes cerradas con motivo de conversión (tablas conservadas como historia)"
res $([ "$(q rc8_rec_a "$DERECHOS")" = "$derechos_antes" ] && echo 1 || echo 0) \
    "derechos financieros efectivos de las cuentas no superadministradoras idénticos ($(echo "$derechos_antes" | tr ',' '\n' | grep -c .) pares persona·clave)"
res $([ "$(q rc8_rec_a "$SUPER_FIN")" = 0 ] && echo 1 || echo 0) \
    "GOB-1: las superadministradoras quedan sin claves financieras (tenían $super_antes pares por autorización RC7; $vig_super autorizaciones de superadministradoras o cuentas revocadas no se convierten)"
res $([ "$(q rc8_rec_a "select count(*) from public.admin_user_permission_overrides o join public.user_roles u on u.user_id=o.user_id where o.allowed and u.is_super_admin and public.admin_es_permiso_financiero(o.permission_key)")" = 0 ] && echo 1 || echo 0) \
    "ninguna superadministradora recibe claves financieras"
res $([ "$(q rc8_rec_a "select count(*) from public.admin_permiso_solicitudes where estado='pendiente'")" = 0 ] \
      && [ "$(q rc8_rec_a "select count(*) from public.admin_permiso_solicitudes where resolucion_motivo like 'Circuito de solicitudes retirado en RC8%'")" = "$pend" ] && echo 1 || echo 0) \
    "$pend solicitudes pendientes canceladas con motivo"
res $([ "$(q rc8_rec_a "select count(*) from public.admin_roles where es_plantilla")" = 0 ] \
      && [ "$(q rc8_rec_a "select count(*) from public.admin_roles r where exists (select 1 from public.admin_role_assignments a where a.role_id=r.id) and r.plantilla_clave is null")" -ge "$plant_asig" ] && echo 1 || echo 0) \
    "plantillas retiradas ($plant_asig asignadas pasan a roles normales; ninguna asignación perdida)"
res $([ "$(q rc8_rec_a "select count(*) from public.admin_permisos_historial")" -ge "$hist_antes" ] \
      && [ "$(q rc8_rec_a "select count(*) from public.admin_permisos_historial where origen='migracion_rc8'")" -ge "$vig" ] && echo 1 || echo 0) \
    "historial conservado ($hist_antes filas previas) y conversiones registradas con origen migracion_rc8"
res $([ "$(q rc8_rec_a "select activa||'|'||moneda from public.tienda_config")" = "$activa_antes" ] && echo 1 || echo 0) "la migración no cambia la activación ni la moneda de la tienda ($activa_antes)"
res $([ "$(q rc8_rec_a "select count(*) from public.tienda_liquidaciones_vendedor l where (public.tienda_liquidacion_saldo(l.id)->>'pendiente') is null")" = 0 ] && echo 1 || echo 0) \
    "el saldo simplificado se calcula para todas las liquidaciones históricas"

echo "== b) Fallo controlado de migración y reaplicación segura"
restaurar rc8_rec_b "$PREVIO"
{ cat "$MIG/$(echo $RC8 | awk '{print $1}')"; echo; echo "do \$\$ begin raise exception 'FALLO CONTROLADO (prueba RC8)'; end \$\$;"; } > "$TMP/fallida.sql"
psql "$SRV/rc8_rec_b" -X1q -v ON_ERROR_STOP=1 -f "$TMP/fallida.sql" > "$OUT/fallo-controlado.log" 2>&1; rc=$?
res $([ $rc != 0 ] && grep -q "FALLO CONTROLADO" "$OUT/fallo-controlado.log" && echo 1 || echo 0) "la migración con fallo inyectado se aborta"
res $([ "$(q rc8_rec_b "select to_regprocedure('public.tienda_monedas_resumen()') is null and not exists (select 1 from information_schema.columns where table_schema='public' and table_name='tienda_liquidaciones_vendedor' and column_name='moneda') and (select count(*) from public.admin_roles where es_plantilla) > 0 and (select count(*) from public.admin_permisos_financieros where revocacion_motivo like 'Convertida%') = 0")" = t ] && echo 1 || echo 0) \
    "atomicidad: ni esquema ni datos de RC8 a medias (plantillas y autorizaciones de RC7 intactas)"
res $([ "$(huella rc8_rec_b)" = "$antes" ] && echo 1 || echo 0) "datos RC7 intactos tras el fallo"
migrar rc8_rec_b $RC8; res $([ $? = 0 ] && echo 1 || echo 0) "reaplicación limpia de RC8 tras el fallo"
res $([ "$(huella rc8_rec_b)" = "$antes" ] && echo 1 || echo 0) "datos intactos tras la reaplicación"

echo "== c) Respaldo y restauración de la base RC8 en uso (con datos creados bajo RC8)"
pg_dump "$SRV/postgres" -Fc -n public -n auth -n storage -f "$OUT/rc8-en-uso.dump" > "$OUT/dump-rc8.log" 2>&1
res $([ -s "$OUT/rc8-en-uso.dump" ] && echo 1 || echo 0) "respaldo de la base RC8 ($(du -h "$OUT/rc8-en-uso.dump" | cut -f1))"
restaurar rc8_rec_c "$OUT/rc8-en-uso.dump"
CUENTA="$HUELLA||'|'||(select count(*) from public.admin_user_permission_overrides)||'|'||(select count(*) from public.admin_role_permissions)
  ||'|'||(select count(*) from public.admin_permisos_historial)||'|'||(select count(*) from public.tienda_regularizaciones where tipo='credito_aplicado')||'|'||(select moneda from public.tienda_config)"
orig=$(q postgres "$CUENTA"); rest=$(q rc8_rec_c "$CUENTA")
res $([ "$orig" = "$rest" ] && [ -n "$orig" ] && echo 1 || echo 0) "operaciones, cobros, ajustes, permisos, historial, avisos y moneda conservados"
res $([ "$(q rc8_rec_c "select count(*) from pg_trigger where tgname in ('admin_permisos_historial_inmutable','admin_guardia_fin_excepcion','admin_guardia_fin_rol_permiso','admin_guardia_fin_asignacion','tienda_config_moneda_guardia')")" = 5 ] && echo 1 || echo 0) \
    "las guardas (historial inmutable, permisos financieros, moneda) se restauran con la base"

echo "== d) Rollback de esquema RC8 → RC7 (generado; nunca destructivo)"
psql "$SRV/rc8_rec_c" -X -v ON_ERROR_STOP=1 -f "$RAIZ/supabase/rollbacks/tienda_rc8.down.sql" > "$OUT/rollback-con-datos.log" 2>&1; rc=$?
res $([ $rc != 0 ] && grep -q "no hay rollback destructivo" "$OUT/rollback-con-datos.log" && echo 1 || echo 0) "con datos propios de RC8 el rollback se NIEGA"
res $([ "$(q rc8_rec_c "$CUENTA")" = "$orig" ] && echo 1 || echo 0) "tras la negativa, todo sigue intacto"
restaurar rc8_rec_ref "$LIMPIA"; restaurar rc8_rec_d "$LIMPIA"
# Precondición: base RC7 SIN autorizaciones financieras vigentes (la instalación limpia trae usuarios de prueba RBAC con
# autorizaciones; con ellas RC8 crea excepciones financieras y el rollback se niega, como se comprueba arriba). Se revocan con
# la vía de RC7 (actualización registrada en el historial), no se borra nada.
psql "$SRV/rc8_rec_d" -Xq -v ON_ERROR_STOP=1 -c "select set_config('mcp930.origen','prueba_rollback_rc8',false); update public.admin_permisos_financieros set revocado_at = now(), revocacion_motivo = 'Precondición de la prueba de rollback RC8 (sin autorizaciones vigentes)' where revocado_at is null" > "$OUT/precondicion-d.log" 2>&1
res $([ "$(q rc8_rec_d "select count(*) from public.admin_permisos_financieros where revocado_at is null")" = 0 ] && echo 1 || echo 0) "precondición: RC7 sin autorizaciones financieras vigentes (revocadas con historial)"
antes_d=$(huella rc8_rec_d)
migrar rc8_rec_d $RC8; res $([ $? = 0 ] && echo 1 || echo 0) "instalación limpia RC7 actualizada a RC8"
hist_d=$(q rc8_rec_d "select count(*) from public.admin_permisos_historial")
psql "$SRV/rc8_rec_d" -X -v ON_ERROR_STOP=1 -f "$RAIZ/supabase/rollbacks/tienda_rc8.down.sql" > "$OUT/rollback-sin-datos.log" 2>&1; rc=$?
res $([ $rc = 0 ] && echo 1 || echo 0) "sin datos propios de RC8 el rollback se aplica"
python3 "$RAIZ/supabase/scripts/comparar_esquemas.py" "psql $SRV/rc8_rec_ref" "psql $SRV/rc8_rec_d" --json "$OUT/rollback-vs-rc7.json" > "$OUT/rollback-vs-rc7.txt" 2>&1
difs=$(python3 -c "import json,sys; d=json.load(open(sys.argv[1])); print('?' if any('error' in v for v in d.values()) else sum(len(l) for v in d.values() for l in v.values()))" "$OUT/rollback-vs-rc7.json" 2>/dev/null || echo "?")
res $([ "$difs" = 0 ] && echo 1 || echo 0) "esquema devuelto idéntico al de RC7 (comparar_esquemas: $difs diferencias; detalle en rollback-vs-rc7.txt)"
res $([ "$(huella rc8_rec_d)" = "$antes_d" ] && [ "$(q rc8_rec_d "select count(*) from public.admin_roles where es_plantilla")" = 6 ] && echo 1 || echo 0) "datos conservados y seis plantillas de RC7 restauradas"
res $([ "$(q rc8_rec_d "select count(*) from public.admin_permisos_historial")" -ge "$hist_d" ] && echo 1 || echo 0) "el historial de permisos se conserva ($hist_d filas)"
python3 "$RAIZ/supabase/scripts/generar_rollback_rc8.py" --comprobar; res $([ $? = 0 ] && echo 1 || echo 0) "el rollback versionado coincide con el generado"

echo "== e) Restauración de código: auditoría de RC7 (commit $RC7_SHA) contra el esquema devuelto a RC7"
git -C "$RAIZ" worktree add --detach "$TMP/rc7" "$RC7_SHA" > /dev/null 2>&1
( cd "$TMP/rc7/supabase" && PSQL="psql $SRV/rc8_rec_d" python3 tests/store_audit.py > "$OUT/rc7-audit-tras-rollback.log" 2>&1 ); rc=$?
linea=$(grep -E "pruebas OK" "$OUT/rc7-audit-tras-rollback.log" | tail -1)
res $([ $rc = 0 ] && echo 1 || echo 0) "store_audit de RC7 sobre la base devuelta a RC7: $linea"
git -C "$RAIZ" worktree remove --force "$TMP/rc7" > /dev/null 2>&1

for db in rc8_rec_a rc8_rec_b rc8_rec_c rc8_rec_d rc8_rec_ref; do psql "$SRV/postgres" -Xqc "drop database if exists $db" >/dev/null 2>&1; done   # bases temporales propias
rm -rf "$TMP"
echo "Resultado: $ok PASS, $ko FAIL (evidencia en $OUT)"; [ $ko = 0 ]
