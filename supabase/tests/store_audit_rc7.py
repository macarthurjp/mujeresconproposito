# RC7 · Pruebas obligatorias de DEC-1…DEC-6 sobre la base de datos (§30-§34, §29): seguridad financiera sin atajos por rol,
# autoasignación imposible, historial inmutable, doble validación, conciliación parcial (casos A-E), notificaciones a vendedores,
# plantillas de perfil y tienda inactiva. Se carga desde store_audit.py (comparte usuarios, run_scenario y el catálogo de RC6).
# Cada importe esperado sale de un cálculo INDEPENDIENTE (Decimal) — nunca de la propia base.

U.update({
    "SA2": "00000000-0000-0000-0000-0000000007a2",   # superadministradora 2 (aprobadora)
    "SA3": "00000000-0000-0000-0000-0000000007a3",   # superadministradora 3
    "NUEVA": "00000000-0000-0000-0000-0000000007b1",  # cuenta autorizada sin rol (beneficiaria de pruebas)
})
SUPERADMINS.update({"SA2", "SA3"})

R7_EMAIL = lambda k: f"{k.lower()}@test.local"
R7_X9 = "e1000000-0000-4000-8000-000000000009"       # artículo de 50 000 DOP, aporte 20 % → 10 000 DOP exactos (casos A-E)
R7_V9 = "e2000000-0000-4000-8000-000000000009"
R7_BASE = R6_MV + [
    ("SA", f"insert into tienda_articulos (id, sku, nombre, descripcion, categoria_id, precio, descuento_pct, itbis_pct, vendedor_id) "
           f"values ('{R7_X9}', 'RC7-X9', 'Artículo X9', 'Sintético RC7', '11111111-1111-1111-1111-111111111111', 50000, 0, 18, '{R6_VA}')", "ok"),
    aporte(R7_X9, 20),
    ("SA", img(0, R7_X9), "ok"), ("SA", vrow(R7_V9, R7_X9, "", "", 100), "ok"),
    ("SA", "update tienda_articulos set estado = 'publicado' where sku = 'RC7-X9'", "ok"),
]
R7_INMEDIATO = ("service", "set constraints all immediate", "ok")   # ejecuta los avisos diferidos dentro de la prueba


def r7_pedido_x9(clave):
    comp = '{"nombre":"Rc7","apellido":"' + clave + '","telefono":"+1 809 666 ' + f"{next(r6_tel):04d}" + '","privacidad":true}'
    return ("service", f"select set_config('t.{clave}', tienda_crear_orden('rc7-orden-{clave}', '{comp}'::jsonb, '{items((R7_V9, 1))}'::jsonb)::text, false) is not null", ("val", "t"))


def r7_liq_lista(clave):
    """Pedido X9 pagado y entregado, liquidación preparada por FINX y validada por VALX. Variable t.l_<clave>."""
    op = R6_OPV(clave, "V0001")
    return [r7_pedido_x9(clave), ("FINX", f"select tienda_op_confirmar_pago({op})", "ok"), ("FINX", f"select tienda_op_entregar({op})", "ok"),
            ("FINX", f"select set_config('t.l_{clave}', tienda_liquidacion_preparar('{R6_VA}', array[{op}])::text, false) is not null", ("val", "t")),
            ("VALX", f"select tienda_liquidacion_validar(current_setting('t.l_{clave}')::uuid, true)", ("val", "validada"))]


def r7_cobro(clave, n, importe, moneda=None, tc=None, ref=None, quien="FINX", validar=True, extra=""):
    """Cobro n de la liquidación de <clave>: registrado y justificado por `quien`; validado por VALX si validar.
    RC8-01: sin moneda explícita, el cobro va en la moneda de la liquidación."""
    liq = f"current_setting('t.l_{clave}')::uuid"
    datos = '{"fecha":"2026-12-01"' + (f',"moneda":"{moneda}"' if moneda else "") + f',"importe_bruto":{importe}' + (f',"tipo_cambio":{tc}' if tc else "") + \
            f',"referencia_bancaria":"{ref or f"R7-{clave}-{n}"}"' + extra + "}"
    arch = f"aaaaaaaa-0000-4000-8000-{abs(hash((clave, n))) % 10**12:012d}.pdf"
    pasos = [(quien, f"select set_config('t.c_{clave}_{n}', tienda_conciliacion_registrar({liq}, '{datos}'::jsonb)::text, false) is not null", ("val", "t")),
             (quien, f"insert into storage.objects (bucket_id, name, owner, metadata) values ('tienda-justificantes', 'conciliaciones/' || current_setting('t.c_{clave}_{n}') || '/{arch}', auth.uid(), '{{\"mimetype\":\"application/pdf\",\"size\":512}}')", "ok"),
             (quien, f"select tienda_justificante_registrar('conciliacion', current_setting('t.c_{clave}_{n}')::uuid, 'conciliaciones/' || current_setting('t.c_{clave}_{n}') || '/{arch}', 'cobro.pdf') is not null", ("val", "t"))]
    if validar:
        pasos.append(("VALX", f"select tienda_cobro_validar(current_setting('t.c_{clave}_{n}')::uuid, true) is not null", ("val", "t")))
    return pasos


def r7_saldo(clave, campo, esperado):
    return check("FINX", f"select public_saldo ->> '{campo}' from (select (r -> 'saldo') as public_saldo from jsonb_array_elements(tienda_liquidaciones_admin()) r "
                         f"where (r ->> 'id')::uuid = current_setting('t.l_{clave}')::uuid) x", esperado)


def r7_reg(clave, tipo, importe, motivo="Regularización justificada por acuerdo escrito con el vendedor", quien="FINX"):
    liq = f"current_setting('t.l_{clave}')::uuid"
    arch = f"aaaaaaaa-0000-4000-8000-{abs(hash((clave, tipo))) % 10**12:012d}.pdf"
    return [(quien, f"select set_config('t.r_{clave}', tienda_regularizacion_proponer({liq}, '{tipo}', {importe}, '{motivo}')::text, false) is not null", ("val", "t")),
            (quien, f"insert into storage.objects (bucket_id, name, owner, metadata) values ('tienda-justificantes', 'regularizaciones/' || current_setting('t.r_{clave}') || '/{arch}', auth.uid(), '{{\"mimetype\":\"application/pdf\",\"size\":256}}')", "ok"),
            (quien, f"select tienda_justificante_registrar('regularizacion', current_setting('t.r_{clave}')::uuid, 'regularizaciones/' || current_setting('t.r_{clave}') || '/{arch}', 'acuerdo.pdf') is not null", ("val", "t"))]


def r7_cerrar(clave, quien="VALX", esperado="ok"):
    return (quien, f"select tienda_liquidacion_confirmar(current_setting('t.l_{clave}')::uuid)", esperado)


def r7_estado(clave, estado):
    return check("FINX", f"select estado from tienda_liquidaciones_vendedor where id = current_setting('t.l_{clave}')::uuid", estado)


def r7_solicitar(quien, beneficiario, permisos, motivo="Responsable de tesorería designada por la directiva"):
    arr = "array[" + ", ".join(f"'{p}'" for p in permisos) + "]"
    return (quien, f"select jsonb_array_length(admin_fin_solicitar('{R7_EMAIL(beneficiario)}', {arr}, '{motivo}') -> 'creadas')", ("val", str(len(permisos))))


def r7_resolver(quien, beneficiario, permiso, aprobar=True, esperado=("val", "true"), motivo="Revisado"):
    sol = f"(select id from admin_permiso_solicitudes where beneficiario = '{U[beneficiario]}' and permission_key = '{permiso}' order by created_at desc limit 1)"
    return (quien, f"select admin_fin_resolver({sol}, {str(aprobar).lower()}, '{motivo}') ->> 'ok'", esperado)


def r7_sin_roles_centrales():
    """La base EMULADA (harness.sql) no reproduce el esquema central de roles de la plataforma (admin_assign_role,
    admin_current_module_permissions, admin_roles.created_by). Las pruebas que lo usan se OMITEN ahí (no cuentan como superadas)
    y se ejecutan sobre el baseline REAL de producción y sobre Supabase local real."""
    if psql("select to_regprocedure('public.admin_assign_role(text,uuid)') is not null and to_regprocedure('public.admin_current_module_permissions()') is not null;").strip().endswith("t"):
        return None
    return [(None, "base emulada sin el esquema central de roles; se ejecuta en baseline real y en Supabase real")]


FIN_KEYS = ["store_orders.confirm_payment", "store_finance.refund", "store_finance.prepare", "store_finance.settle", "store_finance.receipts", "store_finance.export"]


