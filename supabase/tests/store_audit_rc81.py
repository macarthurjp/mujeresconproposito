# RC8.1 · Autorización financiera granular explícita para superadministradoras (pruebas obligatorias 1-16 de la directiva RC8.1).
# Se carga desde store_audit.py después de store_audit_rc7.py (comparte U, SUPERADMINS = {SA, SA2, SA3}, R7_BASE y ayudas).
# Regla: ser superadministradora NO concede ninguna clave financiera; solo un permiso explícito concedido por OTRA persona.

R81_FIN = "array['store_orders.confirm_payment','store_finance.refund','store_finance.prepare','store_finance.settle','store_finance.receipts','store_finance.export']"


def r81_conceder(quien, a_quien, claves, motivo="Responsable financiera designada (RC8.1)"):
    js = "{" + ",".join(f'"{k}": true' for k in claves) + "}"
    return (quien, f"select admin_guardar_excepciones('{U[a_quien]}', '{js}'::jsonb, '{motivo}')", "ok")


def r81_fin_efectivos(quien):
    return f"select coalesce(string_agg(permission_key, ',' order by permission_key), '') from admin_current_module_permissions() where allowed and admin_es_permiso_financiero(permission_key)"


def r81_pagado_entregado(clave):
    op = R6_OPV(clave, "V0001")
    return [r7_pedido_x9(clave), ("FINX", f"select tienda_op_confirmar_pago({op})", "ok"), ("FINX", f"select tienda_op_entregar({op})", "ok")]


@test("RC81-01  Superadministradora SIN permiso financiero explícito: acceso denegado a toda operación financiera")
def _():
    if r7_sin_roles_centrales(): return r7_sin_roles_centrales()
    op = R6_OPV("a01", "V0001"); liq = R6_LIQ("V0001")
    return r6_run(R7_BASE + [r7_pedido_x9("a01"),
        ("SA", f"select tienda_op_confirmar_pago({op})", ("err", "permiso")),
        ("FINX", f"select tienda_op_confirmar_pago({op})", "ok"), ("FINX", f"select tienda_op_entregar({op})", "ok"),
        ("SA", f"select tienda_liquidacion_preparar('{R6_VA}', array[{op}])", ("err", "permiso explícito")),
        ("SA", f"select tienda_reembolsar_total({op}, 'Prueba RC8.1', 'sin_devolucion')", ("err", "permiso explícito")),
        ("PREP", f"select tienda_liquidacion_preparar('{R6_VA}', array[{op}])", "ok"),
        ("SA", f"select tienda_liquidacion_validar({liq}, true)", ("err", "permiso explícito")),
        ("SA", "select tienda_reporte(p_para_exportar => true)", ("err", "permiso")),
        check("SA", r81_fin_efectivos("SA"), ""),
    ])


@test("RC81-02  Superadministradora con permiso explícito de PREPARACIÓN (concedido por otra): prepara; no valida")
def _():
    if r7_sin_roles_centrales(): return r7_sin_roles_centrales()
    op = R6_OPV("a02", "V0001"); liq = R6_LIQ("V0001")
    return r6_run(R7_BASE + r81_pagado_entregado("a02") + [
        r81_conceder("SA2", "SA", ["store_finance.prepare"]),
        check("SA", r81_fin_efectivos("SA"), "store_finance.prepare"),
        ("SA", f"select tienda_liquidacion_preparar('{R6_VA}', array[{op}]) is not null", ("val", "t")),
        ("SA", f"select tienda_liquidacion_validar({liq}, true)", ("err", "permiso explícito")),
        check("FINX", f"select preparada_por from tienda_liquidaciones_vendedor where id = {liq}", U["SA"]),
    ])


