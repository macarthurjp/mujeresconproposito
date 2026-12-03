#!/usr/bin/env python3
"""Escenario B (ACTUALIZACIÓN) de la Fase 4A: producción ANTES de la tienda + datos sintéticos → migraciones de la tienda.
Solo PostgreSQL LOCAL (shim de Supabase). Nunca producción. Datos 100 % sintéticos (dominio example.org).
Uso: BASELINE=~/MCP930-volcado/baseline-20261130100000.sql CORTE=20261130100000 python3 tests/store/escenario_actualizacion.py
     Modo Supabase REAL: DB_B_URL=<instancia local de local_up.sh con SOLO_BASELINE=1>; A (limpia) sigue en PostgreSQL nativo y la
     comparación de esquemas se limita a public (las diferencias de entorno Supabase/shim se listan y se documentan).
Comprueba: que las filas previas se conservan idénticas (huella md5 por tabla), que todas las restricciones quedan validadas,
que las tablas que la tienda modifica aceptan los valores antiguos y los nuevos, y que el esquema final coincide con una
instalación LIMPIA (escenario A) salvo diferencias justificadas."""
import os, re, subprocess, sys, uuid

SB = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
BASELINE = os.environ.get("BASELINE", ""); CORTE = os.environ.get("CORTE", "")
if not (os.path.isfile(BASELINE) and re.fullmatch(r"\d{14}", CORTE)):
    print("BLOCKED: define BASELINE (archivo) y CORTE (14 dígitos)"); sys.exit(0)
for k, v in os.environ.items():
    if "jkunywiyiyidhyodsbfh" in v or re.search(r"\.supabase\.(co|com)|pooler\.supabase", v): sys.exit(f"ABORTADO: {k} apunta a un entorno remoto")
R = []
def check(n, ok, ev=""): R.append(ok); print(("PASS " if ok else "FAIL ") + n + (f"  [{ev}]" if not ok else ""))
def psql(db, *args, sql=None, f=None):
    cmd = ["psql", "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-d", db, *args] + (["-c", sql] if sql else []) + (["-f", f] if f else [])
    return subprocess.run(cmd, capture_output=True, text=True)
def q(db, sql): r = psql(db, sql=sql); return r.stdout.strip() if r.returncode == 0 else "ERROR: " + r.stderr.strip()[:200]

def construir(db, con_tienda):
    subprocess.run(["dropdb", "--if-exists", db], capture_output=True); subprocess.run(["createdb", db], check=True)
    for f in (os.path.join(SB, "tests/store/shim_supabase.sql"), BASELINE, os.path.join(SB, "seed_referencia.sql")):
        if f == BASELINE:  # PostgreSQL nativo no trae pg_cron/pg_net (stubs del shim); en Supabase real no se filtra
            texto = re.sub(r'(?im)^\s*CREATE EXTENSION IF NOT EXISTS "(pg_cron|pg_net)"[^;]*;', "", open(f).read())
            r = subprocess.run(["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", db], input=texto, capture_output=True, text=True)
        else:
            r = psql(db, f=f)
        if r.returncode: sys.exit(f"FALLÓ la carga de {os.path.basename(f)}: {r.stderr[:200]}")
    if con_tienda: aplicar_tienda(db)

def migraciones_tienda():
    return [os.path.join(SB, "migrations", m) for m in sorted(os.listdir(os.path.join(SB, "migrations"))) if m[:14] > CORTE]

def aplicar_tienda(db):
    for m in migraciones_tienda():
        r = psql(db, "--single-transaction", f=m)
        if r.returncode: return f"{os.path.basename(m)}: {r.stderr.strip()[:200]}"
    return ""

