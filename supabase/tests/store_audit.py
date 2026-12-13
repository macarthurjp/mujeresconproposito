#!/usr/bin/env python3
"""Auditoría LOCAL de la Tienda Solidaria (permisos, RLS, integridad, inventario y finanzas).

Corre contra un Postgres local que imita Supabase (supabase/tests/store/harness.sql);
nunca contra la base remota. Cada prueba se ejecuta en una transacción propia como un
usuario simulado (rol `authenticated`/`anon`/`service_role` + claims JWT) y se revierte.

Uso:
  psql -d mcp_store -f supabase/tests/store/harness.sql
  for f in supabase/migrations/20261202*.sql; do psql -d mcp_store -v ON_ERROR_STOP=1 -f $f; done
  PSQL="psql -d mcp_store" python3 supabase/tests/store_audit.py
"""
import json
import os
import shlex
import subprocess
import sys

from permisos_financieros_prueba import separar, sql_conceder

PSQL = shlex.split(os.environ.get("PSQL", "psql -d mcp_store"))

VENDEDOR = "b0b0b0b0-0000-0000-0000-000000000001"
U = {
    "SA": "00000000-0000-0000-0000-0000000000a1",      # Super Admin
    "VWR": "00000000-0000-0000-0000-0000000000d1",     # rol Viewer (solo lectura), con permisos .view
    "ART_VIEW": "00000000-0000-0000-0000-0000000000d2",  # solo store_articles.view
    "EDT": "00000000-0000-0000-0000-0000000000c1",     # crear + editar artículos
    "PUB": "00000000-0000-0000-0000-0000000000c2",     # crear + editar + publicar
    "DEL": "00000000-0000-0000-0000-0000000000c3",     # editar + desactivar
    "RCP": "00000000-0000-0000-0000-0000000000c4",     # destinatarios
    "PRM": "00000000-0000-0000-0000-0000000000c5",     # parámetros
    "FIN": "00000000-0000-0000-0000-0000000000c6",     # finanzas (ver)
    "ORD_VIEW": "00000000-0000-0000-0000-0000000000c7",  # órdenes: solo ver
    "ORD_STATUS": "00000000-0000-0000-0000-0000000000c8",  # ver + estados
    "ORD_PAY": "00000000-0000-0000-0000-0000000000c9",   # ver + confirmar pagos
    "ORD_CANCEL": "00000000-0000-0000-0000-0000000000ca",  # ver + cancelar
    "ORD_DELIVER": "00000000-0000-0000-0000-0000000000cb",  # ver + entregar
    "ORD_REFUND": "00000000-0000-0000-0000-0000000000cc",  # ver + cancelar + confirmar pago
    "VAL": "00000000-0000-0000-0000-0000000000cf",      # RC7 (DEC-2): segunda persona de tesorería (valida y cierra)
    "SETTLE": "00000000-0000-0000-0000-0000000000cd",   # finanzas ver + liquidar
    "EXPORT": "00000000-0000-0000-0000-0000000000ce",   # finanzas ver + exportar
    "NOROLE": "00000000-0000-0000-0000-0000000000e1",  # sin rol asignado
    "REV": "00000000-0000-0000-0000-0000000000f1",     # revocado con rol
}

SUPERADMINS = {"SA"}   # RC7: las pruebas de autorización financiera necesitan varias superadministradoras (SA2, SA3)