# --- DEC-1: sin atajos financieros por rol (§30.1-§30.2, §29) -------------------------------------------------------------
@test("RC7-P01  DEC-1: el superadministrador sin autorización financiera es rechazado en TODA operación financiera (RPC, RLS, Storage)")
def _():
    if r7_sin_roles_centrales(): return r7_sin_roles_centrales()
    op = R6_OPV("p01", "V0001")
    liq = R6_LIQ("V0001")
    return r6_run(R7_BASE + [
        r7_pedido_x9("p01"),
        ("SA", f"select tienda_op_confirmar_pago({op})", ("err", "permiso")),
        ("SA", f"select tienda_confirmar_pago({R6_ORD('p01')}, 'x')", ("err", "permiso")),
        ("FINX", f"select tienda_op_confirmar_pago({op})", "ok"), ("FINX", f"select tienda_op_entregar({op})", "ok"),
        ("SA", f"select tienda_reembolsar_total({op}, 'Prueba del superadministrador', 'sin_devolucion')", ("err", "permiso explícito")),
        ("SA", f"select tienda_reembolsar_total({op}, 'Prueba del superadministrador', 'sin_devolucion', null, null, 'Motivo excepcional muy largo y detallado')", ("err", "permiso explícito")),
        ("SA", f"select tienda_liquidacion_preparar('{R6_VA}', array[{op}])", ("err", "permiso explícito")),
        ("PREP", f"select tienda_liquidacion_preparar('{R6_VA}', array[{op}])", "ok"),
        ("SA", f"select tienda_liquidacion_validar({liq}, true)", ("err", "permiso explícito")),
        ("SA", f"select tienda_liquidacion_confirmar({liq}, null, 'Motivo excepcional muy largo y detallado')", ("err", "permiso explícito")),
        r6_validar_liq(liq),
        ("SA", f"select tienda_conciliacion_registrar({liq}, '{{\"fecha\":\"2026-12-01\",\"importe_bruto\":10}}'::jsonb)", ("err", "permiso explícito")),
        ("SA", f"select tienda_regularizacion_proponer({liq}, 'diferencia', 1, 'Regularización del superadministrador')", ("err", "permiso explícito")),
        ("SA", "select tienda_reporte(p_para_exportar => true)", ("err", "permiso")),
        ("SA", "select tienda_justificante_acceso(gen_random_uuid())", ("err", "permiso explícito")),
        ("SA", "insert into storage.objects (bucket_id, name, owner) values ('tienda-justificantes', 'conciliaciones/x/aaaaaaaa-0000-4000-8000-000000000001.pdf', auth.uid())", ("err", "row-level security")),
        check("SA", "select count(*) filter (where allowed) from admin_current_module_permissions() where admin_es_permiso_financiero(permission_key)", "0"),
        check("SA", "select bool_and(allowed) from admin_current_module_permissions() where not admin_es_permiso_financiero(permission_key)", "t"),
        check("SA", "select tienda_mis_permisos_financieros() ->> 'excepcion_superadministrador'", "false"),
        check("FINX", "select count(*) from tienda_auditoria where accion = 'acceso_excepcional'", "0"),
        # Lectura de consulta (no financiera restringida): sigue disponible para el superadministrador.
        ("SA", "select tienda_reporte() is not null", ("val", "t")),
    ])


# RC8-02 sustituye el circuito de solicitudes/aprobaciones de RC7 (DEC-1 se mantiene con el sistema granular central).
@test("RC7-P02  RC8-02/RC8.1: permisos financieros con el sistema granular central (los concede OTRA persona, también a superadministradoras); revocación inmediata")
def _():
    if r7_sin_roles_centrales(): return r7_sin_roles_centrales()
    op = R6_OPV("p02", "V0001")
    return r6_run(R7_BASE + [
        r7_pedido_x9("p02"),
        ("SA", "insert into admin_roles (name) values ('Pedidos RC8 (sintético)')", "ok"),
        ("SA", "select admin_guardar_permisos_rol((select id from admin_roles where name = 'Pedidos RC8 (sintético)'), array['store_orders.view', 'store_orders.confirm_payment'], 'Responsable de pagos')", "ok"),
        ("SA", "select admin_assign_role('nueva@test.local', (select id from admin_roles where name = 'Pedidos RC8 (sintético)'))", "ok"),
        check("NUEVA", "select has_admin_module_permission('store_orders', 'confirm_payment')", "t"),
        ("NUEVA", f"select tienda_op_confirmar_pago({op})", "ok"),
        # RC8.1: ser superadministradora no da permisos financieros; nadie se los concede a sí misma; OTRA persona sí puede.
        check("SA", "select has_admin_module_permission('store_orders', 'confirm_payment')", "f"),
        ("SA", f"insert into admin_user_permission_overrides (user_id, permission_key, allowed) values ('{U['SA']}', 'store_orders.confirm_payment', true)", ("err", "no puedes concederte")),
        ("SA2", f"insert into admin_user_permission_overrides (user_id, permission_key, allowed) values ('{U['SA']}', 'store_orders.confirm_payment', true)", "ok"),
        check("SA", "select has_admin_module_permission('store_orders', 'confirm_payment')", "t"),
        ("SA2", f"delete from admin_user_permission_overrides where user_id = '{U['SA']}'", "ok"),
        ("SA", "select admin_assign_role('sa2@test.local', (select id from admin_roles where name = 'Pedidos RC8 (sintético)'))", ("err", "Super Admin")),
        # Revocación inmediata en la siguiente operación (misma sesión): por excepción individual y por quitar el rol.
        ("SA", f"select admin_guardar_excepciones('{U['NUEVA']}', '{{\"store_orders.confirm_payment\": false}}'::jsonb, 'Suspensión temporal')", "ok"),
        r7_pedido_x9("p02b"),
        ("NUEVA", f"select tienda_op_confirmar_pago({R6_OPV('p02b', 'V0001')})", ("err", "permiso")),
        ("SA", f"select admin_guardar_excepciones('{U['NUEVA']}', '{{}}'::jsonb, 'Fin de la suspensión')", "ok"),
        check("NUEVA", "select has_admin_module_permission('store_orders', 'confirm_payment')", "t"),
        ("SA", f"select admin_remove_role_assignment('{U['NUEVA']}')", "ok"),
        check("NUEVA", "select has_admin_module_permission('store_orders', 'confirm_payment')", "f"),
        # RC8.1: ascender a superadministradora no quita ni añade permisos financieros: conserva solo lo concedido por otra persona.
        ("SA", "select admin_assign_role('nueva@test.local', (select id from admin_roles where name = 'Pedidos RC8 (sintético)'))", "ok"),
        ("service", f"update user_roles set is_super_admin = true where user_id = '{U['NUEVA']}'", "ok"),
        check("NUEVA", "select has_admin_module_permission('store_orders', 'confirm_payment')", "t"),
        check("NUEVA", "select has_admin_module_permission('store_finance', 'settle')", "f"),
        # Auditoría de asignaciones, cambios y revocaciones (con actor).
        check("SA", f"select count(*) >= 5 from admin_permisos_historial where created_at >= now() and afectado = '{U['NUEVA']}' "
                    "and evento in ('rol.asignado', 'rol.quitado', 'excepcion.insert', 'excepcion.delete', 'superadmin.concedido')", "t"),
        check("SA", f"select count(*) >= 1 from admin_permisos_historial where created_at >= now() and evento = 'rol.permiso_anadido' and actor = '{U['SA']}' "
                    "and permisos_despues ? 'store_orders.confirm_payment'", "t"),
        check("SA", "select jsonb_array_length(admin_permisos_financieros_resumen()) >= 1", "t"),
    ])


