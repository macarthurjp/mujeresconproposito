# Pruebas de órdenes, inventario, pagos, notificaciones y datos personales.
# Se carga desde store_audit.py (comparte `test`, `run_scenario`, `BASE`, `img`, etc.).
import threading

A1 = "22222222-2222-2222-2222-222222222222"
A2 = "33333333-3333-3333-3333-333333333333"
V1 = "55555555-5555-5555-5555-000000000001"   # artículo 1, M/Blanco, 10 uds
V2 = "55555555-5555-5555-5555-000000000002"   # artículo 1, L/Negro, 2 uds
V3 = "55555555-5555-5555-5555-000000000003"   # artículo 2 (sin variantes), 5 uds
OID = "(select id from tienda_ordenes limit 1)"

BUYER = '{"nombre":"Ana","apellido":"Pérez","telefono":"+1 809 555 0100","whatsapp":true,"privacidad":true,"email":"ana@test.local"}'
BUYER_NOMAIL = '{"nombre":"Luis","apellido":"Díaz","telefono":"+34 600 111 222","whatsapp":false,"privacidad":true}'


def items(*pairs):
    return "[" + ",".join(f'{{"variante_id":"{v}","cantidad":{q}}}' for v, q in pairs) + "]"


def vrow(vid, art, talla, color, cant):
    return f"insert into tienda_variantes (id, articulo_id, talla, color, cantidad) values ('{vid}', '{art}', '{talla}', '{color}', {cant})"


ART2 = (ART.replace("22222222-2222-2222-2222-222222222222", A2).replace("CAM-001", "TAZA-001").replace("'Camiseta'", "'Taza'")
        .replace("1000, 10, 18, ", "500, 0, 18, "))

SHOP = [
    ("SA", CAT, "ok"), ("SA", ART, "ok"), aporte(A1, 20), ("SA", ART2, "ok"), aporte(A2, 50),
    ("SA", img(0), "ok"), ("SA", img(0, A2), "ok"),
    ("SA", vrow(V1, A1, "M", "Blanco", 10), "ok"), ("SA", vrow(V2, A1, "L", "Negro", 2), "ok"), ("SA", vrow(V3, A2, "", "", 5), "ok"),
    ("SA", "update tienda_articulos set estado = 'publicado'", "ok"),
    ("SA", "update tienda_config set activa = true", "ok"),
]


def crear(key, buyer, its, expected="ok"):
    return ("service", f"select tienda_crear_orden('{key}', '{buyer}'::jsonb, '{its}'::jsonb)", expected)


@test("8/9  Cálculo de descuentos, ITBIS y aporte; orden con varios artículos")
def _():
    return run_scenario(SHOP + [
        crear("clave-calculo-1", BUYER, items((V1, 2), (V3, 4))),
        # Línea 1: 1000x2=2000, -10% = 1800, ITBIS 324, total 2124, aporte 20% = 360 (ejemplo del requerimiento).
        ("service", f"select subtotal || '|' || descuento || '|' || venta_neta || '|' || itbis || '|' || total || '|' || aporte from tienda_orden_lineas where sku = 'CAM-001'",
         ("val", "2000.00|200.00|1800.00|324.00|2124.00|360.00")),
        # Línea 2: 500x4=2000, sin descuento, ITBIS 360, total 2360, aporte 50% = 1000.
        ("service", "select subtotal || '|' || descuento || '|' || itbis || '|' || total || '|' || aporte from tienda_orden_lineas where sku = 'TAZA-001'",
         ("val", "2000.00|0.00|360.00|2360.00|1000.00")),
        ("service", "select subtotal || '|' || descuento_total || '|' || venta_neta || '|' || itbis_total || '|' || total || '|' || aporte_total from tienda_ordenes",
         ("val", "4000.00|200.00|3800.00|684.00|4484.00|1360.00")),
        ("service", "select count(*) from tienda_orden_lineas", ("val", "2")),
        ("service", f"select reservada from tienda_variantes where id = '{V1}'", ("val", "2")),
        ("service", f"select reservada from tienda_variantes where id = '{V3}'", ("val", "4")),
    ])


