# Pruebas de aportes, liquidaciones, dashboard y reportes (usa los datos y ayudas de store_audit_orders.py).

O1 = "(select id from tienda_ordenes where total = 2124)"   # CAM-001 x2: aporte 360
O2 = "(select id from tienda_ordenes where total = 2360)"   # TAZA-001 x4: aporte 1000
O3 = "(select id from tienda_ordenes where total = 590)"    # TAZA-001 x1: aporte 250 (queda sin pagar)
HOY = "current_date"

FIN_SETUP = SHOP + [
    crear("clave-fin-0001", BUYER, items((V1, 2))),
    crear("clave-fin-0002", BUYER_NOMAIL, items((V3, 4))),
    crear("clave-fin-0003", BUYER_NOMAIL, items((V3, 1))),
    ("ORD_PAY", f"select tienda_confirmar_pago({O1}, 'T-1')", "ok"),
    ("ORD_PAY", f"select tienda_confirmar_pago({O2}, 'T-2')", "ok"),
]


def dash(path, filtros=""):
    return ("FIN", f"select tienda_dashboard({filtros}) #>> '{path}'", None)


def check(who, sql, val):
    return (who, sql, ("val", val))


@test("20  Dashboard: ventas proyectadas frente a pagadas y los cuatro tipos de aporte")
def _():
    d = lambda path: ("FIN", f"select tienda_dashboard() #>> '{{{path}}}'")
    pasos = [
        ("ordenes,total", "3"), ("ordenes,recibidas", "3"), ("ordenes,canceladas", "0"),
        ("ventas_pagadas", "4484.00"), ("ventas_pendientes_pago", "590.00"), ("total_descuentos", "200.00"), ("total_itbis", "774.00"),
        ("aportes,estimado", "250.00"), ("aportes,confirmado", "1360.00"), ("aportes,pendiente_entrega", "1360.00"),
        ("aportes,entregado", "0"), ("aportes,ajustes_por_reembolso", "0.00"),
    ]
    return run_scenario(FIN_SETUP + [check(*d(p), v) for p, v in pasos] + [
        check("FIN", "select tienda_dashboard('2000-01-01', '2000-12-31') #>> '{ordenes,total}'", "0"),
        check("FIN", f"select tienda_dashboard(current_date, current_date) #>> '{{ordenes,total}}'", "3"),
        check("FIN", "select tienda_dashboard(null, null, null, 'pendiente') #>> '{ordenes,total}'", "1"),
        check("FIN", "select tienda_dashboard(null, null, null, 'pagado') #>> '{aportes,confirmado}'", "1360.00"),
        check("FIN", f"select tienda_dashboard(null, null, null, null, '{A2}') #>> '{{aportes,confirmado}}'", "1000.00"),
        check("FIN", "select tienda_dashboard(null, null, null, null, null, '11111111-1111-1111-1111-111111111111') #>> '{ordenes,total}'", "3"),
        check("FIN", "select tienda_dashboard(null, null, null, null, null, gen_random_uuid()) #>> '{ordenes,total}'", "0"),
        ("ORD_VIEW", "select tienda_dashboard()", ("err", "permiso")),
        ("EDT", "select tienda_dashboard()", ("err", "permiso")),
        ("anon", "select tienda_dashboard()", ("err", "permission denied")),
        ("ORD_CANCEL", f"select tienda_cancelar_orden({O3}, 'No contestó')", "ok"),
        check("FIN", "select tienda_dashboard() #>> '{aportes,estimado}'", "0"),                     # cancelada: sin aporte exigible
        check("FIN", "select tienda_dashboard() #>> '{ventas_pendientes_pago}'", "0"),
        check("FIN", "select tienda_dashboard() #>> '{total_itbis}'", "684.00"),                      # excluye la cancelada
    ])


@test("20b  Reporte detallado y permiso de exportación")
def _():
    return run_scenario(FIN_SETUP + [
        check("FIN", "select jsonb_array_length(tienda_reporte())", "3"),
        check("FIN", "select string_agg(r ->> 'aporte_tipo', ',' order by r ->> 'total') from jsonb_array_elements(tienda_reporte()) r", "confirmado,confirmado,estimado"),
        check("FIN", "select jsonb_array_length(tienda_reporte(null, null, null, 'pendiente'))", "1"),
        ("FIN", "select tienda_reporte(null, null, null, null, null, null, true)", ("err", "permiso")),
        check("EXPORT", "select jsonb_array_length(tienda_reporte(null, null, null, null, null, null, true))", "3"),
        ("ORD_VIEW", "select tienda_reporte()", ("err", "permiso")),
    ])