@test("RC7-P03  RC8-02/RC8.1: autoasignación imposible (rol propio, excepción propia, asignación propia, API directa, RPC heredada)")
def _():
    if r7_sin_roles_centrales(): return r7_sin_roles_centrales()
    me = U["SA"]
    return r6_run(R7_BASE + [
        # Una cuenta normal no administra permisos (RLS): ni para sí ni para otros.
        ("NUEVA", f"insert into admin_user_permission_overrides (user_id, permission_key, allowed) values ('{U['NUEVA']}', 'store_finance.settle', true)", ("err", "concederte")),
        ("NUEVA", f"insert into admin_user_permission_overrides (user_id, permission_key, allowed) values ('{U['FVIEW']}', 'store_finance.settle', true)", ("err", "row-level security")),
        ("NUEVA", "select admin_guardar_excepciones(auth.uid(), '{\"store_finance.settle\": true}'::jsonb)", ("err", "Super Admin")),
        ("FINX", f"select admin_assign_role('nueva@test.local', (select role_id from admin_role_assignments where user_id = '{U['FINX']}'))", ("err", "Super Admin")),
        # La superadministradora no se concede nada a sí misma, por ninguna vía.
        ("SA", f"insert into admin_user_permission_overrides (user_id, permission_key, allowed) values ('{me}', 'store_finance.settle', true)", ("err", "no puedes concederte")),
        ("SA", "insert into admin_roles (name) values ('Rol propio RC8')", "ok"),
        ("SA", "insert into admin_role_permissions select id, 'store_finance.settle' from admin_roles where name = 'Rol propio RC8'", "ok"),
        ("SA", f"insert into admin_role_assignments (user_id, role_id) select '{me}', id from admin_roles where name = 'Rol propio RC8'", ("err", "debe hacerlo otra persona")),
        ("SA", f"select admin_guardar_excepciones('{me}', '{{\"store_finance.settle\": true}}'::jsonb)", ("err", "tus propios permisos")),
        # RC8.1: OTRA superadministradora sí puede concederlos (explícitos, auditados); la propia sigue sin poder.
        ("SA2", f"insert into admin_role_assignments (user_id, role_id) select '{me}', id from admin_roles where name = 'Rol propio RC8'", "ok"),
        ("SA", f"insert into admin_user_permission_overrides (user_id, permission_key, allowed) values ('{U['SA2']}', 'store_finance.settle', true)", "ok"),
        # Añadir una clave financiera al rol que una tiene asignado (vía indirecta): rechazado; al de otra persona: permitido.
        ("SA", "insert into admin_role_permissions select id, 'store_finance.prepare' from admin_roles where name = 'Rol propio RC8'", ("err", "tienes asignado")),
        ("service", "insert into admin_roles (name) values ('Rol de SA2 RC8')", "ok"),
        ("service", f"insert into admin_role_assignments (user_id, role_id) select '{U['SA2']}', id from admin_roles where name = 'Rol de SA2 RC8'", "ok"),
        ("SA", "insert into admin_role_permissions select id, 'store_finance.prepare' from admin_roles where name = 'Rol de SA2 RC8'", "ok"),
        ("SA2", "insert into admin_role_permissions select id, 'store_finance.refund' from admin_roles where name = 'Rol de SA2 RC8'", ("err", "tienes asignado")),
        # App antigua: la RPC heredada no toca claves de la tienda (ni financieras).
        ("SA", "select admin_save_role_permissions((select id from admin_roles where name = 'Rol propio RC8'), array['events.view', 'store_finance.export'])", "ok"),
        check("SA", "select string_agg(permission_key, ',' order by permission_key) from admin_role_permissions where role_id = (select id from admin_roles where name = 'Rol propio RC8')", "events.view,store_finance.settle"),
        # Grupos heredados: no conceden claves financieras.
        ("SA", f"update user_roles set permissions = array['editor', 'reviewer', 'read_export'] where user_id = '{U['NUEVA']}'", "ok"),
        check("NUEVA", "select count(*) filter (where allowed) from admin_current_module_permissions() where admin_es_permiso_financiero(permission_key)", "0"),
        # El circuito paralelo de RC7 ya no existe.
        check("SA", "select count(*) from pg_proc where proname in ('admin_fin_solicitar', 'admin_fin_resolver', 'admin_rol_desde_plantilla') and pronamespace = 'public'::regnamespace", "0"),
    ])


@test("RC7-P04  RC8-02: el historial de permisos es inmutable y legible solo por superadministración o auditoría")
def _():
    if r7_sin_roles_centrales(): return r7_sin_roles_centrales()
    return r6_run(R7_BASE + [
        ("SA", f"select admin_guardar_excepciones('{U['FVIEW']}', '{{\"store_finance.export\": true}}'::jsonb, 'Exportación para auditoría')", "ok"),
        ("SA", "update admin_permisos_historial set motivo = 'borrado'", ("err", "permission denied")),
        ("SA", "delete from admin_permisos_historial", ("err", "permission denied")),
        ("service", "update admin_permisos_historial set motivo = 'borrado'", ("err", "no se modifica")),
        ("service", "delete from admin_permisos_historial", ("err", "no se modifica")),
        ("service", "truncate admin_permisos_historial", ("err", "no se modifica")),
        check("FVIEW", "select count(*) from admin_permisos_historial", "0"),
        check("SA", "select count(*) > 0 from admin_permisos_historial where created_at >= now() and evento like 'excepcion.%'", "t"),
        check("SA", "select motivo from admin_permisos_historial where created_at >= now() and evento = 'excepcion.insert' order by id desc limit 1", "Exportación para auditoría"),
    ])

@test("RC7-L01  DEC-2: quien prepara no valida ni cierra (aunque tenga ambos permisos, sea superadmin o cambie de rol); otra persona sí")
def _():
    op = R6_OPV("l01", "V0001"); liq = R6_LIQ("V0001")
    return r6_run(R7_BASE + [
        r7_pedido_x9("l01"), ("FINX", f"select tienda_op_confirmar_pago({op})", "ok"), ("FINX", f"select tienda_op_entregar({op})", "ok"),
        ("FINX", f"select tienda_liquidacion_preparar('{R6_VA}', array[{op}])", "ok"),       # FINX tiene prepare Y settle
        ("FINX", f"select tienda_liquidacion_validar({liq}, true)", ("err", "Doble validación")),
        ("FINX", f"select tienda_liquidacion_confirmar({liq})", ("err", "Doble validación")),
        ("FINX", f"select tienda_liquidacion_devolver({liq}, 'Me devuelvo mi propia liquidación')", ("err", "Doble validación")),
        ("FVIEW", f"select tienda_liquidacion_validar({liq}, true)", ("err", "permiso")),
        ("anon", f"select tienda_liquidacion_validar({liq}, true)", ("err", "permission denied")),
        # Cambio de rol / nuevos permisos: sigue siendo quien preparó.
        # RC8.1: ascendida a superadministradora conserva sus permisos explícitos, pero sigue sin poder validar lo propio.
        ("service", f"update user_roles set is_super_admin = true where user_id = '{U['FINX']}'", "ok"),
        ("FINX", f"select tienda_liquidacion_validar({liq}, true)", ("err", "Doble validación")),
        ("service", f"update user_roles set is_super_admin = false where user_id = '{U['FINX']}'", "ok"),
        ("FINX", f"select tienda_liquidacion_validar({liq}, true)", ("err", "Doble validación")),
        ("service", f"update tienda_liquidaciones_vendedor set validada_por = preparada_por, validada_at = now(), estado = 'validada' where id = {liq}", ("err", "tienda_liq_dos_personas")),
        ("VALX", f"select tienda_liquidacion_validar({liq}, true)", ("val", "validada")),
    ] + r7_cobro_l01() + [
        ("FINX", f"select tienda_liquidacion_confirmar({liq})", ("err", "Doble validación")),
        ("service", f"update tienda_liquidaciones_vendedor set estado = 'confirmada', confirmada_por = preparada_por, confirmada_at = now(), fecha_confirmacion = current_date where id = {liq}", ("err", "tienda_liq_dos_personas")),
        ("VALX", f"select tienda_liquidacion_confirmar({liq})", "ok"),
        check("FINX", "select (detalle ->> 'preparada_por') || '|' || (detalle ->> 'validada_por') || '|' || (detalle ->> 'confirmada_por') from tienda_auditoria where accion = 'liquidacion.confirmada'",
              f"{U['FINX']}|{U['VALX']}|{U['VALX']}"),
        check("FINX", "select preparada_por || '|' || validada_por || '|' || confirmada_por || '|' || doble_validacion from tienda_liquidaciones_vendedor where estado = 'confirmada'",
              f"{U['FINX']}|{U['VALX']}|{U['VALX']}|true"),
        # Confirmada: no se modifica en silencio.
        ("service", "update tienda_liquidaciones_vendedor set notas = 'retoque' where estado = 'confirmada'", ("err", "no se modifica")),
        ("VALX", f"select tienda_liquidacion_confirmar((select id from tienda_liquidaciones_vendedor where estado = 'confirmada'))", ("err", "ya está cerrada")),
    ])


