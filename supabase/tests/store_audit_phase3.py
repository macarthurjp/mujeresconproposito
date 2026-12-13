# Fase 3 · Lote 3A: vencimiento de reservas (DR-06). Se carga desde store_audit.py y comparte su espacio de nombres.
# Las pruebas usan fechas controladas (p_ahora / reserva_vence_at); nunca esperan 72 h reales.
PH3 = lambda n: BUYER.replace("+1 809 555 0100", f"+1 809 556 {n:04d}")
PAST = "update tienda_ordenes set reserva_vence_at = now() - interval '1 hour'"   # lo ejecuta 'service' (bypass RLS)
VA = f"select cantidad || '/' || reservada from tienda_variantes where id = '{V1}'"


@test("P3-1  Reserva de 72 h por defecto, calculada por el servidor")
def _():
    return run_scenario(SHOP + [
        crear("clave-p3-def1", PH3(1), items((V1, 3))),
        ("service", "select round(extract(epoch from (reserva_vence_at - created_at)) / 3600)::int from tienda_ordenes", ("val", "72")),
        ("service", "select reserva_horas from tienda_config", ("val", "72")),
        ("anon", "select tienda_publica_config() ->> 'reserva_horas'", ("val", "72")),
        ("anon", f"select (select count(*) from tienda_ordenes)", ("err", "permission denied")),
    ])


@test("P3-2  Plazo configurable: solo afecta órdenes nuevas; valores inválidos y roles sin permiso rechazados")
def _():
    return run_scenario(SHOP + [
        crear("clave-p3-cfg1", PH3(2), items((V1, 1))),
        ("PRM", "update tienda_config set reserva_horas = 24", "ok"),
        ("PRM", "update tienda_config set reserva_horas = 0", ("err", "violates")),
        ("PRM", "update tienda_config set reserva_horas = 721", ("err", "violates")),
        ("ORD_VIEW", "update tienda_config set reserva_horas = 5", "ok"),   # RLS: sin permiso no actualiza ninguna fila (se comprueba abajo que sigue en 24)
        ("service", "select reserva_horas from tienda_config", ("val", "24")),
        crear("clave-p3-cfg2", PH3(3), items((V1, 1))),
        ("service", "select string_agg(round(extract(epoch from (reserva_vence_at - created_at)) / 3600)::int::text, ',' order by numero) from tienda_ordenes", ("val", "72,24")),
    ])


@test("P3-3  Prórroga: permisos, validaciones, historial completo")
def _():
    return run_scenario(SHOP + [
        crear("clave-p3-pro1", PH3(4), items((V1, 2))),
        ("ORD_VIEW", f"select tienda_prorrogar_reserva({OID}, 24, 'cliente pidió tiempo')", ("err", "permiso")),
        ("ORD_PAY", f"select tienda_prorrogar_reserva({OID}, 24, 'cliente pidió tiempo')", ("err", "permiso")),
        ("VWR", f"select tienda_prorrogar_reserva({OID}, 24, 'cliente pidió tiempo')", ("err", "permiso")),
        ("anon", f"select tienda_prorrogar_reserva({OID}, 24, 'cliente pidió tiempo')", ("err", "permission denied")),
        ("ORD_STATUS", f"select tienda_prorrogar_reserva({OID}, 0, 'cliente pidió tiempo')", ("err", "1 a 720")),
        ("ORD_STATUS", f"select tienda_prorrogar_reserva({OID}, 721, 'cliente pidió tiempo')", ("err", "1 a 720")),
        ("ORD_STATUS", f"select tienda_prorrogar_reserva({OID}, 24, '  ')", ("err", "motivo")),
        ("ORD_STATUS", f"select tienda_prorrogar_reserva({OID}, 700, 'demasiado')", ("err", "720")),
        ("ORD_STATUS", f"select tienda_prorrogar_reserva({OID}, 24, 'cliente pidió tiempo')", "ok"),
        ("service", "select round(extract(epoch from (reserva_vence_at - created_at)) / 3600)::int from tienda_ordenes", ("val", "96")),
        ("ORD_VIEW", "select count(*) from tienda_reserva_prorrogas", ("val", "1")),
        ("service", "select round(extract(epoch from (nueva - anterior)) / 3600)::int || '|' || motivo || '|' || (created_by is not null)::text from tienda_reserva_prorrogas",
         ("val", "24|cliente pidió tiempo|true")),
        ("service", "select count(*) from tienda_auditoria where accion = 'orden.reserva_prorrogada'", ("val", "1")),
        ("anon", "select count(*) from tienda_reserva_prorrogas", ("err", "permission denied")),
        ("ORD_STATUS", "insert into tienda_reserva_prorrogas (orden_id, anterior, nueva, motivo) select id, now(), now() + interval '1 day', 'directo' from tienda_ordenes", ("err", "permission denied")),
        ("ORD_VIEW", f"select jsonb_array_length(tienda_orden_admin({OID}) -> 'prorrogas')", ("val", "1")),
    ])