ROLES = {
    "Viewer": ({"store_articles.view", "store_orders.view", "store_finance.view"}, True),
    "ArtView": ({"store_articles.view"}, False),
    "ArtEdit": ({"store_articles.view", "store_articles.create", "store_articles.edit"}, False),
    "ArtPub": ({"store_articles.view", "store_articles.create", "store_articles.edit", "store_articles.publish"}, False),
    "ArtDel": ({"store_articles.view", "store_articles.edit", "store_articles.delete"}, False),
    "Rcp": ({"store_settings.recipients"}, False),
    "Prm": ({"store_settings.params", "store_articles.view"}, False),
    "Fin": ({"store_finance.view"}, False),
    "OrdView": ({"store_orders.view"}, False),
    "OrdStatus": ({"store_orders.view", "store_orders.status"}, False),
    "OrdPay": ({"store_orders.view", "store_orders.confirm_payment"}, False),
    "OrdCancel": ({"store_orders.view", "store_orders.cancel"}, False),
    "OrdDeliver": ({"store_orders.view", "store_orders.deliver"}, False),
    # RC6 (DR-49): el reembolso exige store_finance.refund explícito (antes: cancel + confirm_payment).
    "OrdRefund": ({"store_orders.view", "store_orders.cancel", "store_orders.confirm_payment", "store_finance.refund"}, False),
    # RC6: preparar (prepare) y confirmar (settle) son permisos distintos; este rol de prueba tiene ambos.
    "Settle": ({"store_finance.view", "store_finance.contributions", "store_finance.prepare", "store_finance.settle", "store_orders.view"}, False),
    "Export": ({"store_finance.view", "store_finance.export"}, False),
    # RC7 (DEC-2): quien prepara (SETTLE) no valida ni cierra; lo hace otra persona con settle.
    "Valida": ({"store_finance.view", "store_finance.contributions", "store_finance.settle", "store_finance.receipts", "store_orders.view"}, False),
}
ASSIGN = {"VWR": "Viewer", "ART_VIEW": "ArtView", "EDT": "ArtEdit", "PUB": "ArtPub", "DEL": "ArtDel", "RCP": "Rcp",
          "PRM": "Prm", "FIN": "Fin", "ORD_VIEW": "OrdView", "ORD_STATUS": "OrdStatus", "ORD_PAY": "OrdPay",
          "ORD_CANCEL": "OrdCancel", "ORD_DELIVER": "OrdDeliver", "ORD_REFUND": "OrdRefund", "SETTLE": "Settle",
          "EXPORT": "Export", "REV": "ArtPub", "VAL": "Valida"}


def lit(text):
    return "'" + str(text).replace("'", "''") + "'"


def psql(script):
    p = subprocess.run(PSQL + ["-qtA", "-v", "ON_ERROR_STOP=0"], input=script, capture_output=True, text=True)
    return p.stdout + p.stderr


RESET_TABLES = ("truncate tienda_vendedores, tienda_notificaciones, tienda_ajustes, tienda_liquidacion_ordenes, tienda_liquidaciones, tienda_orden_lineas, "
                "tienda_ordenes, tienda_variantes, tienda_imagenes, tienda_articulos, tienda_categorias restart identity cascade;"
                "update tienda_config set activa = false, reserva_horas = 72; truncate tienda_auditoria; delete from notification_recipients;"
                # RC6 (DR-44): todo artículo publicable necesita un vendedor activo. Vendedor sintético de prueba.
                f"insert into public.tienda_vendedores (id, codigo, nombre_comercial, contacto_email, contacto_telefono, telefono_publico) values "
                f"('{VENDEDOR}', 'V0001', 'Vendedor de prueba', 'vendedor@test.local', '+18090000000', '+1 809 000 0000');")


def setup():
    """Reinicia los datos de prueba (usuarios, roles, tablas de la tienda) como superusuario del Postgres local."""
    # DR-UX08 (migr. 20261211): tienda_vendedores.user_id referencia auth.users, así que «truncate auth.users cascade» vaciaría
    # también al vendedor de prueba. Primero se vacían los usuarios y después se recrean las tablas de la tienda.
    sql = ["truncate auth.users cascade;", RESET_TABLES, "delete from public.admin_roles;", "delete from public.admin_role_permissions;"]
    for key, uid in U.items():
        sql.append(f"insert into auth.users (id, email) values ({lit(uid)}, {lit(key.lower() + '@test.local')});")  # columnas explícitas: en Supabase real auth.users no empieza por id
        sql.append(f"insert into public.user_roles (user_id, email, is_super_admin, is_revoked) values "
                   f"({lit(uid)}, {lit(key.lower() + '@test.local')}, {'true' if key in SUPERADMINS else 'false'}, {'true' if key == 'REV' else 'false'});")
    for name, (perms, view_only) in ROLES.items():
        sql.append(f"insert into public.admin_roles (name, view_only) values ({lit(name)}, {'true' if view_only else 'false'});")
        # RC7 (DEC-1): las claves financieras ya no van en el rol (el sistema lo rechaza); se conceden por autorización (abajo).
        for p in sorted(separar(perms)[0]):
            sql.append(f"insert into public.admin_role_permissions select id, {lit(p)} from public.admin_roles where name = {lit(name)};")
    for user, role in ASSIGN.items():
        sql.append(f"insert into public.admin_role_assignments select {lit(U[user])}, id from public.admin_roles where name = {lit(role)};")
        sql.extend(sql_conceder(U[user], separar(ROLES[role][0])[1]))
    # RC8-02: las plantillas de la tienda están retiradas; ya no se vuelven a sembrar.
    out = psql("\\set ON_ERROR_STOP 1\nbegin;\n" + "\n".join(sql) + "\ncommit;\n")
    if "ERROR" in out:
        sys.exit("SETUP FALLÓ:\n" + out)


