# Auditoría integral 2026-12-04 (cierre) — regresiones de los defectos AUD-01..AUD-04 (migr. 20261215100000).
# Se carga desde store_audit.py (mismo espacio de nombres: U, VENDEDOR, BASE, run_scenario, aporte...).

ART_ID = "22222222-2222-2222-2222-222222222222"


@test("AUD-01  Historial del acuerdo: sin permiso ni vínculo de colaborador → denegado (también sin sesión)")
def _():
    hist = f"select jsonb_array_length(tienda_acuerdo_historial('{VENDEDOR}'))"
    return run_scenario(BASE + [
        ("SA", f"select tienda_acuerdo_guardar('{VENDEDOR}', 'general', 15, 'Acuerdo general de prueba AUD-01')", "ok"),
        ("SA", hist, ("val", "2")),     # acuerdo.modificado + acuerdo.articulo (BASE); store_vendors.view de la superadministradora
        ("NOROLE", hist, ("err", "No tienes permiso para consultar este acuerdo")),   # antes: devolvía el historial (NULL en la condición)
        ("EDT", hist, ("err", "No tienes permiso para consultar este acuerdo")),      # cuenta con rol, sin store_vendors.view ni ficha
        ("REV", hist, ("err", "No tienes permiso para consultar este acuerdo")),      # cuenta revocada
        ("anon", hist, ("err", "permission denied")),                                   # AUD-02: anon ya no ejecuta la función
        ("NOROLE", "select tienda_rol_colaborador() is not null", ("val", "t")),     # authenticated conserva lo que ya tenía
        ("anon", "select tienda_rol_colaborador()", ("err", "permission denied")),
    ])


@test("AUD-03  Aporte por artículo: porcentaje NULL rechazado (no deja el artículo sin porcentaje)")
def _():
    return run_scenario(BASE + [
        ("SA", f"select tienda_articulo_aporte_fijar('{ART_ID}', null, 'Intento con porcentaje vacío')", ("err", "mayor que 0")),
        ("SA", f"select aporte_pct from tienda_articulos where id = '{ART_ID}'", ("val", "20.00")),
        ("SA", "select count(*) from tienda_auditoria where accion = 'acuerdo.articulo' and detalle ->> 'despues' is null", ("val", "0")),
    ])


@test("AUD-04  Auditoría del perfil: datos personales y bancarios solo como «modificado»; campos comerciales con valores")
def _():
    upd = ("update tienda_vendedores set contacto_telefono = '+18095550404', contacto_email = 'aud04@example.org', datos_bancarios = 'IBAN DO00 SECRETO 1234', "
           f"instrucciones_pago = 'Cuenta secreta 9876', nombre_comercial = 'Vendedor AUD04' where id = '{VENDEDOR}'")
    det = "(select detalle::text from tienda_auditoria where accion = 'vendedor.modificado' order by at desc limit 1)"
    return run_scenario(BASE + [
        ("service", upd, "ok"),
        ("SA", f"select {det} ~ '(5550404|aud04@|SECRETO|9876|vendedor@test.local|8090000000)'", ("val", "f")),
        ("SA", f"select ({det})::jsonb -> 'despues' ->> 'datos_bancarios'", ("val", "modificado")),
        ("SA", f"select ({det})::jsonb -> 'antes' ->> 'contacto_email'", ("val", "protegido")),
        ("SA", f"select ({det})::jsonb -> 'despues' ->> 'nombre_comercial'", ("val", "Vendedor AUD04")),   # dato comercial: con valor
        ("service", f"update tienda_vendedores set perfil_pendiente = '{{\"datos_bancarios\":\"IBAN NUEVO 5555\"}}'::jsonb where id = '{VENDEDOR}'", "ok"),
        ("SA", "select detalle -> 'despues' -> 'perfil_pendiente' from tienda_auditoria where accion = 'vendedor.modificado' and detalle -> 'despues' ? 'perfil_pendiente'", ("val", '["datos_bancarios"]')),
        ("SA", "select count(*) from tienda_auditoria where detalle::text like '%5555%' or detalle::text like '%SECRETO%'", ("val", "0")),
    ])


