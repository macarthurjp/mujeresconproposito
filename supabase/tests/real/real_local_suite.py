#!/usr/bin/env python3
"""Suite REAL local (Auth, PostgREST, Storage, Edge Runtime, pg_cron) contra `supabase start`. SOLO 127.0.0.1.
Estado: PREPARADA, NOT TESTED (no se pudo ejecutar: Docker bloqueado en el sandbox). Una prueba preparada NO es una prueba superada.
Uso (en tu computadora, con `supabase start` y, para Edge, `supabase functions serve --env-file supabase/.env.local`):
    python3 supabase/tests/real/real_local_suite.py
Datos 100 % sintéticos; crea y borra solo sus propios usuarios/objetos (prefijo mcp-real-). Stdlib únicamente.
Resultado de cada prueba: PASS / FAIL / BLOCKED (con motivo). BLOCKED nunca cuenta como superada."""
import json, os, re, subprocess, sys, time, urllib.request, urllib.error, uuid

RES = []
def rec(nombre, estado, ev=""): RES.append((nombre, estado, ev)); print(f"{estado:8} {nombre}" + (f"  [{ev}]" if ev and estado != "PASS" else ""))

def entorno_local():
    try: wd = os.environ.get("SUPABASE_WORKDIR"); r = subprocess.run(["supabase", "status", "-o", "env"] + (["--workdir", wd] if wd else []), capture_output=True, text=True, timeout=60)
    except (FileNotFoundError, subprocess.TimeoutExpired): print("BLOCKED: no hay Supabase CLI utilizable."); sys.exit(0)
    if r.returncode != 0: print("BLOCKED: Supabase local no está iniciado (supabase start)."); sys.exit(0)
    env = {k: v.strip('"') for k, v in (l.split("=", 1) for l in r.stdout.splitlines() if "=" in l)}
    for k in ("API_URL", "DB_URL", "ANON_KEY", "SERVICE_ROLE_KEY"):
        if k not in env: print(f"BLOCKED: falta {k} en `supabase status`."); sys.exit(0)
    if not re.match(r"https?://(127\.0\.0\.1|localhost)[:/]", env["API_URL"]) or not re.search(r"@(127\.0\.0\.1|localhost)[:/]", env["DB_URL"]):
        print("ABORTADO: la instancia no es local (guarda anti-producción)."); sys.exit(3)
    return env
E = entorno_local(); API = E["API_URL"].rstrip("/"); ANON = E["ANON_KEY"]; SVC = E["SERVICE_ROLE_KEY"]; DB = E["DB_URL"]