@test("21/22  Liquidación de aportes y prevención de liquidaciones duplicadas")
def _():
    return run_scenario(FIN_SETUP + [
        check("SETTLE", "select count(*) from tienda_aportes_pendientes()", "2"),
        check("FIN", "select sum(aporte) from tienda_aportes_pendientes()", "1360.00"),
        ("ORD_VIEW", "select count(*) from tienda_aportes_pendientes()", ("err", "permiso")),
        ("FIN", f"select tienda_liquidar(array[{O1}], current_date, 'x')", ("err", "permiso")),
        ("ORD_PAY", f"select tienda_liquidar(array[{O1}], current_date, 'x')", ("err", "permiso")),
        ("SETTLE", f"select tienda_liquidar(array[{O3}], current_date, 'x')", ("err", "no es liquidable")),                       # sin pagar
        ("SETTLE", f"select tienda_liquidar(array[{O1}, {O3}], current_date, 'x')", ("err", "no es liquidable")),                 # mezcla
        ("SETTLE", f"select tienda_liquidar(array[{O1}], current_date + 1, 'x')", ("err", "fecha")),
        ("SETTLE", "select tienda_liquidar('{}', current_date, 'x')", ("err", "entre 1 y 500")),
        ("SETTLE", f"select tienda_liquidar(array[{O1}, {O2}, {O1}], current_date, 'Transferencia a la comunidad')", "ok"),     # duplicados en el arreglo se ignoran
        check("SA", "select importe_total || '|' || referencia from tienda_liquidaciones", "1360.00|Transferencia a la comunidad"),
        check("SA", "select count(*) from tienda_liquidacion_ordenes", "2"),
        ("SETTLE", f"select tienda_liquidar(array[{O1}], current_date, 'otra vez')", ("err", "no es liquidable")),                # segunda liquidación de la misma venta
        ("SETTLE", f"select tienda_liquidar(array[{O2}], current_date, 'otra vez')", ("err", "no es liquidable")),
        # También bloqueado en la tabla, aunque alguien saltara la función.
        ("service", f"insert into tienda_liquidaciones (id, fecha_entrega, importe_total) values ('99999999-9999-9999-9999-999999999999', current_date, 1)", "ok"),
        ("service", f"insert into tienda_liquidacion_ordenes values ('99999999-9999-9999-9999-999999999999', {O1}, 360)", ("err", "duplicate key")),
        check("SETTLE", "select count(*) from tienda_aportes_pendientes()", "0"),
        check("FIN", "select tienda_dashboard() #>> '{aportes,entregado}'", "1360.00"),
        check("FIN", "select tienda_dashboard() #>> '{aportes,pendiente_entrega}'", "0"),
        check("FIN", "select tienda_dashboard() #>> '{aportes,confirmado}'", "1360.00"),
        check("FIN", "select count(*) from tienda_liquidaciones where importe_total > 1", "1"),   # (la otra fila es el señuelo de arriba)
        check("FIN", "select count(*) from tienda_auditoria where accion = 'aportes.liquidados'", "1"),
        # Historial intocable desde los clientes.
        ("SETTLE", "update tienda_liquidaciones set importe_total = 1", ("err", "permission denied")),
        ("SA", "delete from tienda_liquidacion_ordenes", ("err", "permission denied")),
        ("SA", "insert into tienda_liquidaciones (fecha_entrega, importe_total) values (current_date, 5)", ("err", "permission denied")),
        ("ORD_VIEW", "select count(*) from tienda_liquidaciones", ("val", "0")),
    ])


@test("14  Reembolso de una venta con aporte ya entregado: ajuste, sin reescribir el historial")
def _():
    return run_scenario(FIN_SETUP + [
        ("SETTLE", f"select tienda_liquidar(array[{O1}, {O2}], current_date, 'Entrega 1')", "ok"),
        ("ORD_REFUND", f"select tienda_reembolsar_orden({O1}, 'Devolución de la clienta', true)", "ok"),
        check("FIN", "select count(*) from tienda_ajustes", "1"),
        check("FIN", "select importe || '|' || (liquidacion_id is not null) from tienda_ajustes", "-360.00|true"),
        check("FIN", "select importe_total from tienda_liquidaciones", "1360.00"),                       # la liquidación original no cambia
        check("FIN", "select count(*) from tienda_liquidacion_ordenes", "2"),
        check("FIN", "select tienda_dashboard() #>> '{aportes,confirmado}'", "1000.00"),                 # la reembolsada deja de ser aporte confirmado
        check("FIN", "select tienda_dashboard() #>> '{aportes,ajustes_por_reembolso}'", "-360.00"),
        check("FIN", "select string_agg(r ->> 'aporte_tipo', ',' order by r ->> 'numero') filter (where r ->> 'estado_pago' = 'reembolsado') from jsonb_array_elements(tienda_reporte()) r", "sin aporte"),
        ("SETTLE", f"select tienda_liquidar(array[{O1}], current_date, 'x')", ("err", "no es liquidable")),
        ("EXPORT", "select count(*) from tienda_ajustes", ("val", "1")),
    ]) + run_scenario(FIN_SETUP + [
        # Reembolso ANTES de entregar el aporte: no hay ajuste y la venta deja de ser liquidable.
        ("ORD_REFUND", f"select tienda_reembolsar_orden({O1}, 'Devolución', false)", "ok"),
        check("FIN", "select count(*) from tienda_ajustes", "0"),
        check("SETTLE", "select count(*) from tienda_aportes_pendientes()", "1"),
        ("SETTLE", f"select tienda_liquidar(array[{O1}], current_date, 'x')", ("err", "no es liquidable")),
    ])
