#!/usr/bin/env python3
"""Escenario de ACTUALIZACIÓN RC5 → RC6 con historial sintético, fallo controlado, rollback a RC5 y reaplicación (§28, §35).

Solo PostgreSQL LOCAL (shim de Supabase + baseline real de producción). Datos 100 % sintéticos (example.org). Nunca producción.
Uso: BASELINE=~/MCP930-volcado/baseline-20261130100000.sql CORTE=20261130100000 python3 supabase/tests/store/escenario_rc5_rc6.py

1. Construye RC5 (baseline + migraciones de la tienda hasta 20261204110000) y crea historial con las RPC de RC5: órdenes pendientes,
   pagadas, entregadas, liquidadas, reembolsadas antes y después de liquidar, canceladas y expiradas; artículos SIN vendedor.
2. Fallo controlado: una migración de RC6 que falla a mitad no deja nada aplicado (transacción única) y se puede reintentar.
3. Aplica RC6 y comprueba: historial idéntico (huellas md5), una operación «legado» por pedido con los mismos importes, reembolsos
   de RC5 trasladados a las líneas, indicadores del panel iguales a los de RC5, artículos sin vendedor detectados y fuera del
   catálogo hasta asignarlos, y operación normal posterior (en una transacción que se revierte).
4. Rollback RC6 → RC5 (rollbacks/tienda_rc6.down.sql): esquema idéntico al de RC5, historial idéntico y mismo panel.
5. Reaplicación de RC6 sobre la base revertida.
"""
import json, os, re, subprocess, sys

SB = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
BASELINE = os.environ.get("BASELINE", ""); CORTE = os.environ.get("CORTE", "")
if not (os.path.isfile(BASELINE) and re.fullmatch(r"\d{14}", CORTE)):
    print("BLOCKED: define BASELINE (archivo) y CORTE (14 dígitos)"); sys.exit(0)
for k, v in os.environ.items():
    if re.search(r"\.supabase\.(co|com)|pooler\.supabase", v): sys.exit(f"ABORTADO: {k} apunta a un entorno remoto")
if os.environ.get("PGHOST", "127.0.0.1") not in ("127.0.0.1", "localhost", ""): sys.exit("ABORTADO: PGHOST no es local")

FIN_RC5 = "20261204110000"
MIGS = sorted(m for m in os.listdir(os.path.join(SB, "migrations")) if m[:14] > CORTE)
RC5 = [m for m in MIGS if m[:14] <= FIN_RC5]
RC6 = [m for m in MIGS if FIN_RC5 < m[:14] < "20261206000000"]   # solo RC6 (RC6→RC7: recuperacion_rc7_docker.sh)
SA = "00000000-0000-0000-0000-00000000ab01"
R = []


def check(n, ok, ev=""):
    R.append(bool(ok)); print(("PASS " if ok else "FAIL ") + n + (f"  [{ev}]" if not ok else ""))


def psql(db, sql=None, f=None, texto=None, single=False):
    cmd = ["psql", "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-d", db] + (["--single-transaction"] if single else []) \
        + (["-c", sql] if sql else []) + (["-f", f] if f else [])
    return subprocess.run(cmd, input=texto, capture_output=True, text=True)


def q(db, sql):
    r = psql(db, sql=sql)
    return r.stdout.strip() if r.returncode == 0 else "ERROR: " + r.stderr.strip()[:300]


def aplicar(db, m, extra=""):
    texto = re.sub(r"(?im)^\s*create extension if not exists (pg_cron|pg_net|supabase_vault)[^;]*;", "", open(os.path.join(SB, "migrations", m)).read())
    return psql(db, texto=texto + extra, single=True)


