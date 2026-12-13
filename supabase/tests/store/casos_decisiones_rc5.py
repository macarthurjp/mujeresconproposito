#!/usr/bin/env python3
"""Validación contable de RC5 frente a las 17 decisiones de negocio del propietario (P01-P17).

SOLO PRUEBAS · SIN CAMBIOS FUNCIONALES. Ejecuta las funciones reales de RC5 contra un Supabase LOCAL (instancia
desechable o Staging Docker) dentro de UNA transacción que termina en ROLLBACK: no deja datos.

Qué demuestra (cada fila = salida real del sistema + comprobación independiente):
  - P07/P13/P14: orden de operaciones y redondeo por línea (exento, varias tasas, límites de redondeo).
  - P10: una orden pagada y NO entregada aparece como pendiente y SE PUEDE liquidar (brecha documentada).
  - P12: reembolso total antes/después de liquidar, segundo reembolso rechazado, ajuste no compensado en la
         siguiente liquidación, inexistencia de reembolso parcial.
  - P17: intentos no autorizados de liquidar/modificar/anular por RPC y por escritura directa (PostgREST = mismos roles).
  - P03/P04/P11/P16: comprobaciones estructurales (vendedor, divisas, tipo de cambio, comisiones) en el esquema real.
Además calcula con Decimal (FUERA del sistema, marcado como «procedimiento externo») el resto del vendedor, un
reembolso parcial proporcional según P12 y una conciliación DOP→EUR de ejemplo.

Uso:
  DB_URL=postgresql://postgres:postgres@127.0.0.1:56322/postgres python3 supabase/tests/store/casos_decisiones_rc5.py --salida <archivo.md>
Solo acepta bases en 127.0.0.1/localhost (nunca producción).
"""
import argparse, json, os, re, subprocess, sys, uuid
from decimal import Decimal as D, ROUND_HALF_UP

DB = os.environ.get("DB_URL", "postgresql://postgres:postgres@127.0.0.1:56322/postgres")
if not re.match(r"^postgres(ql)?://[^@]+@(127\.0\.0\.1|localhost):\d+/", DB) or "supabase.co" in DB:
    sys.exit("ABORTADO: DB_URL debe ser un Postgres local (127.0.0.1/localhost).")

NS = uuid.UUID("6b7a0d1e-0000-4000-8000-00000000d0c5")
SA = "00000000-0000-0000-0000-00000000fd01"     # super administradora sintética
FIN = "00000000-0000-0000-0000-00000000fd02"    # solo store_finance.view
ORD = "00000000-0000-0000-0000-00000000fd03"    # órdenes: ver, pagar, entregar (sin finanzas)
CAT = str(uuid.uuid5(NS, "categoria"))
q2 = lambda x: D(x).quantize(D("0.01"), rounding=ROUND_HALF_UP)


def lit(t):
    return "'" + str(t).replace("'", "''") + "'"


# precio sin ITBIS, descuento %, ITBIS %, aporte %
ART = {
    "B1": ("1000.00", "0", "18", "20"),      # gravado 18 %
    "B2": ("500.00", "10", "0", "15"),       # exento, con descuento
    "B3": ("0.15", "10", "18", "10"),        # límites de redondeo
    "B4": ("249.99", "33", "16", "12.5"),    # otra tasa, descuento y aporte fraccionarios
    "B5": ("0.25", "0", "18", "10"),         # aporte 0,025 → 0,03 por línea
}


def claims(uid):
    if uid == "anon":
        return json.dumps({"role": "anon"}), "anon"
    return json.dumps({"sub": uid, "role": "authenticated"}), "authenticated"


def como(uid, sql):
    c, r = claims(uid)
    return (f"reset role; select set_config('request.jwt.claims', {lit(c)}, true) \\g /dev/null\n"
            f"set local role {r};\n{sql}{'' if '\\g' in sql else ';'}\nreset role;\n")


