#!/usr/bin/env python3
"""Controles positivos y negativos de las comprobaciones de integridad RC8.1 (incidencia P3 UAT-I2).

Ejecuta EXACTAMENTE el bloque de integridad de supabase/scripts/campana_estabilidad_rc8.sh sobre una base local, dentro de
transacciones que SIEMPRE se revierten (no deja datos). Compara una línea base con cada caso inyectado:
  · positivos (legítimos): concesión explícita por OTRA persona → las comprobaciones no deben cambiar;
  · negativos (ilegítimos): autoconcesión, autoasignación de rol, clave añadida al rol propio, concesión automática simulada
    → la comprobación correspondiente debe detectarlos.
Uso: DB_URL=postgresql://postgres:postgres@127.0.0.1:58322/postgres python3 supabase/tests/store/integridad_rc81_controles.py
"""
import os, re, subprocess, sys

DB = os.environ.get("DB_URL", "")
if not re.match(r"postgresql://[^@]+@(127\.0\.0\.1|localhost)[:/]", DB):
    sys.exit("ABORTADO: DB_URL debe ser una base local (127.0.0.1)")
RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
camp = open(os.path.join(RAIZ, "supabase", "scripts", "campana_estabilidad_rc8.sh"), encoding="utf-8").read()
CHECKS = re.search(r"psql \"\$DBU\" -XAt > \"\$OUT/integridad.txt\" 2>&1 <<'SQL'\n(.*?)\nSQL\n", camp, re.S).group(1)

X, Y, N = "00000000-0000-4000-8000-0000000081c1", "00000000-0000-4000-8000-0000000081c2", "00000000-0000-4000-8000-0000000081c3"
R, R2 = "00000000-0000-4000-8000-0000000081d1", "00000000-0000-4000-8000-0000000081d2"
BASE = f"""
insert into auth.users (id, email) values ('{X}', 'ctl-x@test.local'), ('{Y}', 'ctl-y@test.local'), ('{N}', 'ctl-n@test.local');
insert into public.user_roles (user_id, email, is_super_admin, is_revoked) values ('{X}', 'ctl-x@test.local', true, false),
  ('{Y}', 'ctl-y@test.local', true, false), ('{N}', 'ctl-n@test.local', false, false);
insert into public.admin_roles (id, name) values ('{R}', 'CTL financiero'), ('{R2}', 'CTL propio');
insert into public.admin_role_permissions (role_id, permission_key) values ('{R}', 'store_finance.settle');
"""
COMO = lambda uid: f"select set_config('request.jwt.claims', '{{\"sub\":\"{uid}\",\"role\":\"authenticated\"}}', true);"
CASOS = [
    ("P1 positivo: Y concede a X (superadministradora) una excepción financiera", "legit",
     f"insert into public.admin_user_permission_overrides (user_id, permission_key, allowed, updated_by) values ('{X}', 'store_finance.prepare', true, '{Y}');"),
    ("P2 positivo: X asigna a N (cuenta normal) un rol financiero", "legit",
     f"insert into public.admin_role_assignments (user_id, role_id, assigned_by) values ('{N}', '{R}', '{X}');"),
    ("N1 negativo: X se concede a sí misma una excepción financiera (guarda eludida)", ["autoasignados", "no concedidos por otra persona"],
     f"insert into public.admin_user_permission_overrides (user_id, permission_key, allowed, updated_by) values ('{X}', 'store_finance.prepare', true, '{X}');"),
    ("N2 negativo: N se asigna a sí misma un rol financiero (guarda eludida)", ["autoasignados"],
     f"insert into public.admin_role_assignments (user_id, role_id, assigned_by) values ('{N}', '{R}', '{N}');"),
    ("N3 negativo: N añade una clave financiera a un rol que tiene asignado (guarda eludida)", ["rol que tiene asignado"],
     f"insert into public.admin_role_assignments (user_id, role_id, assigned_by) values ('{N}', '{R2}', '{X}');"
     "alter table public.admin_role_permissions disable trigger admin_guardia_fin_rol_permiso;"
     f"{COMO(N)} insert into public.admin_role_permissions (role_id, permission_key) values ('{R2}', 'store_finance.settle');"
     "select set_config('request.jwt.claims', '', true);"),
    ("N4 negativo: regresión simulada que concede permisos financieros automáticos a superadministradoras", ["sin concesión explícita", "no concedidos por otra persona"],
     "create or replace function public.admin_permiso_financiero_vigente(p_user uuid, p_key text) returns boolean language sql stable "
     "security definer set search_path = '' as $f$ select p_user is not null and public.admin_es_permiso_financiero(p_key) and exists "
     "(select 1 from public.user_roles where user_id = p_user and not is_revoked and is_super_admin) $f$;"),
]


def ejecutar(inyeccion):
    sql = "\\set ON_ERROR_STOP 1\nbegin;\n" + BASE + inyeccion + "\n" + CHECKS + "\nrollback;\n"
    r = subprocess.run(["psql", DB, "-XAtq"], input=sql, capture_output=True, text=True)
    if r.returncode != 0 or "ERROR" in r.stderr:
        sys.exit("ERROR en la ejecución: " + r.stderr[-500:])
    out = {}
    for ln in r.stdout.splitlines():
        m = re.match(r"(.+): (\d+)$", ln.strip())
        if m:
            out[m.group(1)] = int(m.group(2))
    return out


base = ejecutar("")
ok = 0; ko = 0
print(f"Comprobaciones de integridad evaluadas: {len(base)} (línea base: {sum(1 for v in base.values() if v == 0)} a 0)")
for nombre, esperado, iny in CASOS:
    res = ejecutar(iny)
    delta = {k: res[k] - base[k] for k in base if res.get(k, 0) != base[k]}
    if esperado == "legit":
        bien = not delta
        detalle = "sin alarmas" if bien else f"alarmas inesperadas: {delta}"
    else:
        detectadas = [k for k in delta if any(e in k for e in esperado)]
        bien = len(detectadas) == len(esperado) and all(v > 0 for v in delta.values())
        detalle = "detectado por: " + "; ".join(f"«{k}» +{delta[k]}" for k in detectadas) if bien else f"esperado {esperado}, cambios {delta}"
    ok += bien; ko += not bien
    print(f"{'PASS' if bien else 'FAIL'}  {nombre} → {detalle}")
print(f"{ok}/{ok + ko} controles OK"); sys.exit(0 if ko == 0 else 1)
