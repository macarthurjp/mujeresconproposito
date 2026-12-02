#!/usr/bin/env python3
"""Pruebas SINTÉTICAS de local_up.sh con docker/supabase/psql SIMULADOS (sin Docker, sin red, sin producción).
Comprueba las guardas (remoto, producción, baseline con datos) y que el camino feliz solo hace operaciones locales y no destructivas."""
import os, subprocess, tempfile, sys, textwrap
HERE = os.path.dirname(os.path.abspath(__file__)); SCRIPT = os.path.abspath(os.path.join(HERE, "..", "..", "scripts", "local_up.sh"))
RAIZ = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
R = []
def check(n, ok, ev=""): R.append(ok); print(("PASS " if ok else "FAIL ") + n + (f"  [{ev}]" if not ok else ""))

def run(db_url, ref_sql_text="CREATE TABLE public.t (id int);", extra_env=None):
    tmp = tempfile.mkdtemp(); b = os.path.join(tmp, "bin"); os.makedirs(b); log = os.path.join(tmp, "calls.log")
    ref = os.path.join(tmp, "ref.sql"); open(ref, "w").write(ref_sql_text)
    def stub(name, body): p = os.path.join(b, name); open(p, "w").write("#!/usr/bin/env bash\n" + textwrap.dedent(body)); os.chmod(p, 0o755)
    stub("docker", f'echo "docker $*" >> {log}\n[ "$1" = "--version" ] && echo "Docker version 29.0.0, build x"\nexit 0\n')
    stub("supabase", f'''echo "supabase $*" >> {log}
case "$1" in --version) echo 3.5.0;; status) printf 'API_URL="http://127.0.0.1:54321"\\nDB_URL="{db_url}"\\n';; esac
exit 0
''')
    stub("psql", f'''echo "psql $*" >> {log}
case "$*" in *"--version"*|*"-V"*) echo "psql (PostgreSQL) 17.0";; *"count(*) from pg_database"*) echo 0;; esac
exit 0
''')
    env = {**os.environ, "PATH": b + ":" + os.environ["PATH"], "REF_SQL": ref, "FROM": "20261114120000", "OUT": os.path.join(tmp, "out"), **(extra_env or {})}
    for k in list(env):
        if re.search(r"supabase\.(co|com)|jkunywiyiyidhyodsbfh", env[k]) and k not in (extra_env or {}): del env[k]
    r = subprocess.run(["bash", SCRIPT], capture_output=True, text=True, env=env, cwd=RAIZ)
    return r, (open(log).read() if os.path.exists(log) else "")
import re
LOCAL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres"

r, log = run("postgresql://postgres.abcdefghijklmnopqrst:x@aws-0.pooler.supabase.com:5432/postgres")
check("DB remota en `supabase status`: aborta (2) sin crear nada", r.returncode == 2 and "create database" not in log, r.stderr[-150:])
r, log = run(LOCAL, extra_env={"SUPABASE_URL": "https://jkunywiyiyidhyodsbfh.supabase.co"})
check("variable apuntando a producción: aborta (2) antes de iniciar Supabase", r.returncode == 2 and "supabase start" not in log, r.stderr[-150:])
r, log = run(LOCAL, ref_sql_text="INSERT INTO public.unirse VALUES (1,'Ana');")
check("baseline con filas: rechazado (2) antes de iniciar Supabase", r.returncode == 2 and "supabase start" not in log, r.stderr[-150:])
r, log = run(LOCAL, extra_env={"FROM": "2026"})
check("FROM inválido: aborta (2)", r.returncode == 2, r.stderr[-150:])
r, log = run(LOCAL)
prohibidas = ("db push", " link", "migration repair", "db reset", "drop database", "supabase db ")
check("camino feliz: crea UNA base nueva local y aplica migraciones", "create database mcp_clean_" in log and log.count("create database") == 1 and "--single-transaction" in log, r.stderr[-200:] + log[-200:])
check("camino feliz: ninguna operación destructiva ni remota", not any(p in log for p in prohibidas), [p for p in prohibidas if p in log])
check("camino feliz: todas las conexiones son a 127.0.0.1", all(("127.0.0.1" in l) for l in log.splitlines() if l.startswith("psql postgresql://")))
print(f"\n{sum(R)}/{len(R)} pruebas sintéticas de local_up OK"); sys.exit(0 if all(R) else 1)