def run_scenario(steps):
    """steps: lista de (usuario|'anon'|'service', sql, esperado). Devuelve lista de (ok, detalle).

    esperado: 'ok' | ('err', subcadena) | ('val', texto exacto de salida)
    Cada paso va en un savepoint; un error no aborta la transacción de la prueba.
    """
    lines = ["\\set ON_ERROR_STOP 0", "begin;"]
    for i, (who, sql, _) in enumerate(steps):
        if who == "db":   # solo FIXTURES: superusuario local sin credenciales (p. ej., simular datos anteriores a una migración)
            claims, role = {}, None
        elif who == "anon":
            claims, role = {"role": "anon"}, "anon"
        elif who == "service":
            claims, role = {"role": "service_role"}, "service_role"
        else:
            claims, role = {"sub": U[who], "role": "authenticated"}, "authenticated"
        lines += [
            "reset role;", "savepoint sp;", "\\o /dev/null",
            f"select set_config('request.jwt.claims', {lit(json.dumps(claims))}, true);", "\\o",
            (f"set local role {role};" if role else "select 1 \\g /dev/null"), f"\\echo @@OUT {i}", sql.rstrip().rstrip(";") + ";",
            "\\if :ERROR", f"\\echo @@ERR {i} :LAST_ERROR_MESSAGE", "rollback to sp;", "\\else", f"\\echo @@DONE {i}", "release sp;", "\\endif",
        ]
    lines += ["reset role;", "rollback;"]
    raw = psql("\n".join(lines) + "\n")
    results = []
    for i, (who, sql, expected) in enumerate(steps):
        start = raw.find(f"@@OUT {i}\n")
        nxt = raw.find(f"@@OUT {i + 1}\n") if i + 1 < len(steps) else len(raw)
        chunk = raw[start + len(f'@@OUT {i}\n'):nxt] if start >= 0 else ""
        err_at = chunk.find(f"@@ERR {i} ")
        failed = err_at >= 0
        message = chunk[err_at + len(f'@@ERR {i} '):].strip() if failed else ""
        out = chunk.split(f"@@DONE {i}")[0].strip() if not failed else ""
        if expected == "ok":
            results.append((not failed, f"{who}: {sql[:90]} -> {'ERROR ' + message if failed else 'ok'}"))
        elif expected[0] == "err":
            results.append((failed and expected[1].lower() in message.lower(),
                            f"{who}: {sql[:90]} -> esperaba error «{expected[1]}», obtuvo {'«' + message + '»' if failed else 'ÉXITO'}"))
        else:
            results.append((not failed and out == expected[1], f"{who}: {sql[:90]} -> esperaba «{expected[1]}», obtuvo «{message if failed else out}»"))
    return results


TESTS = []


def test(name):
    def deco(fn):
        TESTS.append((name, fn))
        return fn
    return deco


# --- Datos de ayuda ---------------------------------------------------------------------------
CAT = "insert into tienda_categorias (id, nombre) values ('11111111-1111-1111-1111-111111111111', 'Ropa')"
# DR-UX04 (migr. 20261210/20261211): el aporte de un artículo ya no se escribe en el INSERT/UPDATE de una cuenta; lo fija quien tiene
# store_agreements.manage mediante tienda_articulo_aporte_fijar (con justificación y auditoría). El fixture usa esa vía aprobada.
ART = ("insert into tienda_articulos (id, sku, nombre, descripcion, categoria_id, precio, descuento_pct, itbis_pct, vendedor_id) values "
       "('22222222-2222-2222-2222-222222222222', 'CAM-001', 'Camiseta', 'Camiseta de algodón', '11111111-1111-1111-1111-111111111111', 1000, 10, 18, "
       "'b0b0b0b0-0000-0000-0000-000000000001')")