@test("RC81-03  Superadministradora con permiso explícito de APROBACIÓN: valida y cierra operaciones AJENAS")
def _():
    if r7_sin_roles_centrales(): return r7_sin_roles_centrales()
    op = R6_OPV("a03", "V0001"); liq = R6_LIQ("V0001")
    return r6_run(R7_BASE + r81_pagado_entregado("a03") + [
        r81_conceder("SA3", "SA2", ["store_finance.settle", "store_finance.receipts"]),
        ("PREP", f"select tienda_liquidacion_preparar('{R6_VA}', array[{op}])", "ok"),
        ("SA2", f"select tienda_liquidacion_validar({liq}, true)", ("val", "validada")),
    ] + r6_conciliar(liq, '{"fecha":"2026-12-01","importe_bruto":10000,"referencia_bancaria":"A03"}', archivo="aaaaaaaa-0000-4000-8000-0000000081a3", quien="FINX", validador="SA2") + [
        ("SA2", f"select tienda_liquidacion_confirmar({liq})", "ok"),
        check("FINX", f"select preparada_por || '|' || validada_por || '|' || confirmada_por from tienda_liquidaciones_vendedor where id = {R6_LIQ('V0001', 'confirmada')}",
              f"{U['PREP']}|{U['SA2']}|{U['SA2']}"),
    ])


@test("RC81-04  Autoasignación DIRECTA denegada (RPC, API directa, cuenta normal y superadministradora)")
def _():
    if r7_sin_roles_centrales(): return r7_sin_roles_centrales()
    return r6_run(R7_BASE + [
        ("SA", f"select admin_guardar_excepciones('{U['SA']}', '{{\"store_finance.settle\": true}}'::jsonb)", ("err", "tus propios permisos")),
        ("SA", f"insert into admin_user_permission_overrides (user_id, permission_key, allowed) values ('{U['SA']}', 'store_finance.settle', true)", ("err", "concederte")),
        ("SA", "select admin_save_user_overrides(auth.uid(), '{\"store_finance.settle\": true}'::jsonb)", ("err", "tus propios permisos")),
        ("NUEVA", f"insert into admin_user_permission_overrides (user_id, permission_key, allowed) values ('{U['NUEVA']}', 'store_finance.prepare', true)", ("err", "concederte")),
        ("NUEVA", "select admin_guardar_excepciones(auth.uid(), '{\"store_finance.prepare\": true}'::jsonb)", ("err", "Super Admin")),
        check("SA", r81_fin_efectivos("SA"), ""),
    ])


@test("RC81-05  Autoasignación INDIRECTA denegada (rol propio, asignarse un rol financiero, reasignar filas ajenas)")
def _():
    if r7_sin_roles_centrales(): return r7_sin_roles_centrales()
    me = U["SA"]
    return r6_run(R7_BASE + [
        ("SA", "insert into admin_roles (name) values ('RC81 financiero')", "ok"),
        ("SA", "insert into admin_role_permissions select id, 'store_finance.settle' from admin_roles where name = 'RC81 financiero'", "ok"),   # aún de nadie
        ("SA", f"insert into admin_role_assignments (user_id, role_id) select '{me}', id from admin_roles where name = 'RC81 financiero'", ("err", "asignarte")),
        # Fila ajena con un rol financiero: se la asigna a otra persona (permitido) e intenta quedársela (rechazado).
        ("SA", f"insert into admin_role_assignments (user_id, role_id) select '{U['NUEVA']}', id from admin_roles where name = 'RC81 financiero'", "ok"),
        ("SA", f"update admin_role_assignments set user_id = '{me}' where user_id = '{U['NUEVA']}'", ("err", "asignarte")),
        ("SA", "insert into admin_roles (name) values ('RC81 propio')", "ok"),
        ("SA", f"insert into admin_role_assignments (user_id, role_id) select '{me}', id from admin_roles where name = 'RC81 propio'", "ok"),   # sin claves financieras
        ("SA", "insert into admin_role_permissions select id, 'store_finance.prepare' from admin_roles where name = 'RC81 propio'", ("err", "tienes asignado")),
        ("SA", "select admin_guardar_permisos_rol((select id from admin_roles where name = 'RC81 propio'), array['store_finance.prepare'], 'indirecta')", ("err", "tienes asignado")),
        ("SA", f"update admin_role_assignments set role_id = (select id from admin_roles where name = 'RC81 financiero') where user_id = '{me}'", ("err", "asignarte")),
        ("SA", f"update admin_role_permissions set role_id = (select id from admin_roles where name = 'RC81 propio') where permission_key = 'store_finance.settle' and role_id = (select id from admin_roles where name = 'RC81 financiero')", ("err", "tienes asignado")),
        # Reasignar a sí misma filas que pertenecen a otra persona.
        r81_conceder("SA2", "SA3", ["store_finance.settle"]),
        ("SA", f"update admin_user_permission_overrides set user_id = '{me}' where user_id = '{U['SA3']}'", ("err", "concederte")),
        check("SA", r81_fin_efectivos("SA"), ""),
    ])


