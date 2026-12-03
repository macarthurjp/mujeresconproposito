#!/usr/bin/env python3
"""Genera supabase/rollbacks/tienda_rc6.down.sql: vuelve el ESQUEMA de RC6 al de RC5 conservando los datos de RC5.

Las funciones que RC6 sustituyó se restauran copiando LITERALMENTE su última definición en las migraciones de RC5 (con sus
GRANT/REVOKE), así el rollback no contiene SQL de RC5 reescrito a mano. Uso (sin conexión a ninguna base):
  python3 supabase/scripts/generar_rollback_rc6.py            → escribe el archivo
  python3 supabase/scripts/generar_rollback_rc6.py --comprobar → falla si el archivo no coincide con lo generado
"""
import os, re, sys

SB = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
MIG = os.path.join(SB, "migrations")
SALIDA = os.path.join(SB, "rollbacks", "tienda_rc6.down.sql")
RC5 = sorted(f for f in os.listdir(MIG) if "20261202000000" <= f[:14] < "20261205000000")
RC6 = sorted(f for f in os.listdir(MIG) if f[:14] >= "20261205000000" and "rc6" in f)


def definiciones(archivos):
    """{nombre: (archivo, texto de la última definición)} y {nombre: [grant/revoke]} en orden de migración."""
    defs, permisos = {}, {}
    for f in archivos:
        s = open(os.path.join(MIG, f)).read()
        for m in re.finditer(r"create (?:or replace )?function (public\.\w+)\s*\(", s, re.I):
            tag = re.compile(r"as\s+(\$\w*\$)", re.I).search(s, m.end())
            fin = s.index(tag.group(1), tag.end()) + len(tag.group(1))
            fin = s.index(";", fin) + 1
            defs[m.group(1)] = (f, s[m.start():fin])
        for m in re.finditer(r"^(?:grant|revoke)[^\n]*function (public\.\w+)\([^\n]*$", s, re.I | re.M):
            permisos.setdefault(m.group(1), []).append(m.group(0))
    return defs, permisos