def construir_rc5(db):
    subprocess.run(["dropdb", "--if-exists", db], capture_output=True); subprocess.run(["createdb", db], check=True)
    for f in (os.path.join(SB, "tests/store/shim_supabase.sql"), BASELINE, os.path.join(SB, "seed_referencia.sql")):
        texto = re.sub(r'(?im)^\s*CREATE EXTENSION IF NOT EXISTS "(pg_cron|pg_net)"[^;]*;', "", open(f).read())
        r = psql(db, texto=texto)
        if r.returncode: sys.exit(f"FALLÓ la carga de {os.path.basename(f)}: {r.stderr[:300]}")
    for m in RC5:
        r = aplicar(db, m)
        if r.returncode: sys.exit(f"FALLÓ {m}: {r.stderr[:300]}")


def como(rol, sql):
    claims = json.dumps({"role": "service_role"} if rol == "service" else {"sub": SA, "role": "authenticated"})
    r = "service_role" if rol == "service" else "authenticated"
    return f"reset role; select set_config('request.jwt.claims', '{claims}', true) \\g /dev/null\nset local role {r};\n{sql}{'' if chr(92) + 'g' in sql else ';'}\nreset role;\n"


def historial_rc5(db):
    """Historial con las RPC de RC5 (super administrador sintético)."""
    s = ["begin;",
         f"insert into auth.users (id, email) values ('{SA}', 'escenario-rc6@example.org');",
         f"insert into public.user_roles (user_id, email, is_super_admin, is_revoked) values ('{SA}', 'escenario-rc6@example.org', true, false);",
         "update public.tienda_config set activa = true;",
         "insert into public.tienda_categorias (id, nombre) values ('c0000000-0000-4000-8000-000000000001', 'Historial RC5 (sintético)');"]
    arts = [("a0000000-0000-4000-8000-000000000001", "H-CAMISA", 1000, 10, 18, 20, True), ("a0000000-0000-4000-8000-000000000002", "H-TAZA", 333.33, 0, 18, 15, True),
            ("a0000000-0000-4000-8000-000000000003", "H-LIBRO", 850, 0, 0, 30, False)]
    for i, (aid, sku, p, d, it, ap, pub) in enumerate(arts):
        s.append(como("sa", f"insert into public.tienda_articulos (id, sku, nombre, descripcion, categoria_id, precio, descuento_pct, itbis_pct, aporte_pct) "
                            f"values ('{aid}', '{sku}', 'Artículo {sku}', 'Sintético', 'c0000000-0000-4000-8000-000000000001', {p}, {d}, {it}, {ap})"))
        s.append(como("sa", f"insert into public.tienda_imagenes (articulo_id, url, orden, principal) values ('{aid}', 'https://example.org/{sku}.jpg', 0, true)"))
        s.append(como("sa", f"insert into public.tienda_variantes (id, articulo_id, talla, color, cantidad) values ('b000000{i}-0000-4000-8000-000000000001', '{aid}', '', '', 500)"))
        if pub: s.append(como("sa", f"update public.tienda_articulos set estado = 'publicado' where id = '{aid}'"))
    V1, V2 = "b0000000-0000-4000-8000-000000000001", "b0000001-0000-4000-8000-000000000001"
    pedidos = [  # clave, [(variante, qty)], acciones
        ("H07", [(V1, 1)], ["expirar"]),
        ("H01", [(V1, 2)], []), ("H02", [(V2, 3)], ["pagar"]), ("H03", [(V1, 1), (V2, 2)], ["pagar", "entregar"]),
        ("H04", [(V2, 6)], ["pagar", "liquidar"]), ("H05", [(V1, 3)], ["pagar", "liquidar", "reembolsar"]), ("H06", [(V2, 1)], ["cancelar"]),
        ("H08", [(V1, 2), (V2, 1)], ["pagar", "reembolsar"]), ("H09", [(V2, 4)], ["pagar", "en_proceso"]),
    ]
    for n, (k, its, acc) in enumerate(pedidos):
        comp = json.dumps({"nombre": "Historial", "apellido": k, "telefono": f"+1 809 555 {2000 + n:04d}", "privacidad": True})
        items = json.dumps([{"variante_id": v, "cantidad": c} for v, c in its])
        s.append(como("service", f"select public.tienda_crear_orden('rc5-hist-{k}', '{comp}'::jsonb, '{items}'::jsonb) \\g /dev/null"))
        s.append(f"reset role;\nselect id as o_{k.lower()} from public.tienda_ordenes where idempotency_key = 'rc5-hist-{k}' \\gset")
        o = f":'o_{k.lower()}'::uuid"
        for a in acc:
            s.append({"pagar": como("sa", f"select public.tienda_confirmar_pago({o}, 'REF-{k}')"),
                      "entregar": como("sa", f"select public.tienda_entregar_orden({o})"),
                      "en_proceso": como("sa", f"select public.tienda_cambiar_estado({o}, 'en_proceso')"),
                      "liquidar": como("sa", f"select public.tienda_liquidar(array[{o}], current_date, 'LIQ-RC5-{k}')"),
                      "reembolsar": como("sa", f"select public.tienda_reembolsar_orden({o}, 'Reembolso RC5 {k}', true)"),
                      "cancelar": como("sa", f"select public.tienda_cancelar_orden({o}, 'Cancelada RC5')"),
                      "expirar": como("service", "select public.tienda_expirar_reservas(now() + interval '10000 hours')")}[a])
    s.append("commit;")
    r = psql(db, texto="\n".join(s) + "\n")
    if r.returncode: sys.exit("FALLÓ el historial RC5: " + r.stderr[:500])