def r7_cobro_l01():
    liq = R6_LIQ("V0001")
    return [("FINX", f"select set_config('t.cl01', tienda_conciliacion_registrar({liq}, '{{\"fecha\":\"2026-12-01\",\"importe_bruto\":10000,\"referencia_bancaria\":\"L01\"}}'::jsonb)::text, false) is not null", ("val", "t")),
            ("FINX", "insert into storage.objects (bucket_id, name, owner, metadata) values ('tienda-justificantes', 'conciliaciones/' || current_setting('t.cl01') || '/aaaaaaaa-0000-4000-8000-0000000001a1.pdf', auth.uid(), '{\"mimetype\":\"application/pdf\",\"size\":10}')", "ok"),
            ("FINX", "select tienda_justificante_registrar('conciliacion', current_setting('t.cl01')::uuid, 'conciliaciones/' || current_setting('t.cl01') || '/aaaaaaaa-0000-4000-8000-0000000001a1.pdf', 'x.pdf') is not null", ("val", "t")),
            ("FINX", "select tienda_cobro_validar(current_setting('t.cl01')::uuid, true)", ("err", "quien registró")),
            ("VALX", "select tienda_cobro_validar(current_setting('t.cl01')::uuid, true) ->> 'pendiente'", ("val", "0.00"))]


@test("RC7-L02  DEC-2: modificación material tras preparar (reembolso) invalida la validación; devolver, reenviar y preparar de nuevo")
def _():
    op = R6_OPV("l02", "V0001"); liq = R6_LIQ("V0001")
    A = r6_linea(50000, 1, 0, 18, 20)["apo"]
    return r6_run(R7_BASE + r7_liq_lista("l02") + [
        r7_estado("l02", "validada"),
        ("FINX", f"select tienda_reembolsar({op}, jsonb_build_array(jsonb_build_object('linea_id', (select id from tienda_orden_lineas where orden_id = {R6_ORD('l02')} and sku = 'RC7-X9'), 'importe', 5900)), 'Reembolso parcial tras validar')", "ok"),
        r7_estado("l02", "devuelta"),
        check("FINX", "select count(*) from tienda_auditoria where accion = 'liquidacion.invalidada'", "1"),
        ("VALX", f"select tienda_liquidacion_validar(current_setting('t.l_l02')::uuid, true)", ("err", "pendientes de validación")),
        ("FINX", f"select tienda_liquidacion_reenviar(current_setting('t.l_l02')::uuid)", ("err", "cambió")),
        ("FINX", f"select tienda_liquidacion_descartar(current_setting('t.l_l02')::uuid, 'Importe desactualizado por reembolso')", "ok"),
        ("FINX", f"select tienda_liquidacion_preparar('{R6_VA}', array[{op}])", "ok"),
        check("FINX", f"select aporte_bruto from tienda_liquidaciones_vendedor where id = {liq}", r6_s2(A - r6_q2(A * R6_D('5900') / R6_D('59000')))),
        # Devolver sin modificación material: el preparador reenvía y otra persona valida.
        ("VALX", f"select tienda_liquidacion_validar({liq}, false, 'Falta adjuntar el acuerdo')", ("val", "devuelta")),
        ("VALX", "select tienda_liquidacion_validar((select id from tienda_liquidaciones_vendedor where estado = 'devuelta'), false, 'Otra vez')", ("err", "pendientes de validación")),
        ("FINX", f"select tienda_liquidacion_reenviar((select id from tienda_liquidaciones_vendedor where estado = 'devuelta'), 'Acuerdo adjunto')", "ok"),
        check("FINX", f"select revisiones || '|' || estado from tienda_liquidaciones_vendedor where id = {liq}", "1|preparada"),
        ("VALX", f"select tienda_liquidacion_validar({liq}, true)", ("val", "validada")),
        # Con cobros en curso, un reembolso no se admite (no se puede invalidar dinero ya en conciliación).
    ] + [("FINX", f"select tienda_conciliacion_registrar({liq}, '{{\"fecha\":\"2026-12-01\",\"importe_bruto\":100,\"referencia_bancaria\":\"L02\"}}'::jsonb) is not null", ("val", "t")),
         ("FINX", f"select tienda_reembolsar({op}, jsonb_build_array(jsonb_build_object('linea_id', (select id from tienda_orden_lineas where orden_id = {R6_ORD('l02')} and sku = 'RC7-X9'), 'importe', 100)), 'Otro reembolso')", ("err", "cobros o regularizaciones en curso"))])


# --- DEC-3: conciliación parcial (§10-§11, §32) ----------------------------------------------------------------------------
@test("RC7-C01  DEC-3 casos A-C: pago completo, parcial (pendiente 500) y segundo pago; sin cierre con saldo pendiente")
def _():
    return r6_run(R7_BASE + r7_liq_lista("a") + r7_cobro("a", 1, 10000) + [
        r7_saldo("a", "pendiente", "0.00"), r7_saldo("a", "elegible_cierre", "true"), r7_cerrar("a"), r7_estado("a", "confirmada"),
    ] + r7_liq_lista("b") + r7_cobro("b", 1, 9500) + [
        r7_saldo("b", "validado", "9500.00"), r7_saldo("b", "pendiente", "500.00"), r7_estado("b", "conciliada_parcial"),
        # Una operación en una liquidación validada o parcialmente conciliada está «en liquidación» (no «exigible»), también en el panel.
        check("FVIEW", f"select r ->> 'estado_aporte' from jsonb_array_elements(tienda_reporte(p_tipo => 'operaciones')) r where r ->> 'referencia' = (select referencia from tienda_orden_vendedores where id = {R6_OPV('b', 'V0001')})", "en liquidación"),
        check("FVIEW", "select tienda_dashboard() #>> '{aportes,en_liquidacion}'", "10000.00"),
        check("FVIEW", "select tienda_dashboard() #>> '{liquidaciones,saldo_pendiente}'", "500.00"),
        r7_saldo("b", "elegible_cierre", "false"), r7_cerrar("b", esperado=("err", "saldo pendiente de 500.00")),
    ] + r7_cobro("b", 2, 500) + [
        r7_saldo("b", "pendiente", "0.00"), r7_saldo("b", "validado", "10000.00"), r7_cerrar("b"), r7_estado("b", "confirmada"),
        check("FVIEW", "select string_agg((r ->> 'saldo_pendiente') || '/' || (r ->> 'cobros_validados'), ',' order by r ->> 'numero') from jsonb_array_elements(tienda_reporte(p_tipo => 'liquidaciones')) r",
              "0.00/1,0.00/2"),
    ])


@test("RC7-C02  DEC-3 caso D: exceso identificado, no apropiado; cierre solo tras tratamiento autorizado (devolución o crédito)")
def _():
    return r6_run(R7_BASE + r7_liq_lista("d") + r7_cobro("d", 1, 10500) + [
        r7_saldo("d", "pendiente", "0.00"), r7_saldo("d", "exceso", "500.00"), r7_saldo("d", "exceso_pendiente", "500.00"),
        r7_cerrar("d", esperado=("err", "exceso de 500.00")),
        check("FINX", "select aporte_neto from tienda_liquidaciones_vendedor where id = current_setting('t.l_d')::uuid", "10000.00"),   # sin apropiación
        ("FINX", "select tienda_regularizacion_proponer(current_setting('t.l_d')::uuid, 'exceso_devolucion', 500.01, 'Devolución del exceso por transferencia')", ("err", "supera")),
    ] + r7_reg("d", "exceso_devolucion", 500) + [
        ("FINX", "select tienda_regularizacion_resolver(current_setting('t.r_d')::uuid, true)", ("err", "quien propone")),
        ("VALX", "select tienda_regularizacion_resolver(current_setting('t.r_d')::uuid, true) ->> 'exceso_pendiente'", ("val", "0.00")),
        r7_cerrar("d"), check("FINX", "select count(*) from tienda_ajustes_vendedor where regularizacion_id is not null", "0"),
    ] + r7_liq_lista("d2") + r7_cobro("d2", 1, 10500) + r7_reg("d2", "exceso_credito", 500) + [
        ("VALX", "select tienda_regularizacion_resolver(current_setting('t.r_d2')::uuid, true) is not null", ("val", "t")),
        check("FINX", "select tipo || '|' || importe from tienda_ajustes_vendedor where regularizacion_id = current_setting('t.r_d2')::uuid", "credito_vendedor|500.00"),
        r7_cerrar("d2"),
        check("FVIEW", "select tienda_dashboard() #>> '{aportes,saldo_favor_vendedores}'", "500.00"),
        # 20261222: el crédito nacido de un exceso (sin pedido) también sale en el informe de ajustes, con su liquidación de origen.
        check("FVIEW", "select count(*) || '|' || coalesce(sum((x ->> 'saldo')::numeric), 0) || '|' || bool_and(x ->> 'operacion' = (select numero from tienda_liquidaciones_vendedor where id = current_setting('t.l_d2')::uuid)) from jsonb_array_elements(tienda_reporte(p_tipo => 'ajustes')) x where (x ->> 'importe')::numeric = 500", "1|500.00|true"),
    ])


