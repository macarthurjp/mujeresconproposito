# Fase 4A · Lote 4A-09: programación de la expiración. EMULADA: pg_cron no existe en el Postgres nativo; la tabla cron.job del shim
# guarda el comando y aquí un "tick" lo ejecuta como service_role. Valida el SCRIPT (idempotente, sin duplicados) y que el comando
# programado hace lo correcto. NO valida el scheduler real de pg_cron (pendiente en Supabase local real).
import os, re
SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts", "tienda_programar_expiracion.sql")


def _stub_cron():
    # Mismo stub que tests/store/shim_supabase.sql (el arnés mcp_store no lo trae).
    shim = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "store", "shim_supabase.sql"), encoding="utf-8").read()
    lines = [l for l in shim.splitlines() if "cron." in l or "schema if not exists cron" in l]
    psql("create schema if not exists cron;\n" + "\n".join(l for l in lines if not l.strip().startswith("create schema if not exists auth")))


def _script_sin_extension():
    return re.sub(r"(?im)^\s*create extension if not exists pg_cron;\s*$", "", open(SCRIPT, encoding="utf-8").read())


@test("P4A-1  [EMULADO] Script de cron: idempotente, una sola tarea, comando y frecuencia esperados")
def _():
    _stub_cron()
    sql = _script_sin_extension()
    psql("delete from cron.job;")
    psql(sql); psql(sql); psql(sql)          # tres ejecuciones seguidas no duplican la tarea
    n = psql("select count(*) from cron.job where jobname = 'tienda-expirar-reservas'").strip()
    sched = psql("select schedule from cron.job where jobname = 'tienda-expirar-reservas'").strip()
    cmd = psql("select command from cron.job where jobname = 'tienda-expirar-reservas'").strip()
    unsched = psql("select cron.unschedule('tienda-expirar-reservas'); select count(*) from cron.job where jobname = 'tienda-expirar-reservas'").strip().splitlines()[-1]
    psql(sql)
    return [(n == "1", f"una sola tarea tras 3 ejecuciones (hay {n})"),
            (sched == "*/15 * * * *", f"frecuencia cada 15 min ({sched})"),
            ("tienda_expirar_reservas" in cmd, "el comando llama a tienda_expirar_reservas()"),
            (unsched == "0", "se puede pausar con cron.unschedule")]


@test("P4A-2  [EMULADO] El comando programado expira sin intervención manual, es idempotente y no toca órdenes pagadas")
def _():
    out = _commit_shop([("clave-p4a-1", PH3(61), items((V1, 3))), ("clave-p4a-2", PH3(62), items((V1, 2)))])
    if "ERROR" in out:
        return [(False, "preparación: " + out[:200])]
    # Se paga la primera orden como superadmin y se vencen ambas.
    psql(f"select set_config('request.jwt.claims','{SA_CLAIMS()}',false); set role authenticated; select tienda_confirmar_pago((select id from tienda_ordenes order by numero limit 1),'x');")
    psql(PAST + ";")
    cmd = psql("select command from cron.job where jobname = 'tienda-expirar-reservas'").strip()
    if not cmd:
        psql(_script_sin_extension()); cmd = psql("select command from cron.job where jobname = 'tienda-expirar-reservas'").strip()
    tick = lambda: psql(f"set role service_role; {cmd}")           # lo que haría pg_cron como superusuario del servicio
    t1 = tick(); estado1 = psql("select string_agg(estado || '/' || estado_pago, ',' order by numero) from tienda_ordenes").strip()
    stock1 = psql(VA).strip()
    t2 = tick(); estado2 = psql("select string_agg(estado || '/' || estado_pago, ',' order by numero) from tienda_ordenes").strip()
    stock2 = psql(VA).strip()
    return [("ERROR" not in t1, "primer tick sin errores"),
            (estado1 == "recibida/pagado,expirada/pendiente", f"la pagada se conserva y la pendiente expira ({estado1})"),
            (stock1 == "7/0", f"el inventario de la expirada se libera y el de la pagada se consolida ({stock1})"),
            (estado2 == estado1 and stock2 == stock1 and "ERROR" not in t2, "segundo tick idempotente")]
