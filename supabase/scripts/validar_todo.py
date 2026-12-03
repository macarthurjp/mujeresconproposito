#!/usr/bin/env python3
"""Validación integral de la Tienda Solidaria con UN comando.
  python3 supabase/scripts/validar_todo.py --modo unit|emulacion|baseline|real-local|todo [--json informe.json] [--md informe.md]
Modos (el TIPO DE ENTORNO queda registrado en cada prueba):
  unit        pruebas unitarias/estáticas: móvil (node, jest, tsc, lint), Deno con servicios simulados, autopruebas de herramientas
  emulacion   PostgreSQL nativo + capa que imita Supabase (store_audit, rbac_audit) y Playwright con red simulada
  baseline    PostgreSQL nativo + BASELINE REAL de producción (estrategia A): BASELINE=ruta CORTE=versión;
              store_audit y rbac_audit sobre la estructura real (preparar_baseline.py + seed_referencia.sql)
  real-local  Supabase LOCAL real (Docker): requiere `supabase start`; si no está disponible las pruebas quedan BLOCKED
Reglas: BLOCKED / NOT_TESTED nunca cuentan como superadas. Cada resultado guarda nombre, entorno, resultado, duración, evidencia y motivo.
Guarda anti-producción: aborta si alguna variable apunta a *.supabase.co/.com, a la referencia de producción o a un host no local."""
import argparse, json, os, re, shlex, shutil, subprocess, sys, time

RAIZ = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
SB = os.path.join(RAIZ, "supabase"); MOV = os.path.join(RAIZ, "mobile")
PROD_REF = "jkunywiyiyidhyodsbfh"
ANSI = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")

def guarda_produccion(modo):
    """Devuelve (ok, motivo)."""
    for k, v in os.environ.items():
        if not v: continue
        if PROD_REF in v: return False, f"la variable {k} contiene la referencia de producción"
        if re.search(r"(SUPABASE|DATABASE|DB|PSQL|PG).*(URL|HOST|CONN)?", k, re.I) and re.search(r"\.supabase\.(co|com|net)|pooler\.supabase", v, re.I):
            return False, f"la variable {k} apunta a un host remoto de Supabase"
        if modo in ("real-local", "todo") and k in ("SUPABASE_URL", "API_URL") and not re.match(r"https?://(127\.0\.0\.1|localhost)(:|/|$)", v):
            return False, f"{k} no es local ({v.split('@')[-1][:40]})"
    return True, ""

def tiene(cmd): return shutil.which(cmd) is not None
def deno():
    for c in (os.environ.get("DENO"), shutil.which("deno"), "/tmp/denotool/node_modules/.bin/deno"):
        if c and os.path.exists(c): return c
    return None
def pg_local():
    return tiene("psql") and subprocess.run(["psql", "-d", "postgres", "-Atc", "select 1"], capture_output=True).returncode == 0
def supabase_local():
    if not (tiene("docker") and tiene("supabase")): return False, "faltan docker o supabase CLI"
    if subprocess.run(["docker", "info"], capture_output=True).returncode != 0: return False, "el daemon de Docker no responde"
    wd = os.environ.get("SUPABASE_WORKDIR")  # copia aislada de local_up.sh
    r = subprocess.run(["supabase", "status", "-o", "env"] + (["--workdir", wd] if wd else []), capture_output=True, text=True, cwd=RAIZ)
    if r.returncode != 0: return False, "Supabase local no está iniciado (supabase start)"
    return True, r.stdout

def reinicio_permitido():
    """store_audit y rbac_audit VACÍAN las tablas de la tienda y auth.users de la base destino. Nunca contra Staging (datos y evidencias
    que conservar) salvo autorización explícita tras un respaldo: STAGING_REINICIO_AUTORIZADO=1."""
    wd = os.environ.get("SUPABASE_WORKDIR", "")
    try: staging = "STAGING_LOCAL" in open(os.path.join(os.path.expanduser(wd), "ENTORNO")).read() if wd else False
    except OSError: staging = False
    return not staging or os.environ.get("STAGING_REINICIO_AUTORIZADO") == "1"

def baseline_listo():
    b = os.environ.get("BASELINE", ""); c = os.environ.get("CORTE", "")
    return bool(b) and os.path.isfile(b) and bool(re.fullmatch(r"\d{14}", c)) and pg_local()

def paso(id, nombre, modo, entorno, cmd, cwd, parse=None, requiere=None, env=None):
    return dict(id=id, nombre=nombre, modo=modo, entorno=entorno, cmd=cmd, cwd=cwd, parse=parse, requiere=requiere, env=env or {})