@test("RC7-C03  DEC-3 caso E: regularización de la diferencia, justificada, autorizada por otra persona y auditada; sin duplicados ni excesos")
def _():
    return r6_run(R7_BASE + r7_liq_lista("e") + r7_cobro("e", 1, 9500) + [
        ("FVIEW", "select tienda_regularizacion_proponer(current_setting('t.l_e')::uuid, 'diferencia', 500, 'Intento sin autorización financiera')", ("err", "permiso")),
        ("FINX", "select tienda_regularizacion_proponer(current_setting('t.l_e')::uuid, 'diferencia', 600, 'Diferencia mayor que lo pendiente')", ("err", "supera")),
        ("FINX", "select tienda_regularizacion_proponer(current_setting('t.l_e')::uuid, 'diferencia', 500, 'corto')", ("err", "mínimo 15")),
        ("FINX", "select set_config('t.r_e', tienda_regularizacion_proponer(current_setting('t.l_e')::uuid, 'diferencia', 500, 'Comisión bancaria asumida según acuerdo')::text, false) is not null", ("val", "t")),
        ("FINX", "select tienda_regularizacion_proponer(current_setting('t.l_e')::uuid, 'diferencia', 100, 'Segunda regularización simultánea')", ("err", "pendiente de aprobar")),
        ("VALX", "select tienda_regularizacion_resolver(current_setting('t.r_e')::uuid, true)", ("err", "justificante")),
        r7_cerrar("e", esperado=("err", "regularización pendiente")),
        ("FINX", "insert into storage.objects (bucket_id, name, owner, metadata) values ('tienda-justificantes', 'regularizaciones/' || current_setting('t.r_e') || '/aaaaaaaa-0000-4000-8000-0000000002e1.pdf', auth.uid(), '{\"mimetype\":\"application/pdf\",\"size\":10}')", "ok"),
        ("FINX", "select tienda_justificante_registrar('regularizacion', current_setting('t.r_e')::uuid, 'regularizaciones/' || current_setting('t.r_e') || '/aaaaaaaa-0000-4000-8000-0000000002e1.pdf', 'acuerdo.pdf') is not null", ("val", "t")),
        ("FINX", "select tienda_regularizacion_resolver(current_setting('t.r_e')::uuid, true)", ("err", "quien propone")),
        ("VALX", "select tienda_regularizacion_resolver(current_setting('t.r_e')::uuid, true) ->> 'pendiente'", ("val", "0.00")),
        ("VALX", "select tienda_regularizacion_resolver(current_setting('t.r_e')::uuid, true)", ("err", "ya está aprobada")),
        r7_saldo("e", "regularizado", "500.00"), r7_cerrar("e"),
        check("FINX", "select count(*) from tienda_auditoria where accion in ('regularizacion.propuesta', 'regularizacion.aprobada')", "2"),
        ("service", "update tienda_regularizaciones set importe = 1", ("err", "no se modifica")),
        ("FVIEW", "select count(*) from jsonb_array_elements(tienda_reporte(p_tipo => 'regularizaciones'))", ("val", "1")),
    ])


# RC8-01 sustituye la conciliación multimoneda (DOP + EUR con tipo de cambio) de RC7-C04: una sola moneda operativa.
@test("RC7-C04  RC8-01: moneda única (EUR): historia DOP intacta, cambio bloqueado con pendientes, sin tipos de cambio ni mezcla; cobros parciales y reversión")
def _():
    com = R6_D("1.50")
    return r6_run(R7_BASE + [
        # Historia en DOP (pedido cancelado: sin pendientes) y paso a EUR.
        r7_pedido_x9("hist"), ("ORD_CANCEL", f"select tienda_op_cancelar({R6_OPV('hist', 'V0001')}, 'Cancelado antes del cambio de moneda')", "ok"),
        ("SA", "update tienda_config set moneda = 'USD'", ("err", "tienda_config_moneda_unica")),
        ("SA", "update tienda_config set moneda = 'EUR'", "ok"),
        check("SA", "select moneda || '|' || simbolo from tienda_config", "EUR|€"),
        check("SA", f"select moneda || '|' || total from tienda_ordenes where id = {R6_ORD('hist')}", "DOP|59000.00"),   # no se convierte nada
    ] + r7_liq_lista("m") + [
        check("SA", f"select moneda || '|' || total from tienda_ordenes where id = {R6_ORD('m')}", "EUR|59000.00"),
        check("FINX", "select moneda from tienda_liquidaciones_vendedor where id = current_setting('t.l_m')::uuid", "EUR"),
        # Con operaciones pendientes la moneda no cambia.
        ("SA", "update tienda_config set moneda = 'DOP'", ("err", "operaciones financieras pendientes")),
        check("SA", "select (tienda_monedas_resumen() ->> 'cambio_permitido') || '|' || (tienda_monedas_resumen() ->> 'activa')", "false|EUR"),
        # Sin otra moneda ni tipos de cambio.
        ("FINX", "select tienda_conciliacion_registrar(current_setting('t.l_m')::uuid, '{\"fecha\":\"2026-12-01\",\"moneda\":\"DOP\",\"importe_bruto\":100}'::jsonb)", ("err", "otra moneda")),
        ("FINX", "select tienda_conciliacion_registrar(current_setting('t.l_m')::uuid, '{\"fecha\":\"2026-12-01\",\"importe_bruto\":100,\"tipo_cambio\":62.5}'::jsonb)", ("err", "una sola moneda")),
        ("FINX", "select tienda_conciliacion_registrar(current_setting('t.l_m')::uuid, '{\"fecha\":\"2026-12-01\",\"importe_bruto\":100,\"tipo_cambio_referencia\":62.9}'::jsonb)", ("err", "una sola moneda")),
        ("FINX", "select tienda_conciliacion_registrar(current_setting('t.l_m')::uuid, '{\"fecha\":\"2026-12-01\",\"importe_bruto\":100,\"comision\":1,\"comision_moneda\":\"USD\"}'::jsonb)", ("err", "una sola moneda")),
    ] + r7_cobro("m", 1, 6000, "EUR", extra=f',"comision":{com}') + [
        check("FINX", "select moneda || '|' || tipo_cambio || '|' || equivalente_dop || '|' || importe_neto || '|' || comision from tienda_conciliaciones where id = current_setting('t.c_m_1')::uuid",
              f"EUR|1.000000|6000.00|{r6_s2(R6_D(6000) - com)}|{r6_s2(com)}"),
        r7_saldo("m", "pendiente", "4000.00"), r7_saldo("m", "moneda", "EUR"),
        ("FINX", "select tienda_conciliacion_registrar(current_setting('t.l_m')::uuid, '{\"fecha\":\"2026-12-01\",\"importe_bruto\":10,\"referencia_bancaria\":\"r7-m-1\"}'::jsonb)", ("err", "ya está registrada")),
    ] + r7_cobro("m", 2, 4000, validar=False) + [
        ("FINX", "select tienda_cobro_validar(current_setting('t.c_m_2')::uuid, true)", ("err", "quien registró")),
        r7_saldo("m", "en_validacion", "4000.00"), r7_cerrar("m", esperado=("err", "pendientes de validar")),
        # Reversión de un cobro validado por error (antes del cierre): anulado con motivo; el pendiente se restablece.
        ("VALX", "select tienda_conciliacion_anular(current_setting('t.c_m_1')::uuid, 'Importe mal tecleado')", "ok"),
        r7_saldo("m", "recibido", "0.00"),
        ("VALX", "select tienda_cobro_validar(current_setting('t.c_m_2')::uuid, true) ->> 'pendiente'", ("val", "6000.00")),
    ] + r7_cobro("m", 3, 6000) + [
        r7_saldo("m", "pendiente", "0.00"), r7_cerrar("m"),
        ("VALX", "select tienda_conciliacion_anular(current_setting('t.c_m_3')::uuid, 'Tarde')", ("err", "ya está cerrada")),
        check("FINX", "select aporte_neto from tienda_liquidaciones_vendedor where id = current_setting('t.l_m')::uuid", "10000.00"),
        # Mezcla de monedas en una liquidación: rechazada también por escritura directa.
        r7_pedido_x9("mez"), ("FINX", f"select tienda_op_confirmar_pago({R6_OPV('mez', 'V0001')})", "ok"), ("FINX", f"select tienda_op_entregar({R6_OPV('mez', 'V0001')})", "ok"),
        ("service", f"update tienda_ordenes set moneda = 'DOP' where id = {R6_ORD('mez')}", "ok"),
        ("FINX", f"select tienda_liquidacion_preparar('{R6_VA}', array[{R6_OPV('mez', 'V0001')}])", ("err", "no se mezclan")),
    ])