@test("AUD-06  Propuesta de datos sensibles (perfil_pendiente): sin lectura directa por columna para cuentas de la administración")
def _():
    return run_scenario(BASE + [
        ("service", f"update tienda_vendedores set perfil_pendiente = '{{\"datos_bancarios\":\"IBAN PEND 7777\"}}'::jsonb, perfil_pendiente_at = now() where id = '{VENDEDOR}'", "ok"),
        ("SA", "select perfil_pendiente from tienda_vendedores limit 1", ("err", "permission denied")),
        ("SA", "select datos_bancarios from tienda_vendedores limit 1", ("err", "permission denied")),
        ("SA", f"select perfil_pendiente_at is not null from tienda_vendedores where id = '{VENDEDOR}'", ("val", "t")),   # el aviso de «para revisar» sigue
    ])


@test("OBS-1/2/3  Autorización antes del objeto; «no existe» = «sin autorización» (403, nunca 500); estado de reembolso solo interno")
def _():
    z = "00000000-0000-4000-8000-0000000000fe"
    msg = "No tienes autorización sobre este registro o no existe"
    pasos = []
    for who in ("NOROLE", "EDT", "ORD_VIEW", "SA"):   # sin autorización financiera explícita (la superadministradora tampoco)
        pasos += [(who, f"select tienda_conciliacion_anular('{z}', 'Motivo de prueba OBS')", ("err", msg)),
                  (who, f"select tienda_regularizacion_resolver('{z}', true)", ("err", msg)),
                  (who, f"select tienda_reembolsar_total('{z}', 'Motivo de prueba OBS', 'sin_devolucion')", ("err", "permiso explícito"))]
    pasos += [("SETTLE", f"select tienda_regularizacion_resolver('{z}', true)", ("err", msg)),          # autorizada + inexistente: controlado
              ("SETTLE", f"select tienda_conciliacion_anular('{z}', 'Motivo de prueba OBS')", ("err", msg)),
              ("ORD_REFUND", f"select tienda_reembolsar_total('{z}', 'Motivo de prueba OBS', 'sin_devolucion')", ("err", "Solo se reembolsan")),
              ("ORD_VIEW", f"select tienda_reembolso_estado('{z}')", ("err", "permission denied")),
              ("SA", f"select tienda_reembolso_estado('{z}')", ("err", "permission denied")),
              ("SA", "select count(*) from tienda_auditoria where accion like 'regularizacion.%' or accion = 'cobro.anulado'", ("val", "0"))]
    return run_scenario(BASE + pasos)


@test("M4-01  Aviso interno «Nuevo pedido»: importe y moneda PERSISTIDOS de la operación (no 0), un aviso por destinatario")
def _():
    # Destinataria interna del evento con el permiso requerido (store_orders.view): la superadministradora de las pruebas.
    dest = (f"insert into notification_recipients (form, email, active, evento, user_id) values "
            f"('store', 'sa@test.local', true, 'nuevo_pedido', '{U['SA']}')")
    aviso = "(select cuerpo from tienda_notificaciones where tipo = 'interno' and evento = 'nuevo_pedido' and user_id = '{0}')".format(U['SA'])
    return run_scenario(SHOP + [
        ("service", dest, "ok"),
        crear("clave-m4-aviso", BUYER, items((V1, 2))),
        ("service", "set constraints all immediate", "ok"),          # ejecuta los avisos diferidos dentro de la prueba
        ("SA", f"select {aviso} like '%· total 2,124.00 DOP.'", ("val", "t")),       # 2 × (1000 − 10 %) + ITBIS 18 % = 2124.00
        ("SA", f"select {aviso} like '%total 0.00%'", ("val", "f")),
        ("SA", "select count(*) from tienda_notificaciones where tipo = 'interno' and evento = 'nuevo_pedido'", ("val", "1")),
        ("SA", "select total from tienda_orden_vendedores", ("val", "2124.00")),     # el importe financiero no cambia
    ])


