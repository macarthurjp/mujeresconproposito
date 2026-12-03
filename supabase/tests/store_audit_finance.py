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


# --- RC6 (DR-45/DR-47/DR-48/DR-49): la liquidación de RC5 por pedido (tienda_liquidar) queda sustituida por la liquidación por
# vendedor en dos pasos (preparar y confirmar) con conciliación y justificante. Las pruebas 21/22 y 14 conservan su INTENCIÓN
# (permisos, no duplicar, historial intocable, ajuste al reembolsar algo ya liquidado) adaptadas al flujo nuevo. Cambio deliberado:
# una venta pagada pero NO entregada ya no es liquidable (antes sí: hallazgo I-02 / P10).
def OP(total):
    return f"(select s.id from tienda_orden_vendedores s join tienda_ordenes o on o.id = s.orden_id where o.total = {total})"


OP1, OP2, OP3 = OP(2124), OP(2360), OP(590)
O4 = "(select id from tienda_ordenes where total = 1062)"   # CAM-001 x1: aporte 180
# RC7: la liquidación viva puede estar pendiente de validación, validada o parcialmente conciliada.
LIQ = "(select id from tienda_liquidaciones_vendedor where estado in ('preparada', 'validada', 'conciliada_parcial') and numero like 'LIQ-V%' order by preparada_at desc limit 1)"
ARCHIVO = "aaaaaaaa-0000-4000-8000-000000000001.pdf"


def preparar(ops, extra=""):
    return f"select tienda_liquidacion_preparar('{VENDEDOR}', array[{', '.join(ops)}]::uuid[]{extra})"


# RC7 (DEC-2): la valida OTRA persona (VAL), no quien la preparó (SETTLE).
VALIDAR = ("VAL", f"select tienda_liquidacion_validar({LIQ}, true)", ("val", "validada"))


def conciliar_y_justificar(importe):
    """Cobro registrado y justificado por SETTLE y validado por VAL (RC7, DEC-3: solo cuentan los cobros validados)."""
    return [
        ("SETTLE", f"select set_config('t.conc', tienda_conciliacion_registrar({LIQ}, ('{{\"fecha\":\"' || current_date || '\",\"moneda\":\"DOP\",\"importe_bruto\":{importe},\"referencia_bancaria\":\"TRF-1\"}}')::jsonb)::text, false)", "ok"),
        ("SETTLE", f"insert into storage.objects (bucket_id, name, owner, metadata) values ('tienda-justificantes', 'conciliaciones/' || current_setting('t.conc') || '/{ARCHIVO}', auth.uid(), '{{\"mimetype\":\"application/pdf\",\"size\":2048}}')", "ok"),
        ("SETTLE", f"select tienda_justificante_registrar('conciliacion', current_setting('t.conc')::uuid, 'conciliaciones/' || current_setting('t.conc') || '/{ARCHIVO}', 'extracto.pdf') is not null", ("val", "t")),
        ("VAL", "select tienda_cobro_validar(current_setting('t.conc')::uuid, true) is not null", ("val", "t")),
    ]


ENTREGAR = [("ORD_DELIVER", f"select tienda_entregar_orden({O1})", "ok"), ("ORD_DELIVER", f"select tienda_entregar_orden({O2})", "ok")]
LIQUIDAR_O1_O2 = ENTREGAR + [("SETTLE", preparar([OP1, OP2]), "ok"), VALIDAR] + conciliar_y_justificar(1360) + [("VAL", f"select tienda_liquidacion_confirmar({LIQ})", "ok")]


