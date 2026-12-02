#!/usr/bin/env python3
"""Pruebas SINTÉTICAS de volcado_estructural.sh con una CLI 'supabase' y un 'psql' simulados (sin red, sin producción).
Verifica: solo lectura (PGOPTIONS), confirmación de referencia, salida fuera del repo, permisos 600, hash, manifiesto,
descarte si hay filas, bloqueo por secretos, contraseña nunca impresa y limpieza de parciales."""
import os, subprocess, tempfile, stat, sys, textwrap
HERE = os.path.dirname(os.path.abspath(__file__)); SCRIPT = os.path.abspath(os.path.join(HERE, "..", "..", "scripts", "volcado_estructural.sh"))
URL = "postgresql://postgres.abcdefghijklmnopqrst:CLAVE-FICTICIA-123@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"
results = []

def check(name, ok, ev=""): results.append((ok, name, ev)); print(("PASS " if ok else "FAIL ") + name + (f"  [{ev}]" if ev and not ok else ""))

def escenario(dump_public, extra_env=None, ref="abcdefghijklmnopqrst", outdir=None, psql_falla=False):
    tmp = tempfile.mkdtemp(); bin_ = os.path.join(tmp, "bin"); os.makedirs(bin_)
    log = os.path.join(tmp, "calls.log")
    open(os.path.join(bin_, "supabase"), "w").write(textwrap.dedent(f"""\
        #!/usr/bin/env bash
        echo "supabase $* | PGOPTIONS=$PGOPTIONS" >> {log}
        f=""; while [ $# -gt 0 ]; do [ "$1" = "-f" ] && f="$2"; shift; done
        if [[ "$f" == *public.sql ]]; then cat > "$f" <<'SQL'
{dump_public}
SQL
        else echo "-- storage" > "$f"; fi
        """))
    open(os.path.join(bin_, "psql"), "w").write(textwrap.dedent(f"""\
        #!/usr/bin/env bash
        echo "psql $* | PGOPTIONS=$PGOPTIONS" >> {log}
        {"echo 'psql: error: FATAL: unsupported startup parameter: options' >&2; exit 2" if psql_falla else ""}
        case "$*" in *server_version*) echo "17.6";; *schema_migrations*) printf '20260712185900\\n20261114120000\\n';; esac
        """))
    for n in ("supabase", "psql"): os.chmod(os.path.join(bin_, n), 0o755)
    out = outdir or os.path.join(tmp, "out")
    env = dict(os.environ, PATH=bin_ + ":" + os.environ["PATH"], SUPABASE_DB_URL=URL, EXPECTED_REF=ref, OUT=out, **(extra_env or {}))
    r = subprocess.run(["bash", SCRIPT], capture_output=True, text=True, env=env, input="")
    return r, out, log

OK_DUMP = "CREATE TABLE public.eventos (id bigint, titulo text);\nCREATE FUNCTION public.f() RETURNS void LANGUAGE sql AS $$ select 1 $$;"
r, out, log = escenario(OK_DUMP)
check("volcado válido: termina bien y APTO", r.returncode == 0 and "revision_automatica=APTO" in r.stdout, r.stdout[-200:] + r.stderr[-200:])
check("la contraseña no se imprime nunca", "CLAVE-FICTICIA" not in r.stdout + r.stderr)
check("manifiesto con versión PG, ref y hash", all(k in open(os.path.join(out, "MANIFEST.txt")).read() for k in ("pg_version=17.6", "proyecto_ref=abcdefghijklmnopqrst", "sha256_public.sql=")))
check("permisos 600 en los archivos", all(stat.S_IMODE(os.stat(os.path.join(out, f)).st_mode) == 0o600 for f in os.listdir(out)))
calls = open(log).read()
check("sesión en solo lectura y con tiempos de espera", "default_transaction_read_only=on" in calls and "statement_timeout" in calls)
check("solo se consulta la columna 'version' del historial", "select version from supabase_migrations.schema_migrations" in calls and "statements" not in calls)
check("no se lanza ninguna operación de escritura/migración", not any(w in calls for w in (" db push", " link", "migration repair", " db reset", "INSERT", "UPDATE ", "DELETE ")))

r, out, log = escenario(OK_DUMP, ref="otrareferencia000000")
check("referencia incorrecta: aborta (3) antes de llamar a supabase", r.returncode == 3 and not os.path.exists(log) , str(r.returncode))

