#!/usr/bin/env python3
"""Genera supabase/rollbacks/tienda_rc8.down.sql: vuelve el ESQUEMA de RC8 al de RC7 sin destruir datos financieros ni auditoría.

Misma técnica que generar_rollback_rc7.py: cada función que RC8 sustituyó o eliminó se restaura copiando LITERALMENTE su última
definición en las migraciones anteriores a RC8 (con sus GRANT/REVOKE del mismo archivo); los disparadores de guarda y las
plantillas de RC7 se restauran con el texto literal de 20261206100000_tienda_rc7_permisos.sql. Uso (sin conexión a ninguna base):
  python3 supabase/scripts/generar_rollback_rc8.py            → escribe el archivo
  python3 supabase/scripts/generar_rollback_rc8.py --comprobar → falla si el archivo no coincide con lo generado
"""
import os, re, sys

SB = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
MIG = os.path.join(SB, "migrations")
SALIDA = os.path.join(SB, "rollbacks", "tienda_rc8.down.sql")
CORTE = "20261207000000"
PREVIAS = sorted(f for f in os.listdir(MIG) if f.endswith(".sql") and f[:14] < CORTE)
RC8 = sorted(f for f in os.listdir(MIG) if f[:14] >= CORTE and "_rc8_" in f)   # «_rc8_»: no confundir con «_rc81_»
RC7_PERMISOS = "20261206100000_tienda_rc7_permisos.sql"

# Funciones que RC8 eliminó (circuito paralelo de autorizaciones, plantillas y guardas de RC7).
ELIMINADAS = ["public.admin_fin_solicitar", "public.admin_fin_resolver", "public.admin_fin_cancelar", "public.admin_fin_revocar", "public.admin_fin_estado",
              "public.admin_rol_desde_plantilla", "public.admin_rol_diferencias", "public.admin_guardia_rol_permiso", "public.admin_guardia_excepcion",
              "public.admin_guardia_plantilla", "public.admin_guardia_plantilla_alta"]
TRIGGERS_RC8 = [("tienda_config_moneda_guardia", "tienda_config"), ("tienda_liq_moneda", "tienda_liquidaciones_vendedor"),
                ("tienda_partida_moneda", "tienda_liquidacion_items"), ("tienda_ajuste_moneda", "tienda_ajustes_vendedor"),
                ("admin_guardia_fin_rol_permiso", "admin_role_permissions"), ("admin_guardia_fin_asignacion", "admin_role_assignments"),
                ("admin_guardia_fin_excepcion", "admin_user_permission_overrides")]
TRIGGERS_RC7 = ["admin_guardia_rol_permiso", "admin_guardia_excepcion", "admin_guardia_plantilla", "admin_guardia_plantilla_alta"]


def definiciones(archivos):
    """{nombre: (archivo, texto de la última definición)} y {nombre: [(archivo, grant/revoke)]} en orden de migración."""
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


def triggers_rc7():
    """Sentencias literales (drop + create) de las guardas de RC7 que RC8 retiró."""
    s = open(os.path.join(MIG, RC7_PERMISOS), encoding="utf-8").read()
    out = []
    for t in TRIGGERS_RC7:
        m = re.search(rf"^create trigger {t}\b.*?;\n", s, re.M | re.S)
        out.append(m.group(0))
    return out


def plantillas_rc7():
    """Bloque literal de alta de las seis plantillas (DEC-5) de RC7."""
    s = open(os.path.join(MIG, RC7_PERMISOS), encoding="utf-8").read()
    ini = s.index("do $$\ndeclare\n  p record; rid uuid;\n  plantillas jsonb")
    fin = s.index("end $$;\n", ini) + len("end $$;\n")
    return s[ini:fin]