@test("RC7-C05  DEC-2/DEC-3 concurrencia: cierres simultáneos, cobros con la misma referencia y validaciones simultáneas sin duplicados")
def _():
    res = []
    psql(RESET_TABLES)
    out = r6_commit(R7_BASE + [("service", "select 1", "ok")])
    if "ERROR" in out:
        return [(False, "preparación: " + out[:300])]
    clave = "conc7"
    out = r6_commit(r7_liq_lista(clave)[:4])
    liq = r6_val("select id from tienda_liquidaciones_vendedor where estado = 'preparada'")
    r6_commit([("VALX", f"select tienda_liquidacion_validar('{liq}', true)", "ok")])
    # 1. Mismo cobro (referencia) registrado a la vez por dos sesiones: solo uno.
    outs = r6_hilos("FINX", [f"tienda_conciliacion_registrar('{liq}', '{{\"fecha\":\"2026-12-01\",\"importe_bruto\":10000,\"referencia_bancaria\":\"MISMA-REF\"}}'::jsonb)::text"] * 4)
    n = r6_val(f"select count(*) from tienda_conciliaciones where liquidacion_id = '{liq}' and estado <> 'anulada'")
    res.append((sum(ok for ok, _ in outs) == 1 and n == "1", f"cobros simultáneos con la misma referencia: {sum(ok for ok, _ in outs)} éxitos, registrados {n}"))
    conc = r6_val(f"select id from tienda_conciliaciones where liquidacion_id = '{liq}'")
    ruta = f"conciliaciones/{conc}/aaaaaaaa-0000-4000-8000-0000000003c1.pdf"
    r6_commit([("FINX", f"insert into storage.objects (bucket_id, name, owner, metadata) values ('tienda-justificantes', '{ruta}', auth.uid(), '{{\"mimetype\":\"application/pdf\",\"size\":10}}')", "ok"),
               ("FINX", f"select tienda_justificante_registrar('conciliacion', '{conc}', '{ruta}', 'x.pdf')", "ok")])
    # 2. Validación simultánea del mismo cobro: una sola.
    outs = r6_hilos("VALX", [f"tienda_cobro_validar('{conc}', true)::text"] * 3)
    res.append((sum(ok for ok, _ in outs) == 1, f"validaciones simultáneas del mismo cobro: {sum(ok for ok, _ in outs)} éxito(s)"))
    # 3. Cierres simultáneos: uno; un solo registro de auditoría y un solo aviso de cierre.
    outs = r6_hilos("VALX", [f"tienda_liquidacion_confirmar('{liq}')::text"] * 4)
    a = r6_val(f"select count(*) from tienda_auditoria where accion = 'liquidacion.confirmada' and entidad_id = '{liq}'")
    nn = r6_val(f"select count(*) from tienda_notificaciones where evento = 'liquidacion_cerrada' and liquidacion_id = '{liq}'")
    res.append((sum(ok for ok, _ in outs) == 1 and a == "1" and nn == "1", f"cierres simultáneos: {sum(ok for ok, _ in outs)} éxito(s); auditoría {a}; avisos {nn}"))
    psql(RESET_TABLES)
    return res


@test("RC8-M01  RC8-01: el cambio de moneda se bloquea con cada tipo de pendiente y se permite sin ellos (sin convertir la historia)")
def _():
    return r6_run(R7_BASE + [
        check("SA", "select tienda_monedas_resumen() ->> 'cambio_permitido'", "true"),
        r7_pedido_x9("b1"),
        ("SA", "update tienda_config set moneda = 'EUR'", ("err", "pedidos_sin_pagar")),
        ("FINX", f"select tienda_op_confirmar_pago({R6_OPV('b1', 'V0001')})", "ok"),
        ("SA", "update tienda_config set moneda = 'EUR'", ("err", "aportes_sin_liquidar")),
        ("FINX", f"select tienda_reembolsar_total({R6_OPV('b1', 'V0001')}, 'Devolución completa', 'devolucion_reponer')", "ok"),
        ("SA", "update tienda_config set moneda = 'EUR'", ("err", "reembolsos_sin_ejecutar")),
        ("FINX", "select tienda_reembolso_ejecutado((select id from tienda_reembolsos limit 1), 'DEV-1')", "ok"),
        check("SA", "select tienda_monedas_resumen() ->> 'cambio_permitido'", "true"),
        ("NUEVA", "select tienda_monedas_resumen()", ("err", "permiso")),
        ("SA", "update tienda_config set moneda = 'EUR'", "ok"),
        check("SA", f"select moneda || '|' || total from tienda_ordenes where id = {R6_ORD('b1')}", "DOP|59000.00"),
        check("SA", "select (tienda_monedas_resumen() -> 'historicas')::text", '[{"moneda": "DOP", "pedidos": 1}]'),
        ("SA", "update tienda_config set moneda = 'DOP'", "ok"),
    ])


@test("RC8-M02  Crédito descontado al preparar y pago de más a la vez → exceso detectado y tratado; el crédito nunca se pierde ni es aporte")
def _():
    credito = f"(select coalesce(sum(tienda_ajuste_saldo(id)), 0) from tienda_ajustes_vendedor where vendedor_id = '{R6_VA}' and tipo = 'credito_vendedor')"
    return r6_run(R7_BASE + r7_liq_lista("e1") + r7_cobro("e1", 1, 10000) + [
        r7_cerrar("e1"),
        # Reembolso tras liquidar → crédito a favor del vendedor por el aporte reembolsado.
        ("FINX", f"select tienda_reembolsar_total({R6_OPV('e1', 'V0001')}, 'Devolución tras liquidar', 'sin_devolucion')", "ok"),
        check("service", f"select {credito}", "10000.00"),
    ] + r7_liq_lista("e2") + [
        # Regla 2026-12-06: el crédito se descuenta solo al preparar (10 000 de aporte → esperado 0, crédito agotado).
        r7_saldo("e2", "esperado", "0.00"), r7_saldo("e2", "credito_disponible", "0.00"), r7_saldo("e2", "pendiente", "0.00"),
        check("service", f"select {credito}", "0.00"),
    ] + r7_cobro("e2", 1, 6000) + [
        # El colaborador paga además 6 000: exceso que no cuenta como aporte y debe tratarse antes de cerrar.
        r7_saldo("e2", "exceso_pendiente", "6000.00"), r7_saldo("e2", "elegible_cierre", "false"),
        r7_cerrar("e2", esperado=("err", "exceso de 6000.00 DOP")),
    ] + r7_reg("e2", "exceso_credito", 6000) + [
        ("VALX", "select tienda_regularizacion_resolver(current_setting('t.r_e2')::uuid, true) ->> 'exceso_pendiente'", ("val", "0.00")),
        r7_cerrar("e2"),
        # Conservación: 10 000 de crédito descontado + 6 000 de exceso convertido en crédito nuevo; nada se pierde ni es aporte.
        check("service", f"select {credito}", "6000.00"),
        check("FINX", "select aporte_bruto || '|' || ajustes_aplicados || '|' || aporte_neto from tienda_liquidaciones_vendedor where id = current_setting('t.l_e2')::uuid", "10000.00|10000.00|0.00"),
    ])


