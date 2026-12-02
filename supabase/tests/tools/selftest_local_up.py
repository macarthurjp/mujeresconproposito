#!/usr/bin/env python3
"""Pruebas SINTÉTICAS de local_up.sh con docker/supabase/psql/lsof SIMULADOS (sin Docker, sin red, sin producción).
Comprueba las guardas (remoto, producción, baseline con datos, corte, copia existente o dentro del repo, espacio, puertos)
y que el camino feliz arranca desde una COPIA AISLADA con baseline + referencia + solo migraciones posteriores al corte,
sin operaciones destructivas ni remotas (diseño corregido F-4AR-5)."""
import os, re, subprocess, tempfile, sys, textwrap
HERE = os.path.dirname(os.path.abspath(__file__)); SCRIPT = os.path.abspath(os.path.join(HERE, "..", "..", "scripts", "local_up.sh"))
RAIZ = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
R = []
def check(n, ok, ev=""): R.append(ok); print(("PASS " if ok else "FAIL ") + n + (f"  [{ev}]" if not ok else ""))
LOCAL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
CORTE = "20261130100000"

def run(db_url=LOCAL, ref_sql_text="CREATE TABLE public.t (id int);", extra_env=None, puerto_ocupado=False, work=None, crear_work=False):
    tmp = tempfile.mkdtemp(); b = os.path.join(tmp, "bin"); os.makedirs(b); log = os.path.join(tmp, "calls.log")
    ref = os.path.join(tmp, "baseline.sql"); open(ref, "w").write(ref_sql_text)
    def stub(name, body): p = os.path.join(b, name); open(p, "w").write("#!/usr/bin/env bash\n" + textwrap.dedent(body)); os.chmod(p, 0o755)
    stub("docker", f'echo "docker $*" >> {log}\n[ "$1" = "--version" ] && echo "Docker version 29.0.0, build x"\nexit 0\n')
    stub("supabase", f'''echo "supabase $*" >> {log}
case "$1" in --version) echo 2.118.0;; status) printf 'API_URL="http://127.0.0.1:54321"\\nDB_URL="{db_url}"\\n';; esac
exit 0
''')
    stub("psql", f'echo "psql $*" >> {log}\ncase "$*" in *--version*) echo "psql (PostgreSQL) 17.0";; esac\nexit 0\n')
    stub("lsof", f'echo "lsof $*" >> {log}\nexit {0 if puerto_ocupado else 1}\n')
    work = work or os.path.join(tmp, "work")
    if crear_work: os.makedirs(work)
    env = {**os.environ, "PATH": b + ":" + os.environ["PATH"], "BASELINE": ref, "CORTE": CORTE, "WORK": work, "MIN_GB": "0", **(extra_env or {})}
    for k in list(env):
        if re.search(r"supabase\.(co|com)|jkunywiyiyidhyodsbfh", env[k]) and k not in (extra_env or {}): del env[k]
    r = subprocess.run(["bash", SCRIPT], capture_output=True, text=True, env=env, cwd=RAIZ, timeout=600)
    return r, (open(log).read() if os.path.exists(log) else ""), work

