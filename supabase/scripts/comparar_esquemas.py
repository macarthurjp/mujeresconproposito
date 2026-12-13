#!/usr/bin/env python3
"""Compara la ESTRUCTURA de dos bases PostgreSQL (solo catálogo, nunca datos de negocio).
Uso: python3 comparar_esquemas.py "<psql A>" "<psql B>" [--json salida.json]
  Ej.: python3 comparar_esquemas.py "psql -d mcp_full" "psql -d referencia"
Solo ejecuta SELECT sobre pg_catalog/information_schema del esquema public (y storage.policies).
Clasifica: AUSENTE_EN_B, ADICIONAL_EN_B, DEFINICION_DISTINTA. Sin efectos secundarios.
Las funciones de extensiones (pgcrypto, pg_trgm…) se excluyen: dependen de en qué esquema las instala cada entorno
(Supabase: `extensions`; PostgreSQL nativo: `public`) y no son objetos del proyecto."""
import subprocess, sys, json, shlex, hashlib

QUERIES = {
 "tabla":   "select c.relname, c.relkind::text from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p','v','m','S') order by 1",
 "columna": "select table_name||'.'||column_name, data_type||'|'||coalesce(udt_name,'')||'|'||is_nullable||'|'||replace(coalesce(column_default,''), E'\n', ' ') from information_schema.columns where table_schema='public' order by 1",
 "funcion": "select p.oid::regprocedure::text, md5(pg_get_functiondef(p.oid))||'|secdef='||p.prosecdef||'|cfg='||coalesce(array_to_string(p.proconfig,','),'') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' and not exists (select 1 from pg_depend d where d.objid=p.oid and d.deptype='e') order by 1",
 "trigger": "select c.relname||'.'||t.tgname, md5(pg_get_triggerdef(t.oid)) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal order by 1",
 "indice":  "select tablename||'.'||indexname, md5(indexdef) from pg_indexes where schemaname='public' order by 1",
 "restriccion": "select c.conrelid::regclass::text||'.'||c.conname, md5(pg_get_constraintdef(c.oid)) from pg_constraint c join pg_namespace n on n.oid=c.connamespace where n.nspname='public' order by 1",
 "politica_rls": "select tablename||'.'||policyname, md5(coalesce(qual,'')||'|'||coalesce(with_check,'')||'|'||cmd||'|'||array_to_string(roles,',')) from pg_policies where schemaname='public' order by 1",
 "politica_storage": "select policyname, md5(coalesce(qual,'')||'|'||coalesce(with_check,'')||'|'||cmd) from pg_policies where schemaname='storage' order by 1",
 "rls_activa": "select relname, relrowsecurity::text||'|force='||relforcerowsecurity::text from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' order by 1",
 "permiso_tabla": "select table_name||'.'||grantee||'.'||privilege_type, '1' from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','authenticated','service_role') order by 1",
 "permiso_funcion": "select p.oid::regprocedure::text||'.'||g.grantee, '1' from pg_proc p join pg_namespace n on n.oid=p.pronamespace, lateral (select (aclexplode(coalesce(p.proacl, acldefault('f', p.proowner)))).grantee::regrole::text as grantee) g where n.nspname='public' and not exists (select 1 from pg_depend d where d.objid=p.oid and d.deptype='e') and g.grantee in ('anon','authenticated','service_role','public','-') order by 1",
 "extension": "select extname, extversion from pg_extension order by 1",
 "tipo":    "select t.typname, t.typtype::text from pg_type t join pg_namespace n on n.oid=t.typnamespace where n.nspname='public' and t.typtype in ('e','d','c') and not exists (select 1 from pg_class c where c.reltype=t.oid) order by 1",
}

def run(psql, sql):
    cmd = shlex.split(psql) + ["-X", "-A", "-t", "-F", "\t", "-v", "ON_ERROR_STOP=1", "-c", "begin read only; " + sql + "; rollback;"]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        return None, r.stderr.strip().splitlines()[-1] if r.stderr.strip() else "error"
    rows = {}
    for ln in r.stdout.splitlines():
        if not ln or ln in ("BEGIN", "ROLLBACK"): continue
        k, _, v = ln.partition("\t"); rows[k] = v
    return rows, None

def main():
    a, b = sys.argv[1], sys.argv[2]
    out, resumen = {}, []
    for kind, sql in QUERIES.items():
        ra, ea = run(a, sql); rb, eb = run(b, sql)
        if ra is None or rb is None:
            out[kind] = {"error": ea or eb}; resumen.append((kind, "NO COMPARABLE", ea or eb)); continue
        falta = sorted(set(ra) - set(rb)); extra = sorted(set(rb) - set(ra))
        dist = sorted(k for k in set(ra) & set(rb) if ra[k] != rb[k])
        out[kind] = {"AUSENTE_EN_B": falta, "ADICIONAL_EN_B": extra, "DEFINICION_DISTINTA": dist}
        resumen.append((kind, f"A={len(ra)} B={len(rb)}", f"ausentes_en_B={len(falta)} adicionales_en_B={len(extra)} distintas={len(dist)}"))
    for k, c, d in resumen: print(f"{k:18} {c:18} {d}")
    if "--json" in sys.argv:
        path = sys.argv[sys.argv.index("--json") + 1]
        json.dump(out, open(path, "w"), indent=1, ensure_ascii=False)
        print("detalle ->", path)
    else:
        for kind, d in out.items():
            if "error" in d: continue
            for cat in ("AUSENTE_EN_B", "ADICIONAL_EN_B", "DEFINICION_DISTINTA"):
                for item in d[cat][:15]: print(f"  [{kind}] {cat}: {item}")

if __name__ == "__main__":
    if len(sys.argv) < 3: print(__doc__); sys.exit(2)
    main()