# --- DEC-4: notificaciones a vendedores (§15-§18, §33) ---------------------------------------------------------------------
@test("RC7-N01  DEC-4: pedido multivendedor → un aviso por vendedor, solo con SUS datos; sin correo → omitido (contacto manual)")
def _():
    datos = lambda cod: f"(select datos::text from tienda_notificaciones where evento = 'pedido_nuevo' and vendedor_id = {(chr(39) + R6_VA + chr(39)) if cod == 'A' else R6_VB})"
    return r6_run(R6_MV + [
        # Corrección aprobada n.º 2 (migr. 20261213): las fichas NUEVAS exigen correo; las anteriores pueden no tenerlo (74 en RC8).
        # El vendedor A se deja como ficha anterior sin correo (dato heredado, no alcanzable ya por la API) para cubrir esa rama.
        ("db", f"set local session_replication_role = replica; update tienda_vendedores set contacto_email = null where id = '{R6_VA}'; set local session_replication_role = origin", "ok"),
        r6_pedido("n01", ("X1", 2), ("X3", 1)), R7_INMEDIATO,
        check("FINX", "select count(*) from tienda_notificaciones where tipo = 'vendedor' and evento = 'pedido_nuevo'", "2"),
        check("FINX", f"select estado || '|' || destinatario from tienda_notificaciones where evento = 'pedido_nuevo' and vendedor_id = {R6_VB}", "pendiente|privado-b@example.org"),
        check("FINX", f"select estado || '|' || (ultimo_error like '%WhatsApp%') from tienda_notificaciones where evento = 'pedido_nuevo' and vendedor_id = '{R6_VA}'", "omitida|true"),
        check("FINX", f"select {datos('B')} like '%RC6-X3%' and {datos('B')} not like '%RC6-X1%' and {datos('A')} like '%RC6-X1%' and {datos('A')} not like '%RC6-X3%'", "t"),
        # Minimización: sin correo del comprador, sin observaciones; teléfono y nombre sí (para gestionar el cobro).
        check("FINX", f"select {datos('B')} not like '%@%' and {datos('B')} not like '%privacidad%'", "t"),
        check("FINX", f"select datos ->> 'aporte_tipo' from tienda_notificaciones where evento = 'pedido_nuevo' and vendedor_id = {R6_VB}", "estimado"),
        # Los avisos de pedido los ve quien ve pedidos; los financieros, solo finanzas.
        check("ORD_VIEW", "select count(*) from tienda_notificaciones where tipo = 'vendedor'", "2"),
        ("ORD_VIEW", "insert into tienda_notificaciones (tipo, destinatario) values ('vendedor', 'x@example.org')", ("err", "permission denied")),
    ])


@test("RC7-N02  DEC-4: catálogo de eventos (pago, cancelación, expiración, prórroga, reembolso, liquidación, cobro, cierre, ajuste) sin duplicados")
def _():
    opb = R6_OPV("n02", "V0002")
    liq = R6_LIQ("V0002")
    return r6_run(R6_MV + [
        r6_pedido("n02", ("X3", 1)), r6_pedido("n02c", ("X3", 1)), r6_pedido("n02e", ("X3", 1)), R7_INMEDIATO,
        ("ORD_STATUS", f"select tienda_prorrogar_reserva({R6_ORD('n02')}, 24, 'El comprador pidió más tiempo')", "ok"), R7_INMEDIATO,
        ("FINX", f"select tienda_op_confirmar_pago({opb})", "ok"), R7_INMEDIATO,
        ("FINX", f"select tienda_op_cancelar({R6_OPV('n02c', 'V0002')}, 'Sin stock')", "ok"), R7_INMEDIATO,
        ("service", f"update tienda_ordenes set reserva_vence_at = now() - interval '1 hour' where id = {R6_ORD('n02e')}", "ok"),
        ("service", "select tienda_expirar_reservas()", "ok"), R7_INMEDIATO,
        ("FINX", f"select tienda_op_entregar({opb})", "ok"),
        ("FINX", f"select tienda_liquidacion_preparar({R6_VB}, array[{opb}])", "ok"), R7_INMEDIATO,
        check("FINX", "select count(*) from tienda_notificaciones where evento like 'liquidacion%'", "0"),   # preparada: aún no se avisa
        ("VALX", f"select tienda_liquidacion_validar({liq}, true)", ("val", "validada")), R7_INMEDIATO,
    ] + r6_conciliar(liq, '{"fecha":"2026-12-01","moneda":"DOP","importe_bruto":255,"referencia_bancaria":"N02"}', archivo="aaaaaaaa-0000-4000-8000-0000000004a1") + [
        R7_INMEDIATO, ("VALX", f"select tienda_liquidacion_confirmar({liq})", "ok"), R7_INMEDIATO,
        ("FINX", f"select tienda_reembolsar_total({opb}, 'Devolución tras liquidar', 'sin_devolucion')", "ok"), R7_INMEDIATO,
        # Repetir el mismo estado no genera un segundo aviso.
        ("service", f"update tienda_orden_vendedores set updated_at = now() where id = {opb}", "ok"), R7_INMEDIATO,
        check("FINX", f"select string_agg(evento || ':' || n, ',' order by evento) from (select evento, count(*) n from tienda_notificaciones where vendedor_id = {R6_VB} group by evento) x",
              "aporte_recibido:1,cancelacion:1,expiracion:1,liquidacion_cerrada:1,liquidacion_validada:1,pago_registrado:1,pedido_nuevo:3,prorroga:1,reembolso:1"),
        check("FINX", f"select bool_and(financiero = (evento in ('liquidacion_validada', 'aporte_recibido', 'liquidacion_cerrada', 'ajuste'))) from tienda_notificaciones where vendedor_id = {R6_VB}", "t"),
        check("ORD_VIEW", "select count(*) from tienda_notificaciones where financiero", "0"),
        check("FINX", "select datos -> 'saldo' ->> 'pendiente' from tienda_notificaciones where evento = 'liquidacion_cerrada'", "0.00"),
        check("FINX", "select datos -> 'reembolso' ->> 'efecto_aporte' from tienda_notificaciones where evento = 'reembolso'", "credito_a_favor"),
    ])


@test("RC7-N03  DEC-4: transacción revertida sin aviso; reclamo atómico; reintento solo de fallidos; reenvío autorizado y auditado")
def _():
    res = []
    psql(RESET_TABLES)
    out = r6_commit(R6_MV + [("service", "select 1", "ok")])
    if "ERROR" in out:
        return [(False, "preparación: " + out[-400:])]
    comp = '{"nombre":"Rev","apellido":"N03","telefono":"+1 809 555 0303","privacidad":true}'
    # 1. Rollback: el pedido no existe y tampoco su aviso.
    dentro = psql("begin; select set_config('request.jwt.claims', '{\"role\":\"service_role\"}', true); set local role service_role; "
         f"select tienda_crear_orden('rc7-orden-n03-rollback', '{comp}'::jsonb, '{items((R6_VID['X3'], 1))}'::jsonb); set constraints all immediate; "
         "select 'DENTRO:' || count(*) from tienda_notificaciones where tipo = 'vendedor'; rollback;")
    n = r6_val("select count(*) from tienda_notificaciones where tipo = 'vendedor'")
    res.append(("DENTRO:1" in dentro and n == "0", f"pedido revertido: aviso creado dentro de la transacción ({'DENTRO:1' in dentro}) y 0 tras revertir ({n})"))
    # 2. Pedido confirmado: aviso pendiente; dos reclamos simultáneos lo reciben una sola vez.
    out = r6_commit([("service", f"select tienda_crear_orden('rc7-orden-n03-ok', '{comp}'::jsonb, '{items((R6_VID['X3'], 1))}'::jsonb)", "ok")])
    if "ERROR" in out:
        return res + [(False, "pedido: " + out[-400:])]
    outs = r6_hilos("service", ["(select count(*) from tienda_notificaciones_vendedor_por_enviar(10))::text"] * 3)
    total = sum(int(o.split("@@")[1].split()[0]) for ok, o in outs if ok)
    res.append((total == 1, f"reclamos simultáneos: {total} entrega(s) del mismo aviso (esperado 1)"))
    nid = r6_val("select id from tienda_notificaciones where tipo = 'vendedor' and evento = 'pedido_nuevo'")
    # 3. Fallo de Brevo: el pedido sigue intacto; reintento solo de fallidos; no autorizado: rechazo.
    r6_commit([("service", f"select tienda_notificacion_resultado('{nid}', false, 'Brevo 401 (clave ficticia)', null)", "ok")])
    pedido = r6_val("select estado || '/' || estado_pago from tienda_ordenes where idempotency_key = 'rc7-orden-n03-ok'")
    res.append((pedido == "recibida/pendiente", f"tras el fallo de envío el pedido sigue: {pedido}"))
    o = r6_commit([("ORD_VIEW", f"select tienda_notificacion_reintentar('{nid}')", "ok")])
    res.append(("permiso" in o, "reintento sin permiso rechazado"))
    o = r6_commit([("ORD_STATUS", f"select tienda_notificacion_reintentar('{nid}')", "ok")])
    res.append(("ERROR" not in o and r6_val(f"select estado from tienda_notificaciones where id = '{nid}'") == "pendiente", "reintento autorizado: vuelve a pendiente"))
    o = r6_commit([("ORD_STATUS", f"select tienda_notificacion_reintentar('{nid}')", "ok")])
    res.append(("Solo se reintentan" in o, "un aviso pendiente no se reintenta (sin duplicar)"))
    r6_commit([("service", "select count(*) from tienda_notificaciones_vendedor_por_enviar(10)", "ok"),
               ("service", f"select tienda_notificacion_resultado('{nid}', true, null, 'msg-123')", "ok")])
    o = r6_commit([("ORD_STATUS", f"select tienda_notificacion_reintentar('{nid}')", "ok")])
    res.append(("Solo se reintentan" in o, "un aviso ya aceptado por Brevo no se reintenta"))
    # 4. Reenvío manual: fila nueva enlazada, con motivo y auditoría; sin motivo o sin permiso: rechazo.
    o = r6_commit([("ORD_STATUS", f"select tienda_notificacion_reenviar('{nid}', 'corto')", "ok")])
    res.append(("mínimo 10" in o, "reenvío sin motivo suficiente rechazado"))
    o = r6_commit([("FVIEW", f"select tienda_notificacion_reenviar('{nid}', 'El vendedor no recibió el aviso')", "ok")])
    res.append(("permiso" in o, "reenvío sin permiso rechazado"))
    o = r6_commit([("ORD_STATUS", f"select tienda_notificacion_reenviar('{nid}', 'El vendedor no recibió el aviso')", "ok")])
    st = r6_val(f"select count(*) || '|' || min(clave) from tienda_notificaciones where reenvio_de = '{nid}'")
    au = r6_val("select count(*) from tienda_auditoria where accion = 'notificacion.reenvio'")
    res.append(("ERROR" not in o and st.endswith(":reenvio:1") and st.startswith("1|") and au == "1", f"reenvío autorizado: {st}; auditoría {au}"))
    prov = r6_val(f"select proveedor_id || '|' || estado from tienda_notificaciones where id = '{nid}'")
    res.append((prov == "msg-123|enviada", f"«enviada» = aceptada por Brevo con su identificador ({prov}); la entrega real no se afirma"))
    psql(RESET_TABLES)
    return [(ok, d) for ok, d in res]