def pasos():
    # Node ≥ 23 resume con «ℹ pass N»; versiones anteriores con «# pass N».
    dn = deno()
    return [
      paso("mov-node", "Lógica móvil (node --test)", "unit", "unitaria", "npm test", MOV, ("pass", r"(?:#|ℹ) pass (\d+)", "fail", r"(?:#|ℹ) fail (\d+)")),
      paso("mov-jest", "Componentes móviles (jest-expo)", "unit", "componente", "npm run test:components", MOV, ("pass", r"Tests:\s+(?:\d+ failed, )?(\d+) passed", "fail", r"Tests:\s+(\d+) failed")),
      paso("mov-tsc", "TypeScript móvil", "unit", "estática", "npx tsc --noEmit", MOV),
      paso("mov-lint", "Lint móvil (0 errores)", "unit", "estática", "npm run lint", MOV, ("lint", r"(\d+) errors?", "", "")),
      paso("edge-deno", "Edge Functions con servicios simulados (Deno)", "unit", "simulada", f"{shlex.quote(dn or 'deno')} test --allow-env --no-lock functions/submit-store-order/index.test.ts functions/send-store-notifications/plantillas.test.ts functions/send-store-notifications/cola-vendedores.test.ts functions/_shared/turnstile.test.ts functions/_shared/email.test.ts functions/_shared/site.test.ts", SB, ("pass", r"(\d+) passed", "fail", r"(\d+) failed"), requiere=("deno", lambda: dn is not None)),
      paso("tools-volcado", "Autopruebas del script de volcado estructural", "unit", "sintética", "python3 tests/tools/selftest_volcado.py", SB, ("pass", r"(\d+)/\d+ pruebas", "fail", None)),
      paso("tools-local-up", "Autopruebas de local_up.sh (guardas, con CLI simulada)", "unit", "sintética", "python3 tests/tools/selftest_local_up.py", SB, ("pass", r"(\d+)/\d+ pruebas", "fail", None)),
      paso("tools-reconc", "Autopruebas de comparar_esquemas y migraciones_aplicadas (esquemas sintéticos)", "emulacion", "sintética (PostgreSQL nativo)", "python3 tests/tools/selftest_reconciliacion.py", SB, ("pass", r"(\d+)/\d+ pruebas", "fail", None), requiere=("PostgreSQL local", pg_local)),
      paso("tools-baseline", "Autopruebas de preparar_baseline (privilegios por defecto F-4AR-2, storage, guardas)", "emulacion", "sintética (PostgreSQL nativo)", "python3 tests/tools/selftest_baseline.py", SB, ("pass", r"(\d+)/\d+ pruebas", "fail", None), requiere=("PostgreSQL local", pg_local)),
      paso("db-store", "Base de datos de la tienda (store_audit)", "emulacion", "emulada (PostgreSQL nativo)", "bash tests/store/reload.sh >/dev/null && PSQL='psql -d mcp_store' python3 tests/store_audit.py", SB, ("pass", r"(\d+)/\d+ pruebas OK", "fail", None), requiere=("PostgreSQL local", pg_local)),
      paso("rbac-emul", "RBAC (rbac_audit) sobre base emulada", "emulacion", "emulada (PostgreSQL nativo)", "bash tests/store/build_full.sh >/dev/null && PSQL='psql -d mcp_full' python3 tests/rbac_audit.py", SB, ("pass", r"(\d+)/\d+ PASS", "fail", None), requiere=("PostgreSQL local", pg_local)),
      paso("db-store-base", "Tienda (store_audit) sobre el baseline REAL de producción", "baseline", "PostgreSQL nativo + estructura real de producción", "DB=mcp_base bash tests/store/build_full.sh >/dev/null && PSQL='psql -d mcp_base' python3 tests/store_audit.py", SB, ("pass", r"(\d+)/\d+ pruebas OK", "fail", None), requiere=("BASELINE, CORTE y PostgreSQL local", baseline_listo)),
      paso("rbac-base", "RBAC (rbac_audit) sobre el baseline REAL de producción", "baseline", "PostgreSQL nativo + estructura real de producción", "DB=mcp_base_rbac bash tests/store/build_full.sh >/dev/null && PSQL='psql -d mcp_base_rbac' python3 tests/rbac_audit.py", SB, ("pass", r"(\d+)/\d+ PASS", "fail", None), requiere=("BASELINE, CORTE y PostgreSQL local", baseline_listo)),
      paso("upgrade-base", "Escenario B: actualización con datos sintéticos sobre el baseline REAL (+ comparación con instalación limpia)", "baseline", "PostgreSQL nativo + estructura real de producción", "python3 tests/store/escenario_actualizacion.py", SB, ("pass", r"(\d+)/\d+ comprobaciones", "fail", None), requiere=("BASELINE, CORTE y PostgreSQL local", baseline_listo)),
      paso("rollback-rc7", "Rollback RC7→RC6 versionado = generado (definiciones literales; recuperación completa en recuperacion_rc7_docker.sh)", "unit", "estática", "python3 scripts/generar_rollback_rc7.py --comprobar && echo '1/1 PASS'", SB, ("pass", r"(\d+)/\d+ PASS", "", "")),
      paso("rollback-rc8", "Rollback RC8→RC7 versionado = generado (definiciones literales; recuperación completa en recuperacion_rc8_docker.sh)", "unit", "estática", "python3 scripts/generar_rollback_rc8.py --comprobar && echo '1/1 PASS'", SB, ("pass", r"(\d+)/\d+ PASS", "", "")),
      paso("rollback-rc81", "Rollback RC8.1→RC8 versionado = generado (recuperación completa en recuperacion_rc81_docker.sh)", "unit", "estática", "python3 scripts/generar_rollback_rc81.py --comprobar && echo '1/1 PASS'", SB, ("pass", r"(\d+)/\d+ PASS", "", "")),
      paso("upgrade-rc6", "Actualización RC5→RC6: historial, fallo controlado, rollback a RC5 y reaplicación", "baseline", "PostgreSQL nativo + estructura real de producción", "python3 scripts/generar_rollback_rc6.py --comprobar && python3 tests/store/escenario_rc5_rc6.py", SB, ("pass", r"(\d+)/\d+ comprobaciones", "fail", None), requiere=("BASELINE, CORTE y PostgreSQL local", baseline_listo)),
      paso("web-pw", "Web Playwright (red simulada)", "emulacion", "e2e con red simulada", "bash tests/preparar-deps-web.sh >/dev/null && npx playwright test", RAIZ, ("pass", r"(\d+) passed", "fail", r"(\d+) failed")),
      paso("rbac-real", "RBAC (rbac_audit) sobre Supabase LOCAL real (instalación limpia con baseline)", "real-local", "Supabase local real", 'DBU=$(supabase status -o env ${SUPABASE_WORKDIR:+--workdir "$SUPABASE_WORKDIR"} | sed -n \'s/^DB_URL="\\(.*\\)"$/\\1/p\'); case "$DBU" in *@127.0.0.1:*|*@localhost:*) ;; *) echo "ABORTADO: base no local"; exit 3;; esac; psql "$DBU" -Xq -f seed_referencia.sql >/dev/null && PSQL="psql $DBU" python3 tests/rbac_audit.py', SB, ("pass", r"(\d+)/\d+ PASS", "fail", None), requiere=("Supabase local real DESECHABLE (no Staging: vacía datos; o STAGING_REINICIO_AUTORIZADO=1 tras respaldo)", lambda: supabase_local()[0] and reinicio_permitido())),
      paso("store-real", "Tienda (store_audit) sobre Supabase LOCAL real", "real-local", "Supabase local real", 'DBU=$(supabase status -o env ${SUPABASE_WORKDIR:+--workdir "$SUPABASE_WORKDIR"} | sed -n \'s/^DB_URL="\\(.*\\)"$/\\1/p\'); case "$DBU" in *@127.0.0.1:*|*@localhost:*) ;; *) echo "ABORTADO: base no local"; exit 3;; esac; PSQL="psql $DBU" python3 tests/store_audit.py', SB, ("pass", r"(\d+)/\d+ pruebas OK", "fail", None), requiere=("Supabase local real DESECHABLE (no Staging: vacía datos; o STAGING_REINICIO_AUTORIZADO=1 tras respaldo)", lambda: supabase_local()[0] and reinicio_permitido())),
      paso("casos-financieros", "Casos financieros DOP (sistema vs cálculo independiente, ROLLBACK)", "real-local", "Supabase local real", 'DBU=$(supabase status -o env ${SUPABASE_WORKDIR:+--workdir "$SUPABASE_WORKDIR"} | sed -n \'s/^DB_URL="\\(.*\\)"$/\\1/p\'); case "$DBU" in *@127.0.0.1:*|*@localhost:*) ;; *) echo "ABORTADO: base no local"; exit 3;; esac; DB_URL="$DBU" python3 tests/store/casos_financieros.py', SB, ("pass", r"(\d+)/\d+ casos OK", "fail", None), requiere=("Supabase local real", lambda: supabase_local()[0])),
      paso("real-suite", "Suite real local: Auth, PostgREST, Storage, Edge, cron", "real-local", "Supabase local real", "python3 tests/real/real_local_suite.py", SB, ("pass", r"(\d+)/\d+ comprobaciones OK", "fail", None), requiere=("Supabase local real", lambda: supabase_local()[0])),
    ]