@test("P3-4  Expiración: libera inventario, conserva la orden, es idempotente y solo la ejecuta el servicio")
def _():
    return run_scenario(SHOP + [
        crear("clave-p3-exp1", PH3(5), items((V1, 4), (V3, 2))),
        ("service", f"select tienda_expirar_reservas()", ("val", "0")),                      # aún vigente
        ("service", PAST, "ok"),
        ("SA", "select tienda_expirar_reservas()", ("err", "permission denied")),
        ("anon", "select tienda_expirar_reservas()", ("err", "permission denied")),
        ("service", "select tienda_expirar_reservas()", ("val", "1")),
        ("service", "select tienda_expirar_reservas()", ("val", "0")),                       # re-ejecución: nada que hacer
        ("service", VA, ("val", "10/0")),                                                    # liberó lo reservado y no tocó existencias
        ("service", "select cantidad || '/' || reservada from tienda_variantes where id = '" + V3 + "'", ("val", "5/0")),
        ("service", "select estado || '|' || estado_pago || '|' || (expirada_at is not null)::text || '|' || cancelacion_motivo from tienda_ordenes", ("val", "expirada|pendiente|true|Reserva vencida")),
        ("service", "select count(*) from tienda_orden_lineas", ("val", "2")),               # historial conservado
        ("service", "select count(*) from tienda_auditoria where accion = 'orden.reserva_expirada'", ("val", "1")),
        ("service", "select count(*) from tienda_notificaciones", ("val", "1")),             # la notificación al comprador sigue ahí
    ])


@test("P3-5  Una orden pagada nunca expira; una expirada no se puede pagar, cancelar, prorrogar ni entregar")
def _():
    return run_scenario(SHOP + [
        crear("clave-p3-pag1", PH3(6), items((V1, 2))),
        ("ORD_PAY", f"select tienda_confirmar_pago({OID}, 'ref')", "ok"),
        ("service", PAST, "ok"),
        ("service", "select tienda_expirar_reservas()", ("val", "0")),
        ("service", "select estado || '|' || estado_pago from tienda_ordenes", ("val", "recibida|pagado")),
        ("service", VA, ("val", "8/0")),
    ]) + run_scenario(SHOP + [
        crear("clave-p3-pag2", PH3(7), items((V1, 2))),
        ("service", PAST, "ok"),
        ("service", "select tienda_expirar_reservas()", ("val", "1")),
        ("ORD_PAY", f"select tienda_confirmar_pago({OID}, 'ref')", ("err", "expiró")),
        ("ORD_PAY", f"select tienda_confirmar_pago({OID}, 'ref')", ("err", "expiró")),  # RC7 (DEC-1): el SA ya no confirma pagos sin autorización
        ("ORD_CANCEL", f"select tienda_cancelar_orden({OID}, 'x')", ("err", "expiró")),
        ("ORD_STATUS", f"select tienda_prorrogar_reserva({OID}, 24, 'tarde')", ("err", "expiró")),
        ("ORD_STATUS", f"select tienda_cambiar_estado({OID}, 'en_proceso')", ("err", "recibida")),
        ("ORD_DELIVER", f"select tienda_entregar_orden({OID})", ("err", "pago confirmado")),
        ("ORD_REFUND", f"select tienda_reembolsar_orden({OID}, 'x', true)", ("err", "Solo se reembolsan")),
        ("service", "update tienda_ordenes set estado_pago = 'pagado'", ("err", "tienda_orden_expirada_sin_pago")),   # ni por la puerta de atrás
        ("service", VA, ("val", "10/0")),
        # Nueva orden con inventario y precios vigentes tras la expiración
        crear("clave-p3-pag3", PH3(8), items((V1, 10))),
        ("service", VA, ("val", "10/10")),
    ])


