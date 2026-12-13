# Fase 2 · auditoría de inventario, finanzas y seguridad (se carga desde store_audit.py y comparte su espacio de nombres).
# Cada prueba nueva intenta romper una regla; las que fallan documentan defectos reales (ver docs/TIENDA-SOLIDARIA-AUDITORIA-FASE2.md).
import threading

PH = lambda n: BUYER.replace("+1 809 555 0100", f"+1 809 555 {n:04d}")   # teléfono distinto por orden (evita el freno por teléfono)
MULTI = [crear(f"clave-p2-{n:03d}", PH(n), items(*its)) for n, its in []]


@test("P2-1  Inventario: bajar existencias por debajo de lo reservado y borrar variantes con historia")
def _():
    return run_scenario(SHOP + [
        crear("clave-p2-inv1", PH(1), items((V1, 4))),
        ("SA", f"update tienda_variantes set cantidad = 3 where id = '{V1}'", ("err", "reserva")),            # 3 < 4 reservadas
        ("SA", f"update tienda_variantes set cantidad = 4 where id = '{V1}'", "ok"),                          # igual a lo reservado: permitido
        ("SA", f"update tienda_variantes set cantidad = -1 where id = '{V1}'", ("err", "violates")),
        ("SA", f"update tienda_variantes set reservada = 0 where id = '{V1}'", ("err", "permission denied")),   # la reserva no la toca el cliente
        ("EDT", f"update tienda_variantes set cantidad = 9 where id = '{V1}'", "ok"),
        ("SA", "select estado from tienda_articulos where sku = 'CAM-001'", ("val", "publicado")),
    ])


@test("P2-2  Desactivar un artículo con órdenes pendientes: la orden se conserva y la reserva se libera sin reactivarlo")
def _():
    return run_scenario(SHOP + [
        crear("clave-p2-des1", PH(2), items((V1, 3))),
        ("DEL", f"update tienda_articulos set estado = 'desactivado' where id = '{A1}'", "ok"),
        ("SA", "select count(*) from tienda_orden_lineas", ("val", "1")),
        crear("clave-p2-des2", PH(3), items((V1, 1)), ("err", "no está disponible")),                         # ya no se vende
        ("ORD_CANCEL", f"select tienda_cancelar_orden({OID}, 'x')", "ok"),
        ("SA", f"select cantidad || '/' || reservada from tienda_variantes where id = '{V1}'", ("val", "10/0")),
        ("SA", "select estado from tienda_articulos where sku = 'CAM-001'", ("val", "desactivado")),            # el trigger de agotado no lo revive
        ("PUB", f"update tienda_articulos set estado = 'publicado' where id = '{A1}'", ("err", "reactivar")),   # reactivar exige «delete»
        ("SA", f"update tienda_articulos set estado = 'publicado' where id = '{A1}'", "ok"),
    ]) + run_scenario(SHOP + [
        crear("clave-p2-des3", PH(4), items((V1, 3))),
        ("DEL", f"update tienda_articulos set estado = 'desactivado' where id = '{A1}'", "ok"),
        ("ORD_PAY", f"select tienda_confirmar_pago({OID})", "ok"),                                           # una orden ya hecha puede cobrarse
        ("SA", f"select cantidad || '/' || reservada from tienda_variantes where id = '{V1}'", ("val", "7/0")),
    ])


@test("P2-3  Doble confirmación, doble cancelación y reembolsos repetidos")
def _():
    return run_scenario(SHOP + [
        crear("clave-p2-dbl1", PH(5), items((V1, 2))),
        ("ORD_PAY", f"select tienda_confirmar_pago({OID})", "ok"),
        ("ORD_PAY", f"select tienda_confirmar_pago({OID})", ("err", "ya fue gestionado")),
        ("SA", f"select cantidad || '/' || reservada from tienda_variantes where id = '{V1}'", ("val", "8/0")),   # solo se descontó una vez
        ("ORD_REFUND", f"select tienda_reembolsar_orden({OID}, 'ok', true)", "ok"),
        ("ORD_REFUND", f"select tienda_reembolsar_orden({OID}, 'ok', true)", ("err", "Solo se reembolsan")),
        ("SA", f"select cantidad || '/' || reservada from tienda_variantes where id = '{V1}'", ("val", "10/0")),   # repuesto una sola vez
        ("ORD_PAY", f"select tienda_confirmar_pago({OID})", ("err", "cancelada")),
        ("SA", f"select tienda_entregar_orden({OID})", ("err", "pago confirmado")),
        ("SA", f"select tienda_cambiar_estado({OID}, 'completada')", ("err", "no puede completarse")),
    ])


