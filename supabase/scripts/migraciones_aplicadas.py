#!/usr/bin/env python3
"""Estima qué migraciones del repositorio YA están reflejadas en una base de referencia (heurística de solo lectura).
Uso: python3 migraciones_aplicadas.py "<psql de la base de referencia>" [carpeta_migraciones] [--json f]
Para cada migración extrae los objetos que crea (tablas, funciones, columnas añadidas, políticas, índices, triggers)
y comprueba si existen en la referencia. Resultado por migración: APLICADA / PARCIAL / NO_APLICADA / SIN_OBJETOS.
NO sustituye a supabase_migrations.schema_migrations de producción (consulta de solo lectura que el propietario puede aportar);
es una evidencia complementaria. No ejecuta nada fuera de SELECT sobre el catálogo."""
import re, sys, os, json, glob, shlex, subprocess

def limpia(sql):
    sql = re.sub(r"/\*.*?\*/", " ", sql, flags=re.S)
    sql = re.sub(r"--[^\n]*", " ", sql)
    return sql

PAT = {
 "tabla":   re.compile(r"create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?\"?([a-z0-9_]+)\"?\s*\(", re.I),
 "funcion": re.compile(r"create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?\"?([a-z0-9_]+)\"?\s*\(", re.I),
 "columna": re.compile(r"alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?(?:public\.)?\"?([a-z0-9_]+)\"?\s+add\s+column\s+(?:if\s+not\s+exists\s+)?\"?([a-z0-9_]+)\"?", re.I),
 "politica":re.compile(r"create\s+policy\s+(\"[^\"]+\"|[a-z0-9_]+)\s+on\s+(?!storage\.)(?:public\.)?\"?([a-z0-9_]+)\"?", re.I),
 "indice":  re.compile(r"create\s+(?:unique\s+)?index\s+(?:concurrently\s+)?(?:if\s+not\s+exists\s+)?\"?([a-z0-9_]+)\"?\s+on", re.I),
 "trigger": re.compile(r"create\s+(?:or\s+replace\s+)?trigger\s+\"?([a-z0-9_]+)\"?", re.I),
}
DROPS = re.compile(r"drop\s+(table|function|policy|index|trigger)\s+(?:if\s+exists\s+)?([^;]+);", re.I)

def drops_de(sql):
    return " ".join(m.group(2).lower().replace('"', "") for m in DROPS.finditer(limpia(sql)))

def objetos(sql, drops_posteriores=""):
    s = limpia(sql); out = set()
    for k, rx in PAT.items():
        for m in rx.finditer(s):
            if k == "columna": out.add((k, f"{m.group(1).lower()}.{m.group(2).lower()}"))
            elif k == "politica": out.add((k, f"{m.group(2).lower()}.{m.group(1).strip(chr(34)).lower()}"))
            else: out.add((k, m.group(1).lower()))
    # lo que la propia migración elimina después no se exige
    dropped = (drops_de(sql) + " " + drops_posteriores)
    return sorted(o for o in out if o[1].split(".")[-1] not in dropped)

CONSULTAS = {
 "tabla": "select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p')",
 "funcion": "select distinct p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'",
 "columna": "select table_name||'.'||column_name from information_schema.columns where table_schema='public'",
 "politica": "select tablename||'.'||policyname from pg_policies where schemaname='public'",
 "indice": "select indexname from pg_indexes where schemaname='public'",
 "trigger": "select t.tgname from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal",
}

def existentes(psql):
    ex = {}
    for k, q in CONSULTAS.items():
        r = subprocess.run(shlex.split(psql) + ["-X", "-A", "-t", "-c", "begin read only; " + q + "; rollback;"], capture_output=True, text=True)
        if r.returncode != 0: sys.exit("No se pudo consultar la referencia: " + r.stderr.strip()[-200:])
        ex[k] = {l.lower() for l in r.stdout.splitlines() if l and l not in ("BEGIN", "ROLLBACK")}
    return ex

def main():
    psql = sys.argv[1]
    carpeta = next((a for a in sys.argv[2:] if os.path.isdir(a)), os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "migrations"))
    ex = existentes(psql); res = []
    archivos = sorted(glob.glob(os.path.join(carpeta, "*.sql")))
    textos = [open(f, encoding="utf-8").read() for f in archivos]
    for i, f in enumerate(archivos):
        # Lo que una migración POSTERIOR elimina o reemplaza no se exige como presente.
        objs = objetos(textos[i], " ".join(drops_de(t) for t in textos[i + 1:])); v = os.path.basename(f)
        if not objs: res.append({"migracion": v, "estado": "SIN_OBJETOS", "faltan": []}); continue
        faltan = [f"{k}:{n}" for k, n in objs if n not in ex[k]]
        est = "APLICADA" if not faltan else ("NO_APLICADA" if len(faltan) == len(objs) else "PARCIAL")
        res.append({"migracion": v, "estado": est, "objetos": len(objs), "faltan": faltan})
    for r in res: print(f"{r['estado']:12} {r['migracion']}" + (f"  (faltan {len(r['faltan'])}/{r['objetos']}: {', '.join(r['faltan'][:3])}…)" if r["faltan"] else ""))
    if "--json" in sys.argv: json.dump(res, open(sys.argv[sys.argv.index("--json") + 1], "w"), indent=1)

if __name__ == "__main__":
    if len(sys.argv) < 2: print(__doc__); sys.exit(2)
    main()