# --- DEC-5: plantillas de perfil (§20-§21, §34) -----------------------------------------------------------------------------
# RC8-02 retira las plantillas de la tienda (DEC-5 de RC7): se usan los roles normales del sistema central.
@test("RC7-T01  RC8-02: plantillas de la tienda retiradas; roles centrales con permisos de tienda (incluidos financieros) y su historial")
def _():
    if r7_sin_roles_centrales(): return r7_sin_roles_centrales()
    return r6_run([
        check("SA", "select count(*) from admin_roles where es_plantilla", "0"),
        ("SA", "insert into admin_roles (name, es_plantilla) values ('X', true)", "ok"),           # la columna se conserva (historia), sin efecto
        ("SA", "select admin_save_role('Tesorería Ana (sintético)', 'Prepara liquidaciones')", "ok"),
        ("SA", "select admin_guardar_permisos_rol((select id from admin_roles where name = 'Tesorería Ana (sintético)'), "
               "array['store_finance.view', 'store_finance.contributions', 'store_finance.prepare', 'store_orders.view'], 'Tesorería: preparación')", "ok"),
        ("SA", "select admin_assign_role('nueva@test.local', (select id from admin_roles where name = 'Tesorería Ana (sintético)'))", "ok"),
        check("NUEVA", "select has_admin_module_permission('store_finance', 'prepare')::text || '|' || has_admin_module_permission('store_finance', 'settle')::text", "true|false"),
        check("SA", "select count(*) from admin_permisos_historial where created_at >= now() and evento in ('rol.permiso_anadido', 'rol.asignado') "
                    "and rol_id = (select id from admin_roles where name = 'Tesorería Ana (sintético)')", "5"),
    ])

# --- DEC-6: tienda inactiva (§26, §34) --------------------------------------------------------------------------------------
@test("RC7-A01  DEC-6: con la tienda inactiva no hay pedidos (ni por la API directa) y la migración no la activa")
def _():
    return r6_run(R6_MV + [
        ("SA", "update tienda_config set activa = false", "ok"),
        ("service", f"select tienda_crear_orden('rc7-inactiva', '{{\"nombre\":\"A\",\"apellido\":\"B\",\"telefono\":\"+1 809 555 0000\",\"privacidad\":true}}'::jsonb, '{items((R6_VID['X1'], 1))}'::jsonb)", ("err", "no está disponible")),
        ("anon", f"select tienda_crear_orden('rc7-inactiva', '{{}}'::jsonb, '[]'::jsonb)", ("err", "permission denied")),
        ("anon", "insert into tienda_ordenes (numero) values ('X')", ("err", "permission denied")),
        ("anon", "update tienda_variantes set reservada = reservada + 1", ("err", "permission denied")),
        ("NUEVA", "with u as (update tienda_config set activa = true returning 1) select count(*) from u", ("val", "0")),   # RLS: sin permiso, 0 filas
        check("SA", "select activa from tienda_config", "f"),
        check("SA", "select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname like 'tienda%' and prosrc ~* 'activa\\s*=\\s*true'", "0"),
    ])


# --- Seguridad transversal (§29) ---------------------------------------------------------------------------------------
@test("RC7-S01  Seguridad: SECURITY DEFINER con search_path fijo, sin acceso anónimo, internas no invocables, RLS en tablas nuevas")
def _():
    nuevas = ("'admin_permiso_solicitudes','admin_permisos_financieros','admin_permisos_historial','tienda_regularizaciones'")
    internas = ("'admin_historial','admin_permiso_financiero_vigente','admin_origen','admin_permisos_de_rol','tienda_liquidacion_saldo','tienda_liquidacion_actualizar_estado','tienda_moneda_pendientes',"
                "'tienda_liq_exigir_otra_persona','tienda_notif_encolar','tienda_notif_operacion','tienda_notif_liquidacion','tienda_notificacion_exigir','admin_nombre',"
                "'tienda_exigir_financiero','tienda_notificaciones_vendedor_por_enviar','tienda_puede_procesar_notificaciones',"
                # OBS-3 (migr. 20261216): solo la usan tienda_orden_admin y tienda_reporte (SECURITY DEFINER); sin ejecución directa.
                "'tienda_reembolso_estado'")
    # RC8: sin el circuito admin_fin_* ni las plantillas; nuevas tienda_monedas_resumen y admin_permisos_financieros_resumen.
    publicas = ("'admin_permisos_financieros_resumen','tienda_monedas_resumen','admin_guardar_permisos_rol','admin_guardar_excepciones',"
                "'tienda_liquidacion_validar','tienda_liquidacion_devolver','tienda_liquidacion_reenviar','tienda_cobro_validar',"
                "'tienda_regularizacion_proponer','tienda_regularizacion_resolver','tienda_liquidaciones_admin','tienda_notificacion_reintentar','tienda_notificacion_reenviar'")
    return r6_run([
        check("service", "select count(*) from pg_proc where pronamespace = 'public'::regnamespace and prosecdef and (proconfig is null or not exists "
                         "(select 1 from unnest(proconfig) c where c like 'search_path=%'))", "0"),
        check("service", f"select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ({publicas}, {internas}) and has_function_privilege('anon', oid, 'execute')", "0"),
        check("service", f"select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ({internas}) and has_function_privilege('authenticated', oid, 'execute')", "0"),
        check("service", f"select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ({publicas}) and has_function_privilege('authenticated', oid, 'execute')", "13"),
        check("service", f"select count(*) from pg_class where relnamespace = 'public'::regnamespace and relname in ({nuevas}) and relrowsecurity", "4"),
        check("service", f"select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name in ({nuevas}) "
                         "and grantee in ('anon', 'authenticated') and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')", "0"),
        check("service", "select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and cmd in ('DELETE', 'UPDATE', 'ALL') "
                         "and (coalesce(qual, '') || coalesce(with_check, '')) like '%tienda-justificantes%'", "0"),
        # IDOR / inyección: un identificador ajeno o malformado no expone datos ni ejecuta texto.
        ("FVIEW", "select tienda_liquidaciones_admin() is not null", ("val", "t")),
        ("ORD_VIEW", "select tienda_liquidaciones_admin()", ("err", "permiso")),
        ("FINX", "select tienda_regularizacion_proponer(gen_random_uuid(), 'diferencia''; drop table tienda_ordenes; --', 1, 'Intento de inyección SQL controlado')", ("err", "no válido")),
        check("service", "select to_regclass('public.tienda_ordenes') is not null", "t"),
    ])