@test("P3-6  Orden ya vencida pero aún no liberada: no se puede prorrogar; el pago directo sigue permitido hasta que corra la tarea")
def _():
    return run_scenario(SHOP + [
        crear("clave-p3-ven1", PH3(9), items((V1, 2))),
        ("service", PAST, "ok"),
        ("ORD_STATUS", f"select tienda_prorrogar_reserva({OID}, 24, 'tarde')", ("err", "ya venció")),
        ("ORD_PAY", f"select tienda_confirmar_pago({OID}, 'cobrado a tiempo')", "ok"),   # el dinero ya entró: se respeta
        ("service", "select tienda_expirar_reservas()", ("val", "0")),
    ])


@test("P3-7  Finanzas e indicadores: las expiradas no suman ventas pendientes ni aportes; el historial se conserva")
def _():
    return run_scenario(SHOP + [
        crear("clave-p3-fin1", PH3(10), items((V1, 2))),
        crear("clave-p3-fin2", PH3(11), items((V3, 1))),
        ("SA", "select (tienda_dashboard() ->> 'ventas_pendientes_pago')::numeric > 0", ("val", "t")),
        ("service", "update tienda_ordenes set reserva_vence_at = now() - interval '1 hour' where numero = (select numero from tienda_ordenes order by numero limit 1)", "ok"),
        ("service", "select tienda_expirar_reservas()", ("val", "1")),
        ("SA", "select tienda_dashboard() -> 'ordenes' ->> 'expiradas'", ("val", "1")),
        ("SA", "select (tienda_dashboard() ->> 'ventas_pendientes_pago')::numeric = (select total from tienda_ordenes where estado = 'recibida')", ("val", "t")),
        ("SA", "select (tienda_dashboard() -> 'aportes' ->> 'estimado')::numeric = (select aporte_total from tienda_ordenes where estado = 'recibida')", ("val", "t")),
        ("SA", "select (tienda_dashboard() -> 'aportes' ->> 'confirmado')::numeric", ("val", "0")),
        ("SA", "select jsonb_array_length(tienda_reporte())", ("val", "2")),
        ("SA", "select (r ->> 'aporte') || '|' || (r ->> 'aporte_tipo') from jsonb_array_elements(tienda_reporte()) r where r ->> 'estado' = 'expirada'", ("val", "0|sin aporte")),
        ("SA", "select count(*) from tienda_aportes_pendientes()", ("val", "0")),
        ("SA", "select count(*) from tienda_ordenes where estado = 'expirada'", ("val", "1")),
    ])


@test("P3-8  Indicadores de reservas y vista pública de la orden")
def _():
    return run_scenario(SHOP + [
        crear("clave-p3-res1", PH3(12), items((V1, 1))),
        crear("clave-p3-res2", PH3(13), items((V1, 1))),
        crear("clave-p3-res3", PH3(14), items((V1, 1))),
        ("service", "update tienda_ordenes set reserva_vence_at = now() + interval '5 hours' where numero = (select numero from tienda_ordenes order by numero limit 1)", "ok"),
        ("service", "update tienda_ordenes set reserva_vence_at = now() - interval '1 hour' where numero = (select numero from tienda_ordenes order by numero desc limit 1)", "ok"),
        ("ORD_VIEW", "select tienda_reservas_resumen() ->> 'activas'", ("val", "2")),
        ("ORD_VIEW", "select tienda_reservas_resumen() ->> 'proximas'", ("val", "1")),
        ("ORD_VIEW", "select tienda_reservas_resumen() ->> 'vencidas_sin_liberar'", ("val", "1")),
        ("FIN", "select tienda_reservas_resumen() ->> 'activas'", ("err", "permiso")),
        ("anon", "select tienda_reservas_resumen()", ("err", "permission denied")),
        ("service", "select tienda_expirar_reservas()", ("val", "1")),
        ("ORD_VIEW", "select tienda_reservas_resumen() ->> 'expiradas'", ("val", "1")),
        # El comprador ve el vencimiento solo mientras la reserva está viva (el token se lee como service y se usa como anon)
        ("service", "select set_config('app.tok', (select numero || ':' || token_publico from tienda_ordenes where estado = 'expirada'), true)", "ok"),
        ("anon", "select tienda_orden_publica(split_part(current_setting('app.tok'), ':', 1), split_part(current_setting('app.tok'), ':', 2)) ->> 'estado'", ("val", "expirada")),
        ("anon", "select (tienda_orden_publica(split_part(current_setting('app.tok'), ':', 1), split_part(current_setting('app.tok'), ':', 2)) ->> 'reserva_vence_at') is null", ("val", "t")),
        ("service", "select set_config('app.tok2', (select numero || ':' || token_publico from tienda_ordenes where estado = 'recibida' order by numero limit 1), true)", "ok"),
        ("anon", "select (tienda_orden_publica(split_part(current_setting('app.tok2'), ':', 1), split_part(current_setting('app.tok2'), ':', 2)) ->> 'reserva_vence_at') is not null", ("val", "t")),
    ])