@test("8b  Redondeo por línea con decimales")
def _():
    return run_scenario(SHOP + [
        ("SA", f"update tienda_articulos set precio = 33.33, descuento_pct = 12.5, itbis_pct = 18 where id = '{A1}'", "ok"), aporte(A1, 33.33),
        crear("clave-redondeo-1", BUYER, items((V1, 3))),
        ("service", "select subtotal || '|' || descuento || '|' || venta_neta || '|' || itbis || '|' || total || '|' || aporte from tienda_orden_lineas",
         ("val", "99.99|12.50|87.49|15.75|103.24|29.16")),
    ])


@test("10  Orden sin correo y validación de los datos del comprador")
def _():
    base = SHOP + []
    return run_scenario(base + [
        crear("clave-sinmail-1", BUYER_NOMAIL, items((V3, 1))),
        ("service", "select email is null from tienda_ordenes", ("val", "t")),
        ("service", "select count(*) from tienda_notificaciones where tipo = 'comprador'", ("val", "0")),
        crear("clave-malos-01", BUYER.replace("+1 809 555 0100", "abc"), items((V3, 1)), ("err", "teléfono válido")),
        crear("clave-malos-02", BUYER.replace('"privacidad":true', '"privacidad":false'), items((V3, 1)), ("err", "política de privacidad")),
        crear("clave-malos-03", BUYER.replace("ana@test.local", "no-es-correo"), items((V3, 1)), ("err", "correo")),
        crear("clave-malos-04", BUYER.replace('"nombre":"Ana"', '"nombre":""'), items((V3, 1)), ("err", "nombre y apellido")),
        crear("clave-malos-05", BUYER, "[]", ("err", "entre 1 y 30")),
        crear("clave-malos-06", BUYER, items((V3, 0)), ("err", "Cantidad no válida")),
        crear("clave-malos-07", BUYER, items(("99999999-9999-9999-9999-999999999999", 1)), ("err", "ya no existe")),
    ])


@test("12/13  Notificaciones: administración y comprador, sin duplicados ni pérdida de la orden")
def _():
    return run_scenario(SHOP + [
        ("SA", "insert into notification_recipients (form, email) values ('store', 'Admin@Test.local'), ('store', 'otra@test.local')", "ok"),
        crear("clave-notif-001", BUYER, items((V3, 1))),
        ("service", "select count(*) from tienda_notificaciones where tipo = 'administracion'", ("val", "2")),
        ("service", "select count(*) from tienda_notificaciones where tipo = 'comprador' and destinatario = 'ana@test.local'", ("val", "1")),
        crear("clave-notif-001", BUYER, items((V3, 1))),                       # reintento: misma clave
        ("service", "select count(*) from tienda_notificaciones", ("val", "3")),
        ("service", f"select count(*) from tienda_notificaciones_por_enviar({OID})", ("val", "3")),
        ("service", "select tienda_notificacion_resultado(id, true) from tienda_notificaciones where tipo = 'comprador'", "ok"),
        ("service", "select tienda_notificacion_resultado(id, false, 'Brevo caído') from tienda_notificaciones where tipo = 'administracion'", "ok"),
        ("service", "select count(*) from tienda_ordenes", ("val", "1")),   # la orden sigue registrada
        ("service", "select string_agg(estado || intentos, ',' order by tipo, destinatario) from tienda_notificaciones", ("val", "fallida1,fallida1,enviada1")),
        ("service", f"select count(*) from tienda_notificaciones_por_enviar({OID})", ("val", "0")),
        ("ORD_VIEW", f"select tienda_reintentar_notificaciones({OID})", ("err", "permiso")),
        ("ORD_STATUS", f"select tienda_reintentar_notificaciones({OID})", ("val", "2")),
        ("service", f"select count(*) from tienda_notificaciones_por_enviar({OID})", ("val", "2")),
        ("service", "select tienda_notificacion_resultado(id, true) from tienda_notificaciones where tipo = 'comprador'", "ok"),
        ("service", "select intentos from tienda_notificaciones where tipo = 'comprador'", ("val", "1")),     # ya enviada: no se reenvía ni cuenta
        ("ORD_VIEW", "select count(*) from tienda_notificaciones", ("val", "3")),
        ("anon", "select count(*) from tienda_notificaciones", ("err", "permission denied")),
    ])