@test("P2-4  Pago y cancelación simultáneos de la misma orden: gana una sola y el inventario queda íntegro")
def _():
    setup()
    sql = ["\\set ON_ERROR_STOP 1", "begin;"] + [stmt.rstrip(";") + ";" for _, stmt, _e in SHOP]
    sql += [f"select tienda_crear_orden('clave-p2-race', '{PH(6)}'::jsonb, '{items((V1, 4))}'::jsonb);", "commit;"]
    out = psql("\n".join(sql))
    if "ERROR" in out:
        return [(False, "preparación: " + out[:200])]
    outs = []

    def run(fn, arg):
        script = (f"select set_config('request.jwt.claims', '{{\"sub\":\"{U['SA']}\",\"role\":\"authenticated\"}}', false);\nset role authenticated;\n"
                  f"select 'R' || {fn}((select id from tienda_ordenes limit 1){arg});\n")
        outs.append((fn, psql(script)))
    ts = [threading.Thread(target=run, args=("tienda_confirmar_pago", ", 'x'")), threading.Thread(target=run, args=("tienda_cancelar_orden", ", 'x'")),
          threading.Thread(target=run, args=("tienda_confirmar_pago", ", 'y'"))]
    [t.start() for t in ts]
    [t.join() for t in ts]
    state = psql(f"select estado || '|' || estado_pago || '|' || (select cantidad || '/' || reservada from tienda_variantes where id = '{V1}') from tienda_ordenes;").strip()
    psql(RESET_TABLES)
    valid = state in ("recibida|pagado|6/0", "cancelada|pendiente|10/0")
    return [(valid, f"estado final tras la carrera: {state} (esperado recibida|pagado|6/0 o cancelada|pendiente|10/0)"),
            (sum(1 for _fn, o in outs if any(l.startswith("R") for l in o.splitlines())) == 1, f"solo una de las tres acciones debía tener éxito: {[o.strip()[:40] for _fn, o in outs]}")]


@test("P2-5  Financiero: varios artículos, porcentajes distintos y consistencia dashboard = reporte = líneas")
def _():
    odd = ART.replace("22222222-2222-2222-2222-222222222222", "44444444-4444-4444-4444-444444444444").replace("CAM-001", "ODD-001").replace("'Camiseta'", "'Raro'") \
             .replace("1000, 10, 18, ", "333.33, 12.5, 7, ")
    return run_scenario(SHOP + [
        ("SA", odd, "ok"), aporte("44444444-4444-4444-4444-444444444444", 15), ("SA", img(0, "44444444-4444-4444-4444-444444444444"), "ok"),
        ("SA", vrow("55555555-5555-5555-5555-000000000004", "44444444-4444-4444-4444-444444444444", "", "", 20), "ok"),
        ("SA", "update tienda_articulos set estado = 'publicado' where sku = 'ODD-001'", "ok"),
        crear("clave-p2-fin1", PH(7), items((V1, 2), ("55555555-5555-5555-5555-000000000004", 3), (V3, 1))),
        crear("clave-p2-fin2", PH(8), items((V2, 1), ("55555555-5555-5555-5555-000000000004", 7))),
        # 333.33x3 = 999.99; 12.5% = 125.00 (124.99875 -> 125.00); neta 874.99; ITBIS 7% = 61.2493 -> 61.25; aporte 15% = 131.2485 -> 131.25
        ("SA", "select subtotal || '|' || descuento || '|' || venta_neta || '|' || itbis || '|' || total || '|' || aporte from tienda_orden_lineas where sku = 'ODD-001' and cantidad = 3",
         ("val", "999.99|125.00|874.99|61.25|936.24|131.25")),
        # Totales de la orden = suma de sus líneas (sin deriva de redondeo)
        ("SA", "select count(*) from tienda_ordenes o where total <> (select sum(total) from tienda_orden_lineas where orden_id = o.id) "
               "or aporte_total <> (select sum(aporte) from tienda_orden_lineas where orden_id = o.id) "
               "or itbis_total <> (select sum(itbis) from tienda_orden_lineas where orden_id = o.id) "
               "or descuento_total <> (select sum(descuento) from tienda_orden_lineas where orden_id = o.id)", ("val", "0")),
        ("ORD_PAY", "select tienda_confirmar_pago((select id from tienda_ordenes order by numero limit 1))", "ok"),
        ("SA", "select (tienda_dashboard() ->> 'ventas_pagadas')::numeric + (tienda_dashboard() ->> 'ventas_pendientes_pago')::numeric = (select sum(total) from tienda_ordenes)", ("val", "t")),
        ("SA", "select (tienda_dashboard() #>> '{aportes,confirmado}')::numeric + (tienda_dashboard() #>> '{aportes,estimado}')::numeric = (select sum(aporte_total) from tienda_ordenes)", ("val", "t")),
        ("SA", "select (select sum((r ->> 'total')::numeric) from jsonb_array_elements(tienda_reporte()) r) = (select sum(total) from tienda_ordenes)", ("val", "t")),
        ("SA", "select (select sum((r ->> 'aporte')::numeric) from jsonb_array_elements(tienda_reporte()) r) = (select sum(aporte_total) from tienda_ordenes)", ("val", "t")),
        # Un cambio de precio/porcentajes no altera nada de lo vendido.
        ("SA", "update tienda_articulos set precio = 1, descuento_pct = 0, itbis_pct = 0", "ok"),
        aporte(A1, 99), aporte(A2, 99), aporte("44444444-4444-4444-4444-444444444444", 99),
        ("SA", "select (tienda_dashboard() ->> 'ventas_pagadas')::numeric + (tienda_dashboard() ->> 'ventas_pendientes_pago')::numeric = (select sum(total) from tienda_ordenes)", ("val", "t")),
        ("SA", "select sum(total) from tienda_ordenes", ("val", "6896.81")),
    ])