def intento(cid, uid, sql):
    """Intento que DEBE fallar: se registra el SQLSTATE real (o 'SIN ERROR') en una tabla temporal."""
    c, r = claims(uid)
    sql = re.sub(r":'(o_d\d+)'::uuid", r"current_setting('dec.\1')::uuid", sql)
    return (f"do $do$ begin\n begin\n  perform set_config('request.jwt.claims', {lit(c)}, true);\n"
            f"  perform set_config('role', {lit(r)}, true);\n  {sql};\n  perform set_config('role', 'postgres', true);\n"
            f"  insert into pg_temp.r values ({lit(cid)}, 'SIN ERROR', '');\n"
            f" exception when others then\n  insert into pg_temp.r values ({lit(cid)}, sqlstate, left(sqlerrm, 160));\n end;\nend $do$;\n")


def esperado(lineas):
    res = {k: D(0) for k in ("subtotal", "descuento", "neta", "itbis", "total", "aporte")}
    agg = {}
    for art, qty in lineas:          # F7: la misma variante enviada varias veces se agrupa en UNA línea antes de calcular
        agg[art] = agg.get(art, 0) + qty
    for art, qty in agg.items():
        p, d, i, a = (D(x) for x in ART[art])
        sub = q2(p * qty); des = q2(sub * d / 100); net = sub - des; itb = q2(net * i / 100); apo = q2(net * a / 100)
        for k, v in zip(res, (sub, des, net, itb, net + itb, apo)):
            res[k] += v
    return res


ORDENES = {   # id: líneas
    "D01": [("B1", 1)],                     # pagada, NO entregada → liquidable (P10)
    "D02": [("B2", 2)],                     # pagada, entregada, liquidada
    "D03": [("B1", 1)],                     # reembolso ANTES de liquidar
    "D04": [("B4", 3)],                     # pagada, entregada, liquidada y reembolsada DESPUÉS
    "D05": [("B1", 2)],                     # liquidación posterior: ¿descuenta el ajuste de D04?
    "D06": [("B3", 1), ("B2", 1), ("B1", 1), ("B4", 1)],   # mixta: exento + 18 % + 16 % + límite
    "D07": [("B5", 1), ("B5", 1)],          # misma variante dos veces → una línea (0,50 → aporte 0,05)
    "D08": [("B1", 1)],                     # pendiente de pago: no liquidable
}