def generar():
    d5, p5 = definiciones(RC5)
    d6, _ = definiciones(RC6)
    sustituidas = sorted(k for k in d6 if k in d5)
    nuevas = sorted(k for k in d6 if k not in d5)
    out = [f"""-- ROLLBACK de RC6 → RC5 de la Tienda Solidaria (migraciones {', '.join(f[:14] for f in RC6)}).
-- GENERADO por supabase/scripts/generar_rollback_rc6.py: no editar a mano (regenerar y comprobar con --comprobar).
-- Restaura el ESQUEMA de RC5 y CONSERVA los datos de RC5 (órdenes, líneas, liquidaciones y ajustes de RC5).
-- Probado en local (supabase/tests/store/escenario_rc5_rc6.py). NO ejecutado nunca en producción.
--
-- Guarda: aborta si existe cualquier dato que RC5 no sabe representar (operaciones por vendedor nuevas, reembolsos parciales,
-- ajustes, liquidaciones por vendedor, conciliaciones o justificantes). En ese caso la vía es RESTAURAR el respaldo previo a
-- RC6 (TIENDA-PLAN-ROLLBACK.md §RC6), no este script. Si solo hay vendedores dados de alta o artículos asignados (información
-- que se perdería), exige declarar:  set tienda.rollback_rc6_con_vendedores = 'si';
-- No borra archivos de Storage: si el bucket privado tienda-justificantes tiene archivos, se conserva.
begin;

do $$
declare n bigint;
begin
  if to_regclass('public.tienda_orden_vendedores') is null then raise exception 'RC6 no está aplicada en esta base.'; end if;
  select (select count(*) from public.tienda_orden_vendedores where not legado)
       + (select count(*) from public.tienda_reembolsos) + (select count(*) from public.tienda_ajustes_vendedor)
       + (select count(*) from public.tienda_liquidaciones_vendedor) + (select count(*) from public.tienda_conciliaciones)
       + (select count(*) from public.tienda_justificantes)
       + (select count(*) from public.tienda_ordenes where estado_pago in ('parcial', 'reembolsado_parcial')
                                                         or (estado_pago = 'reembolsado' and estado <> 'cancelada'))
    into n;
  if n > 0 then
    raise exception 'Hay % registros propios de RC6 que RC5 no puede representar: restaura el respaldo previo a RC6 en lugar de este script.', n;
  end if;
  if (exists (select 1 from public.tienda_vendedores) or exists (select 1 from public.tienda_orden_vendedores where vendedor_id is not null))
     and coalesce(current_setting('tienda.rollback_rc6_con_vendedores', true), '') <> 'si' then
    raise exception 'Hay vendedores o asignaciones que se perderían. Haz respaldo y declara: set tienda.rollback_rc6_con_vendedores = ''si'';';
  end if;
end $$;

-- Storage: políticas del bucket privado; el bucket solo se elimina si está vacío.
drop policy if exists "store receipts upload" on storage.objects;
drop policy if exists "store receipts read" on storage.objects;
-- Supabase Storage bloquea los DELETE directos (storage.protect_delete) salvo con esta opción; solo para ESTA transacción y solo
-- sobre el bucket vacío (si tiene archivos, se conserva). Hallado al probar el rollback en Supabase Docker real (§35).
set local storage.allow_delete_query = 'true';
delete from storage.buckets b where b.id = 'tienda-justificantes'
  and not exists (select 1 from storage.objects o where o.bucket_id = 'tienda-justificantes');

-- Funciones nuevas de RC6 (con CASCADE caen también sus disparadores).
"""]
    for k in nuevas:
        out.append(f"do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace "
                   f"where n.nspname = 'public' and p.proname = '{k.split('.')[1]}' loop execute format('drop function %s cascade', r.f); end loop; end $$;\n")
    out.append("""
-- Tablas y secuencias nuevas de RC6.
drop table if exists public.tienda_justificantes, public.tienda_conciliaciones, public.tienda_ajuste_aplicaciones,
  public.tienda_liquidacion_items, public.tienda_liquidaciones_vendedor, public.tienda_movimientos_stock, public.tienda_ajustes_vendedor,
  public.tienda_reembolso_lineas, public.tienda_reembolsos cascade;
drop sequence if exists public.tienda_liquidacion_seq;

-- Líneas: columnas de RC6.
alter table public.tienda_orden_lineas drop constraint if exists tienda_linea_reembolso_limites;
alter table public.tienda_orden_lineas
  drop column if exists orden_vendedor_id, drop column if exists vendedor_id, drop column if exists cantidad_reembolsada,
  drop column if exists cantidad_repuesta, drop column if exists reemb_subtotal, drop column if exists reemb_descuento,
  drop column if exists reemb_neta, drop column if exists reemb_itbis, drop column if exists reemb_total, drop column if exists reemb_aporte,
  drop column if exists reemb_aporte_liquidado;
drop table if exists public.tienda_orden_vendedores cascade;

-- Pedido: restricciones de RC5 (definiciones literales de 20261202110000_tienda_solidaria_orders.sql).
alter table public.tienda_ordenes drop constraint if exists tienda_orden_reembolso_estado;
alter table public.tienda_ordenes drop constraint if exists tienda_ordenes_estado_pago_check;
alter table public.tienda_ordenes add constraint tienda_ordenes_estado_pago_check check (estado_pago in ('pendiente', 'pagado', 'reembolsado'));
alter table public.tienda_ordenes drop constraint if exists tienda_orden_pago_requerido;
alter table public.tienda_ordenes add constraint tienda_orden_pago_requerido check (estado not in ('completada', 'entregada') or estado_pago = 'pagado');
alter table public.tienda_ordenes add constraint tienda_orden_reembolso_cancelada check (estado_pago <> 'reembolsado' or estado = 'cancelada');

-- Artículos y vendedores.
alter table public.tienda_articulos drop column if exists vendedor_id;
drop table if exists public.tienda_vendedores cascade;
drop sequence if exists public.tienda_vendedor_seq;

-- Catálogo de permisos (las asignaciones a roles de los permisos nuevos se borran en cascada).
delete from public.admin_permission_catalog where permission_key in
  ('store_vendors.view', 'store_vendors.manage', 'store_finance.refund', 'store_finance.prepare', 'store_finance.adjust', 'store_finance.receipts');
update public.admin_permission_catalog set label = 'Registrar aportes entregados' where permission_key = 'store_finance.settle';

-- Funciones de RC5 sustituidas por RC6: definición literal de RC5.
drop function if exists public.tienda_dashboard(date, date, text, text, uuid, uuid, uuid);
drop function if exists public.tienda_reporte(date, date, text, text, uuid, uuid, boolean, uuid, text);
""")
    for k in sustituidas:
        f, texto = d5[k]
        out.append(f"\n-- {k} (de {f})\n{texto}\n")
        out += [p + "\n" for p in p5.get(k, [])]
    out.append("\ncommit;\n")
    return "".join(out)


if __name__ == "__main__":
    texto = generar()
    if "--comprobar" in sys.argv:
        actual = open(SALIDA).read() if os.path.exists(SALIDA) else ""
        sys.exit(0 if actual == texto else "El rollback de RC6 no coincide con lo generado: regenera el archivo.")
    open(SALIDA, "w").write(texto)
    print(f"escrito {os.path.relpath(SALIDA, os.path.dirname(SB))} ({texto.count(chr(10))} líneas)")