@test("P2-6  Orden cancelada no genera aporte exigible ni venta; venta pendiente no se mezcla con pagada")
def _():
    return run_scenario(SHOP + [
        crear("clave-p2-can1", PH(9), items((V1, 2))), crear("clave-p2-can2", PH(10), items((V3, 2))),
        ("ORD_CANCEL", "select tienda_cancelar_orden((select id from tienda_ordenes where numero = (select min(numero) from tienda_ordenes)), 'x')", "ok"),
        ("FIN", "select tienda_dashboard() #>> '{aportes,estimado}'", ("val", "500.00")),          # solo la orden viva (2 tazas: 1000 x 50% = 500)
        ("FIN", "select tienda_dashboard() ->> 'ventas_pendientes_pago'", ("val", "1180.00")),
        ("FIN", "select tienda_dashboard() ->> 'ventas_pagadas'", ("val", "0")),
        ("SETTLE", "select count(*) from tienda_aportes_pendientes()", ("val", "0")),
    ])


@test("P2-7  Freno por teléfono: variantes de formato del mismo número no lo eluden")
def _():
    formatos = ["+1 809 555 0199", "+18095550199", "+1 (809) 555-0199", "1-809-555-0199", "+1.809.555.0199", "+1 809-555 0199"]
    steps = list(SHOP)
    for n, f in enumerate(formatos[:5]):
        steps.append(crear(f"clave-p2-rl{n}", BUYER.replace("+1 809 555 0100", f), items((V1, 1))))
    steps.append(crear("clave-p2-rl5", BUYER.replace("+1 809 555 0100", formatos[5]), items((V1, 1)), ("err", "demasiadas órdenes")))
    return run_scenario(steps)


