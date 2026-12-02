#!/usr/bin/env python3
"""Pruebas con esquemas SINTÉTICOS de comparar_esquemas.py y migraciones_aplicadas.py (PostgreSQL local; bases temporales)."""
import os, subprocess, sys, tempfile, json
HERE = os.path.dirname(os.path.abspath(__file__)); S = os.path.abspath(os.path.join(HERE, "..", "..", "scripts"))
R = []
def check(n, ok, ev=""): R.append(ok); print(("PASS " if ok else "FAIL ") + n + (f"  [{ev}]" if not ok else ""))
def sh(c, **k): return subprocess.run(c, shell=True, capture_output=True, text=True, **k)
A, B = "selftest_ref_a", "selftest_ref_b"
for d in (A, B): sh(f"dropdb --if-exists {d}; createdb {d}")
sh(f"psql -d {A} -q -c \"create table public.t1(id int primary key, nombre text); create table public.solo_a(id int); create function public.f1() returns int language sql as 'select 1'; alter table public.t1 enable row level security; create policy p_leer on public.t1 for select using (true);\"")
sh(f"psql -d {B} -q -c \"create table public.t1(id bigint primary key, nombre text, extra text); create table public.solo_b(id int); create function public.f1() returns int language sql as 'select 2'; alter table public.t1 enable row level security;\"")
out = sh(f"python3 {S}/comparar_esquemas.py 'psql -d {A}' 'psql -d {B}' --json /tmp/selftest_cmp.json").stdout; d = json.load(open("/tmp/selftest_cmp.json"))
check("comparador: tabla ausente/adicional", d["tabla"]["AUSENTE_EN_B"] == ["solo_a"] and d["tabla"]["ADICIONAL_EN_B"] == ["solo_b"], str(d["tabla"]))
check("comparador: diferencia de tipo de columna (int → bigint)", "t1.id" in d["columna"]["DEFINICION_DISTINTA"], str(d["columna"]))
check("comparador: columna adicional", "t1.extra" in d["columna"]["ADICIONAL_EN_B"])
check("comparador: función con definición distinta", "f1()" in d["funcion"]["DEFINICION_DISTINTA"], str(d["funcion"]))
check("comparador: política RLS ausente", "t1.p_leer" in d["politica_rls"]["AUSENTE_EN_B"], str(d["politica_rls"]))
self_cmp = sh(f"python3 {S}/comparar_esquemas.py 'psql -d {A}' 'psql -d {A}'").stdout
check("comparador: una base consigo misma = 0 diferencias", all("ausentes_en_B=0 adicionales_en_B=0 distintas=0" in l for l in self_cmp.splitlines() if "=" in l), self_cmp[-200:])
mig = tempfile.mkdtemp()
open(f"{mig}/20260101000000_ok.sql", "w").write("create table if not exists public.t1(id int); create or replace function public.f1() returns int language sql as 'select 1';")
open(f"{mig}/20260102000000_parcial.sql", "w").write("create table public.solo_a(id int); create table public.no_existe(id int);")
open(f"{mig}/20260103000000_nada.sql", "w").write("create table public.otra(id int); create index otra_idx on public.otra(id);")
open(f"{mig}/20260104000000_sin_objetos.sql", "w").write("update public.t1 set nombre='x';")
open(f"{mig}/20260105000000_reemplazada.sql", "w").write("create table public.temporal(id int);")
open(f"{mig}/20260106000000_elimina.sql", "w").write("drop table public.temporal;")
est = {l.split()[1]: l.split()[0] for l in sh(f"python3 {S}/migraciones_aplicadas.py 'psql -d {A}' {mig}").stdout.splitlines()}
check("migraciones: APLICADA", est.get("20260101000000_ok.sql") == "APLICADA", str(est))
check("migraciones: PARCIAL", est.get("20260102000000_parcial.sql") == "PARCIAL", str(est))
check("migraciones: NO_APLICADA", est.get("20260103000000_nada.sql") == "NO_APLICADA", str(est))
check("migraciones: SIN_OBJETOS", est.get("20260104000000_sin_objetos.sql") == "SIN_OBJETOS", str(est))
check("migraciones: objeto eliminado por una posterior no se exige", est.get("20260105000000_reemplazada.sql") in ("SIN_OBJETOS", "APLICADA"), str(est))
ro = sh(f"psql -d {A} -Atc \"select count(*) from public.t1\"").stdout.strip()
check("las herramientas no modificaron la base (solo lectura)", ro == "0", ro)
for d in (A, B): sh(f"dropdb --if-exists {d}")
print(f"\n{sum(R)}/{len(R)} pruebas sintéticas de reconciliación OK"); sys.exit(0 if all(R) else 1)