@test("7  Control de inventario: sin sobreventa ni cantidades inválidas")
def _():
    return run_scenario(SHOP + [
        crear("clave-stock-001", BUYER, items((V2, 3)), ("err", "No hay existencias suficientes")),
        crear("clave-stock-002", BUYER, items((V2, 2))),
        ("service", f"select cantidad || '/' || reservada from tienda_variantes where id = '{V2}'", ("val", "2/2")),
        crear("clave-stock-003", BUYER, items((V2, 1)), ("err", "No hay existencias suficientes")),
        ("SA", "select estado from tienda_articulos where sku = 'CAM-001'", ("val", "publicado")),   # queda la otra variante
        crear("clave-stock-004", BUYER, items((V1, 10))),
        ("SA", "select estado from tienda_articulos where sku = 'CAM-001'", ("val", "agotado")),
        crear("clave-stock-005", BUYER, items((V1, 1)), ("err", "no está disponible")),
        crear("clave-stock-006", BUYER, items((V3, 2), (V3, 4)), ("err", "No hay existencias suficientes")),   # duplicados se suman: 6 > 5
        ("SA", f"update tienda_variantes set cantidad = 1 where id = '{V1}'", ("err", "tienda_variantes_reserva_valida")),
    ])


@test("2c  Solo artículos publicados se pueden comprar y la tienda debe estar activa")
def _():
    return run_scenario(SHOP + [
        ("SA", f"update tienda_articulos set estado = 'borrador' where id = '{A2}'", "ok"),
        crear("clave-pub-0001", BUYER, items((V3, 1)), ("err", "no está disponible")),
        ("SA", "update tienda_config set activa = false", "ok"),
        crear("clave-pub-0002", BUYER, items((V1, 1)), ("err", "no está disponible en este momento")),
    ])


@test("15  Prevención de órdenes duplicadas")
def _():
    return run_scenario(SHOP + [
        crear("clave-dup-0001", BUYER, items((V1, 2))),
        ("service", "select tienda_crear_orden('clave-dup-0001', '" + BUYER + "'::jsonb, '" + items((V1, 2)) + "'::jsonb) ->> 'duplicada'", ("val", "true")),
        ("service", "select count(*) from tienda_ordenes", ("val", "1")),
        ("service", f"select reservada from tienda_variantes where id = '{V1}'", ("val", "2")),
        crear("corta", BUYER, items((V1, 1)), ("err", "Solicitud inválida")),
        # Freno por teléfono: la 6.ª orden en una hora se rechaza.
        crear("clave-dup-0002", BUYER, items((V1, 1))), crear("clave-dup-0003", BUYER, items((V1, 1))),
        crear("clave-dup-0004", BUYER, items((V1, 1))), crear("clave-dup-0005", BUYER, items((V1, 1))),
        crear("clave-dup-0006", BUYER, items((V1, 1)), ("err", "demasiadas órdenes")),
    ])