@test("P2-8  Seguridad: RLS en todas las tablas, SECURITY DEFINER con search_path fijo y permisos de ejecución")
def _():
    t = "(select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'tienda\\_%' and not c.relrowsecurity)"
    sd = ("(select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'tienda\\_%' and p.prosecdef "
          "and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%'))")
    anon_exec = ("(select string_agg(p.proname, ',' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'tienda\\_%' "
                 "and has_function_privilege('anon', p.oid, 'execute'))")
    auth_service_only = ("(select string_agg(p.proname, ',') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('tienda_crear_orden', 'tienda_notificaciones_por_enviar', 'tienda_notificacion_resultado') "
                         "and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')))")
    direct_write = ("(select string_agg(c.relname || ':' || priv, ',') from pg_class c join pg_namespace n on n.oid = c.relnamespace, unnest(array['insert', 'update', 'delete']) priv "
                    "where n.nspname = 'public' and c.relname in ('tienda_ordenes', 'tienda_orden_lineas', 'tienda_liquidaciones', 'tienda_liquidacion_ordenes', 'tienda_ajustes', 'tienda_notificaciones', 'tienda_auditoria') "
                    "and (has_table_privilege('anon', c.oid, priv) or has_table_privilege('authenticated', c.oid, priv)))")
    anon_tables = ("(select string_agg(c.relname, ',') from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'tienda\\_%' "
                   "and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('anon', c.oid, 'insert')))")
    return run_scenario([
        ("SA", f"select {t}", ("val", "0")),
        ("SA", f"select {sd}", ("val", "0")),
        ("SA", f"select coalesce({anon_exec}, '')", ("val", "tienda_catalogo,tienda_orden_publica,tienda_publica_config")),   # solo las tres públicas
        ("SA", f"select coalesce({auth_service_only}, 'ninguno')", ("val", "ninguno")),
        ("SA", f"select coalesce({direct_write}, 'ninguno')", ("val", "ninguno")),
        ("SA", f"select coalesce({anon_tables}, 'ninguna')", ("val", "ninguna")),
    ])


@test("P2-9  Enlaces de orden: número solo, token parcial y token de otra orden no devuelven nada")
def _():
    return run_scenario(SHOP + [
        crear("clave-p2-tk1", PH(11), items((V1, 1))), crear("clave-p2-tk2", PH(12), items((V3, 1))),
        ("anon", "select tienda_orden_publica(o.numero, '') is null from tienda_ordenes o", ("err", "permission denied")),   # anon no lee la tabla
        ("service", "select tienda_orden_publica((select numero from tienda_ordenes order by numero limit 1), (select token_publico from tienda_ordenes order by numero desc limit 1)) is null", ("val", "t")),
        ("service", "select tienda_orden_publica((select numero from tienda_ordenes order by numero limit 1), left((select token_publico from tienda_ordenes order by numero limit 1), 40)) is null", ("val", "t")),
        ("service", "select tienda_orden_publica((select numero from tienda_ordenes order by numero limit 1), (select token_publico from tienda_ordenes order by numero limit 1)) is not null", ("val", "t")),
        ("service", "select char_length(token_publico) from tienda_ordenes limit 1", ("val", "64")),
        ("anon", "select tienda_orden_publica('MCP-2026-000001', 'a')", "ok"),
        ("anon", "select tienda_orden_publica('MCP-2026-000001', 'a'' or ''1''=''1') is null", ("val", "t")),     # intento de inyección SQL
    ])


@test("P2-10  Notificaciones: una invocación reclama las filas y la segunda no las duplica; los reclamos abandonados se recuperan")
def _():
    return run_scenario(SHOP + [
        ("SA", "insert into notification_recipients (form, email) values ('store', 'admin@test.local')", "ok"),
        crear("clave-p2-nt1", PH(13), items((V3, 1))),
        ("service", f"select count(*) from tienda_notificaciones_por_enviar({OID})", ("val", "2")),     # primera invocación: reclama 2
        ("service", f"select count(*) from tienda_notificaciones_por_enviar({OID})", ("val", "0")),     # segunda, simultánea: nada que enviar
        ("service", "select string_agg(distinct estado, ',') from tienda_notificaciones", ("val", "enviando")),
        ("ORD_STATUS", f"select tienda_reintentar_notificaciones({OID})", ("val", "0")),                # solo reintenta las fallidas, no las que se están enviando
        ("service", "update tienda_notificaciones set updated_at = now() - interval '11 minutes'", "ok"),   # función caída a mitad del envío
        ("service", f"select count(*) from tienda_notificaciones_por_enviar({OID})", ("val", "2")),     # se recupera
        ("service", "select tienda_notificacion_resultado(id, true) from tienda_notificaciones", "ok"),
        ("service", f"select count(*) from tienda_notificaciones_por_enviar({OID})", ("val", "0")),
        ("service", "select string_agg(distinct estado, ',') from tienda_notificaciones", ("val", "enviada")),
    ])