@test("21/22  Liquidación de aportes y prevención de liquidaciones duplicadas")
def _():
    return run_scenario(FIN_SETUP + [
        check("SETTLE", "select count(*) from tienda_aportes_pendientes()", "0"),                                   # pagadas, sin entregar: no exigibles (DR-45)
        ("SETTLE", preparar([OP1]), ("err", "no está entregada")),
    ] + ENTREGAR + [
        check("SETTLE", "select count(*) from tienda_aportes_pendientes()", "2"),
        check("FIN", "select sum(aporte) from tienda_aportes_pendientes()", "1360.00"),
        ("ORD_VIEW", "select count(*) from tienda_aportes_pendientes()", ("err", "permiso")),
        ("FIN", preparar([OP1]), ("err", "permiso")),
        ("ORD_PAY", preparar([OP1]), ("err", "permiso")),
        ("SETTLE", preparar([OP3]), ("err", "no es liquidable")),                                                   # sin pagar
        ("SETTLE", preparar([OP1, OP3]), ("err", "no es liquidable")),                                              # mezcla
        ("SETTLE", f"select tienda_liquidacion_preparar('{VENDEDOR}', '{{}}'::uuid[])", ("err", "entre 1 y 500")),
        ("SETTLE", preparar([OP1], ", current_date, current_date - 1"), ("err", "periodo")),
        ("SETTLE", f"select tienda_liquidar(array[{O1}], current_date, 'x')", ("err", "sustituida")),             # RPC de RC5 inutilizada
        ("SETTLE", preparar([OP1, OP2, OP1]), "ok"),                                                                # duplicados en el arreglo se ignoran
        check("SA", "select aporte_bruto || '|' || ajustes_aplicados || '|' || aporte_neto || '|' || estado from tienda_liquidaciones_vendedor", "1360.00|0.00|1360.00|preparada"),
        check("SA", "select count(*) from tienda_liquidacion_items where activo", "2"),
        ("SETTLE", preparar([OP1]), ("err", "ya está incluida")),                                                   # segunda liquidación de la misma venta
        ("SETTLE", preparar([OP2]), ("err", "ya está incluida")),
        # También bloqueado en la tabla, aunque alguien saltara la función.
        ("service", f"insert into tienda_liquidaciones_vendedor (id, numero, vendedor_id, aporte_bruto, aporte_neto) values ('99999999-9999-9999-9999-999999999999', 'SEÑUELO', '{VENDEDOR}', 1, 1)", "ok"),
        ("service", f"insert into tienda_liquidacion_items (liquidacion_id, orden_vendedor_id, aporte_exigible) values ('99999999-9999-9999-9999-999999999999', {OP1}, 360)", ("err", "no liquidable")),
        # RC7 (DEC-2): quien preparó no cierra ni valida, aunque tenga settle; y nadie cierra antes de la validación.
        ("SETTLE", f"select tienda_liquidacion_confirmar({LIQ})", ("err", "Doble validación")),
        ("SETTLE", f"select tienda_liquidacion_validar({LIQ}, true)", ("err", "Doble validación")),
        ("VAL", f"select tienda_liquidacion_confirmar({LIQ})", ("err", "pendiente de validación")),
        VALIDAR,
        # RC6 esperaba «conciliación»; RC7 (DEC-3): sin cobro validado queda saldo pendiente y no se cierra.
        ("VAL", f"select tienda_liquidacion_confirmar({LIQ})", ("err", "saldo pendiente")),
    ] + conciliar_y_justificar(1360) + [
        ("FIN", f"select tienda_liquidacion_confirmar({LIQ})", ("err", "permiso")),
        ("SA", f"select tienda_liquidacion_confirmar({LIQ})", ("err", "permiso explícito")),                         # RC7 (DEC-1): sin vía excepcional
        ("VAL", f"select tienda_liquidacion_confirmar({LIQ}, current_date + 1)", ("err", "futura")),
        ("VAL", f"select tienda_liquidacion_confirmar({LIQ})", "ok"),
        ("VAL", "select tienda_liquidacion_confirmar((select id from tienda_liquidaciones_vendedor where estado = 'confirmada' limit 1))", ("err", "ya está cerrada")),
        check("SETTLE", "select count(*) from tienda_aportes_pendientes()", "0"),
        check("FIN", "select tienda_dashboard() #>> '{aportes,entregado}'", "1360.00"),
        check("FIN", "select tienda_dashboard() #>> '{aportes,pendiente_entrega}'", "0"),
        check("FIN", "select tienda_dashboard() #>> '{aportes,confirmado}'", "1360.00"),
        check("FIN", "select count(*) from tienda_liquidaciones_vendedor where estado = 'confirmada'", "1"),
        check("FIN", "select count(*) from tienda_auditoria where accion = 'liquidacion.confirmada'", "1"),
        # Historial intocable desde los clientes.
        ("SETTLE", "update tienda_liquidaciones_vendedor set aporte_neto = 1", ("err", "permission denied")),
        ("SA", "delete from tienda_liquidacion_items", ("err", "permission denied")),
        ("SA", f"insert into tienda_liquidaciones_vendedor (numero, vendedor_id, aporte_bruto, aporte_neto) values ('X', '{VENDEDOR}', 5, 5)", ("err", "permission denied")),
        ("service", "delete from tienda_liquidaciones_vendedor", ("err", "no se elimina")),                         # ni siquiera service_role
        ("ORD_VIEW", "select count(*) from tienda_liquidaciones_vendedor", ("val", "0")),
    ])