# Alta directa CON aporte (vía anterior a DR-UX04): solo para comprobar que una cuenta no puede fijarlo así.
ART_CON_APORTE = ART.replace("itbis_pct, vendedor_id", "itbis_pct, aporte_pct, vendedor_id").replace("1000, 10, 18, ", "1000, 10, 18, 20, ")


def aporte(art, pct, who="SA"):
    """Fija el aporte por la vía aprobada (DR-UX04): permiso de acuerdos + justificación, actuando SIEMPRE como `who`.

    Es un único bloque DO que fija las credenciales de `who`, llama a la RPC y restaura las anteriores: así funciona igual
    en run_scenario y en las preparaciones de concurrencia, que ejecutan las sentencias sin credenciales de usuario."""
    claims = json.dumps({"sub": U[who], "role": "authenticated"})
    return (who, "do $f$ declare prev text := current_setting('request.jwt.claims', true); begin "
                 f"perform set_config('request.jwt.claims', {lit(claims)}, true); "
                 f"perform public.tienda_articulo_aporte_fijar('{art}', {pct}, 'Fixture sintética del harness (DR-UX04)'); "
                 "perform set_config('request.jwt.claims', coalesce(nullif(prev, ''), '{}'), true); end $f$", "ok")


def img(n, art="22222222-2222-2222-2222-222222222222"):
    return f"insert into tienda_imagenes (articulo_id, url, orden, principal) values ('{art}', 'https://x.test/{n}.jpg', {n}, {'true' if n == 0 else 'false'})"


def var(talla, color, cant, art="22222222-2222-2222-2222-222222222222"):
    return f"insert into tienda_variantes (articulo_id, talla, color, cantidad) values ('{art}', '{talla}', '{color}', {cant})"


BASE = [("SA", CAT, "ok"), ("SA", ART, "ok"), aporte("22222222-2222-2222-2222-222222222222", 20)]


def load_extra_tests():
    ns = dict(globals())   # un único espacio de nombres: las pruebas de finanzas reutilizan los datos de órdenes
    for name in ("store_audit_orders", "store_audit_finance", "store_audit_phase2", "store_audit_phase3", "store_audit_phase4a", "store_audit_rc6", "store_audit_rc7", "store_audit_rc81", "store_audit_cierre"):
        path = os.path.join(os.path.dirname(__file__), name + ".py")
        if os.path.exists(path):
            exec(compile(open(path).read(), path, "exec"), ns)


# --- 1. Artículos, publicación e imágenes -----------------------------------------------------
@test("1  Crear, modificar, publicar y desactivar artículos")
def _():
    return run_scenario(BASE + [
        ("SA", img(0), "ok"), ("SA", var("", "", 5), "ok"),
        ("SA", "update tienda_articulos set nombre = 'Camiseta nueva' where sku = 'CAM-001'", "ok"),
        ("SA", "update tienda_articulos set estado = 'publicado' where sku = 'CAM-001'", "ok"),
        ("SA", "select estado from tienda_articulos where sku = 'CAM-001'", ("val", "publicado")),
        ("SA", "update tienda_articulos set estado = 'desactivado' where sku = 'CAM-001'", "ok"),
        ("SA", "select estado from tienda_articulos where sku = 'CAM-001'", ("val", "desactivado")),
    ])


@test("3/4  Hasta 10 imágenes y rechazo de la 11.ª")
def _():
    steps = BASE + [("SA", img(i), "ok") for i in range(10)]
    steps.append(("SA", img(10), ("err", "máximo 10 imágenes")))
    return run_scenario(steps)


@test("3b  No se publica sin imágenes")
def _():
    return run_scenario(BASE + [
        ("SA", var("", "", 5), "ok"),
        ("SA", "update tienda_articulos set estado = 'publicado' where sku = 'CAM-001'", ("err", "entre 1 y 10 imágenes")),
    ])