def ejecutar(p):
    t0 = time.time()
    r = dict(id=p["id"], nombre=p["nombre"], entorno=p["entorno"], modo=p["modo"])
    if p["requiere"] and not p["requiere"][1]():
        r.update(resultado="BLOCKED", motivo=f"requiere {p['requiere'][0]}", duracion_s=0, evidencia="", superadas=0, fallidas=0); return r
    env = dict(os.environ, **p["env"])
    proc = subprocess.run(p["cmd"], shell=True, cwd=p["cwd"], capture_output=True, text=True, env=env, executable="/bin/bash")
    out = ANSI.sub("", proc.stdout + "\n" + proc.stderr)
    ok = proc.returncode == 0; sup = fal = None
    if p["parse"]:
        _, rp, _, rf = p["parse"]
        m = re.findall(rp, out); sup = int(m[-1]) if m else None
        if rf: 
            m2 = re.findall(rf, out); fal = int(m2[-1]) if m2 else 0
        if p["id"] == "mov-lint": ok = ok and (sup in (None, 0)); sup = None
    r.update(resultado="PASS" if ok else "FAIL", duracion_s=round(time.time() - t0, 1), superadas=sup if p["id"] != "mov-lint" else None, fallidas=(fal if fal is not None else (0 if ok else None)),
             evidencia="\n".join(l for l in out.strip().splitlines()[-4:])[:400], motivo="" if ok else f"código de salida {proc.returncode}")
    return r

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--modo", default="unit", choices=["unit", "emulacion", "baseline", "real-local", "todo"])
    ap.add_argument("--json"); ap.add_argument("--md"); ap.add_argument("--lista", action="store_true")
    a = ap.parse_args()
    ok, motivo = guarda_produccion(a.modo)
    if not ok: print("ABORTADO por la guarda anti-producción:", motivo); sys.exit(3)
    sel = [p for p in pasos() if a.modo == "todo" or p["modo"] == a.modo]
    if a.lista:
        for p in sel: print(p["id"], "|", p["entorno"], "|", p["nombre"])
        return
    res = []
    for p in sel:
        r = ejecutar(p); res.append(r)
        print(f"{r['resultado']:8} [{r['entorno']}] {r['nombre']}  ({r['duracion_s']}s)" + (f"  — {r['motivo']}" if r.get("motivo") else ""))
    cnt = lambda k: sum(1 for r in res if r["resultado"] == k)
    resumen = dict(fecha=time.strftime("%Y-%m-%dT%H:%M:%S%z"), modo=a.modo, PASS=cnt("PASS"), FAIL=cnt("FAIL"), BLOCKED=cnt("BLOCKED"),
                   pruebas_superadas=sum(r.get("superadas") or 0 for r in res if r["resultado"] == "PASS"),
                   nota="BLOCKED y NOT_TESTED no cuentan como superadas")
    print(f"\nResumen: {resumen['PASS']} pasos PASS, {resumen['FAIL']} FAIL, {resumen['BLOCKED']} BLOCKED; pruebas individuales superadas: {resumen['pruebas_superadas']}")
    if a.json: json.dump(dict(resumen=resumen, pasos=res), open(a.json, "w"), indent=1, ensure_ascii=False)
    if a.md:
        with open(a.md, "w") as f:
            f.write(f"# Informe de validación ({a.modo}) {resumen['fecha']}\n\n| Paso | Entorno | Resultado | Superadas | Duración | Motivo |\n|---|---|---|---|---|---|\n")
            for r in res: f.write(f"| {r['nombre']} | {r['entorno']} | {r['resultado']} | {r.get('superadas') if r.get('superadas') is not None else '-'} | {r['duracion_s']}s | {r.get('motivo','')} |\n")
            f.write(f"\n{resumen['nota']}.\n")
    sys.exit(1 if resumen["FAIL"] else 0)

if __name__ == "__main__":
    main()