r, log, _ = run("postgresql://postgres.abcdefghijklmnopqrst:x@aws-0.pooler.supabase.com:5432/postgres")
check("DB remota en `supabase status`: aborta (2) sin lanzar pruebas", r.returncode == 2 and "status" in log and "validar_todo" not in log, r.stderr[-150:])
r, log, _ = run(extra_env={"SUPABASE_URL": "https://jkunywiyiyidhyodsbfh.supabase.co"})
check("variable apuntando a producción: aborta (2) antes de iniciar Supabase", r.returncode == 2 and "supabase start" not in log, r.stderr[-150:])
r, log, _ = run(ref_sql_text="INSERT INTO public.unirse VALUES (1,'Ana');")
check("baseline con filas: rechazado (2) antes de iniciar Supabase", r.returncode == 2 and "supabase start" not in log, r.stderr[-150:])
r, log, _ = run(extra_env={"CORTE": "2026"})
check("CORTE inválido: aborta (2)", r.returncode == 2 and "supabase start" not in log, r.stderr[-150:])
r, log, _ = run(crear_work=True)
check("copia de trabajo ya existente: aborta (2) sin reutilizar ni borrar", r.returncode == 2 and "supabase start" not in log, r.stderr[-150:])
r, log, _ = run(work=os.path.join(RAIZ, "tmp-local-up-prueba"))
check("copia de trabajo dentro del repositorio: aborta (2)", r.returncode == 2 and not os.path.exists(os.path.join(RAIZ, "tmp-local-up-prueba")), r.stderr[-150:])
r, log, _ = run(extra_env={"MIN_GB": "100000"})
check("espacio en disco insuficiente: aborta (2) antes de iniciar Supabase", r.returncode == 2 and "supabase start" not in log and "GB libres" in r.stderr, r.stderr[-150:])
r, log, _ = run(puerto_ocupado=True)
check("puerto local ocupado: aborta (2) antes de iniciar Supabase", r.returncode == 2 and "supabase start" not in log and "ocupado" in r.stderr, r.stderr[-150:])

r, log, work = run()
mig = sorted(os.listdir(os.path.join(work, "supabase", "migrations"))) if os.path.isdir(os.path.join(work, "supabase", "migrations")) else []
repo_post = sorted(f for f in os.listdir(os.path.join(RAIZ, "supabase", "migrations")) if f[:14] > CORTE)
check("camino feliz: arranca con --workdir en la copia aislada", f"supabase start --workdir {work}" in log, log[-200:])
check("camino feliz: copia = baseline + referencia + SOLO migraciones posteriores al corte",
      mig[:2] == ["00000000000000_baseline.sql", "00000000000001_referencia.sql"] and mig[2:] == repo_post and len(repo_post) > 0, mig)
check("camino feliz: config con project_id propio (no choca con otros proyectos locales)",
      open(os.path.join(work, "supabase", "config.toml")).read().startswith('project_id = "mcp930-work"'))
prohibidas = ("db push", " link", "migration repair", "db reset", "drop database", "supabase stop", "supabase db ")
check("camino feliz: ninguna operación destructiva ni remota", not any(p in log for p in prohibidas), [p for p in prohibidas if p in log])
check("camino feliz: todas las conexiones psql son a 127.0.0.1", all("127.0.0.1" in l for l in log.splitlines() if l.startswith("psql postgresql://")))
r, log, _ = run(extra_env={"ENTORNO": "PRODUCTION"})
check("ENTORNO distinto de DEV/STAGING_LOCAL: aborta (2) antes de iniciar", r.returncode == 2 and "supabase start" not in log, r.stderr[-150:])
r, log, _ = run(extra_env={"PROJECT_ID": "x-jkunywiyiyidhyodsbfh"})
check("PROJECT_ID con la referencia de producción: aborta (2)", r.returncode == 2 and "supabase start" not in log, r.stderr[-150:])
r, log, work = run(extra_env={"ENTORNO": "STAGING_LOCAL", "PROJECT_ID": "mcp930-tienda-staging-local", "PUERTOS_DESPLAZAMIENTO": "1000"})
cfg = open(os.path.join(work, "supabase", "config.toml")).read() if os.path.exists(os.path.join(work, "supabase", "config.toml")) else ""
check("STAGING_LOCAL: project_id propio y puertos desplazados (55321/55322) en la configuración",
      cfg.startswith('project_id = "mcp930-tienda-staging-local"') and "port = 55321" in cfg and "port = 55322" in cfg
      and open(os.path.join(work, "ENTORNO")).read().strip() == "ENTORNO=STAGING_LOCAL", cfg[:120])
print(f"\n{sum(R)}/{len(R)} pruebas sintéticas de local_up OK"); sys.exit(0 if all(R) else 1)