@test("16/17  Confirmación manual de pagos, cancelación y liberación de inventario")
def _():
    return run_scenario(SHOP + [
        crear("clave-pago-001", BUYER, items((V1, 3))),
        ("ORD_VIEW", f"select tienda_confirmar_pago({OID}, 'x')", ("err", "permiso")),
        ("ORD_STATUS", f"select tienda_confirmar_pago({OID}, 'x')", ("err", "permiso")),
        ("anon", f"select tienda_confirmar_pago({OID}, 'x')", ("err", "permission denied")),
        ("ORD_PAY", f"select tienda_confirmar_pago({OID}, 'Transferencia 123')", "ok"),
        ("SA", f"select cantidad || '/' || reservada from tienda_variantes where id = '{V1}'", ("val", "7/0")),   # salida consolidada
        ("SA", "select estado_pago || '|' || pago_referencia || '|' || (pago_confirmado_por is not null) from tienda_ordenes", ("val", "pagado|Transferencia 123|true")),
        ("ORD_PAY", f"select tienda_confirmar_pago({OID})", ("err", "ya fue gestionado")),
        ("ORD_CANCEL", f"select tienda_cancelar_orden({OID}, 'x')", ("err", "gestiona primero el reembolso")),
        ("SA", f"select tienda_cancelar_orden({OID}, 'x')", ("err", "gestiona primero el reembolso")),
    ]) + run_scenario(SHOP + [
        crear("clave-canc-001", BUYER, items((V1, 3), (V3, 5))),
        ("SA", "select estado from tienda_articulos where sku = 'TAZA-001'", ("val", "agotado")),
        ("ORD_VIEW", f"select tienda_cancelar_orden({OID}, 'x')", ("err", "permiso")),
        ("ORD_CANCEL", f"select tienda_cancelar_orden({OID}, 'Cliente desistió')", "ok"),
        ("SA", f"select cantidad || '/' || reservada from tienda_variantes where id = '{V1}'", ("val", "10/0")),   # reserva liberada
        ("SA", "select estado from tienda_articulos where sku = 'TAZA-001'", ("val", "publicado")),            # vuelve a venderse
        ("ORD_CANCEL", f"select tienda_cancelar_orden({OID})", ("err", "ya está cancelada")),
        ("ORD_PAY", f"select tienda_confirmar_pago({OID})", ("err", "cancelada")),
        ("SA", "select estado || '|' || cancelacion_motivo from tienda_ordenes", ("val", "cancelada|Cliente desistió")),
    ])


@test("18  Estados de la orden y entregas")
def _():
    return run_scenario(SHOP + [
        crear("clave-entr-001", BUYER, items((V1, 1))),
        ("ORD_VIEW", f"select tienda_cambiar_estado({OID}, 'en_proceso')", ("err", "permiso")),
        ("ORD_STATUS", f"select tienda_cambiar_estado({OID}, 'en_proceso')", "ok"),
        ("ORD_STATUS", f"select tienda_cambiar_estado({OID}, 'completada')", ("err", "pago confirmado")),
        ("ORD_STATUS", f"select tienda_cambiar_estado({OID}, 'entregada')", ("err", "no permitido")),
        ("ORD_DELIVER", f"select tienda_entregar_orden({OID})", ("err", "pago confirmado")),
        ("service", "update tienda_ordenes set estado = 'completada'", ("err", "tienda_orden_pago_requerido")),    # también bloqueado en la tabla
        ("ORD_PAY", f"select tienda_confirmar_pago({OID})", "ok"),
        ("ORD_STATUS", f"select tienda_cambiar_estado({OID}, 'completada')", "ok"),
        ("ORD_STATUS", f"select tienda_entregar_orden({OID})", ("err", "permiso")),
        ("ORD_DELIVER", f"select tienda_entregar_orden({OID})", "ok"),
        ("SA", "select estado from tienda_ordenes", ("val", "entregada")),
        ("SA", "select count(*) from tienda_auditoria where accion in ('orden.creada','orden.estado','orden.pago_confirmado','orden.entregada')", ("val", "5")),
    ])