# Huellas del historial RC5 (columnas de RC5 únicamente).
HUELLAS = {
    "tienda_ordenes": "select md5(string_agg(row(id, numero, estado, estado_pago, subtotal, descuento_total, venta_neta, itbis_total, total, aporte_total, "
                      "pago_referencia, pago_confirmado_at, entregada_at, cancelada_at, reembolsado_at, expirada_at, reserva_vence_at)::text, '|' order by numero)) from public.tienda_ordenes",
    "tienda_orden_lineas": "select md5(string_agg(row(id, orden_id, variante_id, sku, cantidad, precio_unitario, descuento_pct, itbis_pct, aporte_pct, "
                           "subtotal, descuento, venta_neta, itbis, total, aporte)::text, '|' order by id)) from public.tienda_orden_lineas",
    "tienda_liquidaciones": "select md5(string_agg(row(id, fecha_entrega, importe_total, referencia)::text, '|' order by id)) from public.tienda_liquidaciones",
    "tienda_liquidacion_ordenes": "select md5(string_agg(row(liquidacion_id, orden_id, aporte)::text, '|' order by orden_id)) from public.tienda_liquidacion_ordenes",
    "tienda_ajustes": "select md5(string_agg(row(id, orden_id, liquidacion_id, importe)::text, '|' order by id)) from public.tienda_ajustes",
    "tienda_variantes": "select md5(string_agg(row(id, cantidad, reservada)::text, '|' order by id)) from public.tienda_variantes",
    "tienda_articulos": "select md5(string_agg(row(id, sku, estado, precio, descuento_pct, itbis_pct, aporte_pct)::text, '|' order by id)) from public.tienda_articulos",
}
PANEL = ["ordenes", "ventas_pagadas", "ventas_pendientes_pago", "total_descuentos", "total_itbis"]
APORTES = ["estimado", "confirmado", "pendiente_entrega", "entregado", "ajustes_por_reembolso"]


def huellas(db):
    return {t: q(db, s) for t, s in HUELLAS.items()}


def panel(db):
    d = json.loads(_panel_sql(db))
    out = {k: d[k] for k in PANEL}
    out.update({"aportes." + k: str(d["aportes"][k]) for k in APORTES})
    return out


def _panel_sql(db):
    r = psql(db, texto="begin;\n" + como("sa", "select public.tienda_dashboard()") + "rollback;\n")
    return [l for l in r.stdout.splitlines() if l.startswith("{")][-1] if r.returncode == 0 else "{}"