@test("RC81-06  Escalada por roles o permisos heredados denegada (RPC heredadas, grupos, ascenso, rol de solo lectura)")
def _():
    if r7_sin_roles_centrales(): return r7_sin_roles_centrales()
    return r6_run(R7_BASE + [
        # RPC heredada de la app publicada: nunca toca claves de la tienda.
        ("SA", "insert into admin_roles (name) values ('RC81 heredado')", "ok"),
        ("SA", "select admin_save_role_permissions((select id from admin_roles where name = 'RC81 heredado'), array['events.view', 'store_finance.settle'])", "ok"),
        check("SA", "select string_agg(permission_key, ',') from admin_role_permissions where role_id = (select id from admin_roles where name = 'RC81 heredado')", "events.view"),
        # Grupos heredados y la propia superadministración: ninguna clave financiera.
        ("service", f"update user_roles set permissions = array['admin','editor','finance'] where user_id = '{U['SA']}'", "ok"),
        check("SA", r81_fin_efectivos("SA"), ""),
        # Ascender a superadministradora a una cuenta sin claves no le da ninguna.
        ("service", f"update user_roles set is_super_admin = true where user_id = '{U['NUEVA']}'", "ok"),
        check("NUEVA", r81_fin_efectivos("NUEVA"), ""),
        # Rol de solo lectura: no opera aunque se le permita una clave de acción.
        ("SA", f"select admin_guardar_excepciones('{U['FVIEW']}', '{{\"store_finance.prepare\": true}}'::jsonb)", "ok"),
        ("service", f"update admin_roles set view_only = true where id = (select role_id from admin_role_assignments where user_id = '{U['FVIEW']}')", "ok"),
        check("FVIEW", r81_fin_efectivos("FVIEW"), ""),
        # Superadministradora: sus permisos NO financieros siguen protegidos.
        ("SA2", f"select admin_guardar_excepciones('{U['SA']}', '{{\"events.delete\": false}}'::jsonb)", ("err", "solo admiten permisos financieros")),
        ("SA2", f"select admin_guardar_excepciones('{U['SA']}', '{{\"store_finance.prepare\": true, \"events.delete\": false}}'::jsonb)", ("err", "solo admiten permisos financieros")),
        ("SA", "select admin_assign_role('sa2@test.local', (select id from admin_roles where name = 'RC81 heredado'))", ("err", "rol protegido")),
    ])