# Tablas preexistentes con datos sintéticos (incluye las 4 que la tienda modifica: catálogo, recipients, fallbacks, storage.objects)
SEMILLA = """
insert into auth.users(id, email) values ('{u1}','admin-sint@example.org'), ('{u2}','lectora-sint@example.org');
insert into public.user_roles(user_id, email, is_super_admin, permissions, is_revoked, nombre)
  values ('{u1}','admin-sint@example.org', true, '{{read_only}}', false, 'Admin Sintética'),
         ('{u2}','lectora-sint@example.org', false, '{{read_only}}', false, 'Lectora Sintética') on conflict (user_id) do nothing;
insert into public.admin_role_assignments(user_id, role_id) select '{u2}', id from public.admin_roles where name='Viewer';
insert into public.unirse(nombre, apellido, email, telefono, fecha_nacimiento, pais_nacimiento, pais_residencia, cristiana, comunidad)
  select 'Persona'||g, 'Sintética', 'p'||g||'@example.org', '+35200000'||g, date '1990-01-01' + g, 'RD', 'Luxemburgo', 'Sí',
         (array['Europa','Estados Unidos','República Dominicana'])[1 + g % 3] from generate_series(1, 30) g;
insert into public.eventos(icono, titulo, horario, link, orden, activa, zona_horaria, notificar, comunidad)
  values ('🙏','Oración sintética','Martes · 20:00','https://meet.example.org/a',1,true,'Europe/Luxembourg',true,'Europa'),
         ('📖','Estudio sintético','Jueves · 19:00','https://meet.example.org/b',2,true,'America/New_York',true,null);
insert into public.notification_recipients(form, comunidad, email, nombre)
  values ('contact', null, 'contacto-sint@example.org', 'Contacto'), ('join', 'Europa', 'europa-sint@example.org', null), ('join', null, 'todas-sint@example.org', null);
insert into public.form_verification_fallbacks(ip_hash, action, nonce) values ('hash-sint-1','join','n1'), ('hash-sint-2','contact','n2');
insert into storage.objects(bucket_id, name) values ('mcp930-images','eventos/sintetico-1.webp'), ('mcp930-images','galeria/sintetico-2.webp');
"""
TABLAS = ["auth.users", "public.user_roles", "public.admin_role_assignments", "public.unirse", "public.eventos",
          "public.notification_recipients", "public.form_verification_fallbacks", "public.admin_permission_catalog",
          "public.admin_roles", "public.admin_role_permissions", "storage.objects"]
def huella(db, t): return q(db, f"select count(*)||':'||coalesce(md5(string_agg(x::text, '|' order by x::text)), '-') from {t} x")

A, B = "escenario_a_limpia", "escenario_b_actualizacion"
DB_B_URL = os.environ.get("DB_B_URL", "")
if DB_B_URL and not re.match(r"postgres(ql)?://[^@]+@(127\.0\.0\.1|localhost):\d+/", DB_B_URL): sys.exit("ABORTADO: DB_B_URL no es local")
construir(A, con_tienda=True)
if DB_B_URL:
    B = DB_B_URL
    check("Supabase REAL: la instancia B está en el estado anterior a la tienda", q(B, "select count(*) from pg_tables where tablename like 'tienda_%'") == "0")
else:
    construir(B, con_tienda=False)
r = psql(B, sql=SEMILLA.format(u1=uuid.uuid4(), u2=uuid.uuid4()))
check("datos sintéticos previos cargados en el esquema de producción sin la tienda", r.returncode == 0, r.stderr[:200])
antes = {t: huella(B, t) for t in TABLAS}
claves_previas = q(B, "select permission_key from public.admin_permission_catalog order by 1").split("\n")
huella_previas = q(B, "select count(*)||':'||md5(string_agg(x::text, '|' order by x::text)) from public.admin_permission_catalog x")
antes_cols = {"public.admin_roles": q(B, "select count(*)||':'||md5(string_agg(x::text, '|' order by x::text)) from (select id, name, description, created_by, created_at, updated_at, view_only from public.admin_roles) x"),
              "public.admin_role_permissions": q(B, "select count(*)||':'||md5(string_agg(x::text, '|' order by x::text)) from (select role_id, permission_key from public.admin_role_permissions) x")}