def _commit_shop(orders):
    setup()
    sql = ["\\set ON_ERROR_STOP 1", "begin;"] + [stmt.rstrip(";") + ";" for _, stmt, _e in SHOP]
    sql += [f"select tienda_crear_orden('{k}', '{b}'::jsonb, '{it}'::jsonb);" for k, b, it in orders] + ["commit;"]
    return psql("\n".join(sql))


def _as(role, claims, stmt):
    return (f"select set_config('request.jwt.claims', '{claims}', false);\nset role {role};\n{stmt}\n")


def _threads(jobs):
    import threading
    outs = [None] * len(jobs)

    def run(i, script):
        outs[i] = psql(script)
    ts = [threading.Thread(target=run, args=(i, s)) for i, s in enumerate(jobs)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    return outs


SA_CLAIMS = lambda: f'{{"sub":"{U["SA"]}","role":"authenticated"}}'
SVC = '{"role":"service_role"}'


@test("P3-9  Concurrencia: pago contra expiración (varias rondas) deja siempre un estado coherente")
def _():
    results = []
    for rnd in range(4):
        out = _commit_shop([(f"clave-p3-c{rnd}", PH3(20 + rnd), items((V1, 4)))])
        if "ERROR" in out:
            return [(False, "preparación: " + out[:200])]
        psql(PAST + ";")
        jobs = [_as("authenticated", SA_CLAIMS(), "select 'R' || tienda_confirmar_pago((select id from tienda_ordenes limit 1), 'x');"),
                _as("service_role", SVC, "select 'E' || tienda_expirar_reservas();"),
                _as("service_role", SVC, "select 'E' || tienda_expirar_reservas();")]
        outs = _threads(jobs)
        state = psql(f"select estado || '|' || estado_pago || '|' || (select cantidad || '/' || reservada from tienda_variantes where id = '{V1}') from tienda_ordenes;").strip()
        pay_ok = any(l.startswith("R") for l in outs[0].splitlines())
        expired = sum(int(l[1:]) for o in outs[1:] for l in o.splitlines() if l.startswith("E") and l[1:].isdigit())
        valid = (state == "recibida|pagado|6/0" and pay_ok and expired == 0) or (state == "expirada|pendiente|10/0" and not pay_ok and expired == 1)
        results.append((valid, f"ronda {rnd}: estado {state}; pago_ok={pay_ok}; expiradas={expired}"))
    psql(RESET_TABLES)
    return results


@test("P3-10  Concurrencia: cancelación contra expiración y expiraciones simultáneas sin doble liberación")
def _():
    results = []
    out = _commit_shop([(f"clave-p3-x{n}", PH3(40 + n), items((V1, 1))) for n in range(5)])
    if "ERROR" in out:
        return [(False, "preparación: " + out[:200])]
    psql(PAST + ";")
    jobs = [_as("service_role", SVC, "select 'E' || tienda_expirar_reservas();") for _ in range(4)]
    outs = _threads(jobs)
    total = sum(int(l[1:]) for o in outs for l in o.splitlines() if l.startswith("E") and l[1:].isdigit())
    state = psql(f"select (select count(*) from tienda_ordenes where estado = 'expirada') || '|' || (select cantidad || '/' || reservada from tienda_variantes where id = '{V1}') || '|' || (select count(*) from tienda_auditoria where accion = 'orden.reserva_expirada');").strip()
    results.append((total == 5 and state == "5|10/0|5", f"4 ejecuciones simultáneas: expiradas={total}; estado={state} (esperado 5 | 5|10/0|5)"))
    out = _commit_shop([("clave-p3-cx", PH3(60), items((V1, 3)))])
    psql(PAST + ";")
    jobs = [_as("authenticated", SA_CLAIMS(), "select 'C' || tienda_cancelar_orden((select id from tienda_ordenes limit 1), 'x');"),
            _as("service_role", SVC, "select 'E' || tienda_expirar_reservas();")]
    outs = _threads(jobs)
    state = psql(f"select estado || '|' || (select cantidad || '/' || reservada from tienda_variantes where id = '{V1}') from tienda_ordenes;").strip()
    results.append((state in ("cancelada|10/0", "expirada|10/0"), f"cancelación vs expiración: {state} (en ambos casos el inventario debe quedar 10/0, liberado una sola vez)"))
    psql(RESET_TABLES)
    return results