@test("RC81-07  Autoaprobación denegada aunque la superadministradora tenga preparar Y aprobar")
def _():
    if r7_sin_roles_centrales(): return r7_sin_roles_centrales()
    op = R6_OPV("a07", "V0001"); liq = R6_LIQ("V0001")
    return r6_run(R7_BASE + r81_pagado_entregado("a07") + [
        r81_conceder("SA2", "SA", ["store_finance.prepare", "store_finance.settle", "store_finance.receipts"]),
        ("SA", f"select tienda_liquidacion_preparar('{R6_VA}', array[{op}])", "ok"),
        ("SA", f"select tienda_liquidacion_validar({liq}, true)", ("err", "Doble validación")),
        ("SA", f"select tienda_liquidacion_devolver({liq}, 'Me devuelvo mi propia liquidación')", ("err", "Doble validación")),
        ("VALX", f"select tienda_liquidacion_validar({liq}, true)", ("val", "validada")),
        ("SA", f"select set_config('t.c07', tienda_conciliacion_registrar({liq}, '{{\"fecha\":\"2026-12-01\",\"importe_bruto\":9000,\"referencia_bancaria\":\"A07\"}}'::jsonb)::text, false) is not null", ("val", "t")),
        ("SA", "select tienda_cobro_validar(current_setting('t.c07')::uuid, true)", ("err", "quien registró")),
        ("SA", f"select set_config('t.r07', tienda_regularizacion_proponer({liq}, 'diferencia', 500, 'Diferencia acordada por escrito con el vendedor')::text, false) is not null", ("val", "t")),
        ("SA", "select tienda_regularizacion_resolver(current_setting('t.r07')::uuid, true)", ("err", "quien propone")),
        ("SA", f"select tienda_liquidacion_confirmar({liq})", ("err", "Doble validación")),
    ])


@test("RC81-08  Doble validación por dos personas distintas autorizadas (dos superadministradoras): ciclo completo permitido")
def _():
    if r7_sin_roles_centrales(): return r7_sin_roles_centrales()
    op = R6_OPV("a08", "V0001"); liq = R6_LIQ("V0001")
    return r6_run(R7_BASE + r81_pagado_entregado("a08") + [
        r81_conceder("SA2", "SA", ["store_finance.prepare", "store_finance.receipts"]),
        r81_conceder("SA3", "SA2", ["store_finance.settle", "store_finance.receipts"]),
        ("SA", f"select tienda_liquidacion_preparar('{R6_VA}', array[{op}])", "ok"),
        ("SA2", f"select tienda_liquidacion_validar({liq}, true)", ("val", "validada")),
    ] + r6_conciliar(liq, '{"fecha":"2026-12-01","importe_bruto":10000,"referencia_bancaria":"A08"}', archivo="aaaaaaaa-0000-4000-8000-0000000081a8", quien="SA", validador="SA2") + [
        ("SA2", f"select tienda_liquidacion_confirmar({liq})", "ok"),
        check("FINX", f"select estado || '|' || doble_validacion || '|' || (preparada_por <> validada_por) from tienda_liquidaciones_vendedor where id = {R6_LIQ('V0001', 'confirmada')}", "confirmada|true|true"),
    ])


@test("RC81-09  Intentos de eludir controles por API o RPC: denegados (funciones internas, escritura directa, parámetros manipulados)")
def _():
    if r7_sin_roles_centrales(): return r7_sin_roles_centrales()
    op = R6_OPV("a09", "V0001"); liq = R6_LIQ("V0001")
    return r6_run(R7_BASE + r81_pagado_entregado("a09") + [
        ("PREP", f"select tienda_liquidacion_preparar('{R6_VA}', array[{op}])", "ok"),
        ("SA", f"select admin_permiso_financiero_vigente('{U['SA']}', 'store_finance.settle')", ("err", "permission denied")),
        ("SA", f"select admin_user_has_permission('{U['SA']}', 'store_finance', 'settle')", ("err", "permission denied")),
        ("SA", f"select tienda_liquidacion_saldo({liq})", ("err", "permission denied")),
        ("SA", f"select tienda_liquidacion_confirmar({liq}, null, 'Motivo excepcional muy largo y detallado del superadministrador')", ("err", "permiso explícito")),
        ("SA", f"update tienda_liquidaciones_vendedor set estado = 'validada', validada_por = auth.uid(), validada_at = now() where id = {liq}", ("err", "permission denied")),
        ("SA", f"insert into tienda_conciliaciones (liquidacion_id, fecha, moneda, importe_bruto) values ({liq}, current_date, 'DOP', 1)", ("err", "permission denied")),
        ("anon", f"select admin_guardar_excepciones('{U['SA']}', '{{\"store_finance.settle\": true}}'::jsonb)", ("err", "permission denied")),
        ("FINX", f"select admin_guardar_excepciones('{U['SA']}', '{{\"store_finance.settle\": true}}'::jsonb)", ("err", "Solo Super Admin")),
        ("FINX", f"insert into admin_user_permission_overrides (user_id, permission_key, allowed) values ('{U['SA']}', 'store_finance.settle', true)", ("err", "row-level security")),
        check("SA", r81_fin_efectivos("SA"), ""),
    ])