err = aplicar_tienda(B)
check(f"las {len(migraciones_tienda())} migraciones de la tienda se aplican sobre datos existentes", err == "", err)
despues = {t: huella(B, t) for t in TABLAS}
for t in TABLAS:
    if t == "public.admin_permission_catalog":
        # Las filas previas (por clave) deben seguir idénticas; la tienda solo añade las suyas.
        previas = "select x::text from public.admin_permission_catalog x where permission_key in (%s)" % ",".join(f"'{k}'" for k in claves_previas)
        igual = q(B, f"select count(*)||':'||md5(string_agg(t, '|' order by t)) from ({previas}) s(t)") == huella_previas
        nuevos = int(q(B, "select count(*) from public.admin_permission_catalog") or 0) - len(claves_previas)
        # RC5: 16 permisos de la tienda; RC6: +6 (store_vendors.view/manage, store_finance.refund/prepare/adjust/receipts).
        # RC7: +1 (roles_audit.view, historial de permisos).
        check(f"{t}: las {len(claves_previas)} filas previas se conservan y la tienda añade {nuevos} permisos", igual and nuevos == 16 + 6 + 1, f"igual={igual} nuevos={nuevos}")
    elif t in ("public.admin_roles", "public.admin_role_permissions"):
        # RC7 (DEC-5) añadía seis plantillas de perfil; RC8-02 las retira (no estaban asignadas). Las filas PREVIAS deben seguir idénticas.
        cols = "id, name, description, created_by, created_at, updated_at, view_only" if t == "public.admin_roles" else "role_id, permission_key"
        filtro = "not es_plantilla" if t == "public.admin_roles" else "role_id in (select id from public.admin_roles where not es_plantilla)"
        previas_ok = q(B, f"select count(*)||':'||md5(string_agg(x::text, '|' order by x::text)) from (select {cols} from {t} where {filtro}) x") == antes_cols[t]
        plantillas = q(B, "select count(*) from public.admin_roles where es_plantilla")
        check(f"{t}: filas previas conservadas sin cambios; sin plantillas tras RC8 ({plantillas})", previas_ok and plantillas == "0", f"previas={previas_ok} plantillas={plantillas}")
    else:
        check(f"{t}: filas conservadas sin cambios", antes[t] == despues[t], f"{antes[t]} → {despues[t]}")
check("todas las restricciones del proyecto quedan validadas (ninguna NOT VALID en public)", q(B, "select count(*) from pg_constraint where not convalidated and connamespace = 'public'::regnamespace") == "0")
check("notification_recipients acepta valores antiguos y el nuevo 'store'",
      psql(B, sql="insert into public.notification_recipients(form, email) values ('join','x@example.org'), ('store','tienda-sint@example.org')").returncode == 0)
check("form_verification_fallbacks acepta 'store-order' y rechaza valores inválidos",
      psql(B, sql="insert into public.form_verification_fallbacks(ip_hash, action, nonce) values ('h','store-order','n3')").returncode == 0
      and psql(B, sql="insert into public.form_verification_fallbacks(ip_hash, action, nonce) values ('h','otra','n4')").returncode != 0)
check("eventos.comunidad y el orden de eventos siguen operativos tras la tienda",
      psql(B, sql="insert into public.eventos(icono,titulo,horario,link,activa,zona_horaria,notificar) values ('✦','Nuevo sintético','Lunes · 10:00','https://meet.example.org/c',true,'Europe/Luxembourg',true)").returncode == 0
      and q(B, "select titulo from public.eventos order by orden limit 1") == "Nuevo sintético")
# Esquema final de B = esquema final de A (instalación limpia)
cmp = subprocess.run(["python3", os.path.join(SB, "scripts/comparar_esquemas.py"), f"psql -d {A}", f"psql -d {B}"], capture_output=True, text=True)
lineas = [l for l in cmp.stdout.splitlines() if re.match(r"^[a-z_]+\s+A=", l)]
# En Supabase real el conjunto de extensiones instaladas es distinto al del shim (entorno): se comprueban aparte.
dif = [l for l in lineas if re.search(r"(ausentes_en_B|adicionales_en_B|distintas)=[1-9]", l) and not (DB_B_URL and l.startswith("extension"))]
if DB_B_URL:
    exts = q(B, "select string_agg(extname, ',' order by extname) from pg_extension")
    check("Supabase REAL: extensiones necesarias presentes (pg_cron, pg_net, pgcrypto)", all(e in exts.split(",") for e in ("pg_cron", "pg_net", "pgcrypto")), exts)  # pg_trgm solo lo crea el shim
check("esquema final idéntico a la instalación limpia (escenario A)", cmp.returncode == 0 and lineas and not dif, "; ".join(dif)[:300])
subprocess.run(["dropdb", "--if-exists", A], capture_output=True)
if not DB_B_URL: subprocess.run(["dropdb", "--if-exists", B], capture_output=True)
print(f"\n{sum(R)}/{len(R)} comprobaciones del escenario de actualización OK"); sys.exit(0 if all(R) else 1)
