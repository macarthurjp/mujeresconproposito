#!/usr/bin/env python3
"""Genera supabase/rollbacks/tienda_rc81.down.sql: vuelve el ESQUEMA de RC8.1 al de RC8 sin tocar datos.

Las funciones que RC8.1 sustituyó se restauran copiando LITERALMENTE su última definición en las migraciones anteriores a RC8.1
(con sus GRANT/REVOKE del mismo archivo). Uso (sin conexión a ninguna base):
  python3 supabase/scripts/generar_rollback_rc81.py            → escribe el archivo
  python3 supabase/scripts/generar_rollback_rc81.py --comprobar → falla si el archivo no coincide con lo generado
"""
import os, re, sys

SB = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
MIG = os.path.join(SB, "migrations")
SALIDA = os.path.join(SB, "rollbacks", "tienda_rc81.down.sql")
CORTE = "20261208000000"
PREVIAS = sorted(f for f in os.listdir(MIG) if f.endswith(".sql") and f[:14] < CORTE)
RC81 = sorted(f for f in os.listdir(MIG) if f[:14] >= CORTE and "rc81" in f)


def definiciones(archivos):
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


def generar():
    dprev, pprev = definiciones(PREVIAS)
    d81, _ = definiciones(RC81)
    nuevas = sorted(k for k in d81 if k not in dprev)
    if nuevas:
        raise SystemExit(f"RC8.1 no debía crear funciones nuevas: {nuevas}")
    out = [f"""-- ROLLBACK de RC8.1 → RC8 de la Tienda Solidaria (migración {', '.join(f[:14] for f in RC81)}).
-- GENERADO por supabase/scripts/generar_rollback_rc81.py: no editar a mano (regenerar y comprobar con --comprobar).
-- Restaura el ESQUEMA de RC8 (solo funciones; RC8.1 no cambió tablas, columnas ni disparadores). Probado en local
-- (supabase/scripts/recuperacion_rc81_docker.sh). NO ejecutado nunca en producción.
--
-- Guarda: aborta si alguna superadministradora tiene un permiso financiero explícito (excepción o rol): RC8 no los representa
-- (los ignoraría en silencio). Antes del rollback, otra superadministradora debe retirarlos (queda en el historial).
begin;

do $$
declare n bigint;
begin
  select count(*) into n from public.user_roles u cross join unnest(array['store_orders.confirm_payment', 'store_finance.refund',
         'store_finance.prepare', 'store_finance.settle', 'store_finance.receipts', 'store_finance.export']) k
   where u.is_super_admin and not u.is_revoked
     and coalesce((select allowed from public.admin_user_permission_overrides o where o.user_id = u.user_id and o.permission_key = k),
                  exists (select 1 from public.admin_role_assignments a join public.admin_role_permissions p on p.role_id = a.role_id
                           where a.user_id = u.user_id and p.permission_key = k));
  if n > 0 then
    raise exception 'Hay % permisos financieros explícitos de superadministradoras que RC8 no puede representar: retíralos antes (no hay rollback silencioso).', n;
  end if;
end $$;
"""]
    for k in sorted(d81):
        f, texto = dprev[k]
        out.append(f"\n-- {k} (de {f})\n{texto}\n")
        out += [linea + "\n" for (origen, linea) in pprev.get(k, []) if origen == f]
    out.append("\ncommit;\n")
    return "".join(out)


if __name__ == "__main__":
    texto = generar()
    if "--comprobar" in sys.argv:
        actual = open(SALIDA, encoding="utf-8").read() if os.path.exists(SALIDA) else ""
        sys.exit(0 if actual == texto else "El rollback de RC8.1 no coincide con lo generado: regenera el archivo.")
    open(SALIDA, "w", encoding="utf-8").write(texto)
    print(f"escrito {os.path.relpath(SALIDA, os.path.dirname(SB))} ({texto.count(chr(10))} líneas)")