@test("RC81-10  Revocación efectiva: la siguiente operación se rechaza (excepción retirada y acceso revocado)")
def _():
    if r7_sin_roles_centrales(): return r7_sin_roles_centrales()
    return r6_run(R7_BASE + [r7_pedido_x9("a10"), r7_pedido_x9("a10b"), r7_pedido_x9("a10c"),
        r81_conceder("SA2", "SA", ["store_orders.confirm_payment"]),
        ("SA", f"select tienda_op_confirmar_pago({R6_OPV('a10', 'V0001')})", "ok"),
        ("SA2", f"select admin_guardar_excepciones('{U['SA']}', '{{}}'::jsonb, 'Fin de la responsabilidad')", "ok"),
        ("SA", f"select tienda_op_confirmar_pago({R6_OPV('a10b', 'V0001')})", ("err", "permiso")),
        r81_conceder("SA2", "SA", ["store_orders.confirm_payment"]),
        ("service", f"update user_roles set is_revoked = true where user_id = '{U['SA']}'", "ok"),
        ("SA", f"select tienda_op_confirmar_pago({R6_OPV('a10c', 'V0001')})", ("err", "permiso")),
        check("SA2", f"select count(*) from admin_permisos_historial where created_at >= now() and afectado = '{U['SA']}' and evento like 'excepcion.%' and actor = '{U['SA2']}'", "3"),
    ])


@test("RC81-11  Modificación material tras aprobar: la aprobación de una superadministradora queda invalidada")
def _():
    if r7_sin_roles_centrales(): return r7_sin_roles_centrales()
    op = R6_OPV("a11", "V0001")
    return r6_run(R7_BASE + r81_pagado_entregado("a11") + [
        r81_conceder("SA3", "SA2", ["store_finance.settle"]),
        ("PREP", f"select set_config('t.l_a11', tienda_liquidacion_preparar('{R6_VA}', array[{op}])::text, false) is not null", ("val", "t")),
        ("SA2", "select tienda_liquidacion_validar(current_setting('t.l_a11')::uuid, true)", ("val", "validada")),
        ("FINX", f"select tienda_reembolsar({op}, jsonb_build_array(jsonb_build_object('linea_id', (select id from tienda_orden_lineas where orden_id = {R6_ORD('a11')} and sku = 'RC7-X9'), 'importe', 5900)), 'Reembolso parcial tras validar')", "ok"),
        r7_estado("a11", "devuelta"),
        check("FINX", "select count(*) from tienda_auditoria where accion = 'liquidacion.invalidada'", "1"),
        ("SA2", "select tienda_liquidacion_confirmar(current_setting('t.l_a11')::uuid)", ("err", "devuelta")),
    ])