def generar():
    dprev, pprev = definiciones(PREVIAS)
    d8, _ = definiciones(RC8)
    sustituidas = sorted(k for k in d8 if k in dprev)
    nuevas = sorted(k for k in d8 if k not in dprev)
    out = [f"""-- ROLLBACK de RC8 → RC7 de la Tienda Solidaria (migración {', '.join(f[:14] for f in RC8)}).
-- GENERADO por supabase/scripts/generar_rollback_rc8.py: no editar a mano (regenerar y comprobar con --comprobar).
-- Restaura el ESQUEMA de RC7. Probado en local (supabase/scripts/recuperacion_rc8_docker.sh). NO ejecutado nunca en producción.
--
-- Guarda: aborta si existe cualquier dato que RC7 no puede representar: ajustes «credito_aplicado», claves financieras en roles
-- o excepciones (RC7 solo las admitía como autorización financiera), o moneda distinta de DOP (configuración, liquidaciones,
-- ajustes). En ese caso NO hay rollback destructivo: se corrige hacia delante o se restaura el respaldo previo a RC8.
-- Límites documentados: (1) las autorizaciones financieras de RC7 que RC8 convirtió en excepciones quedan revocadas (constan en
-- el historial con el motivo «Convertida en permiso granular central (RC8-02)»); se vuelven a pedir con el circuito de RC7.
-- (2) Las solicitudes pendientes que RC8 canceló no se reabren. (3) Las plantillas eliminadas se vuelven a crear con el texto
-- literal de RC7 (las que RC8 convirtió en roles normales siguen siendo roles normales). El historial de permisos SE CONSERVA.
begin;

do $$
declare n bigint;
begin
  if to_regprocedure('public.tienda_monedas_resumen()') is null then raise exception 'RC8 no está aplicada en esta base.'; end if;
  select (select count(*) from public.tienda_regularizaciones where tipo = 'credito_aplicado')
       + (select count(*) from public.admin_role_permissions where public.admin_es_permiso_financiero(permission_key))
       + (select count(*) from public.admin_user_permission_overrides where allowed and public.admin_es_permiso_financiero(permission_key))
       + (select count(*) from public.tienda_config where moneda <> 'DOP')
       + (select count(*) from public.tienda_liquidaciones_vendedor where moneda <> 'DOP')
       + (select count(*) from public.tienda_ajustes_vendedor where moneda <> 'DOP')
    into n;
  if n > 0 then
    raise exception 'Hay % registros propios de RC8 que RC7 no puede representar: no hay rollback destructivo; corrige hacia delante o restaura el respaldo previo a RC8.', n;
  end if;
end $$;

-- Disparadores de RC8.
"""]
    out += [f"drop trigger if exists {t} on public.{tab};\n" for t, tab in TRIGGERS_RC8]
    out.append("""
-- Moneda única: restricciones y columnas de RC8 (el historial de importes no cambia: RC8 no convirtió nada).
alter table public.tienda_config drop constraint if exists tienda_config_moneda_unica;
alter table public.tienda_liquidaciones_vendedor drop column if exists moneda;
alter table public.tienda_ajustes_vendedor drop column if exists moneda;

-- Tipos de regularización de RC7 (sin «credito_aplicado»: comprobado arriba).
alter table public.tienda_regularizaciones drop constraint if exists tienda_reg_tipo_rc8;
alter table public.tienda_regularizaciones add constraint tienda_regularizaciones_tipo_check check (tipo in ('diferencia', 'exceso_devolucion', 'exceso_credito'));

-- Funciones nuevas de RC8.
""")
    for k in nuevas:
        out.append(f"do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace "
                   f"where n.nspname = 'public' and p.proname = '{k.split('.')[1]}' loop execute format('drop function %s cascade', r.f); end loop; end $$;\n")
    out.append("\n-- Funciones sustituidas o eliminadas por RC8: última definición literal anterior a RC8.\n")
    for k in sustituidas + ELIMINADAS:
        f, texto = dprev[k]
        out.append(f"\n-- {k} (de {f})\n{texto}\n")
        out += [linea + "\n" for (origen, linea) in pprev.get(k, []) if origen == f]
    out.append("\n-- Guardas de RC7 (texto literal de " + RC7_PERMISOS + ").\n")
    out += triggers_rc7()
    out.append("\n-- Plantillas de perfil de RC7 (texto literal; solo crea las que falten).\n")
    out.append(plantillas_rc7())
    out.append("\ncommit;\n")
    return "".join(out)


if __name__ == "__main__":
    texto = generar()
    if "--comprobar" in sys.argv:
        actual = open(SALIDA, encoding="utf-8").read() if os.path.exists(SALIDA) else ""
        sys.exit(0 if actual == texto else "El rollback de RC8 no coincide con lo generado: regenera el archivo.")
    open(SALIDA, "w", encoding="utf-8").write(texto)
    print(f"escrito {os.path.relpath(SALIDA, os.path.dirname(SB))} ({texto.count(chr(10))} líneas)")