@test("17b  Reembolso de orden pagada")
def _():
    return run_scenario(SHOP + [
        crear("clave-reem-001", BUYER, items((V1, 3))),
        ("ORD_PAY", f"select tienda_confirmar_pago({OID})", "ok"),
        ("ORD_CANCEL", f"select tienda_reembolsar_orden({OID}, 'Devolución', true)", ("err", "permiso")),     # falta confirm_payment
        ("ORD_PAY", f"select tienda_reembolsar_orden({OID}, 'Devolución', true)", ("err", "permiso")),        # falta cancel
        ("ORD_REFUND", f"select tienda_reembolsar_orden({OID}, '', true)", ("err", "referencia")),
        ("ORD_REFUND", f"select tienda_reembolsar_orden({OID}, 'Transferencia devuelta', true)", "ok"),
        ("SA", f"select cantidad || '/' || reservada from tienda_variantes where id = '{V1}'", ("val", "10/0")),   # inventario repuesto
        ("SA", "select estado || '|' || estado_pago from tienda_ordenes", ("val", "cancelada|reembolsado")),
        ("ORD_REFUND", f"select tienda_reembolsar_orden({OID}, 'otra vez', true)", ("err", "Solo se reembolsan")),
    ]) + run_scenario(SHOP + [
        crear("clave-reem-002", BUYER, items((V1, 3))),
        ("ORD_PAY", f"select tienda_confirmar_pago({OID})", "ok"),
        ("ORD_REFUND", f"select tienda_reembolsar_orden({OID}, 'Producto dañado', false)", "ok"),
        ("SA", f"select cantidad || '/' || reservada from tienda_variantes where id = '{V1}'", ("val", "7/0")),    # sin reponer
    ])


@test("19  Conservación de valores históricos tras cambiar el artículo")
def _():
    return run_scenario(SHOP + [
        crear("clave-hist-001", BUYER, items((V1, 2))),
        ("SA", f"update tienda_articulos set precio = 9999, descuento_pct = 50, itbis_pct = 0, nombre = 'Otro nombre', sku = 'NUEVO' where id = '{A1}'", "ok"), aporte(A1, 1),
        ("SA", "select total || '|' || aporte_total from tienda_ordenes", ("val", "2124.00|360.00")),
        ("SA", "select sku || '|' || nombre || '|' || precio_unitario || '|' || descuento_pct || '|' || aporte from tienda_orden_lineas", ("val", "CAM-001|Camiseta|1000.00|10.00|360.00")),
        ("SA", f"delete from tienda_articulos where id = '{A1}'", ("err", "violates foreign key")),     # no se borra físicamente lo vendido
        ("SA", f"with x as (delete from tienda_variantes where id = '{V1}' returning 1) select count(*) from x", ("val", "0")),   # con reserva: RLS lo impide
        ("ORD_PAY", f"select tienda_confirmar_pago({OID})", "ok"),
        ("SA", f"delete from tienda_variantes where id = '{V1}'", ("err", "violates foreign key")),                                   # pagada: la FK lo impide
    ])


