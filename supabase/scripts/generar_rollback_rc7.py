#!/usr/bin/env python3
"""Genera supabase/rollbacks/tienda_rc7.down.sql: vuelve el ESQUEMA de RC7 al de RC6 sin destruir datos financieros ni auditoría.

Las funciones que RC7 sustituyó se restauran copiando LITERALMENTE su última definición en las migraciones anteriores a RC7
(misma técnica que generar_rollback_rc6.py). Uso (sin conexión a ninguna base):
  python3 supabase/scripts/generar_rollback_rc7.py            → escribe el archivo
  python3 supabase/scripts/generar_rollback_rc7.py --comprobar → falla si el archivo no coincide con lo generado
"""
import os, re, sys

SB = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
MIG = os.path.join(SB, "migrations")
SALIDA = os.path.join(SB, "rollbacks", "tienda_rc7.down.sql")
PREVIAS = sorted(f for f in os.listdir(MIG) if f.endswith(".sql") and f[:14] < "20261206000000")
RC7 = sorted(f for f in os.listdir(MIG) if f[:14] >= "20261206000000" and "rc7" in f)


def definiciones(archivos):
    """{nombre: (archivo, texto de la última definición)} y {nombre: [grant/revoke]} en orden de migración."""
    defs, permisos = {}, {}
    for f in archivos:
        s = open(os.path.join(MIG, f), encoding="utf-8").read()
        for m in re.finditer(r"create (?:or replace )?function (public\.\w+)\s*\(", s, re.I):
            tag = re.compile(r"as\s+(\$\w*\$)", re.I).search(s, m.end())
            fin = s.index(tag.group(1), tag.end()) + len(tag.group(1))
            fin = s.index(";", fin) + 1
            defs[m.group(1)] = (f, s[m.start():fin])
        for m in re.finditer(r"^(?:grant|revoke)[^\n]*function (public\.\w+)\([^\n]*$", s, re.I | re.M):
            permisos.setdefault(m.group(1), []).append((f, m.group(0)))
    return defs, permisos


TRIGGERS = [("admin_hist_asignacion", "admin_role_assignments"), ("admin_hist_rol_permiso", "admin_role_permissions"),
            ("admin_guardia_rol_permiso", "admin_role_permissions"), ("admin_hist_excepcion", "admin_user_permission_overrides"),
            ("admin_guardia_excepcion", "admin_user_permission_overrides"), ("admin_hist_rol", "admin_roles"), ("admin_guardia_plantilla", "admin_roles"),
            ("admin_guardia_plantilla_alta", "admin_roles"), ("admin_hist_usuario", "user_roles"), ("tienda_notif_operacion", "tienda_orden_vendedores"),
            ("tienda_notif_prorroga", "tienda_reserva_prorrogas"), ("tienda_notif_reembolso", "tienda_reembolsos"),
            ("tienda_notif_liquidacion", "tienda_liquidaciones_vendedor"), ("tienda_notif_cobro", "tienda_conciliaciones")]
# Se conservan (el historial de permisos NO se borra en un rollback: es auditoría).
CONSERVAR = {"public.admin_historial_inmutable"}