@test("M5-02  Avisos de aporte: el porcentaje se escribe sin punto final («18 %», nunca «18. %»)")
def _():
    # En el harness el colaborador no tiene cuenta vinculada (no se emite aviso): se comprueba la causa raíz en las funciones
    # que redactan esos avisos y el formateador que usan.
    return run_scenario(BASE + [
        ("db", "select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname like 'tienda\\_%' and proname <> 'tienda_pct_texto' and prosrc like '%trim(to_char(%FM990.99%'", ("val", "0")),
        ("SA", f"select tienda_articulo_aporte_fijar('{ART_ID}', 18, 'Prueba del formato del porcentaje')", "ok"),
        ("db", "select count(*) from tienda_notificaciones where titulo ~ '[0-9]\\. %' or cuerpo ~ '[0-9]\\. %'", ("val", "0")),
        ("db", "select public.tienda_pct_texto(18) || '|' || public.tienda_pct_texto(18.5) || '|' || public.tienda_pct_texto(12.25) || '|' || public.tienda_pct_texto(0.5)", ("val", "18|18.5|12.25|0.5")),
        ("SA", f"select aporte_pct from tienda_articulos where id = '{ART_ID}'", ("val", "18.00")),     # el porcentaje guardado no cambia de valor
    ])


@test("M6-01  Catálogo de permisos: ninguna etiqueta visible dice «vendedor» (terminología «colaborador»)")
def _():
    return run_scenario(BASE + [
        ("db", "select count(*) from admin_permission_catalog where label ~* 'vendedor'", ("val", "0")),
        ("db", "select label from admin_permission_catalog where permission_key = 'store_vendors.view'", ("val", "Consultar colaboradores")),
        ("db", "select count(*) from admin_permission_catalog where permission_key like 'store\\_%'", ("val", "25")),   # solo cambia el texto
    ])


@test("M6-02  Cola de avisos: una colaboradora con acceso activo puede pedir su procesamiento; sin acceso, no")
def _():
    puede = f"select tienda_puede_procesar_notificaciones('{U['NOROLE']}')"
    vincular = (f"update tienda_vendedores set user_id = '{U['NOROLE']}', acceso_estado = 'activo', activo = true where id = '{VENDEDOR}'")
    # La preparación del harness borra todos los roles: se recrea el rol de sistema del portal como en la migración 20261211100000.
    asignar = ("with r as (insert into admin_roles (id, name, view_only) values (tienda_rol_colaborador(), 'Colaborador · Tienda Solidaria', false) "
               "on conflict (id) do nothing), p as (insert into admin_role_permissions (role_id, permission_key) values (tienda_rol_colaborador(), 'store_portal.access') "
               f"on conflict do nothing) insert into admin_role_assignments (user_id, role_id) values ('{U['NOROLE']}', tienda_rol_colaborador())")
    return run_scenario(BASE + [
        ("db", puede, ("val", "f")),                                    # cuenta sin rol ni ficha
        ("db", vincular, "ok"),
        ("db", puede, ("val", "f")),                                    # ficha vinculada pero sin el rol del portal
        ("db", asignar, "ok"),
        ("db", puede, ("val", "t")),                                    # colaboradora con acceso activo
        ("db", f"update tienda_vendedores set acceso_estado = 'suspendido' where id = '{VENDEDOR}'", "ok"),
        ("db", puede, ("val", "f")),                                    # acceso suspendido
        ("db", f"select tienda_puede_procesar_notificaciones('{U['SA']}')", ("val", "t")),   # el personal sigue igual
        ("NOROLE", puede, ("err", "permission denied")),                # solo service_role (la Edge Function) la ejecuta
    ])