@test("23  Protección de datos personales y de las órdenes ajenas")
def _():
    return run_scenario(SHOP + [
        crear("clave-priv-001", BUYER, items((V3, 1))),
        ("anon", "select count(*) from tienda_ordenes", ("err", "permission denied")),
        ("anon", "select count(*) from tienda_orden_lineas", ("err", "permission denied")),
        ("anon", "select tienda_crear_orden('clave-anon-001', '" + BUYER + "'::jsonb, '" + items((V3, 1)) + "'::jsonb)", ("err", "permission denied")),
        ("EDT", "select tienda_crear_orden('clave-edt-0001', '" + BUYER + "'::jsonb, '" + items((V3, 1)) + "'::jsonb)", ("err", "permission denied")),
        ("SA", "select tienda_crear_orden('clave-sa-00001', '" + BUYER + "'::jsonb, '" + items((V3, 1)) + "'::jsonb)", ("err", "permission denied")),
        ("EDT", "select count(*) from tienda_ordenes", ("val", "0")),                 # sin permiso de órdenes: RLS no devuelve nada
        ("ORD_VIEW", "select count(*) from tienda_ordenes", ("val", "1")),
        ("ORD_VIEW", "select token_publico from tienda_ordenes", ("err", "permission denied")),
        ("SA", "select idempotency_key from tienda_ordenes", ("err", "permission denied")),
        ("ORD_VIEW", "update tienda_ordenes set total = 0", ("err", "permission denied")),
        ("SA", "update tienda_ordenes set estado_pago = 'pagado'", ("err", "permission denied")),
        ("SA", "delete from tienda_ordenes", ("err", "permission denied")),
        ("ORD_VIEW", "insert into tienda_ordenes (numero) values ('x')", ("err", "permission denied")),
        ("VWR", "select tienda_confirmar_pago((select id from tienda_ordenes limit 1))", ("err", "permiso")),
        # Descarga por token: se necesita número + token exactos; el número solo no sirve.
        ("service", "select 'x'", "ok"),
        ("anon", "select tienda_orden_publica((select numero from tienda_ordenes limit 1), repeat('0', 64)) is null", ("err", "permission denied")),   # anon no lee ordenes: la subconsulta falla
    ]) + run_scenario(SHOP + [
        crear("clave-priv-002", BUYER, items((V3, 1))),
        ("service", "select tienda_orden_publica(numero, repeat('0', 64)) is null from tienda_ordenes", ("val", "t")),
        ("service", "select tienda_orden_publica(numero, 'corto') is null from tienda_ordenes", ("val", "t")),
        ("service", "select tienda_orden_publica(numero, null) is null from tienda_ordenes", ("val", "t")),
        ("service", "select tienda_orden_publica(numero, token_publico) ->> 'total' from tienda_ordenes", ("val", "590.00")),
        ("service", "select (tienda_orden_publica(numero, token_publico)) ? 'aporte_total' from tienda_ordenes", ("val", "f")),
        ("service", "select (tienda_orden_publica(numero, token_publico) -> 'lineas' -> 0) ? 'aporte' from tienda_ordenes", ("val", "f")),
        ("service", "select tienda_orden_publica('MCP-2026-000001', token_publico) is null from tienda_ordenes", ("val", "t")),    # token de otra orden + número ajeno
        ("service", "select length(token_publico) from tienda_ordenes", ("val", "64")),
        ("service", "select numero ~ '^MCP-[0-9]{4}-[0-9]{6}$' from tienda_ordenes", ("val", "t")),
        ("ORD_VIEW", f"select tienda_orden_admin({OID}) -> 'comprador' ->> 'nombre'", ("val", "Ana")),
        ("EDT", f"select tienda_orden_admin({OID})", ("err", "permiso")),
        ("anon", f"select tienda_orden_admin(gen_random_uuid())", ("err", "permission denied")),
    ])


def concurrency():
    """Dos compras simultáneas del último artículo desde sesiones distintas: solo una puede ganar."""
    setup()
    seed = SHOP[:]
    sql = ["\\set ON_ERROR_STOP 1", "begin;"]
    for _, stmt, _e in seed:
        sql.append(stmt.rstrip(";") + ";")
    sql.append(f"update tienda_variantes set cantidad = 1 where id = '{V3}';")
    sql.append("commit;")
    out = psql("\n".join(sql))
    if "ERROR" in out:
        return [(False, "preparación de la prueba de concurrencia: " + out[:200])]
    results = []

    def worker(n):
        buyer = BUYER.replace("+1 809 555 0100", f"+1 809 555 01{n:02d}")
        script = ("set role service_role;\n"
                  f"select 'RES' || coalesce((select tienda_crear_orden('clave-conc-{n:04d}', '{buyer}'::jsonb, '{items((V3, 1))}'::jsonb) ->> 'numero'), '');\n")
        results.append(psql(script))

    threads = [threading.Thread(target=worker, args=(n,)) for n in range(8)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    won = sum(1 for r in results if "RESMCP-" in r)
    checks = psql("select (select count(*) from tienda_ordenes) || '|' || (select reservada from tienda_variantes where id = '" + V3 + "');").strip()
    psql(RESET_TABLES)
    return [(won == 1, f"8 compras simultáneas del último ejemplar: ganaron {won} (esperado 1)"),
            (checks == "1|1", f"estado final de la base: {checks} (esperado 1|1)")]


TESTS.append(("7c  Prevención de sobreventa simultánea (8 sesiones concurrentes)", concurrency))