@test("5  Una sola imagen principal por artículo")
def _():
    return run_scenario(BASE + [
        ("SA", img(0), "ok"),
        ("SA", "insert into tienda_imagenes (articulo_id, url, principal) values ('22222222-2222-2222-2222-222222222222', 'https://x.test/b.jpg', true)", ("err", "duplicate")),
    ])


@test("5b  SKU único sin distinguir mayúsculas; porcentajes en rango")
def _():
    dup = ART.replace("'22222222-2222-2222-2222-222222222222'", "gen_random_uuid()").replace("CAM-001", "cam-001")
    return run_scenario(BASE + [
        ("SA", dup, ("err", "tienda_articulos_sku_idx")),
        ("SA", "select tienda_articulo_aporte_fijar('22222222-2222-2222-2222-222222222222', 0, 'Fixture sintética del harness (DR-UX04)')", ("err", "mayor que 0")),
        ("SA", "select tienda_articulo_aporte_fijar('22222222-2222-2222-2222-222222222222', 101, 'Fixture sintética del harness (DR-UX04)')", ("err", "no superar el 100")),
        ("service", "update tienda_articulos set aporte_pct = 0 where sku = 'CAM-001'", ("err", "aporte_pct")),
        ("service", "update tienda_articulos set aporte_pct = 101 where sku = 'CAM-001'", ("err", "aporte_pct")),
        ("SA", ART.replace("22222222-2222-2222-2222-222222222222", "33333333-3333-3333-3333-333333333333").replace("CAM-001", "X3").replace(", 10, 18", ", 101, 18"), ("err", "descuento_pct")),
        ("SA", ART.replace("22222222-2222-2222-2222-222222222222", "33333333-3333-3333-3333-333333333333").replace("CAM-001", "X4").replace(", 10, 18", ", 10, 101"), ("err", "itbis_pct")),
        ("SA", ART.replace("22222222-2222-2222-2222-222222222222", "33333333-3333-3333-3333-333333333333").replace("CAM-001", "X5").replace(", 1000, 10", ", -5, 10"), ("err", "precio")),
    ])


# --- 2. Permisos ----------------------------------------------------------------------------
@test("2  Permisos de artículos por usuario")
def _():
    return run_scenario(BASE + [
        ("ART_VIEW", "select count(*) from tienda_articulos", ("val", "1")),
        ("ART_VIEW", "with x as (update tienda_articulos set nombre = 'hack' where sku = 'CAM-001' returning 1) select count(*) from x", ("val", "0")),
        ("ART_VIEW", CAT.replace("1111", "2222").replace("Ropa", "Hogar"), ("err", "row-level security")),
        ("VWR", "select count(*) from tienda_articulos", ("val", "1")),
        ("VWR", "with x as (update tienda_articulos set precio = 1 where sku = 'CAM-001' returning 1) select count(*) from x", ("val", "0")),
        ("VWR", ART.replace("CAM-001", "VW1").replace("22222222-2222-2222-2222-222222222222", "44444444-4444-4444-4444-444444444444"), ("err", "row-level security")),
        ("VWR", "with x as (delete from tienda_articulos where sku = 'CAM-001' returning 1) select count(*) from x", ("val", "0")),
        ("EDT", ART.replace("CAM-001", "ED1").replace("22222222-2222-2222-2222-222222222222", "44444444-4444-4444-4444-444444444444"), "ok"),
        ("EDT", ART_CON_APORTE.replace("CAM-001", "ED2").replace("22222222-2222-2222-2222-222222222222", "45454545-4545-4545-4545-454545454545"), ("err", "permiso de acuerdos")),
        ("EDT", "select tienda_articulo_aporte_fijar('44444444-4444-4444-4444-444444444444', 20, 'Intento sin permiso de acuerdos')", ("err", "permiso para modificar acuerdos")),
        ("NOROLE", "select count(*) from tienda_articulos", ("val", "0")),
        ("REV", "select count(*) from tienda_articulos", ("val", "0")),
    ])