def http(method, path, token=None, body=None, headers=None, raw=None, key=None):
    h = {"apikey": key or ANON, "Authorization": "Bearer " + (token or key or ANON)}
    h.update(headers or {})
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    if body is not None and raw is None: h.setdefault("Content-Type", "application/json")
    rq = urllib.request.Request(API + path, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(rq, timeout=20) as r: return r.status, r.read().decode("utf-8", "replace"), dict(r.headers)  # imágenes: binario
    except urllib.error.HTTPError as e: return e.code, e.read().decode("utf-8", "replace"), dict(e.headers)
    except Exception as e: return 0, str(e), {}

def sql(q):
    r = subprocess.run(["psql", DB, "-X", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", q], capture_output=True, text=True)
    return r.returncode, (r.stdout + r.stderr).strip()

def prueba(nombre, fn):
    try:
        ok, ev = fn()
        rec(nombre, "PASS" if ok else "FAIL", ev)
    except BlockedError as b: rec(nombre, "BLOCKED", str(b))
    except Exception as e: rec(nombre, "FAIL", f"excepción: {e}")

class BlockedError(Exception): pass

# ---------- Auth real: usuarios y sesiones reales ----------
def crear_usuario(prefijo):
    mail = f"mcp-real-{prefijo}-{uuid.uuid4().hex[:6]}@example.test"; pwd = "Prueba-" + uuid.uuid4().hex
    st, body, _ = http("POST", "/auth/v1/admin/users", key=SVC, body={"email": mail, "password": pwd, "email_confirm": True})
    if st not in (200, 201): raise BlockedError(f"Auth no responde ({st})")
    uid = json.loads(body)["id"]
    st, body, _ = http("POST", "/auth/v1/token?grant_type=password", body={"email": mail, "password": pwd})
    if st != 200: raise BlockedError(f"login falló ({st})")
    return uid, json.loads(body)["access_token"], mail

U = {}
def preparar():
    for p in ("sa", "usr"): U[p] = crear_usuario(p)
    rc, o = sql(f"insert into public.user_roles(user_id,email,nombre,is_super_admin,permissions,is_revoked) values ('{U['sa'][0]}','{U['sa'][2]}','SA real',true,'{{read_only}}',false),('{U['usr'][0]}','{U['usr'][2]}','Usuaria',false,'{{read_only}}',false) on conflict (user_id) do nothing")
    if rc != 0: raise BlockedError("no se pudo sembrar user_roles: " + o[-120:])
try: preparar()
except BlockedError as b: print("BLOCKED:", b); sys.exit(0)

rpc = lambda fn, tok=None, body=None, key=None: http("POST", f"/rest/v1/rpc/{fn}", token=tok, body=body or {}, key=key)

# ---------- PostgREST + RLS con JWT reales ----------
prueba("PostgREST: anónimo puede leer la configuración pública", lambda: ((s := rpc("tienda_publica_config"))[0] == 200, s[1][:80]))
prueba("PostgREST: anónimo puede ver el catálogo (solo publicados)", lambda: ((s := rpc("tienda_catalogo", body={"p_busqueda": None, "p_categoria": None}))[0] == 200, s[1][:80]))
prueba("RLS: anónimo NO lee órdenes", lambda: ((s := http("GET", "/rest/v1/tienda_ordenes?select=id"))[0] in (401, 403) or s[1].strip() == "[]", f"{s[0]} {s[1][:60]}"))
prueba("RLS: usuaria autenticada sin permisos NO lee órdenes", lambda: ((s := http("GET", "/rest/v1/tienda_ordenes?select=id", token=U["usr"][1]))[0] in (401, 403) or s[1].strip() == "[]", f"{s[0]} {s[1][:60]}"))
prueba("RPC: usuaria sin permisos NO ve el dashboard de la tienda", lambda: ((s := rpc("tienda_dashboard", U["usr"][1]))[0] in (401, 403, 400), f"{s[0]} {s[1][:80]}"))
prueba("RPC: superadmin SÍ ve el dashboard", lambda: ((s := rpc("tienda_dashboard", U["sa"][1]))[0] == 200, f"{s[0]} {s[1][:80]}"))
prueba("RPC: authenticated NO puede ejecutar la expiración (solo service_role)", lambda: ((s := rpc("tienda_expirar_reservas", U["sa"][1]))[0] in (401, 403), f"{s[0]} {s[1][:80]}"))
prueba("RPC: service_role SÍ ejecuta la expiración", lambda: ((s := rpc("tienda_expirar_reservas", SVC, key=SVC))[0] == 200, f"{s[0]} {s[1][:80]}"))
# F-4AR-2 en Supabase REAL: funciones que en producción solo ejecuta service_role (o el cron) no deben quedar abiertas por los
# privilegios por defecto al cargar el baseline. Esperado: 401/403/404 (PostgREST oculta lo que el rol no puede ejecutar).
SOLO_SERVIDOR = {"devocional_apply_pending": {"p_id": 1}, "devocional_publish_due": {}, "tienda_expirar_reservas": {}}
for _fn, _body in SOLO_SERVIDOR.items():
    prueba(f"F-4AR-2: anónimo NO ejecuta {_fn} (solo servidor)", lambda f=_fn, b=_body: ((s := rpc(f, body=b))[0] in (401, 403, 404), f"{s[0]} {s[1][:80]}"))
    prueba(f"F-4AR-2: usuaria autenticada NO ejecuta {_fn} (solo servidor)", lambda f=_fn, b=_body: ((s := rpc(f, U["usr"][1], body=b))[0] in (401, 403, 404), f"{s[0]} {s[1][:80]}"))
def acl_igual_que_produccion():
    rc, o = sql("select has_function_privilege('anon','public.devocional_apply_pending(bigint)','EXECUTE')::text || ',' || "
                "has_function_privilege('authenticated','public.devocional_apply_pending(bigint)','EXECUTE')::text || ',' || "
                "has_function_privilege('service_role','public.devocional_apply_pending(bigint)','EXECUTE')::text")
    return o.strip() == "false,false,true", f"anon,authenticated,service_role = {o.strip()}"
prueba("F-4AR-2: permisos de devocional_apply_pending idénticos a producción (solo service_role)", acl_igual_que_produccion)
prueba("Escalada: usuaria sin permisos no puede insertarse un rol", lambda: ((s := http("POST", "/rest/v1/user_roles", token=U["usr"][1], body={"user_id": U["usr"][0], "email": U["usr"][2], "is_super_admin": True}))[0] in (401, 403), f"{s[0]} {s[1][:80]}"))

# ---------- Storage real ----------
BUCKET = "mcp930-images"; OBJ = f"tienda/mcp-real-{uuid.uuid4().hex[:8]}.png"
PNG = bytes.fromhex("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000001e221bc330000000049454e44ae426082")
def up(tok, obj=OBJ): return http("POST", f"/storage/v1/object/{BUCKET}/{obj}", token=tok, raw=PNG, headers={"Content-Type": "image/png"})
http("POST", "/storage/v1/bucket", key=SVC, body={"id": BUCKET, "name": BUCKET, "public": True})   # idempotente: si existe devuelve 4xx y se ignora
prueba("Storage: anónimo NO puede subir imágenes", lambda: ((s := up(None))[0] in (400, 401, 403), f"{s[0]} {s[1][:80]}"))
prueba("Storage: usuaria sin permisos NO puede subir a tienda/", lambda: ((s := up(U["usr"][1]))[0] in (400, 401, 403), f"{s[0]} {s[1][:80]}"))
prueba("Storage: superadmin SÍ sube a tienda/", lambda: ((s := up(U["sa"][1]))[0] in (200, 201), f"{s[0]} {s[1][:80]}"))
prueba("Storage: lectura pública de la imagen subida", lambda: ((s := http("GET", f"/storage/v1/object/public/{BUCKET}/{OBJ}"))[0] == 200, str(s[0])))
prueba("Storage: usuaria sin permisos NO puede borrar", lambda: ((s := http("DELETE", f"/storage/v1/object/{BUCKET}/{OBJ}", token=U["usr"][1]))[0] in (400, 401, 403) or s[1] in ("[]",), f"{s[0]} {s[1][:80]}"))
prueba("Storage: superadmin SÍ borra y no quedan huérfanos", lambda: ((s := http("DELETE", f"/storage/v1/object/{BUCKET}/{OBJ}", token=U["sa"][1]))[0] == 200 and http("GET", f"/storage/v1/object/public/{BUCKET}/{OBJ}")[0] in (400, 404), f"{s[0]} {s[1][:80]}"))

# ---------- Edge Runtime real (requiere `supabase functions serve`) ----------
def fn(path, **kw): return http("POST", "/functions/v1/" + path, **kw)
def edge_vivo():
    if http("OPTIONS", "/functions/v1/form-fallback-token")[0] == 0: raise BlockedError("Edge Runtime no responde (supabase functions serve)")
prueba("Edge: CORS preflight de form-fallback-token", lambda: (edge_vivo(), ((s := http("OPTIONS", "/functions/v1/form-fallback-token"))[0] in (200, 204), str(s[0])))[1])
prueba("Edge: origen no permitido → 403", lambda: (edge_vivo(), ((s := fn("form-fallback-token", body={"action": "store-order"}, headers={"Origin": "https://evil.test"}))[0] == 403, f"{s[0]} {s[1][:80]}"))[1])
prueba("Edge: acción inválida → 400", lambda: (edge_vivo(), ((s := fn("form-fallback-token", body={"action": "x"}, headers={"Origin": "https://mcp930.org"}))[0] == 400, f"{s[0]} {s[1][:80]}"))[1])
prueba("Edge: submit-store-order sin verificación → 403", lambda: (edge_vivo(), ((s := fn("submit-store-order", body={"turnstileToken": "no", "idempotencyKey": "clave-real-1", "items": []}))[0] == 403, f"{s[0]} {s[1][:80]}"))[1])
def limpiar_fallbacks():
    """Solo en la instancia LOCAL de pruebas (entorno_local() ya abortó si no lo es): el límite anti-abuso (5/IP/hora)
    hace que ejecuciones repetidas devuelvan 429; se vacían los registros de respaldo para que la suite sea repetible."""
    sql("delete from public.form_verification_fallbacks")
def token_fallback():
    st, b, _ = fn("form-fallback-token", body={"action": "store-order", "code": "real-test"}, headers={"Origin": "https://mcp930.org"})
    if st != 200: raise BlockedError(f"no se obtuvo token de respaldo ({st} {b[:60]})")
    return json.loads(b)["token"]
def token_un_solo_uso():
    edge_vivo(); limpiar_fallbacks(); t = token_fallback()
    item = {"variante_id": "00000000-0000-0000-0000-000000000000", "cantidad": 1}
    a = fn("submit-store-order", body={"turnstileToken": t, "idempotencyKey": "clave-real-2", "items": [item], "comprador": {}})
    b = fn("submit-store-order", body={"turnstileToken": t, "idempotencyKey": "clave-real-3", "items": [item], "comprador": {}})
    return (a[0] != 403 and b[0] == 403), f"primer uso={a[0]} segundo uso={b[0]}"
prueba("Edge: token de respaldo es de un solo uso", token_un_solo_uso)
def limite_abuso():
    edge_vivo(); limpiar_fallbacks()
    cods = [fn("form-fallback-token", body={"action": "store-order", "code": "real-test"}, headers={"Origin": "https://mcp930.org"})[0] for _ in range(6)]
    limpiar_fallbacks()
    return cods[:5] == [200] * 5 and cods[5] == 429, f"códigos={cods}"
prueba("Edge: protección contra abuso (5 tokens de respaldo por IP y hora; el 6.º → 429)", limite_abuso)

# ---------- F-4F-1: URLs de imágenes (https en producción/Staging; http solo loopback en local) ----------
def url_imagen(url):
    """True si la fila se acepta. Todo se deshace: el bloque termina siempre con una excepción marcadora."""
    rc, o = sql(f"""do $$ declare c uuid; a uuid; begin
      insert into public.tienda_categorias(nombre) values ('cat-url-prueba') returning id into c;
      insert into public.tienda_articulos(sku,nombre,descripcion,categoria_id,precio,aporte_pct) values ('URL-PRUEBA','x','x',c,1,1) returning id into a;
      insert into public.tienda_imagenes(articulo_id,url,orden) values (a,'{url}',0);
      raise exception 'deshacer-prueba-ok';
    end $$;""")
    return "deshacer-prueba-ok" in o
prueba("F-4F-1: imagen con URL https:// se acepta", lambda: (url_imagen("https://ejemplo.supabase.co/storage/v1/object/public/mcp930-images/tienda/x.png"), ""))
prueba("F-4F-1: imagen en Storage local (http://127.0.0.1) se acepta", lambda: (url_imagen("http://127.0.0.1:54321/storage/v1/object/public/mcp930-images/tienda/x.png"), ""))
prueba("F-4F-1: http:// no local sigue RECHAZADO", lambda: (not url_imagen("http://evil.example.org/x.png"), ""))

# ---------- pg_cron real (solo local) ----------
def cron_real():
    rc, o = sql("select count(*) from pg_extension where extname='pg_cron'")
    if rc != 0 or o.strip() != "1": raise BlockedError("pg_cron no está habilitado en la base local (create extension pg_cron)")
    script = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "scripts", "tienda_programar_expiracion.sql")).read()
    for _ in range(3):
        rc, o = subprocess.run(["psql", DB, "-X", "-q", "-v", "ON_ERROR_STOP=1"], input=script, capture_output=True, text=True).returncode, ""
        if rc: return False, "el script falló"
    rc, n = sql("select count(*) from cron.job where jobname='tienda-expirar-reservas'")
    return n.strip() == "1", f"tareas={n}"
prueba("pg_cron real: el script es idempotente (una sola tarea tras 3 ejecuciones)", cron_real)
def cron_ejecuta():
    rc, o = sql("select count(*) from pg_extension where extname='pg_cron'")
    if o.strip() != "1": raise BlockedError("pg_cron no habilitado")
    sql("select cron.alter_job((select jobid from cron.job where jobname='tienda-expirar-reservas'), schedule := '* * * * *')")
    t0 = time.time(); ok = False
    while time.time() - t0 < 130:
        rc, n = sql("select count(*) from cron.job_run_details d join cron.job j using (jobid) where j.jobname='tienda-expirar-reservas' and d.status='succeeded'")
        if n.strip().isdigit() and int(n) > 0: ok = True; break
        time.sleep(10)
    sql("select cron.alter_job((select jobid from cron.job where jobname='tienda-expirar-reservas'), schedule := '*/15 * * * *')")   # restaura la frecuencia
    return ok, "ejecución real registrada en cron.job_run_details" if ok else "no hubo ejecución en 130 s"
prueba("pg_cron real: se registra una ejecución real del trabajo", cron_ejecuta)

# ---------- limpieza (solo lo creado por esta suite) ----------
for uid, _, _ in U.values():
    sql(f"delete from public.user_roles where user_id='{uid}'"); http("DELETE", f"/auth/v1/admin/users/{uid}", key=SVC)
p = sum(1 for r in RES if r[1] == "PASS"); f = sum(1 for r in RES if r[1] == "FAIL"); b = sum(1 for r in RES if r[1] == "BLOCKED")
print(f"\n{p}/{len(RES)} comprobaciones OK  (FAIL={f}, BLOCKED={b}; las BLOCKED no cuentan como superadas)")
sys.exit(1 if f else 0)