@test("RC81-12  Compatibilidad: los permisos efectivos de las cuentas NO superadministradoras no cambian")
def _():
    if r7_sin_roles_centrales(): return r7_sin_roles_centrales()
    rc8 = ("(exists (select 1 from user_roles where user_id = u.user_id and not is_revoked and not is_super_admin) "
           "and (k in ('store_finance.receipts','store_finance.export') or not admin_user_is_view_only(u.user_id)) "
           "and coalesce((select allowed from admin_user_permission_overrides where user_id = u.user_id and permission_key = k), "
           "exists (select 1 from admin_role_assignments a join admin_role_permissions p on p.role_id = a.role_id where a.user_id = u.user_id and p.permission_key = k)))")
    return r6_run(R7_BASE + [
        check("service", f"select count(*) from user_roles u cross join unnest({R81_FIN}) k where not u.is_super_admin and admin_permiso_financiero_vigente(u.user_id, k) <> {rc8}", "0"),
        check("service", f"select count(*) > 10 from user_roles u cross join unnest({R81_FIN}) k where not u.is_super_admin and admin_permiso_financiero_vigente(u.user_id, k)", "t"),
        check("FINX", r81_fin_efectivos("FINX"), "store_finance.export,store_finance.prepare,store_finance.receipts,store_finance.refund,store_finance.settle,store_orders.confirm_payment"),
        check("PREP", r81_fin_efectivos("PREP"), "store_finance.prepare"),
        check("FVIEW", r81_fin_efectivos("FVIEW"), ""),
        # Los permisos NO financieros de la superadministradora siguen completos.
        check("SA", "select bool_and(allowed) from admin_current_module_permissions() where not admin_es_permiso_financiero(permission_key)", "t"),
    ])


@test("RC81-13  Trazabilidad: concesión, uso, revocación y resumen con vía, autor y condición de superadministradora")
def _():
    if r7_sin_roles_centrales(): return r7_sin_roles_centrales()
    op = R6_OPV("a13", "V0001"); liq = R6_LIQ("V0001")
    return r6_run(R7_BASE + r81_pagado_entregado("a13") + [
        r81_conceder("SA2", "SA", ["store_finance.prepare"], "Tesorería: preparación (designación del propietario)"),
        ("SA", f"select tienda_liquidacion_preparar('{R6_VA}', array[{op}])", "ok"),
        check("SA2", f"select count(*) from admin_permisos_historial where created_at >= now() and evento = 'excepcion.insert' and actor = '{U['SA2']}' "
                     f"and afectado = '{U['SA']}' and permisos_despues ? 'store_finance.prepare' and motivo = 'Tesorería: preparación (designación del propietario)'", "1"),
        check("SA2", f"select user_id from tienda_auditoria where accion = 'liquidacion.preparada' and entidad_id = {liq}::text", U["SA"]),
        check("SA2", "select r ->> 'superadministradora' || '|' || (r ->> 'via') || '|' || (r ->> 'concedido_por') from jsonb_array_elements(admin_permisos_financieros_resumen()) r "
                     f"where r ->> 'user_id' = '{U['SA']}'", "true|excepcion|sa2@test.local"),
        ("SA2", f"select admin_guardar_excepciones('{U['SA']}', '{{}}'::jsonb, 'Fin de la designación')", "ok"),
        check("SA2", f"select count(*) from admin_permisos_historial where created_at >= now() and evento = 'excepcion.delete' and afectado = '{U['SA']}' and motivo = 'Fin de la designación'", "1"),
        check("SA2", f"select count(*) from jsonb_array_elements(admin_permisos_financieros_resumen()) r where r ->> 'user_id' = '{U['SA']}'", "0"),
    ])


@test("RC81-14  Interfaces: el servidor devuelve a la web y a la app exactamente las claves concedidas (sin implícitas)")
def _():
    if r7_sin_roles_centrales(): return r7_sin_roles_centrales()
    return r6_run(R7_BASE + [
        check("SA", "select count(*) filter (where allowed) from admin_current_module_permissions() where admin_es_permiso_financiero(permission_key)", "0"),
        r81_conceder("SA2", "SA", ["store_finance.settle", "store_finance.receipts"]),
        check("SA", r81_fin_efectivos("SA"), "store_finance.receipts,store_finance.settle"),
        check("SA", "select (tienda_mis_permisos_financieros() -> 'explicitos')::text || '|' || (tienda_mis_permisos_financieros() ->> 'superadministrador')", '["receipts", "settle"]|true'),
        check("SA", "select has_admin_module_permission('store_orders', 'confirm_payment')::text || has_admin_module_permission('store_finance', 'settle')::text", "falsetrue"),
    ])