@test("2b  Publicar y desactivar exigen su propio permiso")
def _():
    return run_scenario(BASE + [
        ("SA", img(0), "ok"), ("SA", var("", "", 5), "ok"),
        ("EDT", "update tienda_articulos set estado = 'publicado' where sku = 'CAM-001'", ("err", "permiso para publicar")),
        ("PUB", "update tienda_articulos set estado = 'publicado' where sku = 'CAM-001'", "ok"),
        ("EDT", "update tienda_articulos set estado = 'borrador' where sku = 'CAM-001'", ("err", "permiso para publicar")),
        ("PUB", "update tienda_articulos set estado = 'desactivado' where sku = 'CAM-001'", ("err", "permiso para desactivar")),
        ("DEL", "update tienda_articulos set estado = 'borrador' where sku = 'CAM-001'", ("err", "permiso para publicar")),   # retirar sigue siendo de «publish»
        ("DEL", "update tienda_articulos set estado = 'desactivado' where sku = 'CAM-001'", "ok"),                             # desactivar solo exige «delete»
        ("DEL", "update tienda_articulos set estado = 'publicado' where sku = 'CAM-001'", ("err", "permiso para publicar")),   # y no se puede publicar de paso
    ])


# --- 6. Variantes e inventario ------------------------------------------------------------------
@test("6  Variantes por talla y color; sin cantidades negativas")
def _():
    return run_scenario(BASE + [
        ("SA", var("S", "Blanco", 10), "ok"), ("SA", var("M", "Blanco", 15), "ok"),
        ("SA", var("M", "Salmón", 5), "ok"), ("SA", var("L", "Negro", 8), "ok"),
        ("SA", var("M", "Blanco", 3), ("err", "duplicate")),
        ("SA", var("XL", "Negro", -1), ("err", "cantidad")),
        ("SA", "select sum(cantidad) from tienda_variantes", ("val", "38")),
    ])


@test("7  La reserva no la modifica ningún administrador ni se excede el inventario")
def _():
    return run_scenario(BASE + [
        ("SA", var("S", "Blanco", 10), "ok"),
        ("SA", "update tienda_variantes set reservada = 3", ("err", "permission denied")),
        ("EDT", "update tienda_variantes set reservada = 3", ("err", "permission denied")),
        ("SA", "update tienda_variantes set cantidad = 0 where talla = 'S'", "ok"),
        ("service", "update tienda_variantes set reservada = 5 where talla = 'S'", ("err", "tienda_variantes_reserva_valida")),
    ])


@test("7b  Estado agotado automático al quedarse sin existencias")
def _():
    return run_scenario(BASE + [
        ("SA", img(0), "ok"), ("SA", var("S", "Blanco", 2), "ok"),
        ("SA", "update tienda_articulos set estado = 'publicado' where sku = 'CAM-001'", "ok"),
        ("SA", "update tienda_variantes set cantidad = 0", "ok"),
        ("SA", "select estado from tienda_articulos where sku = 'CAM-001'", ("val", "agotado")),
        ("SA", "update tienda_variantes set cantidad = 4", "ok"),
        ("SA", "select estado from tienda_articulos where sku = 'CAM-001'", ("val", "publicado")),
    ])


# --- 17. Lectura pública -------------------------------------------------------------------------
@test("17  El público solo ve artículos publicados, sin existencias reales ni tablas")
def _():
    return run_scenario(BASE + [
        ("SA", img(0), "ok"), ("SA", var("S", "Blanco", 500), "ok"),
        ("anon", "select count(*) from tienda_articulos", ("err", "permission denied")),
        ("anon", "select count(*) from tienda_variantes", ("err", "permission denied")),
        ("anon", "select count(*) from tienda_config", ("err", "permission denied")),
        ("anon", "select count(*) from tienda_auditoria", ("err", "permission denied")),
        ("anon", "select jsonb_array_length(tienda_catalogo())", ("val", "0")),   # borrador + tienda inactiva
        ("SA", "update tienda_articulos set estado = 'publicado'", "ok"),
        ("anon", "select jsonb_array_length(tienda_catalogo())", ("val", "0")),   # tienda aún inactiva
        ("SA", "update tienda_config set activa = true", "ok"),
        ("anon", "select jsonb_array_length(tienda_catalogo())", ("val", "1")),
        ("anon", "select tienda_catalogo() #>> '{0,variantes,0,disponible}'", ("val", "99")),
        ("anon", "select (tienda_catalogo() #> '{0,variantes,0}') ? 'cantidad'", ("val", "f")),
        ("anon", "select (tienda_catalogo() #> '{0}') ? 'aporte_pct'", ("val", "f")),
        ("anon", "select jsonb_array_length(tienda_catalogo('camis'))", ("val", "1")),
        ("anon", "select jsonb_array_length(tienda_catalogo('%'))", ("val", "0")),   # comodines escapados
        ("anon", "select jsonb_array_length(tienda_catalogo(null, '99999999-9999-9999-9999-999999999999'))", ("val", "0")),
        ("SA", "update tienda_articulos set estado = 'borrador'", "ok"),
        ("anon", "select jsonb_array_length(tienda_catalogo())", ("val", "0")),
    ])