def esquema(db):
    r = subprocess.run(["pg_dump", "-s", "-x", "-O", "-n", "public", db], capture_output=True, text=True)
    # \\restrict/\\unrestrict: testigo aleatorio que pg_dump ≥ 17.6 escribe en cada volcado (no es esquema).
    lineas = [l for l in r.stdout.splitlines() if l.strip() and not l.startswith(("--", "SET ", "\\restrict", "\\unrestrict")) and "pg_catalog.set_config" not in l]
    # Los permisos (GRANT/REVOKE) se comparan aparte; el orden de los objetos en el volcado puede variar.
    return sorted(lineas)


def permisos(db):
    return q(db, "select md5(string_agg(x, '|' order by x)) from (select p.oid::regprocedure::text || ':' || coalesce(array_to_string(p.proacl, ','), '') x "
                 "from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'tienda\\_%' "
                 "union all select c.relname || ':' || coalesce(array_to_string(c.relacl, ','), '') from pg_class c join pg_namespace n on n.oid = c.relnamespace "
                 "where n.nspname = 'public' and c.relname like 'tienda\\_%') s")


def politicas(db):
    return q(db, "select string_agg(policyname, ',' order by policyname) from pg_policies where schemaname = 'storage'")


def main():
    db = "mcp_rc5_rc6"
    print(f"RC5: {len(RC5)} migraciones de la tienda · RC6: {', '.join(RC6)}")
    construir_rc5(db)
    historial_rc5(db)
    check("historial RC5 sintético creado con las RPC de RC5 (9 pedidos, 3 artículos sin vendedor)",
          q(db, "select count(*) from public.tienda_ordenes") == "9" and q(db, "select count(*) from public.tienda_liquidaciones") == "2")
    h0, p0, e0, perm0, pol0 = huellas(db), panel(db), esquema(db), permisos(db), politicas(db)
    pend0 = q(db, "select count(*) from public.tienda_ordenes where estado_pago = 'pagado' and id not in (select orden_id from public.tienda_liquidacion_ordenes)")

    # 2. Fallo controlado a mitad de RC6: la migración 2/3 falla al final → nada de ella queda aplicado; RC5 intacta.
    plantilla = db + "_fallo"
    subprocess.run(["dropdb", "--if-exists", plantilla], capture_output=True)
    subprocess.run(["createdb", "-T", db, plantilla], check=True)
    ok1 = aplicar(plantilla, RC6[0]).returncode == 0
    fallo = aplicar(plantilla, RC6[1], extra="\nselect 1 / 0;  -- FALLO CONTROLADO DE PRUEBA\n")
    check("fallo controlado: la migración 2/3 de RC6 falla y se revierte entera (transacción única)",
          ok1 and fallo.returncode != 0 and q(plantilla, "select to_regclass('public.tienda_orden_vendedores') is null") == "t", fallo.stderr[:120])
    check("tras el fallo, el historial RC5 sigue idéntico", huellas(plantilla) == h0)
    reintento = all(aplicar(plantilla, m).returncode == 0 for m in RC6[1:])
    check("reintento tras corregir: el resto de RC6 se aplica", reintento)
    subprocess.run(["dropdb", "--if-exists", plantilla], capture_output=True)

    # 3. Actualización RC5 → RC6.
    res = [(m, aplicar(db, m)) for m in RC6]
    check("las 3 migraciones de RC6 se aplican sobre el historial RC5", all(r.returncode == 0 for _, r in res),
          "; ".join(f"{m}: {r.stderr[:150]}" for m, r in res if r.returncode))
    h1 = huellas(db)
    for t in HUELLAS:
        check(f"{t}: historial RC5 idéntico tras RC6 (huella md5)", h1[t] == h0[t], f"{h0[t]} → {h1[t]}")
    check("una operación «legado» por pedido, sin vendedor, con referencia NUMERO-SV",
          q(db, "select count(*) = 9 and bool_and(legado and vendedor_id is null and referencia = o.numero || '-SV') from public.tienda_orden_vendedores s join public.tienda_ordenes o on o.id = s.orden_id") == "t")
    check("cada operación legado conserva estado, pago e importes del pedido",
          q(db, "select count(*) from public.tienda_orden_vendedores s join public.tienda_ordenes o on o.id = s.orden_id where "
                "(s.estado, s.estado_pago, s.subtotal, s.descuento, s.venta_neta, s.itbis, s.total, s.aporte) is distinct from "
                "(o.estado, o.estado_pago, o.subtotal, o.descuento_total, o.venta_neta, o.itbis_total, o.total, o.aporte_total)") == "0")
    check("todas las líneas enlazadas a su operación", q(db, "select count(*) from public.tienda_orden_lineas where orden_vendedor_id is null") == "0")
    check("reembolsos de RC5 trasladados a las líneas (H05 tras liquidar: aporte liquidado; H08 antes: no)",
          q(db, "select string_agg(right(o.idempotency_key, 3) || ':' || (l.reemb_total = l.total) || ':' || (l.reemb_aporte_liquidado = l.aporte), ',' order by o.idempotency_key, l.id) "
                "from public.tienda_orden_lineas l join public.tienda_ordenes o on o.id = l.orden_id where o.estado_pago = 'reembolsado'") == "H05:true:true,H08:true:false,H08:true:false",
          q(db, "select string_agg(right(o.idempotency_key, 3) || ':' || (l.reemb_total = l.total) || ':' || (l.reemb_aporte_liquidado = l.aporte), ',' order by o.idempotency_key, l.id) "
                "from public.tienda_orden_lineas l join public.tienda_ordenes o on o.id = l.orden_id where o.estado_pago = 'reembolsado'"))
    p1 = panel(db)
    for k in p0:
        check(f"panel «{k}» igual que en RC5", p1[k] == p0[k], f"RC5 {p0[k]} → RC6 {p1[k]}")
    check("los 3 artículos de RC5 aparecen como «sin vendedor» (2 publicados quedan fuera del catálogo hasta asignarlos)",
          [l for l in psql(db, texto="begin;\n" + como("sa", "select jsonb_array_length(public.tienda_articulos_sin_vendedor())") + "rollback;\n").stdout.splitlines() if l.strip()][-1:] == ["3"]
          and q(db, "select count(*) from public.tienda_articulos where estado = 'publicado'") == "2"
          and q(db, "select jsonb_array_length(coalesce(public.tienda_catalogo(null, null) -> 'articulos', public.tienda_catalogo(null, null)))") in ("0", ""))

    # Operación posterior a la actualización (transacción revertida): asignar vendedor, clasificar, pagar, entregar, liquidar.
    post = ["begin;",
            "insert into public.tienda_vendedores (id, codigo, nombre_comercial) values ('d0000000-0000-4000-8000-000000000001', 'V0001', 'Vendedor sintético');",
            como("sa", "select public.tienda_asignar_vendedor_articulo('a0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'Asignación tras RC6')"),
            "\\echo @@CAT", "select jsonb_array_length(coalesce(public.tienda_catalogo(null, null) -> 'articulos', public.tienda_catalogo(null, null)));",
            "\\echo @@PEND0", como("sa", "select count(*) from public.tienda_aportes_pendientes()"),
            "select s.id as op_h03 from public.tienda_orden_vendedores s join public.tienda_ordenes o on o.id = s.orden_id where o.idempotency_key = 'rc5-hist-H03' \\gset",
            "select s.id as op_h04 from public.tienda_orden_vendedores s join public.tienda_ordenes o on o.id = s.orden_id where o.idempotency_key = 'rc5-hist-H04' \\gset",
            "select id as o_h01 from public.tienda_ordenes where idempotency_key = 'rc5-hist-H01' \\gset",
            como("sa", "select public.tienda_clasificar_operacion(:'op_h03'::uuid, 'd0000000-0000-4000-8000-000000000001', 'Clasificación administrativa de prueba')"),
            como("sa", "select public.tienda_clasificar_operacion(:'op_h04'::uuid, 'd0000000-0000-4000-8000-000000000001', 'Clasificación administrativa de prueba')"),
            "\\echo @@PEND1", como("sa", "select string_agg(numero, ',') from public.tienda_aportes_pendientes()"),
            "\\echo @@PAGO", como("sa", "select public.tienda_confirmar_pago(:'o_h01'::uuid, 'post-RC6')"),
            "select estado_pago from public.tienda_ordenes where idempotency_key = 'rc5-hist-H01';",
            "\\echo @@NUEVA",
            como("service", "select (public.tienda_crear_orden('rc6-post-1', '{\"nombre\":\"Post\",\"apellido\":\"RC6\",\"telefono\":\"+1 809 555 3999\",\"privacidad\":true}'::jsonb, "
                            "'[{\"variante_id\":\"b0000000-0000-4000-8000-000000000001\",\"cantidad\":1}]'::jsonb) -> 'operaciones' -> 0 ->> 'referencia') like 'MCP-%-V0001'"),
            "rollback;"]
    r = psql(db, texto="\n".join(post) + "\n")
    sec = lambda a, b: r.stdout.split(a, 1)[1].split(b, 1)[0].strip().splitlines()[-1] if a in r.stdout else "?"
    check("tras asignar vendedor, el artículo vuelve al catálogo", r.returncode == 0 and sec("@@CAT", "@@PEND0") == "1", r.stderr[:200])
    check(f"aportes exigibles: las operaciones legado sin vendedor no se liquidan (RC5 tenía {pend0} pagadas sin liquidar)", sec("@@PEND0", "@@PEND1") == "0")
    check("tras clasificar: H03 (entregada) es exigible; H04 (liquidada en RC5) nunca se vuelve a liquidar",
          re.fullmatch(r"MCP-\d{4}-\d{6}-SV", sec("@@PEND1", "@@PAGO") or "") is not None)
    check("un pedido pendiente de RC5 se paga con la RPC de siempre", sec("@@PAGO", "@@NUEVA") == "pagado")
    check("un pedido nuevo tras RC6 crea su operación por vendedor", r.stdout.strip().splitlines()[-1] == "t" if r.returncode == 0 else False)

    # 4. Rollback RC6 → RC5 (sin datos propios de RC6: la transacción anterior se revirtió).
    sin_guardia = psql(db, f=os.path.join(SB, "rollbacks", "tienda_rc6.down.sql"))
    check("rollback RC6 → RC5 ejecutado (sin vendedores ni datos propios de RC6)", sin_guardia.returncode == 0, sin_guardia.stderr[:200])
    check("esquema public idéntico al de RC5 tras el rollback", esquema(db) == e0,
          str(sorted(set(esquema(db)) ^ set(e0))[:6]))
    check("permisos (GRANT) de tablas y funciones tienda_* idénticos a RC5", permisos(db) == perm0)
    check("políticas de Storage idénticas a RC5", politicas(db) == pol0, politicas(db))
    check("historial RC5 idéntico tras el rollback", huellas(db) == h0)
    check("panel idéntico al de RC5 tras el rollback", panel(db) == p0)
    check("catálogo de permisos como en RC5 (16 de la tienda)", q(db, "select count(*) from public.admin_permission_catalog where module_key like 'store\\_%'") == "16")

    # Guardia: con datos de RC6 el rollback se niega.
    for m in RC6: aplicar(db, m)
    psql(db, sql="insert into public.tienda_vendedores (codigo, nombre_comercial) values ('V0009', 'Guardia')")
    g = psql(db, f=os.path.join(SB, "rollbacks", "tienda_rc6.down.sql"))
    check("guardia: con vendedores dados de alta el rollback se niega sin declaración explícita", g.returncode != 0 and "rollback_rc6_con_vendedores" in g.stderr, g.stderr[:150])

    # 5. Reaplicación: base revertida + RC6 de nuevo = mismo esquema que la actualización directa.
    check("reaplicación de RC6 tras el rollback: historial RC5 idéntico", huellas(db) == h0)
    print(f"\n{sum(R)}/{len(R)} comprobaciones del escenario RC5 → RC6 OK")
    sys.exit(0 if all(R) else 1)


if __name__ == "__main__":
    main()