@test("RC81-15  Concurrencia: carreras de autoasignación (TOCTOU), concesión/revocación simultáneas y aprobaciones simultáneas")
def _():
    if r7_sin_roles_centrales(): return r7_sin_roles_centrales()
    import threading, time
    res = []
    me = U["SA"]
    limpiar = (f"delete from admin_user_permission_overrides where user_id in ('{me}', '{U['SA2']}', '{U['SA3']}');"
               f"delete from admin_role_assignments where user_id = '{me}'; delete from admin_role_permissions where role_id in (select id from admin_roles where name like 'RC81 carrera%');"
               "delete from admin_roles where name like 'RC81 carrera%';")
    psql(RESET_TABLES); psql(limpiar)

    def sesion(quien, cuerpo, retraso, outs, i):
        time.sleep(retraso)
        claims = f'{{"sub":"{U[quien]}","role":"authenticated"}}'
        outs[i] = psql(f"\\set ON_ERROR_STOP 1\nbegin;\nselect set_config('request.jwt.claims', '{claims}', true) \\g /dev/null\nset local role authenticated;\n{cuerpo}\ncommit;\n")

    def carrera(a, b):
        outs = [None, None]
        ts = [threading.Thread(target=sesion, args=(*a, outs, 0)), threading.Thread(target=sesion, args=(*b, outs, 1))]
        [t.start() for t in ts]; [t.join() for t in ts]
        return outs

    psql("insert into admin_roles (name) values ('RC81 carrera A'), ('RC81 carrera B');")
    rol = lambda n: f"(select id from admin_roles where name = 'RC81 carrera {n}')"
    # 1. Añadir la clave (sin asignación aún) mientras, a la vez, se asigna el rol a sí misma.
    o = carrera(("SA", f"insert into admin_role_permissions select {rol('A')}, 'store_finance.settle' \\g /dev/null\nselect pg_sleep(1.5) \\g /dev/null", 0),
                ("SA", f"insert into admin_role_assignments (user_id, role_id) select '{me}', {rol('A')} \\g /dev/null", 0.4))
    tiene = r6_val(f"select count(*) from admin_role_assignments a join admin_role_permissions p on p.role_id = a.role_id where a.user_id = '{me}' and admin_es_permiso_financiero(p.permission_key)")
    res.append(("ERROR" not in o[0] and "asignarte" in o[1] and tiene == "0", f"carrera clave→asignación: primera {'ok' if 'ERROR' not in o[0] else 'error'}, segunda {'rechazada' if 'asignarte' in o[1] else o[1][-160:]}; claves propias {tiene}"))
    # 2. Orden inverso: asignarse un rol sin claves mientras, a la vez, se le añade una clave financiera.
    o = carrera(("SA", f"insert into admin_role_assignments (user_id, role_id) select '{me}', {rol('B')} \\g /dev/null\nselect pg_sleep(1.5) \\g /dev/null", 0),
                ("SA", f"insert into admin_role_permissions select {rol('B')}, 'store_finance.prepare' \\g /dev/null", 0.4))
    tiene = r6_val(f"select count(*) from admin_role_permissions where role_id = {rol('B')} and admin_es_permiso_financiero(permission_key)")
    res.append(("ERROR" not in o[0] and "tienes asignado" in o[1] and tiene == "0", f"carrera asignación→clave: segunda {'rechazada' if 'tienes asignado' in o[1] else o[1][-160:]}; claves en el rol propio {tiene}"))
    psql(f"delete from admin_role_assignments where user_id = '{me}';")
    # 3. Autoconcesiones simultáneas: todas rechazadas.
    outs = r6_hilos("SA", [f"admin_guardar_excepciones('{me}', '{{\"store_finance.settle\": true}}'::jsonb)::text"] * 4)
    res.append((not any(ok for ok, _ in outs), f"autoconcesiones simultáneas: {sum(ok for ok, _ in outs)} aceptadas de 4"))
    # 4. Concesión (SA2) y revocación (SA3) simultáneas sobre la misma persona: estado final coherente y auditado.
    outs = r6_hilos(["SA2", "SA3"], [f"admin_guardar_excepciones('{me}', '{{\"store_finance.settle\": true}}'::jsonb, 'conceder')::text",
                                     f"admin_guardar_excepciones('{me}', '{{}}'::jsonb, 'revocar')::text"])
    filas = r6_val(f"select count(*) from admin_user_permission_overrides where user_id = '{me}' and permission_key = 'store_finance.settle' and allowed")
    ef = r6_val(f"select admin_permiso_financiero_vigente('{me}', 'store_finance.settle')")
    res.append((all(ok for ok, _ in outs) and filas in ("0", "1") and ef == ("t" if filas == "1" else "f"),
                f"concesión y revocación simultáneas: {sum(ok for ok, _ in outs)}/2 aplicadas; estado final {'concedido' if filas == '1' else 'revocado'}; efectivo {ef}"))
    psql(f"delete from admin_user_permission_overrides where user_id = '{me}';")
    # 5. Aprobaciones simultáneas de la misma liquidación por dos superadministradoras autorizadas: una sola.
    out = r6_commit(R7_BASE + r81_pagado_entregado("c15") + [("PREP", f"select tienda_liquidacion_preparar('{R6_VA}', array[{R6_OPV('c15', 'V0001')}])", "ok"),
                                                            r81_conceder("SA", "SA2", ["store_finance.settle"]), r81_conceder("SA", "SA3", ["store_finance.settle"])])
    if "ERROR" in out:
        res.append((False, "preparación de la carrera de aprobaciones: " + out[-300:]))
    else:
        liq = r6_val("select id from tienda_liquidaciones_vendedor where estado = 'preparada'")
        outs = r6_hilos(["SA2", "SA3"], [f"tienda_liquidacion_validar('{liq}', true)::text"] * 2)
        n = r6_val(f"select count(*) from tienda_auditoria where accion = 'liquidacion.validada' and entidad_id = '{liq}'")
        res.append((sum(ok for ok, _ in outs) == 1 and n == "1", f"aprobaciones simultáneas: {sum(ok for ok, _ in outs)} éxito(s); auditoría {n}"))
    psql(RESET_TABLES); psql(limpiar)
    return res


@test("RC81-16  Sin privilegios implícitos: ninguna vía de lectura/escritura financiera por ser superadministradora")
def _():
    if r7_sin_roles_centrales(): return r7_sin_roles_centrales()
    return r6_run(R7_BASE + [
        check("service", f"select count(*) from user_roles u cross join unnest({R81_FIN}) k where u.is_super_admin and admin_permiso_financiero_vigente(u.user_id, k)", "0"),
        check("SA", f"select count(*) from unnest({R81_FIN}) k where tienda_permiso_explicito(split_part(k, '.', 1), split_part(k, '.', 2))", "0"),
        check("service", f"select count(*) from unnest({R81_FIN}) k where admin_user_has_permission('{U['SA']}', split_part(k, '.', 1), split_part(k, '.', 2))", "0"),
        ("SA", "insert into storage.objects (bucket_id, name, owner) values ('tienda-justificantes', 'conciliaciones/x/aaaaaaaa-0000-4000-8000-000000008116.pdf', auth.uid())", ("err", "row-level security")),
        ("SA", "select tienda_justificante_acceso(gen_random_uuid())", ("err", "permiso explícito")),
        check("SA", "select tienda_mis_permisos_financieros() ->> 'excepcion_superadministrador'", "false"),
    ])