# --- Configuración, destinatarios, auditoría, almacenamiento --------------------------------------------
@test("15  Configuración y destinatarios con su permiso")
def _():
    return run_scenario([
        ("PRM", "select count(*) from tienda_config", ("val", "1")),
        ("PRM", "with x as (update tienda_config set activa = true returning 1) select count(*) from x", ("val", "1")),
        ("RCP", "with x as (update tienda_config set activa = true returning 1) select count(*) from x", ("val", "0")),
        ("FIN", "with x as (update tienda_config set activa = true returning 1) select count(*) from x", ("val", "0")),
        ("PRM", "update tienda_config set precios_sin_itbis = false", ("err", "precios_sin_itbis")),
        ("RCP", "insert into notification_recipients (form, email) values ('store', 'tienda@test.local')", "ok"),
        ("RCP", "insert into notification_recipients (form, email) values ('contact', 'x@test.local')", ("err", "row-level security")),
        ("PRM", "insert into notification_recipients (form, email) values ('store', 'otro@test.local')", ("err", "row-level security")),
        ("VWR", "insert into notification_recipients (form, email) values ('store', 'v@test.local')", ("err", "row-level security")),
    ])


@test("19  Auditoría: solo lectura con permiso y sin escritura directa")
def _():
    return run_scenario(BASE + [
        ("SA", "select count(*) > 0 from tienda_auditoria where accion = 'articulo.creado'", ("val", "t")),
        ("FIN", "select count(*) > 0 from tienda_auditoria", ("val", "t")),
        ("EDT", "select count(*) from tienda_auditoria", ("val", "0")),
        ("SA", "insert into tienda_auditoria (accion, entidad) values ('falsa', 'x')", ("err", "permission denied")),
        ("anon", "select tienda_auditar('x', 'y', 'z')", ("err", "permission denied")),
        ("SA", "update tienda_config set activa = true", "ok"),
        ("FIN", "select count(*) from tienda_auditoria where accion = 'config.actualizada'", ("val", "1")),
    ])


@test("4b  Imágenes en Storage: carpeta tienda/ con permiso")
def _():
    ins = "insert into storage.objects (bucket_id, name) values ('mcp930-images', '{}')"
    return run_scenario([
        ("EDT", ins.format("tienda/a.jpg"), "ok"),
        ("ART_VIEW", ins.format("tienda/b.jpg"), ("err", "row-level security")),
        ("EDT", ins.format("galeria/c.jpg"), ("err", "row-level security")),
        ("anon", ins.format("tienda/d.jpg"), ("err", "row-level security")),
    ])


def main():
    load_extra_tests()
    setup()
    failures = 0
    omitidas = 0
    solo = os.environ.get("STORE_AUDIT_SOLO", "")   # depuración: solo las pruebas cuyo nombre empieza así
    for name, fn in TESTS:
        if solo and not name.startswith(solo):
            continue
        results = fn()
        if len(results) == 1 and results[0][0] is None:   # omitida en este entorno (nunca cuenta como superada)
            print("OMITIDA", name, f"— {results[0][1]}")
            omitidas += 1
            continue
        bad = [d for ok, d in results if not ok]
        print(("PASS" if not bad else "FAIL"), name, f"({len(results)} comprobaciones)")
        for d in bad:
            print("      ✗", d)
        failures += bool(bad)
    total = sum(1 for n, _ in TESTS if not solo or n.startswith(solo)) - omitidas
    print(f"\n{total - failures}/{total} pruebas OK" + (f" ({omitidas} omitidas en este entorno)" if omitidas else ""))
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