def psql(script):
    p = subprocess.run(["psql", DB, "-qtA", "-v", "ON_ERROR_STOP=1"], input=script, capture_output=True, text=True)
    if p.returncode != 0:
        sys.exit("ERROR SQL:\n" + p.stderr[-3000:])
    return p.stdout


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--salida"); args = ap.parse_args()
    s = ["begin;",
         "create temp table r (caso text, sqlstate text, mensaje text);",
         "grant all on pg_temp.r to authenticated, anon;",
         "truncate public.tienda_notificaciones, public.tienda_ajustes, public.tienda_liquidacion_ordenes, public.tienda_liquidaciones, "
         "public.tienda_reserva_prorrogas, public.tienda_orden_lineas, public.tienda_ordenes cascade;",
         "update public.tienda_config set activa = true;"]
    for uid, nombre in ((SA, "sa"), (FIN, "fin"), (ORD, "ord")):
        s.append(f"insert into auth.users (id, email) values ({lit(uid)}, {lit('decisiones-' + nombre + '@example.org')});")
        s.append(f"insert into public.user_roles (user_id, email, is_super_admin, is_revoked) values "
                 f"({lit(uid)}, {lit('decisiones-' + nombre + '@example.org')}, {'true' if uid == SA else 'false'}, false);")
    for rol, perms, uid in (("DecFin", ["store_finance.view"], FIN),
                            ("DecOrd", ["store_orders.view", "store_orders.confirm_payment", "store_orders.deliver", "store_orders.status"], ORD)):
        s.append(f"insert into public.admin_roles (name, view_only) values ({lit(rol)}, false);")
        for p in perms:
            s.append(f"insert into public.admin_role_permissions select id, {lit(p)} from public.admin_roles where name = {lit(rol)};")
        s.append(f"insert into public.admin_role_assignments select {lit(uid)}, id from public.admin_roles where name = {lit(rol)};")
    s.append(f"insert into public.tienda_categorias (id, nombre) values ({lit(CAT)}, 'Decisiones P01-P17 (sintético)');")
    var = {}
    for art, (p, d, i, a) in ART.items():
        aid = str(uuid.uuid5(NS, "art-" + art)); vid = str(uuid.uuid5(NS, "var-" + art)); var[art] = vid
        s.append(como(SA, f"insert into public.tienda_articulos (id, sku, nombre, descripcion, categoria_id, precio, descuento_pct, itbis_pct, aporte_pct) "
                          f"values ({lit(aid)}, {lit('DP-' + art)}, {lit('Artículo ' + art)}, 'Sintético', {lit(CAT)}, {p}, {d}, {i}, {a})"))
        s.append(como(SA, f"insert into public.tienda_imagenes (articulo_id, url, orden, principal) values ({lit(aid)}, 'https://example.org/{art}.jpg', 0, true)"))
        s.append(como(SA, f"insert into public.tienda_variantes (id, articulo_id, talla, color, cantidad) values ({lit(vid)}, {lit(aid)}, 'U', '', 1000)"))
        s.append(como(SA, f"update public.tienda_articulos set estado = 'publicado' where id = {lit(aid)}"))
    for n, (oid, lineas) in enumerate(ORDENES.items()):
        items = json.dumps([{"variante_id": var[a], "cantidad": q} for a, q in lineas])
        comp = json.dumps({"nombre": "Decision", "apellido": oid, "telefono": f"+1 809 556 {2000 + n:04d}", "privacidad": True})
        s.append("reset role; select set_config('request.jwt.claims', '{\"role\":\"service_role\"}', true) \\g /dev/null\nset local role service_role;\n"
                 f"select public.tienda_crear_orden({lit('decision-rc5-' + oid)}, {lit(comp)}::jsonb, {lit(items)}::jsonb) \\g /dev/null\nreset role;")
        s.append(f"select id as o_{oid.lower()} from public.tienda_ordenes where idempotency_key = {lit('decision-rc5-' + oid)} \\gset")
        # psql no sustituye variables dentro de los bloques DO: el id también se guarda como ajuste local de la transacción.
        s.append(f"select set_config('dec.o_{oid.lower()}', :'o_{oid.lower()}', true) \\g /dev/null")
    o = lambda k: f":'o_{k.lower()}'::uuid"
    pagar = lambda k, uid=ORD: como(uid, f"select public.tienda_confirmar_pago({o(k)}, 'REF-{k}')")
    entregar = lambda k: como(ORD, f"select public.tienda_entregar_orden({o(k)})")
    liquidar = lambda k, ref: como(SA, f"select public.tienda_liquidar(array[{o(k)}], current_date, {lit(ref)}) as liq_{k.lower()} \\gset")
    for k in ("D01", "D02", "D03", "D04", "D05", "D06", "D07"):
        s.append(pagar(k))
    # P10: D01 pagada y NO entregada
    s.append("\\echo @@PEND_ANTES")
    s.append(como(SA, "select count(*) from public.tienda_aportes_pendientes()"))
    s.append(f"select json_build_object('estado', estado, 'pago', estado_pago) from public.tienda_ordenes where id = {o('D01')};")
    s.append(liquidar("D01", "LIQ-D01-sin-entregar"))
    # D02 entregada y liquidada (camino previsto por P10)
    s.append(entregar("D02")); s.append(liquidar("D02", "LIQ-D02"))
    # P12: D03 reembolso antes de liquidar (como SA: tiene cancel + confirm_payment)
    s.append(como(SA, f"select public.tienda_reembolsar_orden({o('D03')}, 'Reembolso total antes de liquidar', true)"))
    s.append(intento("X01 liquidar orden reembolsada (D03)", SA, f"perform public.tienda_liquidar(array[{o('D03')}], current_date, 'X')"))
    # P12: D04 entregada, liquidada y reembolsada después
    s.append(entregar("D04")); s.append(liquidar("D04", "LIQ-D04"))
    s.append("\\echo @@ENTREGADA_D04")
    s.append(f"select estado from public.tienda_ordenes where id = {o('D04')};")
    s.append(intento("X02 reembolsar una orden ENTREGADA (D04) → ¿permitido?", SA,
                     f"perform public.tienda_reembolsar_orden({o('D04')}, 'Reembolso total después de liquidar', false)"))
    s.append(intento("X03 segundo reembolso de D04", SA, f"perform public.tienda_reembolsar_orden({o('D04')}, 'Duplicado', false)"))
    # Siguiente liquidación: ¿compensa el ajuste?
    s.append(entregar("D05")); s.append(liquidar("D05", "LIQ-D05"))
    # Rechazos de negocio
    s.append(intento("X04 liquidar dos veces la misma orden (D02)", SA, f"perform public.tienda_liquidar(array[{o('D02')}], current_date, 'X')"))
    s.append(intento("X05 liquidar con fecha futura (D06)", SA, f"perform public.tienda_liquidar(array[{o('D06')}], current_date + 1, 'X')"))
    s.append(intento("X06 liquidar orden con pago pendiente (D08)", SA, f"perform public.tienda_liquidar(array[{o('D08')}], current_date, 'X')"))
    s.append(intento("X07 reembolso parcial: no existe función (llamada con importe)", SA,
                     f"perform public.tienda_reembolsar_orden({o('D06')}, 100.00::numeric)"))
    # P17: intentos no autorizados
    s.append(intento("X10 liquidar sin store_finance.settle (rol solo ver finanzas)", FIN, f"perform public.tienda_liquidar(array[{o('D06')}], current_date, 'X')"))
    s.append(intento("X11 liquidar con permisos de órdenes pero sin finanzas", ORD, f"perform public.tienda_liquidar(array[{o('D06')}], current_date, 'X')"))
    s.append(intento("X12 liquidar como anónimo", "anon", f"perform public.tienda_liquidar(array[{o('D06')}], current_date, 'X')"))
    s.append(intento("X13 INSERT directo en tienda_liquidaciones (rol finanzas)", FIN,
                     f"insert into public.tienda_liquidaciones (fecha_entrega, importe_total, referencia) values (current_date, 1, 'X')"))
    s.append(intento("X14 UPDATE directo del importe liquidado (super admin)", SA,
                     "update public.tienda_liquidaciones set importe_total = importe_total + 1"))
    s.append(intento("X15 DELETE directo de una liquidación (super admin) = anular", SA, "delete from public.tienda_liquidaciones"))
    s.append(intento("X16 DELETE directo de un ajuste (super admin)", SA, "delete from public.tienda_ajustes"))
    s.append(intento("X17 INSERT directo de un ajuste (super admin)", SA,
                     f"insert into public.tienda_ajustes (orden_id, importe, motivo) values ({o('D06')}, 10, 'X')"))
    s.append(intento("X18 UPDATE directo del aporte de una orden (super admin)", SA,
                     f"update public.tienda_ordenes set aporte_total = 0 where id = {o('D06')}"))
    s.append(intento("X19 reembolsar sin permiso cancel (rol órdenes)", ORD, f"perform public.tienda_reembolsar_orden({o('D06')}, 'X', false)"))
    s.append(intento("X20 auditoría: escribir tienda_auditar directamente (super admin)", SA,
                     "perform public.tienda_auditar('falso', 'x', 'x', '{}'::jsonb)"))
    # Salidas
    s.append("\\echo @@ORDENES")
    s.append("select json_agg(json_build_object('k', replace(idempotency_key, 'decision-rc5-', ''), 'estado', estado, 'pago', estado_pago, 'moneda', moneda, "
             "'subtotal', subtotal, 'descuento', descuento_total, 'neta', venta_neta, 'itbis', itbis_total, 'total', total, 'aporte', aporte_total, "
             "'lineas', (select count(*) from public.tienda_orden_lineas l where l.orden_id = o.id))) from public.tienda_ordenes o;")
    s.append("\\echo @@LIQ")
    s.append("select json_agg(json_build_object('ref', l.referencia, 'importe', l.importe_total, "
             "'ordenes', (select json_agg(replace(o.idempotency_key, 'decision-rc5-', '')) from public.tienda_liquidacion_ordenes lo join public.tienda_ordenes o on o.id = lo.orden_id where lo.liquidacion_id = l.id))) "
             "from public.tienda_liquidaciones l;")
    s.append("\\echo @@AJ")
    s.append("select coalesce(json_agg(json_build_object('k', replace(o.idempotency_key, 'decision-rc5-', ''), 'importe', a.importe, 'liq', l.referencia)), '[]') "
             "from public.tienda_ajustes a join public.tienda_ordenes o on o.id = a.orden_id left join public.tienda_liquidaciones l on l.id = a.liquidacion_id;")
    s.append("\\echo @@AUD")
    s.append("select json_agg(json_build_object('accion', accion, 'n', n)) from (select accion, count(*) n from public.tienda_auditoria "
             "where accion in ('aportes.liquidados', 'orden.reembolsada', 'orden.pago_confirmado', 'orden.entregada') group by accion order by accion) q;")
    s.append("\\echo @@DASH")
    s.append(como(SA, "select public.tienda_dashboard()"))
    s.append("\\echo @@R")
    s.append("select json_agg(json_build_object('caso', caso, 'sqlstate', sqlstate, 'mensaje', mensaje) order by caso) from pg_temp.r;")
    s.append("\\echo @@ESQUEMA")
    s.append("select json_build_object("
             "'vendedor', (select coalesce(json_agg(table_name || '.' || column_name), '[]') from information_schema.columns where table_schema = 'public' "
             "  and table_name like 'tienda%' and column_name ~* '(vendedor|proveedor|seller|vendor|colaborador|consignat)'), "
             "'divisas', (select coalesce(json_agg(table_name || '.' || column_name), '[]') from information_schema.columns where table_schema = 'public' "
             "  and table_name like 'tienda%' and column_name ~* '(eur|tipo_cambio|cambio|divisa|fx|comision|banco|justificante|recibido)'), "
             "'moneda_cols', (select json_agg(table_name || '.' || column_name) from information_schema.columns where table_schema = 'public' "
             "  and table_name like 'tienda%' and column_name = 'moneda'), "
             "'moneda_config', (select moneda from public.tienda_config limit 1), "
             "'funciones_liq_reemb', (select json_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' order by p.proname) from pg_proc p "
             "  join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname ~ '^tienda_.*(liquid|reembols|ajuste|aporte)'), "
             "'grants_finanzas', (select json_agg(distinct table_name || ':' || grantee || ':' || privilege_type) from information_schema.role_table_grants "
             "  where table_schema = 'public' and table_name in ('tienda_liquidaciones', 'tienda_liquidacion_ordenes', 'tienda_ajustes') "
             "  and grantee in ('anon', 'authenticated')));")
    s.append("\\echo @@FIN")
    s.append("rollback;")
    out = psql("\n".join(s) + "\n")
    sec = lambda a, b: out.split(a, 1)[1].split(b, 1)[0].strip()

    pend_txt = sec("@@PEND_ANTES", "@@ENTREGADA_D04").splitlines()
    pendientes = int(pend_txt[0]); d01_al_liquidar = json.loads(pend_txt[1])
    d04_estado = sec("@@ENTREGADA_D04", "@@ORDENES")
    ordenes = {x["k"]: x for x in json.loads(sec("@@ORDENES", "@@LIQ"), parse_float=D)}
    liqs = {x["ref"]: x for x in json.loads(sec("@@LIQ", "@@AJ"), parse_float=D)}
    ajustes = json.loads(sec("@@AJ", "@@AUD"), parse_float=D)
    aud = {x["accion"]: x["n"] for x in json.loads(sec("@@AUD", "@@DASH"))}
    dash = json.loads(sec("@@DASH", "@@R"), parse_float=D)
    intentos = {x["caso"]: x for x in json.loads(sec("@@R", "@@ESQUEMA"))}
    esquema = json.loads(sec("@@ESQUEMA", "@@FIN"))

    filas, fallos = [], []

    def check(cid, desc, obtenido, ok, decision):
        filas.append((cid, decision, desc, obtenido, "OK" if ok else "FALLO"))
        if not ok: fallos.append(cid)

    # Importes de todas las órdenes (P07/P13/P14)
    for k, lineas in ORDENES.items():
        e = esperado(lineas); x = ordenes[k]
        ok = all(D(str(x[c])) == e[c] for c in e)
        check(k, f"Importes {' + '.join(f'{q}×{a}' for a, q in lineas)} (Decimal independiente)",
              f"sub {x['subtotal']} · desc {x['descuento']} · neta {x['neta']} · ITBIS {x['itbis']} · total {x['total']} · aporte {x['aporte']} · {x['moneda']}",
              ok, "P07 P13 P14")
    check("D07b", "Misma variante dos veces → una línea; aporte 10 % de 0,50 = 0,05 (dos líneas de 0,25 darían 0,06)",
          f"líneas {ordenes['D07']['lineas']} · aporte {ordenes['D07']['aporte']}", ordenes["D07"]["lineas"] == 1 and D(str(ordenes["D07"]["aporte"])) == D("0.05"), "P14")
    # P10
    d01_pend = pendientes == 7   # D01..D07 pagadas y ninguna liquidada todavía
    check("P10-a", "Orden pagada y NO entregada (D01) figura como aporte pendiente de entregar",
          f"pendientes listadas: {pendientes} (D01-D07) · D01 al liquidar: {d01_al_liquidar['estado']}/{d01_al_liquidar['pago']}",
          d01_pend and d01_al_liquidar == {"estado": "recibida", "pago": "pagado"}, "P10")
    check("P10-b", "BRECHA: la liquidación de D01 sin entrega es ACEPTADA por el sistema",
          f"LIQ-D01-sin-entregar importe {liqs.get('LIQ-D01-sin-entregar', {}).get('importe')}",
          "LIQ-D01-sin-entregar" in liqs and D(str(liqs["LIQ-D01-sin-entregar"]["importe"])) == esperado(ORDENES["D01"])["aporte"], "P10")
    # P12
    aj = {a["k"]: a for a in ajustes}
    check("P12-a", "Reembolso total ANTES de liquidar (D03): sin ajuste; queda cancelada/reembolsado",
          f"{ordenes['D03']['estado']}/{ordenes['D03']['pago']} · ajuste {aj.get('D03', {}).get('importe', '—')}",
          "D03" not in aj and ordenes["D03"]["pago"] == "reembolsado", "P12")
    r = intentos["X01 liquidar orden reembolsada (D03)"]
    check("X01", "Liquidar una orden reembolsada → rechazado", f"{r['sqlstate']} {r['mensaje']}", r["sqlstate"] != "SIN ERROR", "P12")
    r = intentos["X02 reembolsar una orden ENTREGADA (D04) → ¿permitido?"]
    check("X02", f"Reembolso total DESPUÉS de liquidar de una orden entregada (D04 estaba «{d04_estado}»)", f"{r['sqlstate']} → {ordenes['D04']['estado']}/{ordenes['D04']['pago']}",
          r["sqlstate"] == "SIN ERROR" and ordenes["D04"]["pago"] == "reembolsado", "P12")
    apo4 = esperado(ORDENES["D04"])["aporte"]
    check("P12-b", "Ajuste = −aporte liquidado, vinculado a la liquidación; la liquidación original NO se reescribe",
          f"ajuste {aj.get('D04', {}).get('importe')} ({aj.get('D04', {}).get('liq')}) · LIQ-D04 {liqs['LIQ-D04']['importe']}",
          D(str(aj.get("D04", {}).get("importe", 0))) == -apo4 and aj["D04"]["liq"] == "LIQ-D04" and D(str(liqs["LIQ-D04"]["importe"])) == apo4, "P12")
    r = intentos["X03 segundo reembolso de D04"]
    check("X03", "Segundo reembolso de la misma orden → rechazado (sin ajuste duplicado)", f"{r['sqlstate']} {r['mensaje']} · ajustes D04: {sum(1 for a in ajustes if a['k'] == 'D04')}",
          r["sqlstate"] != "SIN ERROR" and sum(1 for a in ajustes if a["k"] == "D04") == 1, "P12")
    apo5 = esperado(ORDENES["D05"])["aporte"]
    check("P12-c", "BRECHA: la liquidación siguiente (D05) NO descuenta el ajuste a favor del vendedor",
          f"LIQ-D05 {liqs['LIQ-D05']['importe']} = aporte D05 {apo5} (ajuste pendiente {aj['D04']['importe']} no aplicado)",
          D(str(liqs["LIQ-D05"]["importe"])) == apo5, "P12")
    r = intentos["X07 reembolso parcial: no existe función (llamada con importe)"]
    check("X07", "Reembolso PARCIAL → no existe (la firma solo admite orden completa)", f"{r['sqlstate']} {r['mensaje'][:90]}", r["sqlstate"] == "42883", "P12")
    for cid, dec in (("X04 liquidar dos veces la misma orden (D02)", "P17"), ("X05 liquidar con fecha futura (D06)", "P17"),
                     ("X06 liquidar orden con pago pendiente (D08)", "P10")):
        r = intentos[cid]
        check(cid.split()[0], cid.split(" ", 1)[1] + " → rechazado", f"{r['sqlstate']} {r['mensaje'][:90]}", r["sqlstate"] != "SIN ERROR", dec)
    # P17
    for cid in [c for c in intentos if c[:3] in ("X10", "X11", "X12", "X13", "X14", "X15", "X16", "X17", "X18", "X19", "X20")]:
        r = intentos[cid]
        check(cid.split()[0], cid.split(" ", 1)[1] + " → denegado", f"{r['sqlstate']} {r['mensaje'][:90]}", r["sqlstate"] == "42501", "P17")
    check("AUD", "Auditoría: liquidaciones, reembolsos, pagos y entregas registrados (usuario + detalle)",
          json.dumps(aud), aud.get("aportes.liquidados") == 4 and aud.get("orden.reembolsada") == 2, "P12 P17")
    # Panel tras todo
    da = dash["aportes"]
    check("DASH", "Panel: entregado incluye D01 (no entregada); ajustes = −aporte D04; no existe estado «exigible»",
          f"entregado {da['entregado']} · pendiente {da['pendiente_entrega']} · ajustes {da['ajustes_por_reembolso']} · claves {sorted(da)}",
          D(str(da["ajustes_por_reembolso"])) == -apo4 and "exigible" not in da, "P10 P12")
    # Estructura (P03/P04/P11/P16)
    check("E01", "Esquema: ninguna columna de vendedor/proveedor en tablas de la tienda", json.dumps(esquema["vendedor"]), esquema["vendedor"] == [], "P03 P04 P11")
    check("E02", "Esquema: sin EUR, tipo de cambio, comisiones, justificante ni importe recibido", json.dumps(esquema["divisas"]), esquema["divisas"] == [], "P16")
    check("E03", "Moneda única configurada", f"config {esquema['moneda_config']} · columnas {esquema['moneda_cols']}", esquema["moneda_config"] == "DOP", "P16")
    check("E04", "Funciones de aportes/liquidación/reembolso existentes (no hay modificar/anular/parcial/por vendedor)",
          "; ".join(esquema["funciones_liq_reemb"]), not any(re.search(r"(anular|modificar|parcial|vendedor)", f) for f in esquema["funciones_liq_reemb"]), "P12 P17")
    check("E05", "Permisos de tabla anon/authenticated sobre liquidaciones/ajustes (solo SELECT)", json.dumps(esquema["grants_finanzas"]),
          all(g.endswith(":SELECT") and ":authenticated:" in g for g in (esquema["grants_finanzas"] or [])), "P17")

    # ---- Cálculos de PROCEDIMIENTO EXTERNO (Decimal, no son salida del sistema) ----
    ext = []
    e6 = esperado(ORDENES["D06"])
    ext.append(("V-1 Resto del vendedor (P04)", f"D06: total cobrado {e6['total']} − aporte {e6['aporte']} = **{e6['total'] - e6['aporte']}** DOP "
                f"(incluye ITBIS {e6['itbis']} que el vendedor declara, P06)"))
    # Reembolso parcial proporcional (P12) sobre la línea B4×3 de D04 si se devolviera 1 unidad
    p, d, i, a = (D(x) for x in ART["B4"])
    sub3 = q2(p * 3); des3 = q2(sub3 * d / 100); net3 = sub3 - des3; apo3 = q2(net3 * a / 100)
    sub1 = q2(p * 1); des1 = q2(sub1 * d / 100); net1 = sub1 - des1
    prop = q2(apo3 * net1 / net3)
    ext.append(("R-1 Reembolso parcial proporcional (P12, no soportado)", f"línea B4×3: neta {net3}, aporte {apo3}; devolución 1 ud: base neta reembolsada {net1} "
                f"→ ajuste proporcional −{apo3} × {net1}/{net3} = **−{prop}** (recalcular la línea con 2 uds daría aporte "
                f"{q2((q2(p*2) - q2(q2(p*2)*d/100)) * a / 100)} → ajuste −{apo3 - q2((q2(p*2) - q2(q2(p*2)*d/100)) * a / 100)}): el método exacto requiere decisión contable"))
    # Conciliación EUR de ejemplo (P16): cifras sintéticas
    dop = D("12500.00"); eur_enviado = D("185.00"); comision_envio = D("3.50"); comision_receptor = D("1.20")
    eur_recibido = eur_enviado - comision_envio - comision_receptor
    ext.append(("C-1 Conciliación DOP→EUR (P16, sintético)", f"liquidación {dop} DOP; enviado {eur_enviado} EUR; comisiones {comision_envio} + {comision_receptor} EUR; "
                f"recibido **{eur_recibido} EUR**; tipo efectivo bruto {(dop / eur_enviado).quantize(D('0.0001'))} DOP/EUR; "
                f"tipo efectivo neto {(dop / eur_recibido).quantize(D('0.0001'))} DOP/EUR; comisiones {((comision_envio + comision_receptor) / eur_enviado * 100).quantize(D('0.01'))} %"))

    md = ["| ID | Decisión | Comprobación | Resultado real del sistema | Verificación |", "|---|---|---|---|---|"]
    md += ["| " + " | ".join(str(c).replace("|", "/") for c in f) + " |" for f in filas]
    md += ["", "Cálculos de **procedimiento externo** (Python Decimal; NO son salida del sistema, RC5 no los calcula):", "",
           "| ID | Cálculo |", "|---|---|"] + [f"| {a} | {b} |" for a, b in ext]
    md += ["", f"Resultado: **{len(filas)} comprobaciones, {len(fallos)} discrepancias** frente a lo esperado del código RC5."
           + (" Fallos: " + ", ".join(fallos) if fallos else "")]
    texto = "\n".join(md) + "\n"
    if args.salida:
        open(args.salida, "w").write(texto)
    print(texto)
    sys.exit(0 if not fallos else 1)


if __name__ == "__main__":
    main()