def generar():
    dprev, pprev = definiciones(PREVIAS)
    d7, _ = definiciones(RC7)
    sustituidas = sorted(k for k in d7 if k in dprev)
    nuevas = sorted(k for k in d7 if k not in dprev and k not in CONSERVAR)
    out = [f"""-- ROLLBACK de RC7 → RC6 de la Tienda Solidaria (migraciones {', '.join(f[:14] for f in RC7)}).
-- GENERADO por supabase/scripts/generar_rollback_rc7.py: no editar a mano (regenerar y comprobar con --comprobar).
-- Restaura el ESQUEMA de RC6. Probado en local (supabase/scripts/recuperacion_rc7_docker.sh). NO ejecutado nunca en producción.
--
-- Guarda: aborta si existe cualquier dato propio de RC7 (solicitudes o autorizaciones financieras, regularizaciones, liquidaciones
-- validadas/devueltas/parcialmente conciliadas, cobros validados o rechazados, avisos a vendedores, roles creados desde plantillas
-- o plantillas asignadas). En ese caso NO hay rollback destructivo: se corrige hacia delante o se restaura el respaldo previo a RC7.
-- El historial de permisos (admin_permisos_historial) SE CONSERVA con su protección (es auditoría).
-- Límite documentado: las claves financieras que RC7 retiró de los roles (DEC-1) NO se reponen solas (constan en el historial).
begin;

do $$
declare n bigint;
begin
  if to_regclass('public.admin_permisos_financieros') is null then raise exception 'RC7 no está aplicada en esta base.'; end if;
  select (select count(*) from public.admin_permiso_solicitudes) + (select count(*) from public.admin_permisos_financieros)
       + (select count(*) from public.tienda_regularizaciones)
       + (select count(*) from public.tienda_liquidaciones_vendedor where estado not in ('preparada', 'confirmada', 'descartada')
                                                                   or validada_por is not null or devuelta_por is not null)
       + (select count(*) from public.tienda_conciliaciones where estado in ('validada', 'rechazada'))
       + (select count(*) from public.tienda_notificaciones where tipo = 'vendedor' or clave is not null or reenvio_de is not null)
       + (select count(*) from public.admin_roles where plantilla_origen is not null)
       + (select count(*) from public.admin_role_assignments a join public.admin_roles r on r.id = a.role_id where r.es_plantilla)
    into n;
  if n > 0 then
    raise exception 'Hay % registros propios de RC7 que RC6 no puede representar: no hay rollback destructivo; corrige hacia delante o restaura el respaldo previo a RC7.', n;
  end if;
end $$;

-- Disparadores de RC7 sobre tablas existentes.
"""]
    out += [f"drop trigger if exists {t} on public.{tab};\n" for t, tab in TRIGGERS]
    out.append("""
-- Plantillas (sin asignar: comprobado arriba) y sus permisos; clave de catálogo nueva.
delete from public.admin_role_permissions where role_id in (select id from public.admin_roles where es_plantilla);
delete from public.admin_roles where es_plantilla;
alter table public.admin_roles drop constraint if exists admin_roles_sugeridos_financieros;
alter table public.admin_roles drop column if exists permisos_financieros_sugeridos, drop column if exists plantilla_origen,
  drop column if exists plantilla_clave, drop column if exists es_plantilla;
delete from public.admin_permission_catalog where permission_key = 'roles_audit.view';

-- Tablas nuevas (vacías: comprobado arriba). El historial de permisos se conserva.
alter table public.tienda_justificantes drop constraint if exists tienda_just_un_padre;
alter table public.tienda_justificantes drop column if exists regularizacion_id;
alter table public.tienda_justificantes add constraint tienda_just_un_padre check ((conciliacion_id is null) <> (reembolso_id is null));
alter table public.tienda_ajustes_vendedor drop constraint if exists tienda_ajuste_origen;
alter table public.tienda_ajustes_vendedor drop column if exists regularizacion_id;
alter table public.tienda_ajustes_vendedor alter column orden_vendedor_id set not null;
drop table if exists public.tienda_regularizaciones, public.admin_permisos_financieros, public.admin_permiso_solicitudes cascade;

-- Liquidaciones y cobros: estados y columnas de RC6 (definiciones literales de 20261205120000_tienda_rc6_finanzas.sql).
alter table public.tienda_liquidaciones_vendedor drop constraint if exists tienda_liq_dos_personas;
alter table public.tienda_liquidaciones_vendedor drop constraint if exists tienda_liq_estado_rc7;
alter table public.tienda_liquidaciones_vendedor drop column if exists doble_validacion, drop column if exists validada_por,
  drop column if exists validada_at, drop column if exists devuelta_por, drop column if exists devuelta_at, drop column if exists devolucion_motivo,
  drop column if exists reenviada_por, drop column if exists reenviada_at, drop column if exists revisiones;
alter table public.tienda_liquidaciones_vendedor add constraint tienda_liquidaciones_vendedor_estado_check check (estado in ('preparada', 'confirmada', 'descartada'));
alter table public.tienda_conciliaciones drop constraint if exists tienda_conc_dos_personas;
alter table public.tienda_conciliaciones drop constraint if exists tienda_conc_estado_rc7;
drop index if exists public.tienda_conc_ref_idx;
alter table public.tienda_conciliaciones drop column if exists validada_por, drop column if exists validada_at, drop column if exists rechazada_por,
  drop column if exists rechazada_at, drop column if exists rechazo_motivo;
alter table public.tienda_conciliaciones add constraint tienda_conciliaciones_estado_check check (estado in ('registrada', 'anulada'));

-- Notificaciones: forma de RC5/RC6 (sin avisos a vendedores: comprobado arriba). La política RLS de RC7 usa la columna
-- «financiero»: se retira antes de las columnas y se recrea abajo con su texto de RC6.
drop policy if exists "store notifications read" on public.tienda_notificaciones;
drop index if exists public.tienda_notificaciones_clave_idx;
drop index if exists public.tienda_notificaciones_pendientes_idx;
drop index if exists public.tienda_notificaciones_unica_idx;
alter table public.tienda_notificaciones drop constraint if exists tienda_notificaciones_vendedor_datos;
alter table public.tienda_notificaciones drop column if exists evento, drop column if exists clave, drop column if exists orden_vendedor_id,
  drop column if exists vendedor_id, drop column if exists liquidacion_id, drop column if exists financiero, drop column if exists datos,
  drop column if exists reenvio_de, drop column if exists solicitado_por, drop column if exists proveedor_id;
alter table public.tienda_notificaciones drop constraint if exists tienda_notificaciones_tipo_check;
alter table public.tienda_notificaciones add constraint tienda_notificaciones_tipo_check check (tipo in ('administracion', 'comprador'));
alter table public.tienda_notificaciones drop constraint if exists tienda_notificaciones_estado_check;
alter table public.tienda_notificaciones add constraint tienda_notificaciones_estado_check check (estado in ('pendiente', 'enviando', 'enviada', 'fallida'));
alter table public.tienda_notificaciones alter column orden_id set not null;
create unique index if not exists tienda_notificaciones_unica_idx on public.tienda_notificaciones (orden_id, tipo, lower(destinatario));

-- Políticas de RC6 (texto literal de sus migraciones).
create policy "store notifications read" on public.tienda_notificaciones for select to authenticated
  using (public.has_admin_module_permission('store_orders', 'view'));
drop policy if exists "store receipts upload" on storage.objects;
create policy "store receipts upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'tienda-justificantes' and (storage.foldername(name))[1] in ('conciliaciones', 'reembolsos')
              and (public.has_admin_module_permission('store_finance', 'settle') or public.has_admin_module_permission('store_finance', 'refund')));
drop policy if exists "store receipts read" on storage.objects;
create policy "store receipts read" on storage.objects for select to authenticated
  using (bucket_id = 'tienda-justificantes'
         and (public.has_admin_module_permission('store_finance', 'receipts') or public.has_admin_module_permission('store_finance', 'settle')));
drop policy if exists "store receipts metadata read" on public.tienda_justificantes;
create policy "store receipts metadata read" on public.tienda_justificantes for select to authenticated
  using (public.has_admin_module_permission('store_finance', 'receipts') or public.has_admin_module_permission('store_finance', 'settle')
         or public.has_admin_module_permission('store_finance', 'refund'));

-- Funciones nuevas de RC7 (y la sobrecarga nueva de tienda_notificacion_resultado).
drop function if exists public.tienda_notificacion_resultado(uuid, boolean, text, text);
""")
    for k in nuevas:
        out.append(f"do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace "
                   f"where n.nspname = 'public' and p.proname = '{k.split('.')[1]}' loop execute format('drop function %s cascade', r.f); end loop; end $$;\n")
    out.append("\n-- Funciones sustituidas por RC7: última definición literal anterior a RC7.\n")
    for k in sustituidas:
        if k == "public.tienda_notificacion_resultado":
            continue                                        # RC7 solo añadió una sobrecarga (ya eliminada); la de 3 argumentos no cambió
        f, texto = dprev[k]
        out.append(f"\n-- {k} (de {f})\n{texto}\n")
        # Solo los GRANT/REVOKE del MISMO archivo que la definición restaurada (las firmas antiguas pueden no existir ya).
        out += [linea + "\n" for (origen, linea) in pprev.get(k, []) if origen == f]
    # tienda_reporte: RC6 la dejó VOLATILE con una migración aparte (20261205130000); se reaplica igual.
    out.append("\nalter function public.tienda_reporte(date, date, text, text, uuid, uuid, boolean, uuid, text) volatile;\n")
    out.append("\ncommit;\n")
    return "".join(out)


if __name__ == "__main__":
    texto = generar()
    if "--comprobar" in sys.argv:
        actual = open(SALIDA, encoding="utf-8").read() if os.path.exists(SALIDA) else ""
        sys.exit(0 if actual == texto else "El rollback de RC7 no coincide con lo generado: regenera el archivo.")
    open(SALIDA, "w", encoding="utf-8").write(texto)
    print(f"escrito {os.path.relpath(SALIDA, os.path.dirname(SB))} ({texto.count(chr(10))} líneas)")