r, out, log = escenario("INSERT INTO public.unirse VALUES (1,'Ana');")
check("volcado con filas: se descarta (4) y se borran parciales", r.returncode == 4 and not os.path.exists(os.path.join(out, "public.sql")), str(r.returncode))

r, out, log = escenario("select net.http_post(headers:=jsonb_build_object('Authorization','Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZSJ9.abcdefghijk1234'));")
check("secreto detectado: bloquea (5) pero conserva el archivo para corregir", r.returncode == 5 and os.path.exists(os.path.join(out, "public.sql")), str(r.returncode))

repo = subprocess.run(["git", "-C", os.path.dirname(SCRIPT), "rev-parse", "--show-toplevel"], capture_output=True, text=True).stdout.strip()
r, out, log = escenario(OK_DUMP, outdir=os.path.join(repo, "tmp-volcado-prueba"))
check("salida dentro del repositorio: rechazada (2)", r.returncode == 2 and not os.path.exists(log), str(r.returncode))
import shutil; shutil.rmtree(os.path.join(repo, "tmp-volcado-prueba"), ignore_errors=True)

# Regresión: un fallo de psql (paso opcional) borraba el volcado ya hecho por set -e + pipefail.
r, out, log = escenario(OK_DUMP, psql_falla=True)
check("psql falla: se conserva el volcado y termina INCOMPLETO (6)", r.returncode == 6 and os.path.exists(os.path.join(out, "public.sql")) and os.path.exists(os.path.join(out, "MANIFEST.txt")), str(r.returncode) + r.stdout[-200:])
check("psql falla: el manifiesto lo indica y no hay historial a medias", "no se pudo leer el historial" in open(os.path.join(out, "MANIFEST.txt")).read() and not os.path.exists(os.path.join(out, "migraciones-aplicadas.txt")))
r, out, log = escenario(OK_DUMP)
psql_calls = [l for l in open(log).read().splitlines() if l.startswith("psql ")]
check("psql: solo lectura con SET en sesión y sin PGOPTIONS (pooler)", psql_calls and all("SET default_transaction_read_only = on" in l and l.endswith("PGOPTIONS=") for l in psql_calls), psql_calls[:1])

# Regresión (volcado real de producción, 2026-12-02): `insert into` dentro de funciones plpgsql se tomaba
# por filas de datos -> código 4 y se BORRABA un volcado válido de solo esquema.
CUERPOS = ("CREATE FUNCTION public.f() RETURNS trigger LANGUAGE plpgsql AS $$\nbegin\n  insert into public.log(x) values (1);\n"
           "INSERT INTO public.log(x) values (2);\n  return new;\nend $$;\n"
           "CREATE FUNCTION public.g() RETURNS void LANGUAGE plpgsql AS $fn$\nbegin\n  insert into public.t select 1;\nend $fn$;\n"
           "CREATE TABLE public.log (x int);")
r, out, log = escenario(CUERPOS)
check("insert dentro de cuerpos de función ($$ y $tag$) no es dato: APTO", r.returncode == 0 and os.path.exists(os.path.join(out, "public.sql")), str(r.returncode) + r.stdout[-200:])
r, out, log = escenario(CUERPOS + "\nCOPY public.log (x) FROM stdin;\n1\n\\.")
check("COPY fuera de funciones sigue siendo dato: se descarta (4)", r.returncode == 4 and not os.path.exists(os.path.join(out, "public.sql")), str(r.returncode))
r, out, log = escenario(CUERPOS + '\nINSERT INTO "public"."log" ("x") VALUES (7);')
check("INSERT de datos (formato CLI) fuera de funciones: se descarta (4)", r.returncode == 4, str(r.returncode))
r, out, log = escenario("CREATE FUNCTION public.h() RETURNS void LANGUAGE sql AS $$ select net.http_post(headers:=jsonb_build_object('Authorization','Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZSJ9.abcdefghijk1234')) $$;")
check("secreto DENTRO de un cuerpo de función: sigue bloqueando (5)", r.returncode == 5, str(r.returncode))

fails = [x for x in results if not x[0]]
print(f"\n{len(results) - len(fails)}/{len(results)} pruebas sintéticas del volcado OK"); sys.exit(1 if fails else 0)