@test("14  Reembolso de una venta con aporte ya entregado: ajuste, sin reescribir el historial")
def _():
    return run_scenario(FIN_SETUP + LIQUIDAR_O1_O2 + [
        ("ORD_REFUND", f"select tienda_reembolsar_orden({O1}, 'Devolución de la clienta', true)", "ok"),
        check("FIN", "select count(*) from tienda_ajustes_vendedor", "1"),
        check("FIN", "select importe || '|' || tipo || '|' || (liquidacion_origen_id is not null) from tienda_ajustes_vendedor", "360.00|credito_vendedor|true"),
        check("FIN", "select aporte_neto from tienda_liquidaciones_vendedor where estado = 'confirmada'", "1360.00"),   # la liquidación original no cambia
        check("FIN", "select count(*) from tienda_liquidacion_items where activo", "2"),
        check("FIN", "select tienda_dashboard() #>> '{aportes,confirmado}'", "1000.00"),                 # la reembolsada deja de ser aporte vigente
        check("FIN", "select tienda_dashboard() #>> '{aportes,ajustes_por_reembolso}'", "-360.00"),
        check("FIN", "select tienda_dashboard() #>> '{aportes,saldo_favor_vendedores}'", "360.00"),
        check("FIN", "select string_agg(r ->> 'aporte_tipo', ',' order by r ->> 'numero') filter (where r ->> 'estado_pago' = 'reembolsado') from jsonb_array_elements(tienda_reporte()) r", "sin aporte"),
        ("SETTLE", preparar([OP1]), ("err", "no es liquidable")),
        ("EXPORT", "select count(*) from tienda_ajustes_vendedor", ("val", "1")),
        # RC6 (DR-46): el crédito se compensa en la siguiente liquidación del MISMO vendedor, parcialmente si no alcanza.
        crear("clave-fin-0004", BUYER, items((V1, 1))),                                                      # 900 neto, aporte 180
        ("ORD_PAY", f"select tienda_confirmar_pago({O4})", "ok"),
        ("ORD_DELIVER", f"select tienda_entregar_orden({O4})", "ok"),
        ("SETTLE", preparar([OP(1062)]), "ok"),
        # RC8-06: sin compensación automática al preparar; el crédito (360) se aplica con un ajuste autorizado por otra persona.
        check("FIN", f"select aporte_bruto || '|' || ajustes_aplicados || '|' || aporte_neto from tienda_liquidaciones_vendedor where id = {LIQ}", "180.00|0.00|180.00"),
        VALIDAR,
        ("SETTLE", f"select set_config('t.rc', tienda_regularizacion_proponer({LIQ}, 'credito_aplicado', 180, 'Aplicación del crédito por el reembolso anterior')::text, false) is not null", ("val", "t")),
        ("SETTLE", "select tienda_regularizacion_resolver(current_setting('t.rc')::uuid, true)", ("err", "quien propone")),
        ("VAL", "select tienda_regularizacion_resolver(current_setting('t.rc')::uuid, true) ->> 'pendiente'", ("val", "0.00")),
        check("FIN", "select a.importe - (select sum(x.importe) from tienda_ajuste_aplicaciones x where x.ajuste_id = a.id and x.activo) from tienda_ajustes_vendedor a", "180.00"),
        ("VAL", f"select tienda_liquidacion_confirmar({LIQ})", "ok"),                                            # cubierta por el crédito aplicado
        check("FIN", "select tienda_dashboard() #>> '{aportes,saldo_favor_vendedores}'", "180.00"),
    ]) + run_scenario(FIN_SETUP + [
        # Reembolso ANTES de liquidar: reduce lo exigible (sin crédito) y la venta deja de ser liquidable.
        ("ORD_REFUND", f"select tienda_reembolsar_orden({O1}, 'Devolución', false)", "ok"),
        check("FIN", "select count(*) from tienda_ajustes_vendedor where tipo = 'credito_vendedor'", "0"),
        check("FIN", "select importe from tienda_ajustes_vendedor where tipo = 'reduccion_exigible'", "360.00"),
        ("ORD_DELIVER", f"select tienda_entregar_orden({O2})", "ok"),
        check("SETTLE", "select count(*) from tienda_aportes_pendientes()", "1"),
        ("SETTLE", preparar([OP1]), ("err", "no es liquidable")),
    ])
