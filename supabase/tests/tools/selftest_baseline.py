#!/usr/bin/env python3
"""Pruebas de preparar_baseline.py con un volcado SINTÉTICO y PostgreSQL LOCAL (shim de Supabase). Sin producción.
Regresión F-4AR-2: cargado tal cual en un entorno con los privilegios por defecto de Supabase, un volcado deja a anon
con EXECUTE sobre funciones que en producción solo tenía service_role. El baseline preparado debe conservar los permisos exactos."""
import os, subprocess, sys, tempfile, uuid
HERE = os.path.dirname(os.path.abspath(__file__)); SB = os.path.abspath(os.path.join(HERE, "..", ".."))
SCRIPT = os.path.join(SB, "scripts", "preparar_baseline.py"); SHIM = os.path.join(SB, "tests", "store", "shim_supabase.sql")
R = []
def check(n, ok, ev=""): R.append(ok); print(("PASS " if ok else "FAIL ") + n + (f"  [{ev}]" if not ok else ""))
def sh(*a, **k): return subprocess.run(list(a), capture_output=True, text=True, **k)

# Volcado con la forma que produce `supabase db dump` (función restringida a service_role, tabla pública de lectura).
VOLCADO = '''CREATE TABLE IF NOT EXISTS "public"."secreta" ("id" bigint);
CREATE TABLE IF NOT EXISTS "public"."publica" ("id" bigint);
CREATE OR REPLACE FUNCTION "public"."solo_servicio"() RETURNS integer LANGUAGE "plpgsql" SECURITY DEFINER AS $$
begin
  insert into public.secreta values (1);
  return 1;
end $$;
REVOKE ALL ON FUNCTION "public"."solo_servicio"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."solo_servicio"() TO "service_role";
GRANT SELECT ON TABLE "public"."publica" TO "anon";
GRANT ALL ON TABLE "public"."secreta" TO "service_role";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";
'''
STORAGE = '''CREATE TABLE IF NOT EXISTS "storage"."otra" ("id" int);
CREATE POLICY "leer imagenes" ON "storage"."objects" FOR SELECT TO "anon" USING (("bucket_id" = 'x'::"text"));
'''
tmp = tempfile.mkdtemp(); fuera = os.path.join(tmp, "salida")
vol = os.path.join(tmp, "public.sql"); open(vol, "w").write(VOLCADO)
sto = os.path.join(tmp, "storage.sql"); open(sto, "w").write(STORAGE)
base = os.path.join(fuera, "baseline.sql")

ext = os.path.join(tmp, "extensiones.txt"); open(ext, "w").write("pg_cron|1.6.4|pg_catalog\nplpgsql|1.0|pg_catalog\nmalo;drop|1|x\n")
r = sh("python3", SCRIPT, vol, base, "--corte", "20261130100000", "--storage", sto, "--extensiones", ext)
check("genera el baseline fuera del repositorio", r.returncode == 0 and os.path.exists(base), r.stdout[-200:] + r.stderr[-200:])
txt = open(base).read() if os.path.exists(base) else ""
check("antepone la revocación de privilegios por defecto antes de crear objetos",
      txt.find("REVOKE ALL ON FUNCTIONS FROM anon") != -1 and txt.find("REVOKE ALL ON FUNCTIONS FROM anon") < txt.find("CREATE TABLE"))
check("crea las extensiones de producción que faltan (pg_cron) y omite las de serie y las inválidas (F-4AR-6)",
      'CREATE EXTENSION IF NOT EXISTS "pg_cron" WITH SCHEMA "pg_catalog"' in txt and 'EXTENSION IF NOT EXISTS "plpgsql"' not in txt and "malo" not in txt)
check("añade solo las políticas de storage.objects (no el resto del esquema storage)", 'CREATE POLICY "leer imagenes"' in txt and '"storage"."otra"' not in txt)

r = sh("python3", SCRIPT, vol, os.path.join(SB, "baseline-prueba.sql"), "--corte", "20261130100000")
check("rechaza escribir dentro del repositorio", r.returncode != 0 and not os.path.exists(os.path.join(SB, "baseline-prueba.sql")), r.stderr[-150:])
con_datos = os.path.join(tmp, "datos.sql"); open(con_datos, "w").write(VOLCADO + 'INSERT INTO "public"."publica" ("id") VALUES (1);\n')
r = sh("python3", SCRIPT, con_datos, os.path.join(fuera, "b2.sql"), "--corte", "20261130100000")
check("rechaza un volcado con filas de datos", r.returncode != 0 and not os.path.exists(os.path.join(fuera, "b2.sql")), r.stderr[-150:])
r = sh("python3", SCRIPT, vol, os.path.join(fuera, "b3.sql"), "--corte", "2026")
check("rechaza un corte inválido", r.returncode != 0, r.stderr[-150:])

# Carga real en PostgreSQL local con el shim (que imita los privilegios por defecto de Supabase).
if sh("psql", "-d", "postgres", "-Atc", "select 1").returncode != 0:
    print("BLOCKED: no hay PostgreSQL local para la prueba de carga"); sys.exit(0)
def carga(sql_path):
    db = "selftest_base_" + uuid.uuid4().hex[:8]
    sh("createdb", db)
    a = sh("psql", "-q", "-d", db, "-v", "ON_ERROR_STOP=1", "-f", SHIM)
    texto = "\n".join(l for l in open(sql_path).read().splitlines() if not l.startswith('CREATE EXTENSION IF NOT EXISTS "pg_cron"'))  # PG nativo
    b = subprocess.run(["psql", "-q", "-d", db, "-v", "ON_ERROR_STOP=1"], input=texto, capture_output=True, text=True)
    q = lambda s: sh("psql", "-d", db, "-XAtc", s).stdout.strip()
    res = (a.returncode, b.returncode, q("select has_function_privilege('anon','public.solo_servicio()','EXECUTE')"),
           q("select has_table_privilege('anon','public.secreta','SELECT')"), q("select has_table_privilege('anon','public.publica','SELECT')"),
           q("select count(*) from pg_policies where schemaname='storage' and policyname='leer imagenes'"))
    sh("dropdb", db); return res
crudo = carga(vol)
check("CONTROL: el volcado crudo abre la función a anon (reproduce F-4AR-2)", crudo[:3] == (0, 0, "t"), crudo)
prep = carga(base)
check("baseline preparado: anon NO ejecuta la función restringida", prep[:3] == (0, 0, "f"), prep)
check("baseline preparado: anon NO lee la tabla restringida y SÍ la pública", prep[3:5] == ("f", "t"), prep)
check("baseline preparado: la política de storage queda creada", prep[5] == "1", prep)
print(f"\n{sum(R)}/{len(R)} pruebas del baseline OK"); sys.exit(0 if all(R) else 1)
