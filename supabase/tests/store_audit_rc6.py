# RC6 · Matriz financiera automatizada (§30): vendedores, multivendedor, exigibilidad, reembolsos parciales, ajustes compensables,
# liquidaciones por vendedor, conciliación DOP/EUR, justificantes privados y permisos explícitos.
# Se carga desde store_audit.py (comparte run_scenario, usuarios, CAT, VENDEDOR…). Cada importe esperado sale de un cálculo
# INDEPENDIENTE en Python (Decimal, redondeo por línea a 2 decimales, mitad lejos de cero = round(numeric) de PostgreSQL).
import re
from decimal import Decimal as R6_D, ROUND_HALF_UP

# --- Usuarios y roles adicionales (permisos explícitos, DR-49) ------------------------------------------------------------
U.update({
    "FINX": "00000000-0000-0000-0000-0000000000b1",   # finanzas completas (explícitas) + órdenes + vendedores
    "PREP": "00000000-0000-0000-0000-0000000000b2",   # solo prepara liquidaciones
    "FVIEW": "00000000-0000-0000-0000-0000000000b3",  # finanzas: solo ver (sin justificantes)
    "VEND": "00000000-0000-0000-0000-0000000000b4",   # administra vendedores
    "VALX": "00000000-0000-0000-0000-0000000000b5",   # RC7 (DEC-2): segunda persona de tesorería (valida y cierra)
})
ROLES.update({
    "FinX": ({"store_finance.view", "store_finance.contributions", "store_finance.refund", "store_finance.prepare", "store_finance.settle",
              "store_finance.adjust", "store_finance.receipts", "store_finance.export", "store_orders.view", "store_orders.status",
              "store_orders.confirm_payment", "store_orders.cancel", "store_orders.deliver", "store_vendors.view", "store_vendors.manage",
              "store_articles.view", "store_articles.edit"}, False),
    "Prep": ({"store_finance.view", "store_finance.contributions", "store_finance.prepare", "store_orders.view"}, False),
    "FView": ({"store_finance.view"}, False),
    "Vend": ({"store_vendors.view", "store_vendors.manage"}, False),
    "ValX": ({"store_finance.view", "store_finance.contributions", "store_finance.adjust", "store_finance.settle", "store_finance.receipts",
              "store_finance.export", "store_orders.view"}, False),
})
ASSIGN.update({"FINX": "FinX", "PREP": "Prep", "FVIEW": "FView", "VEND": "Vend", "VALX": "ValX"})

# --- Modelo independiente ---------------------------------------------------------------------------------------------
r6_q2 = lambda x: R6_D(x).quantize(R6_D("0.01"), rounding=ROUND_HALF_UP)
r6_s2 = lambda x: str(r6_q2(x))


def r6_linea(p, q, d, i, a):
    p, d, i, a = R6_D(str(p)), R6_D(str(d)), R6_D(str(i)), R6_D(str(a))
    sub = r6_q2(p * q); des = r6_q2(sub * d / 100); net = sub - des; itb = r6_q2(net * i / 100)
    return dict(q=q, sub=sub, des=des, net=net, itb=itb, tot=net + itb, apo=r6_q2(net * a / 100))


class R6_Reemb:
    """Estado de reembolsos de una línea (regla RC6: fracción ACUMULADA, último reembolso exacto)."""
    def __init__(self, L):
        self.L = L; self.u = 0; self.r = dict(sub=R6_D(0), des=R6_D(0), net=R6_D(0), itb=R6_D(0), tot=R6_D(0), apo=R6_D(0))

    def aplicar(self, unidades=None, importe=None):
        L, r = self.L, self.r
        rest = L["tot"] - r["tot"]
        if unidades is not None:
            m = rest if self.u + unidades == L["q"] else r6_q2(L["tot"] * unidades / L["q"]); self.u += unidades
        else:
            m = r6_q2(importe)
        cum = r["tot"] + m
        if cum == L["tot"]:
            n, d, i, a = L["net"], L["des"], L["itb"], L["apo"]
        else:
            n = r6_q2(L["net"] * cum / L["tot"]); d = r6_q2(L["des"] * cum / L["tot"]); i = cum - n
            if i < r["itb"]: i = r["itb"]; n = cum - i
            if n < r["net"]: n = r["net"]; i = cum - n
            d = max(d, r["des"])
            a = max(r6_q2(L["apo"] * n / L["net"]) if L["net"] else R6_D(0), r["apo"])
        delta = dict(sub=(n + d) - r["sub"], des=d - r["des"], net=n - r["net"], itb=i - r["itb"], tot=m, apo=a - r["apo"])
        self.r = dict(sub=n + d, des=d, net=n, itb=i, tot=cum, apo=a)
        return delta


def r6_suma(lineas, k):
    return sum((l[k] for l in lineas), R6_D(0))


def r6_run(pasos):
    """Las pruebas de concurrencia anteriores CONFIRMAN datos; cada escenario RC6 parte de tablas limpias (y se revierte)."""
    psql(RESET_TABLES)
    return run_scenario(pasos)


# --- Catálogo multivendedor -------------------------------------------------------------------------------------------
R6_VA = VENDEDOR                                              # V0001 (fixture)
# Los códigos salen de una secuencia (no se revierte entre pruebas): B se identifica por su id (variable de sesión), no por su código.
R6_VB = "current_setting('t.vb')::uuid"
R6_QUIEN = f"(case when vendedor_id = '{VENDEDOR}' then 'A' else 'B' end)"
R6_ARTS = {  # clave: (precio, descuento %, ITBIS %, aporte %, vendedor)
    "X1": (1000, 10, 18, 20, "A"), "X2": ("333.33", 0, 18, 15, "A"),
    "X3": (850, 0, 0, 30, "B"), "X4": ("0.35", 0, 18, 10, "B"), "X5": (1250, 5, 16, "12.5", "B"),
}
R6_AID = {k: f"e1000000-0000-4000-8000-00000000000{n + 1}" for n, k in enumerate(R6_ARTS)}
R6_VID = {k: f"e2000000-0000-4000-8000-00000000000{n + 1}" for n, k in enumerate(R6_ARTS)}

R6_MV = [
    ("SA", CAT, "ok"),
    ("FINX", "select set_config('t.vb', tienda_vendedor_guardar(null, '{\"nombre_comercial\":\"Vendedor B\",\"telefono_publico\":\"+1 809 222 0000\","
             "\"instrucciones_pago\":\"Transferencia a la cuenta del vendedor B\",\"contacto_email\":\"privado-b@example.org\",\"contacto_telefono\":\"+18092220001\"}'::jsonb)::text, false) is not null", ("val", "t")),
]
for k, (p, d, i, a, v) in R6_ARTS.items():
    vid = f"'{R6_VA}'" if v == "A" else R6_VB
    R6_MV += [("SA", f"insert into tienda_articulos (id, sku, nombre, descripcion, categoria_id, precio, descuento_pct, itbis_pct, vendedor_id) "
                  f"values ('{R6_AID[k]}', 'RC6-{k}', 'Artículo {k}', 'Sintético RC6', '11111111-1111-1111-1111-111111111111', {p}, {d}, {i}, {vid})", "ok"),
              aporte(R6_AID[k], a),
           ("SA", img(0, R6_AID[k]), "ok"), ("SA", vrow(R6_VID[k], R6_AID[k], "", "", 100), "ok")]
R6_MV += [("SA", "update tienda_articulos set estado = 'publicado' where sku like 'RC6-%'", "ok"), ("SA", "update tienda_config set activa = true", "ok")]

r6_tel = iter(range(1000, 9999))


def r6_pedido(clave, *pares):
    """Crea un r6_pedido (service) y guarda el resultado en la variable de sesión t.<clave>."""
    comp = '{"nombre":"Rc6","apellido":"' + clave + '","telefono":"+1 809 777 ' + f"{next(r6_tel):04d}" + '","privacidad":true}'
    return ("service", f"select set_config('t.{clave}', tienda_crear_orden('rc6-orden-{clave}', '{comp}'::jsonb, '{items(*[(R6_VID[a], c) for a, c in pares])}'::jsonb)::text, false) is not null", ("val", "t"))


def R6_ORD(clave):
    return f"(current_setting('t.{clave}')::jsonb ->> 'id')::uuid"


def R6_OPV(clave, cod):
    """cod: 'V0001' = vendedor A (fixture) · 'V0002' = vendedor B."""
    v = f"'{R6_VA}'" if cod == "V0001" else R6_VB
    return f"(select id from tienda_orden_vendedores where orden_id = {R6_ORD(clave)} and vendedor_id = {v})"


def R6_LIN(clave, art):
    return f"(select id from tienda_orden_lineas where orden_id = {R6_ORD(clave)} and sku = 'RC6-{art}')"


def r6_fila(L):
    return "|".join(r6_s2(L[k]) for k in ("sub", "des", "net", "itb", "tot", "apo"))


R6_COLS = "subtotal || '|' || descuento || '|' || venta_neta || '|' || itbis || '|' || total || '|' || aporte"


def r6_validar_liq(liq, quien="VALX"):
    """RC7 (DEC-2): OTRA persona valida la liquidación (si aún está pendiente de validación)."""
    return (quien, f"select case when estado = 'preparada' then tienda_liquidacion_validar(id, true) else estado end from tienda_liquidaciones_vendedor where id = {liq}", "ok")


def r6_cerrar(liq, args="", quien="VALX"):
    """RC7: validar (si procede) y cerrar con una persona distinta de quien preparó."""
    return [r6_validar_liq(liq), (quien, f"select tienda_liquidacion_confirmar({liq}{args})", "ok")]


def r8_aplicar_credito(liq, importe, proponente="FINX", aprobador="VALX"):
    """RC8-06: el crédito a favor del vendedor ya no se compensa solo al preparar; se aplica con un ajuste «crédito aplicado»
    propuesto por una persona y aprobado por otra (antes: compensación FIFO automática de RC6)."""
    return [r6_validar_liq(liq),
            (proponente, f"select set_config('t.rc', tienda_regularizacion_proponer({liq}, 'credito_aplicado', {importe}, 'Aplicación del crédito a favor del vendedor (RC8-06)')::text, false) is not null", ("val", "t")),
            (aprobador, "select tienda_regularizacion_resolver(current_setting('t.rc')::uuid, true) is not null", ("val", "t"))]


def r6_conciliar(liq, datos, archivo="aaaaaaaa-0000-4000-8000-0000000000c1", quien="FINX", nombre="extracto.pdf", validador="VALX"):
    """Cobro registrado y justificado por `quien` y VALIDADO por otra persona (RC7, DEC-3)."""
    return [
        r6_validar_liq(liq, validador),
        (quien, f"select set_config('t.conc', tienda_conciliacion_registrar({liq}, '{datos}'::jsonb)::text, false) is not null", ("val", "t")),
        (quien, f"insert into storage.objects (bucket_id, name, owner, metadata) values ('tienda-justificantes', 'conciliaciones/' || current_setting('t.conc') || '/{archivo}.pdf', "
                f"auth.uid(), '{{\"mimetype\":\"application/pdf\",\"size\":4096}}')", "ok"),
        (quien, f"select tienda_justificante_registrar('conciliacion', current_setting('t.conc')::uuid, 'conciliaciones/' || current_setting('t.conc') || '/{archivo}.pdf', '{nombre}') is not null", ("val", "t")),
        (validador, "select tienda_cobro_validar(current_setting('t.conc')::uuid, true) is not null", ("val", "t")),
    ]


def R6_LIQ(cod, estado="viva"):
    # RC7: «viva» = pendiente de validación, validada o parcialmente conciliada (antes solo existía «preparada»).
    v = f"'{R6_VA}'" if cod == "V0001" else R6_VB
    cond = "lv.estado in ('preparada', 'validada', 'conciliada_parcial')" if estado == "viva" else f"lv.estado = '{estado}'"
    return f"(select id from tienda_liquidaciones_vendedor lv where {cond} and lv.vendedor_id = {v} order by lv.preparada_at desc, lv.numero desc limit 1)"


# --- M01-M04: un vendedor con varios artículos, varios vendedores en un carrito, ITBIS distintos, exento, redondeo límite ------
@test("RC6-M01  Carrito multivendedor: una operación por vendedor, importes por línea/operación/pedido y vista pública sin aporte")
def _():
    Ls = {"X1": r6_linea(1000, 3, 10, 18, 20), "X2": r6_linea("333.33", 3, 0, 18, 15), "X3": r6_linea(850, 2, 0, 0, 30),
          "X4": r6_linea("0.35", 1, 0, 18, 10), "X5": r6_linea(1250, 4, 5, 16, "12.5")}
    A = [Ls["X1"], Ls["X2"]]; B = [Ls["X3"], Ls["X4"], Ls["X5"]]
    tot = lambda g: "|".join(r6_s2(r6_suma(g, k)) for k in ("sub", "des", "net", "itb", "tot", "apo"))
    pasos = R6_MV + [r6_pedido("m01", ("X1", 3), ("X2", 3), ("X3", 2), ("X4", 1), ("X5", 4)),
                  check("FINX", f"select count(*) from tienda_orden_vendedores where orden_id = {R6_ORD('m01')}", "2"),
                  check("FINX", f"select string_agg({R6_QUIEN} || ':' || (right(referencia, 5) = vendedor_codigo), ',' order by {R6_QUIEN}) from tienda_orden_vendedores where orden_id = {R6_ORD('m01')}", "A:true,B:true"),
                  check("FINX", f"select bool_and(referencia like o.numero || '-V%') from tienda_orden_vendedores s join tienda_ordenes o on o.id = s.orden_id where o.id = {R6_ORD('m01')}", "t")]
    for k, L in Ls.items():
        pasos.append(check("FINX", f"select {R6_COLS} from tienda_orden_lineas where id = {R6_LIN('m01', k)}", r6_fila(L)))
    pasos += [check("FINX", f"select {R6_COLS} from tienda_orden_vendedores where id = {R6_OPV('m01', 'V0001')}", tot(A)),
              check("FINX", f"select {R6_COLS} from tienda_orden_vendedores where id = {R6_OPV('m01', 'V0002')}", tot(B)),
              check("FINX", f"select subtotal || '|' || descuento_total || '|' || venta_neta || '|' || itbis_total || '|' || total || '|' || aporte_total from tienda_ordenes where id = {R6_ORD('m01')}", tot(A + B)),
              check("FINX", f"select (current_setting('t.m01')::jsonb -> 'operaciones' -> 1 ->> 'total')", r6_s2(r6_suma(B, "tot"))),
              # Vista del comprador: operaciones con vendedor e instrucciones de pago; nunca el aporte ni datos privados del vendedor.
              ("anon", f"select set_config('t.pub', tienda_orden_publica(current_setting('t.m01')::jsonb ->> 'numero', current_setting('t.m01')::jsonb ->> 'token')::text, false) is not null", ("val", "t")),
              check("anon", "select jsonb_array_length(current_setting('t.pub')::jsonb -> 'operaciones')", "2"),
              check("anon", "select current_setting('t.pub')::jsonb -> 'operaciones' -> 1 ->> 'instrucciones_pago'", "Transferencia a la cuenta del vendedor B"),
              check("anon", "select current_setting('t.pub') ~* 'aporte|privado-b@|contacto_email|identificacion'", "f")]
    return r6_run(pasos)


# --- M05-M08: pago parcial, entrega independiente, expiración independiente, cancelación de un vendedor ----------------------
@test("RC6-M05  Pago, entrega, expiración y cancelación independientes por vendedor; estado del pedido derivado")
def _():
    sto = lambda a: f"(select cantidad || '/' || reservada from tienda_variantes where id = '{R6_VID[a]}')"
    return r6_run(R6_MV + [
        r6_pedido("m05", ("X1", 2), ("X3", 2)),
        check("FINX", sto("X1"), "100/2"), check("FINX", sto("X3"), "100/2"),
        ("ORD_PAY", f"select tienda_op_confirmar_pago({R6_OPV('m05', 'V0001')}, 'TRF-A')", "ok"),
        check("FINX", f"select estado || '/' || estado_pago from tienda_ordenes where id = {R6_ORD('m05')}", "recibida/parcial"),
        check("FINX", sto("X1"), "98/0"), check("FINX", sto("X3"), "100/2"),          # solo se consolida el stock de A
        ("ORD_PAY", f"select tienda_op_confirmar_pago({R6_OPV('m05', 'V0001')}, 'otra vez')", ("err", "ya fue gestionado")),
        ("ORD_DELIVER", f"select tienda_op_entregar({R6_OPV('m05', 'V0001')})", "ok"),
        ("ORD_DELIVER", f"select tienda_op_entregar({R6_OPV('m05', 'V0002')})", ("err", "pago confirmado")),
        check("FINX", f"select estado || '/' || estado_pago from tienda_ordenes where id = {R6_ORD('m05')}", "en_proceso/parcial"),
        # La reserva vence: solo expira la operación pendiente (B); A (pagada y entregada) no se toca.
        ("service", "select tienda_expirar_reservas(now() + interval '10000 hours')", ("val", "1")),
        check("FINX", f"select string_agg({R6_QUIEN} || ':' || estado || '/' || estado_pago, ',' order by {R6_QUIEN}) from tienda_orden_vendedores where orden_id = {R6_ORD('m05')}",
              "A:entregada/pagado,B:expirada/pendiente"),
        check("FINX", f"select estado || '/' || estado_pago from tienda_ordenes where id = {R6_ORD('m05')}", "entregada/pagado"),
        check("FINX", sto("X3"), "100/0"),
        ("service", "select tienda_expirar_reservas(now() + interval '10000 hours')", ("val", "0")),   # idempotente
        ("ORD_PAY", f"select tienda_op_confirmar_pago({R6_OPV('m05', 'V0002')}, 'tarde')", ("err", "expiró")),
    ]) + r6_run(R6_MV + [
        r6_pedido("m08", ("X2", 1), ("X5", 1)),
        ("ORD_PAY", f"select tienda_op_confirmar_pago({R6_OPV('m08', 'V0001')})", "ok"),
        ("ORD_CANCEL", f"select tienda_op_cancelar({R6_OPV('m08', 'V0002')}, 'El comprador ya no lo quiere')", "ok"),
        ("ORD_CANCEL", f"select tienda_op_cancelar({R6_OPV('m08', 'V0001')}, 'x')", ("err", "registra primero el reembolso")),
        check("FINX", f"select estado || '/' || estado_pago from tienda_ordenes where id = {R6_ORD('m08')}", "recibida/pagado"),
        check("FINX", f"select cantidad || '/' || reservada from tienda_variantes where id = '{R6_VID['X5']}'", "100/0"),
        ("ORD_VIEW", f"select tienda_op_cancelar({R6_OPV('m08', 'V0001')}, 'x')", ("err", "permiso")),
    ])


# --- M09-M10 y DR-45: exigibilidad en la base de datos ----------------------------------------------------------------------
@test("RC6-M09  Exigibilidad (DR-45): pagado sin entregar, de otro vendedor o ya incluido no se liquida, ni por API ni por escritura directa")
def _():
    A = r6_linea(1000, 1, 10, 18, 20)["apo"]
    return r6_run(R6_MV + [
        r6_pedido("m09", ("X1", 1), ("X3", 1)),
        ("ORD_PAY", f"select tienda_confirmar_pago({R6_ORD('m09')}, 'TRF')", "ok"),
        check("PREP", "select count(*) from tienda_aportes_pendientes()", "0"),
        ("PREP", f"select tienda_liquidacion_preparar('{R6_VA}', array[{R6_OPV('m09', 'V0001')}])", ("err", "no está entregada")),
        ("ORD_DELIVER", f"select tienda_op_entregar({R6_OPV('m09', 'V0001')})", "ok"),
        check("PREP", f"select string_agg(numero, ',') = (select referencia from tienda_orden_vendedores where id = {R6_OPV('m09', 'V0001')}) from tienda_aportes_pendientes()", "t"),
        check("PREP", f"select jsonb_array_length(tienda_liquidables('{R6_VA}'))", "1"),
        ("PREP", f"select tienda_liquidacion_preparar('{R6_VA}', array[{R6_OPV('m09', 'V0002')}])", ("err", "otro vendedor")),
        ("PREP", f"select tienda_liquidacion_preparar('{R6_VA}', array[{R6_OPV('m09', 'V0001')}])", "ok"),
        check("FINX", f"select aporte_bruto || '|' || aporte_neto from tienda_liquidaciones_vendedor where id = {R6_LIQ('V0001')}", f"{r6_s2(A)}|{r6_s2(A)}"),
        ("PREP", f"select tienda_liquidacion_preparar('{R6_VA}', array[{R6_OPV('m09', 'V0001')}])", ("err", "ya está incluida")),
        # Escritura directa (service_role) también bloqueada por el disparador.
        ("service", f"insert into tienda_liquidacion_items (liquidacion_id, orden_vendedor_id, aporte_exigible) values ({R6_LIQ('V0001')}, {R6_OPV('m09', 'V0002')}, 1)", ("err", "no liquidable")),
        ("service", f"update tienda_liquidacion_items set aporte_exigible = 1", ("err", "no se modifican")),
        ("service", "update tienda_liquidaciones_vendedor set aporte_neto = 1, aporte_bruto = 1", ("err", "no se modifican")),   # ni service_role
        ("service", "update tienda_liquidaciones_vendedor set aporte_neto = 1", ("err", "tienda_liq_neto")),
    ]) + r6_run(R6_MV + [
        r6_pedido("m10", ("X1", 1)),
        ("ORD_PAY", f"select tienda_confirmar_pago({R6_ORD('m10')})", "ok"), ("ORD_DELIVER", f"select tienda_entregar_orden({R6_ORD('m10')})", "ok"),
        ("PREP", f"select tienda_liquidacion_preparar('{R6_VA}', array[{R6_OPV('m10', 'V0001')}])", "ok"),
        ("PREP", f"select tienda_liquidacion_descartar({R6_LIQ('V0001')}, 'Preparada por error')", "ok"),
        check("FINX", "select count(*) from tienda_liquidacion_items where activo", "0"),
        ("PREP", f"select tienda_liquidacion_preparar('{R6_VA}', array[{R6_OPV('m10', 'V0001')}])", "ok"),     # liberada: se vuelve a preparar
        check("FINX", "select count(*) || '|' || count(*) filter (where estado = 'descartada') from tienda_liquidaciones_vendedor", "2|1"),
        ("service", "delete from tienda_liquidacion_items", ("err", "no se elimina")),
    ])


# --- M11-M15: reembolsos parciales, múltiples, totales y excesivos ----------------------------------------------------------
@test("RC6-M11  Reembolsos: por unidades, por importe, múltiples hasta el total exacto, inventario y excesos rechazados")
def _():
    L = r6_linea(1250, 4, 5, 16, "12.5"); R = R6_Reemb(L)
    d1 = R.aplicar(unidades=1); d2 = R.aplicar(importe="100.00"); d3 = R.aplicar(unidades=3)
    fila_r = lambda d: "|".join(r6_s2(d[k]) for k in ("sub", "des", "net", "itb", "tot", "apo"))
    # Todas las filas comparten now() (misma transacción): cada reembolso se localiza por su motivo.
    RL = f"(select l.{{}} from tienda_reembolso_lineas l join tienda_reembolsos r on r.id = l.reembolso_id where r.orden_vendedor_id = {R6_OPV('m11', 'V0002')} and r.motivo = '{{}}')"
    rcols = "subtotal || '|' || descuento || '|' || venta_neta || '|' || itbis || '|' || total || '|' || aporte"
    stock = f"(select cantidad || '/' || reservada from tienda_variantes where id = '{R6_VID['X5']}')"
    return r6_run(R6_MV + [
        r6_pedido("m11", ("X5", 4), ("X3", 1), ("X1", 1)),
        ("ORD_PAY", f"select tienda_confirmar_pago({R6_ORD('m11')})", "ok"), ("ORD_DELIVER", f"select tienda_entregar_orden({R6_ORD('m11')})", "ok"),
        check("FINX", stock, "96/0"),
        ("ORD_PAY", f"select tienda_reembolsar({R6_OPV('m11', 'V0002')}, jsonb_build_array(jsonb_build_object('linea_id', {R6_LIN('m11', 'X5')}, 'cantidad', 1, 'tratamiento', 'devolucion_reponer')), 'Talla equivocada')", ("err", "permiso")),
        ("SA", f"select tienda_reembolsar({R6_OPV('m11', 'V0002')}, jsonb_build_array(jsonb_build_object('linea_id', {R6_LIN('m11', 'X5')}, 'cantidad', 1, 'tratamiento', 'devolucion_reponer')), 'Talla equivocada')", ("err", "permiso explícito")),
        ("FINX", f"select tienda_reembolsar({R6_OPV('m11', 'V0002')}, jsonb_build_array(jsonb_build_object('linea_id', {R6_LIN('m11', 'X5')}, 'cantidad', 1, 'tratamiento', 'devolucion_reponer')), 'x')", ("err", "motivo")),
        ("FINX", f"select tienda_reembolsar({R6_OPV('m11', 'V0002')}, jsonb_build_array(jsonb_build_object('linea_id', {R6_LIN('m11', 'X5')}, 'cantidad', 1, 'tratamiento', 'devolucion_reponer')), 'Talla equivocada', 'DEV-1')", "ok"),
        check("FINX", f"select {rcols} from tienda_reembolso_lineas where id = {RL.format('id', 'Talla equivocada')}", fila_r(d1)),
        check("FINX", stock, "97/0"),                                                                        # repuesta 1 unidad
        ("FINX", f"select tienda_reembolsar({R6_OPV('m11', 'V0002')}, jsonb_build_array(jsonb_build_object('linea_id', {R6_LIN('m11', 'X5')}, 'importe', 100.00)), 'Compensación por demora')", "ok"),
        check("FINX", f"select {rcols} from tienda_reembolso_lineas where id = {RL.format('id', 'Compensación por demora')}", fila_r(d2)),
        check("FINX", stock, "97/0"),                                                                        # sin devolución: no repone
        check("FINX", f"select estado || '/' || estado_pago from tienda_orden_vendedores where id = {R6_OPV('m11', 'V0002')}", "entregada/reembolsado_parcial"),
        check("FINX", f"select estado_pago from tienda_ordenes where id = {R6_ORD('m11')}", "reembolsado_parcial"),
        # Excesos: más unidades de las disponibles, más importe que el pendiente, importe con más de 2 decimales.
        ("FINX", f"select tienda_reembolsar({R6_OPV('m11', 'V0002')}, jsonb_build_array(jsonb_build_object('linea_id', {R6_LIN('m11', 'X5')}, 'cantidad', 4)), 'Demasiado')", ("err", "disponibles: 3")),
        ("FINX", f"select tienda_reembolsar({R6_OPV('m11', 'V0002')}, jsonb_build_array(jsonb_build_object('linea_id', {R6_LIN('m11', 'X5')}, 'importe', {r6_s2(d3['tot'] + R6_D('0.01'))})), 'Demasiado')", ("err", "supera")),
        ("FINX", f"select tienda_reembolsar({R6_OPV('m11', 'V0002')}, jsonb_build_array(jsonb_build_object('linea_id', {R6_LIN('m11', 'X5')}, 'importe', 1.005)), 'Decimales')", ("err", "no válido")),
        ("FINX", f"select tienda_reembolsar({R6_OPV('m11', 'V0002')}, jsonb_build_array(jsonb_build_object('linea_id', {R6_LIN('m11', 'X3')}, 'cantidad', 1, 'importe', 5)), 'Ambos')", ("err", "uno de los dos")),
        ("FINX", f"select tienda_reembolsar({R6_OPV('m11', 'V0001')}, jsonb_build_array(jsonb_build_object('linea_id', {R6_LIN('m11', 'X5')}, 'cantidad', 1)), 'Otra operación')", ("err", "no pertenece")),
        ("service", f"update tienda_orden_lineas set reemb_total = total + 1 where id = {R6_LIN('m11', 'X5')}", ("err", "tienda_linea_reembolso_limites")),
        # Último reembolso: las 3 unidades restantes (defectuosas, sin reposición) cuadran EXACTAMENTE con la línea.
        ("FINX", f"select tienda_reembolsar({R6_OPV('m11', 'V0002')}, jsonb_build_array(jsonb_build_object('linea_id', {R6_LIN('m11', 'X5')}, 'cantidad', 3, 'tratamiento', 'defectuoso')), 'Lote defectuoso')", "ok"),
        check("FINX", f"select {rcols} from tienda_reembolso_lineas where id = {RL.format('id', 'Lote defectuoso')}", fila_r(d3)),
        check("FINX", f"select (reemb_subtotal, reemb_descuento, reemb_neta, reemb_itbis, reemb_total, reemb_aporte, cantidad_reembolsada) = (subtotal, descuento, venta_neta, itbis, total, aporte, cantidad) from tienda_orden_lineas where id = {R6_LIN('m11', 'X5')}", "t"),
        check("FINX", stock, "97/0"),                                                                        # defectuoso: no repone
        check("FINX", "select count(*) from tienda_movimientos_stock", "1"),
        ("FINX", f"select tienda_reembolsar({R6_OPV('m11', 'V0002')}, jsonb_build_array(jsonb_build_object('linea_id', {R6_LIN('m11', 'X5')}, 'importe', 0.01)), 'Más importe')", ("err", "supera")),
        # Ajustes antes de liquidar: reducen lo exigible (un registro por reembolso con aporte).
        check("FINX", f"select string_agg(tipo || ':' || importe, ',' order by importe) from tienda_ajustes_vendedor where orden_vendedor_id = {R6_OPV('m11', 'V0002')}",
              ",".join(f"reduccion_exigible:{r6_s2(x)}" for x in sorted(d["apo"] for d in (d1, d2, d3) if d["apo"] > 0))),
        check("PREP", f"select aporte from tienda_aportes_pendientes() where orden_id = {R6_OPV('m11', 'V0002')}", r6_s2(r6_linea(850, 1, 0, 0, 30)["apo"])),
        # Registrar ≠ pagar: el reembolso consta como ejecutado solo cuando se anota.
        check("FINX", f"select count(*) filter (where ejecutado_at is null) from tienda_reembolsos where orden_vendedor_id = {R6_OPV('m11', 'V0002')}", "3"),
        ("FINX", f"select tienda_reembolso_ejecutado((select id from tienda_reembolsos where orden_vendedor_id = {R6_OPV('m11', 'V0002')} order by created_at limit 1), 'TRF-DEV-1')", "ok"),
        ("FINX", f"select tienda_reembolso_ejecutado((select id from tienda_reembolsos where orden_vendedor_id = {R6_OPV('m11', 'V0002')} order by created_at limit 1), 'TRF-DEV-1')", ("err", "ya consta")),
        ("service", "delete from tienda_reembolsos", ("err", "no se elimina")),
    ]) + r6_run(R6_MV + [
        # Reembolso total de una operación NO entregada con cancelación previa: repone y cancela solo esa operación.
        r6_pedido("m14", ("X2", 2), ("X4", 3)),
        ("ORD_PAY", f"select tienda_confirmar_pago({R6_ORD('m14')})", "ok"),
        ("FINX", f"select tienda_reembolsar_total({R6_OPV('m14', 'V0002')}, 'Sin existencias reales', 'cancelacion_previa')", "ok"),
        check("FINX", f"select string_agg({R6_QUIEN} || ':' || estado || '/' || estado_pago, ',' order by {R6_QUIEN}) from tienda_orden_vendedores where orden_id = {R6_ORD('m14')}",
              "A:recibida/pagado,B:cancelada/reembolsado"),
        check("FINX", f"select cantidad || '/' || reservada from tienda_variantes where id = '{R6_VID['X4']}'", "100/0"),
        check("FINX", f"select tipo from tienda_reembolsos where orden_vendedor_id = {R6_OPV('m14', 'V0002')}", "total"),
        ("FINX", f"select tienda_reembolsar_total({R6_OPV('m14', 'V0002')}, 'Otra vez', 'sin_devolucion')", ("err", "Solo se reembolsan")),
        ("FINX", f"select tienda_reembolsar_total({R6_OPV('m14', 'V0001')}, 'Entregado y devuelto', 'cancelacion_previa')", "ok"),
        check("FINX", f"select estado || '/' || estado_pago from tienda_ordenes where id = {R6_ORD('m14')}", "cancelada/reembolsado"),
    ])


# --- M12, M16: reembolso tras liquidar, créditos y compensación (parcial, total, mayor que el aporte, nunca entre vendedores) --
@test("RC6-M12  Ajustes: crédito tras liquidar, compensación FIFO parcial y total, saldo restante, sin cruces ni doble aplicación")
def _():
    X3 = r6_linea(850, 2, 0, 0, 30); X4 = r6_linea("0.35", 1, 0, 18, 10); X3b = r6_linea(850, 2, 0, 0, 30)
    cred = X3["apo"]                                # reembolso total de X3 tras liquidar → crédito = su aporte (510.00)
    c1 = min(cred, X4["apo"]); saldo1 = cred - c1     # 2.ª liquidación: aporte 0.04 → compensa 0.04
    c2 = min(saldo1, X3b["apo"]); saldo2 = saldo1 - c2  # 3.ª liquidación: aporte 510.00 → compensa 509.96, neto 0.04
    liq = lambda: R6_LIQ("V0002")
    return r6_run(R6_MV + [
        r6_pedido("m12", ("X3", 2)),
        ("ORD_PAY", f"select tienda_confirmar_pago({R6_ORD('m12')})", "ok"), ("ORD_DELIVER", f"select tienda_entregar_orden({R6_ORD('m12')})", "ok"),
        ("PREP", f"select tienda_liquidacion_preparar({R6_VB}, array[{R6_OPV('m12', 'V0002')}])", "ok"),
    ] + r6_conciliar(liq(), f'{{"fecha":"2026-12-01","moneda":"DOP","importe_bruto":{r6_s2(cred)},"referencia_bancaria":"TRF-B-1"}}') + [
        # RC6: con la operación en una liquidación preparada no se registraban reembolsos. RC7 (DEC-2): con cobros en curso
        # tampoco (sin ellos, el reembolso invalida la liquidación: ver RC7-L06). Mismo objetivo: no liquidar lo reembolsado.
        ("FINX", f"select tienda_reembolsar_total({R6_OPV('m12', 'V0002')}, 'Devolución completa', 'devolucion_reponer')", ("err", "cobros o regularizaciones en curso")),
    ] + r6_cerrar(liq(), ", '2026-12-01'") + [
        ("FINX", f"select tienda_reembolsar_total({R6_OPV('m12', 'V0002')}, 'Devolución completa', 'devolucion_reponer')", "ok"),
        check("FINX", "select tipo || '|' || importe || '|' || (liquidacion_origen_id is not null) from tienda_ajustes_vendedor", f"credito_vendedor|{r6_s2(cred)}|true"),
        check("FINX", f"select aporte_neto || '|' || estado from tienda_liquidaciones_vendedor where vendedor_id = {R6_VB}", f"{r6_s2(cred)}|confirmada"),   # original intacta
        check("FINX", f"select reemb_aporte_liquidado from tienda_orden_lineas where id = {R6_LIN('m12', 'X3')}", r6_s2(cred)),
        # Compensación parcial: el crédito supera el aporte de la siguiente liquidación → neto 0 y queda saldo.
        r6_pedido("m12b", ("X4", 1)),
        ("ORD_PAY", f"select tienda_confirmar_pago({R6_ORD('m12b')})", "ok"), ("ORD_DELIVER", f"select tienda_entregar_orden({R6_ORD('m12b')})", "ok"),
        ("PREP", f"select tienda_liquidacion_preparar({R6_VB}, array[{R6_OPV('m12b', 'V0002')}])", "ok"),
        # RC8-06: sin compensación automática al preparar (antes: ajustes {c1}); el crédito se aplica con un ajuste autorizado.
        check("FINX", f"select aporte_bruto || '|' || ajustes_aplicados || '|' || aporte_neto from tienda_liquidaciones_vendedor where id = {liq()}", f"{r6_s2(X4['apo'])}|0.00|{r6_s2(X4['apo'])}"),
        ("FINX", f"select tienda_regularizacion_proponer({liq()}, 'credito_aplicado', 0.04, 'Aplicación del crédito antes de validar')", ("err", "no admite regularizaciones")),
    ] + r8_aplicar_credito(liq(), r6_s2(c1)) + [
        check("FINX", f"select r -> 'saldo' ->> 'pendiente' from jsonb_array_elements(tienda_liquidaciones_admin()) r where (r ->> 'id')::uuid = {liq()}", "0.00"),
    ] + r6_cerrar(liq()) + [                                                                                 # pendiente 0 por el crédito aplicado
        check("FINX", "select a.importe - (select sum(x.importe) from tienda_ajuste_aplicaciones x where x.ajuste_id = a.id and x.activo) from tienda_ajustes_vendedor a", r6_s2(saldo1)),
        # Compensación del resto (total del crédito) en la siguiente; el neto restante se concilia.
        r6_pedido("m12c", ("X3", 2)),
        ("ORD_PAY", f"select tienda_confirmar_pago({R6_ORD('m12c')})", "ok"), ("ORD_DELIVER", f"select tienda_entregar_orden({R6_ORD('m12c')})", "ok"),
        ("PREP", f"select tienda_liquidacion_preparar({R6_VB}, array[{R6_OPV('m12c', 'V0002')}])", "ok"),
        check("FINX", f"select aporte_bruto || '|' || ajustes_aplicados || '|' || aporte_neto from tienda_liquidaciones_vendedor where id = {liq()}", f"{r6_s2(X3b['apo'])}|0.00|{r6_s2(X3b['apo'])}"),
        # Más de lo disponible: rechazado (crédito disponible = saldo1).
        r6_validar_liq(liq()),
        ("FINX", f"select tienda_regularizacion_proponer({liq()}, 'credito_aplicado', {r6_s2(saldo1 + R6_D('0.01'))}, 'Crédito mayor que el disponible')", ("err", "supera")),
    ] + r8_aplicar_credito(liq(), r6_s2(c2)) + [
        check("FINX", f"select r -> 'saldo' ->> 'pendiente' from jsonb_array_elements(tienda_liquidaciones_admin()) r where (r ->> 'id')::uuid = {liq()}", r6_s2(X3b['apo'] - c2)),
        check("FINX", "select sum(importe) from tienda_ajuste_aplicaciones where activo", r6_s2(cred - saldo2)),
        # Doble aplicación y cruce entre vendedores: rechazados también por escritura directa.
        ("service", f"insert into tienda_ajuste_aplicaciones (ajuste_id, liquidacion_id, importe) select id, {liq()}, 0.01 from tienda_ajustes_vendedor", ("err", "saldo suficiente")),
        ("service", f"insert into tienda_liquidaciones_vendedor (id, numero, vendedor_id, aporte_bruto, aporte_neto) values ('99999999-9999-9999-9999-99999999aaaa', 'SEÑUELO-A', '{R6_VA}', 1, 1)", "ok"),
        ("service", "insert into tienda_ajuste_aplicaciones (ajuste_id, liquidacion_id, importe) select id, '99999999-9999-9999-9999-99999999aaaa', 0.01 from tienda_ajustes_vendedor", ("err", "entre vendedores")),
        ("service", "update tienda_ajuste_aplicaciones set importe = 1", ("err", "no se modifican")),
        check("FVIEW", "select tienda_dashboard() #>> '{aportes,saldo_favor_vendedores}'", r6_s2(saldo2)),
        check("FVIEW", f"select (r ->> 'saldo') from jsonb_array_elements(tienda_reporte(p_tipo => 'ajustes')) r", r6_s2(saldo2)),
        # RC8-06: un crédito aplicado por un ajuste APROBADO no se libera descartando (el ajuste aprobado no se anula en silencio).
        ("PREP", f"select tienda_liquidacion_descartar({liq()}, 'Revisión del importe')", ("err", "Solo se descartan")),
        check("FINX", "select a.importe - coalesce((select sum(x.importe) from tienda_ajuste_aplicaciones x where x.ajuste_id = a.id and x.activo), 0) from tienda_ajustes_vendedor a", r6_s2(saldo2)),
    ])


# --- M18: conciliación DOP/EUR, comisiones, diferencias ----------------------------------------------------------------------
# RC8-01 sustituye la conciliación DOP/EUR de RC6: cobros en la moneda única de la tienda, comisión aparte, sin tipos de cambio.
@test("RC6-M18  RC8-01: cobro en moneda única (sin conversiones), comisión separada, otras monedas rechazadas y exceso tratado")
def _():
    A = r6_linea(1000, 3, 10, 18, 20)["apo"]                                   # 540.00 DOP exigibles
    bruto, com = R6_D("560.00"), R6_D("7.90")                                  # se reciben 20.00 de más
    liq = R6_LIQ("V0001")
    cobro = lambda extra: f"select tienda_conciliacion_registrar({liq}, '{{\"fecha\":\"2026-12-01\",\"importe_bruto\":100{extra}}}'::jsonb)"
    return r6_run(R6_MV + [
        r6_pedido("m18", ("X1", 3)),
        ("ORD_PAY", f"select tienda_confirmar_pago({R6_ORD('m18')})", "ok"), ("ORD_DELIVER", f"select tienda_entregar_orden({R6_ORD('m18')})", "ok"),
        ("PREP", f"select tienda_liquidacion_preparar('{R6_VA}', array[{R6_OPV('m18', 'V0001')}], current_date - 30, current_date, 'Diciembre')", "ok"),
        ("FINX", cobro(''), ("err", "aún no está validada")),                                     # RC7 (DEC-2/3)
        r6_validar_liq(liq),
        ("FVIEW", cobro(''), ("err", "permiso")),
        ("FINX", cobro(',"moneda":"EUR"'), ("err", "otra moneda")),
        ("FINX", cobro(',"tipo_cambio":2'), ("err", "una sola moneda")),
        ("FINX", cobro(',"tipo_cambio_referencia":62.9'), ("err", "una sola moneda")),
        ("FINX", cobro(',"comision":1,"comision_moneda":"USD"'), ("err", "una sola moneda")),
        ("FINX", f"select tienda_conciliacion_registrar({liq}, '{{\"fecha\":\"2999-01-01\",\"importe_bruto\":100}}'::jsonb)", ("err", "no futura")),
        ("FINX", cobro(',"comision":100'), ("err", "Comisión no válida")),
        ("FINX", cobro(',"iban":"x"'), ("err", "Campo no admitido")),
    ] + r6_conciliar(liq, f'{{"fecha":"2026-12-01","metodo":"transferencia","importe_bruto":{bruto},"comision":{com},"referencia_bancaria":"TRF-123","observaciones":"Comisión del banco receptor"}}') + [
        check("FINX", "select moneda || '|' || tipo_cambio || '|' || importe_neto || '|' || equivalente_dop || '|' || comision_dop || '|' || coalesce(diferencia_cambio_dop::text, '-') from tienda_conciliaciones",
              f"DOP|1.000000|{r6_s2(bruto - com)}|{r6_s2(bruto)}|{r6_s2(com)}|-"),
        # El exceso no se apropia como aporte: se trata con un ajuste autorizado antes del cierre (RC7 DEC-3).
        ("VALX", f"select tienda_liquidacion_confirmar({liq})", ("err", "exceso")),
        ("FINX", f"select set_config('t.reg', tienda_regularizacion_proponer({liq}, 'exceso_credito', {r6_s2(bruto - A)}, 'Exceso recibido: crédito a favor del vendedor')::text, false) is not null", ("val", "t")),
        ("FINX", "insert into storage.objects (bucket_id, name, owner, metadata) values ('tienda-justificantes', 'regularizaciones/' || current_setting('t.reg') || '/aaaaaaaa-0000-4000-8000-0000000000e1.pdf', auth.uid(), '{\"mimetype\":\"application/pdf\",\"size\":100}')", "ok"),
        ("FINX", "select tienda_justificante_registrar('regularizacion', current_setting('t.reg')::uuid, 'regularizaciones/' || current_setting('t.reg') || '/aaaaaaaa-0000-4000-8000-0000000000e1.pdf', 'acuerdo.pdf') is not null", ("val", "t")),
        ("VALX", "select tienda_regularizacion_resolver(current_setting('t.reg')::uuid, true) is not null", ("val", "t")),
        ("VALX", f"select tienda_liquidacion_confirmar({liq})", "ok"),
        ("VALX", f"select tienda_conciliacion_anular((select id from tienda_conciliaciones where estado = 'validada' limit 1), 'Tarde')", ("err", "ya está cerrada")),
        ("service", "update tienda_conciliaciones set importe_bruto = 1 where estado = 'validada'", ("err", "no se modifica")),
        ("service", "update tienda_liquidaciones_vendedor set notas = 'cambio' where estado = 'confirmada'", ("err", "no se modifica")),
        check("FINX", "select aporte_neto from tienda_liquidaciones_vendedor where estado = 'confirmada'", r6_s2(A)),
        check("FVIEW", "select (r ->> 'recibido_dop') || '|' || (r ->> 'diferencia') || '|' || (r ->> 'saldo_pendiente') from jsonb_array_elements(tienda_reporte(p_tipo => 'liquidaciones')) r",
              f"{r6_s2(bruto)}|{r6_s2(bruto - A)}|0.00"),
        check("FVIEW", "select tienda_dashboard() #>> '{liquidaciones,diferencias}'", r6_s2(bruto - A)),
        check("FVIEW", "select count(*) from jsonb_array_elements(tienda_reporte(p_tipo => 'conciliaciones'))", "1"),
    ])


# --- M19: justificantes privados -----------------------------------------------------------------------------------------
@test("RC6-M19  Justificantes privados: bucket no público, rutas y propietario verificados, tipos y tamaño, lectura con permiso y auditada")
def _():
    liq = R6_LIQ("V0001")
    base = R6_MV + [r6_pedido("m19", ("X1", 1)), ("ORD_PAY", f"select tienda_confirmar_pago({R6_ORD('m19')})", "ok"),
                 ("ORD_DELIVER", f"select tienda_entregar_orden({R6_ORD('m19')})", "ok"),
                 ("PREP", f"select tienda_liquidacion_preparar('{R6_VA}', array[{R6_OPV('m19', 'V0001')}])", "ok"),
                 r6_validar_liq(liq),
                 ("FINX", f"select set_config('t.conc', tienda_conciliacion_registrar({liq}, '{{\"fecha\":\"2026-12-01\",\"moneda\":\"DOP\",\"importe_bruto\":180}}'::jsonb)::text, false) is not null", ("val", "t"))]
    ruta = "'conciliaciones/' || current_setting('t.conc') || '/{}'"
    obj = lambda quien, nombre, mime="application/pdf", tam=2048: (quien, f"insert into storage.objects (bucket_id, name, owner, metadata) values ('tienda-justificantes', {ruta.format(nombre)}, auth.uid(), "
                                                                           f"'{{\"mimetype\":\"{mime}\",\"size\":{tam}}}')", "ok")
    reg = lambda quien, nombre: (quien, f"select tienda_justificante_registrar('conciliacion', current_setting('t.conc')::uuid, {ruta.format(nombre)}, 'extracto <b>.pdf')")
    u = lambda n: f"aaaaaaaa-0000-4000-8000-00000000000{n}"
    return r6_run(base + [
        # Bucket privado. Se consulta como service_role: en Supabase real «authenticated» ni siquiera puede leer storage.buckets.
        check("service", "select public from storage.buckets where id = 'tienda-justificantes'", "f"),
        ("FVIEW", f"insert into storage.objects (bucket_id, name, owner) values ('tienda-justificantes', 'conciliaciones/x/{u(1)}.pdf', auth.uid())", ("err", "row-level security")),
        ("anon", f"insert into storage.objects (bucket_id, name) values ('tienda-justificantes', 'conciliaciones/x/{u(1)}.pdf')", ("err", "row-level security")),
        ("FINX", f"insert into storage.objects (bucket_id, name, owner) values ('tienda-justificantes', 'otra/{u(1)}.pdf', auth.uid())", ("err", "row-level security")),
        obj("FINX", f"{u(1)}.pdf"),
        reg("FINX", "../../etc/passwd") + (("err", "Ruta"),),
        reg("FINX", f"{u(2)}.pdf") + (("err", "no se encontró"),),
        # RC7 (DEC-1): el SA ya no sube justificantes sin autorización financiera; el propietario distinto es VALX.
        obj("SA", f"{u(3)}.pdf")[:2] + (("err", "row-level security"),), obj("VALX", f"{u(3)}.pdf"), reg("FINX", f"{u(3)}.pdf") + (("err", "Solo quien subió"),),
        obj("FINX", f"{u(4)}.png", mime="text/html"), reg("FINX", f"{u(4)}.png") + (("err", "Tipo de archivo"),),
        obj("FINX", f"{u(5)}.pdf", tam=20971520), reg("FINX", f"{u(5)}.pdf") + (("err", "10 MB"),),
        ("FINX", f"select tienda_justificante_registrar('conciliacion', current_setting('t.conc')::uuid, {ruta.format(u(1) + '.pdf')}, 'extracto <b>.pdf') is not null", ("val", "t")),
        check("FINX", "select nombre_archivo || '|' || mime || '|' || tamano from tienda_justificantes", "extracto b.pdf|application/pdf|2048"),
        ("FINX", f"select tienda_justificante_registrar('conciliacion', current_setting('t.conc')::uuid, {ruta.format(u(1) + '.pdf')}, 'dup')", ("err", "duplicate key")),
        # Lectura: solo con permiso de justificantes (o de confirmación); queda auditada.
        check("FVIEW", "select count(*) from storage.objects where bucket_id = 'tienda-justificantes'", "0"),
        check("anon", "select count(*) from storage.objects where bucket_id = 'tienda-justificantes'", "0"),
        check("FVIEW", "select count(*) from tienda_justificantes", "0"),
        ("FVIEW", "select tienda_justificante_acceso((select id from tienda_justificantes limit 1))", ("err", "permiso")),
        check("FINX", "select tienda_justificante_acceso((select id from tienda_justificantes limit 1)) like 'conciliaciones/%'", "t"),
        check("FINX", "select count(*) from tienda_auditoria where accion = 'justificante.consultado'", "1"),
        # Nadie sobrescribe ni borra un justificante desde la API (sin políticas UPDATE/DELETE); el registro no se borra.
        # El borrado directo lo bloquea además un disparador de Storage en Supabase real; la garantía propia es que NINGUNA
        # política permite DELETE/UPDATE sobre este bucket (vale igual en la base emulada y en la real).
        check("FINX", "select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and cmd in ('DELETE', 'UPDATE', 'ALL') "
                      "and (coalesce(qual, '') || coalesce(with_check, '')) like '%tienda-justificantes%'", "0"),
        check("FINX", "with d as (update storage.objects set name = name || 'x' where bucket_id = 'tienda-justificantes' returning 1) select count(*) from d", "0"),
        ("service", "delete from tienda_justificantes", ("err", "no se elimina")),
        ("VALX", "select tienda_cobro_validar(current_setting('t.conc')::uuid, true) is not null", ("val", "t")),
        ("VALX", f"select tienda_liquidacion_confirmar({liq})", "ok"),
    ])


# --- M20: autorización financiera explícita e intervención excepcional del super admin (DR-49) --------------------------------
# RC7 (DEC-1) sustituye la intervención excepcional de DR-49: el superadministrador ya no actúa con motivo; se conserva la
# prueba con la expectativa nueva (rechazo, sin registro «acceso_excepcional») y la confirmación la hace otra persona autorizada.
@test("RC6-M20  Permisos: preparar ≠ confirmar; super admin sin vía excepcional (DEC-1); sin permiso, rechazo")
def _():
    liq = R6_LIQ("V0001")
    return r6_run(R6_MV + [
        r6_pedido("m20", ("X1", 1)), ("ORD_PAY", f"select tienda_confirmar_pago({R6_ORD('m20')})", "ok"), ("ORD_DELIVER", f"select tienda_entregar_orden({R6_ORD('m20')})", "ok"),
        ("FVIEW", f"select tienda_liquidacion_preparar('{R6_VA}', array[{R6_OPV('m20', 'V0001')}])", ("err", "permiso")),
        ("SA", f"select tienda_liquidacion_preparar('{R6_VA}', array[{R6_OPV('m20', 'V0001')}])", ("err", "permiso explícito")),
        ("SA", f"select tienda_liquidacion_preparar('{R6_VA}', array[{R6_OPV('m20', 'V0001')}], null, null, null, 'corto')", ("err", "permiso explícito")),
        ("PREP", f"select tienda_liquidacion_preparar('{R6_VA}', array[{R6_OPV('m20', 'V0001')}])", "ok"),
    ] + r6_conciliar(liq, '{"fecha":"2026-12-01","moneda":"DOP","importe_bruto":180}') + [
        ("PREP", f"select tienda_liquidacion_confirmar({liq})", ("err", "permiso")),
        ("anon", f"select tienda_liquidacion_confirmar({liq})", ("err", "permission denied")),
        ("SA", f"select tienda_liquidacion_confirmar({liq})", ("err", "permiso explícito")),
        ("SA", f"select tienda_liquidacion_confirmar({liq}, null, 'Ausencia de la tesorera: confirmación excepcional autorizada')", ("err", "permiso explícito")),
        check("FINX", "select count(*) from tienda_auditoria where accion = 'acceso_excepcional'", "0"),
        ("VALX", f"select tienda_liquidacion_confirmar({liq})", "ok"),
        check("FINX", "select excepcional_confirmacion from tienda_liquidaciones_vendedor where estado = 'confirmada'", "f"),
        check("FINX", "select (detalle ->> 'preparada_por') <> (detalle ->> 'confirmada_por') from tienda_auditoria where accion = 'liquidacion.confirmada'", "t"),
        check("FINX", "select tienda_mis_permisos_financieros() ->> 'superadministrador'", "false"),
        check("SA", "select (tienda_mis_permisos_financieros() -> 'explicitos')::text", "[]"),
        ("anon", "select tienda_exigir_financiero('settle', 'motivo suficientemente largo')", ("err", "permission denied")),
        ("FINX", "select tienda_exigir_financiero('settle', null)", ("err", "permission denied")),          # interna: no invocable
        ("FINX", "select tienda_op_exigible(gen_random_uuid())", ("err", "permission denied")),
    ])


# --- M21-M22: vendedores (alta, edición, desactivación) e historial de cambios de vendedor y porcentaje ----------------------
@test("RC6-M21  Vendedores: permisos, auditoría sin datos personales, desactivación bloquea ventas nuevas, instantáneas históricas")
def _():
    X1v = r6_linea(1000, 1, 10, 18, 20)
    X1n = r6_linea(1000, 1, 10, 18, 50)
    return r6_run(R6_MV + [
        ("ORD_VIEW", "select tienda_vendedor_guardar(null, '{\"nombre_comercial\":\"No\"}'::jsonb)", ("err", "permiso")),
        ("VEND", "select tienda_vendedor_guardar(null, '{\"nombre_comercial\":\"\",\"contacto_email\":\"c@example.org\",\"contacto_telefono\":\"+18092220003\"}'::jsonb)", ("err", "nombre comercial")),
        ("VEND", "select tienda_vendedor_guardar(null, '{\"nombre_comercial\":\"C\",\"saldo\":5,\"contacto_email\":\"c@example.org\",\"contacto_telefono\":\"+18092220003\"}'::jsonb)", ("err", "Campo no admitido")),
        ("VEND", "select tienda_vendedor_guardar(null, '{\"nombre_comercial\":\"Vendedor B\",\"contacto_email\":\"c@example.org\",\"contacto_telefono\":\"+18092220003\"}'::jsonb)", ("err", "duplicate key")),     # nombre único
        # Corrección aprobada n.º 2: sin correo o sin teléfono de contacto no se crea; teléfono no E.164 rechazado.
        ("VEND", "select tienda_vendedor_guardar(null, '{\"nombre_comercial\":\"Vendedor D\",\"contacto_email\":\"d@example.org\"}'::jsonb)", ("err", "son obligatorios")),
        ("VEND", "select tienda_vendedor_guardar(null, '{\"nombre_comercial\":\"Vendedor D\",\"contacto_telefono\":\"+18092220004\"}'::jsonb)", ("err", "son obligatorios")),
        ("VEND", "select tienda_vendedor_guardar(null, '{\"nombre_comercial\":\"Vendedor D\",\"contacto_email\":\"d@example.org\",\"contacto_telefono\":\"809 222 0004\"}'::jsonb)", ("err", "formato internacional")),
        ("VEND", "select tienda_vendedor_guardar(null, '{\"nombre_comercial\":\"Vendedor C\",\"frecuencia_liquidacion\":\"mensual\",\"pais\":\"LU\",\"moneda\":\"EUR\",\"contacto_email\":\"c@example.org\",\"contacto_telefono\":\"+35262100003\"}'::jsonb) is not null", ("val", "t")),
        check("VEND", "select (codigo ~ '^V[0-9]{4,}$') || '|' || pais || '|' || moneda || '|' || frecuencia_liquidacion from tienda_vendedores where nombre_comercial = 'Vendedor C'", "true|LU|EUR|mensual"),
        ("VEND", f"select tienda_vendedor_guardar({R6_VB}, '{{\"contacto_email\":\"nuevo@example.org\",\"condiciones_liquidacion\":\"15 días\"}}'::jsonb)", "ok"),
        check("SA", f"select (detalle -> 'cambios' ->> 'contacto_email') || '|' || (detalle -> 'cambios' -> 'condiciones_liquidacion' ->> 'despues') from tienda_auditoria "
                      f"where accion = 'vendedor.modificado' and entidad_id = {R6_VB}::text", "modificado|15 días"),
        check("SA", "select count(*) from tienda_auditoria where detalle::text like '%nuevo@example.org%' or detalle::text like '%privado-b@%'", "0"),
        check("ORD_VIEW", "select count(*) from tienda_vendedores", "0"),                                     # sin permiso: no ve datos de vendedores
        check("ART_VIEW", "select count(*) from jsonb_array_elements(tienda_vendedores_opciones())", "3"),   # quien edita artículos ve la lista mínima
        ("service", "delete from tienda_vendedores", ("err", "no se elimina")),
        # Desactivar: el catálogo deja de mostrar sus artículos y no se pueden comprar ni publicar.
        r6_pedido("m21", ("X1", 1)),
        ("VEND", f"select tienda_vendedor_activar('{R6_VA}', false, 'Fin del acuerdo')", "ok"),
        check("anon", "select count(*) from jsonb_array_elements(tienda_catalogo()) a where a ->> 'sku' like 'RC6-X1%'", "0"),
        ("service", "select tienda_crear_orden('rc6-orden-m21-x', '{\"nombre\":\"A\",\"apellido\":\"B\",\"telefono\":\"+1 809 777 0001\",\"privacidad\":true}'::jsonb, "
                    f"'{items((R6_VID['X1'], 1))}'::jsonb)", ("err", "no está disponible")),
        ("SA", f"update tienda_articulos set estado = 'borrador' where id = '{R6_AID['X2']}'", "ok"),
        ("SA", f"update tienda_articulos set estado = 'publicado' where id = '{R6_AID['X2']}'", ("err", "vendedor")),
        ("ORD_PAY", f"select tienda_confirmar_pago({R6_ORD('m21')})", "ok"),                                    # lo ya vendido sigue gestionándose
        ("VEND", f"select tienda_vendedor_activar('{R6_VA}', true, 'Acuerdo renovado')", "ok"),
        # Cambios posteriores de vendedor y porcentaje no alteran lo vendido (instantáneas).
        ("SA", f"update tienda_articulos set vendedor_id = {R6_VB} where id = '{R6_AID['X1']}'", "ok"), aporte(R6_AID['X1'], 50),
        check("FINX", f"select aporte || '|' || (vendedor_id = '{R6_VA}') from tienda_orden_lineas where id = {R6_LIN('m21', 'X1')}", f"{r6_s2(X1v['apo'])}|true"),
        check("FINX", f"select {R6_QUIEN} || '|' || aporte from tienda_orden_vendedores where orden_id = {R6_ORD('m21')}", f"A|{r6_s2(X1v['apo'])}"),
        r6_pedido("m21b", ("X1", 1)),
        check("FINX", f"select {R6_QUIEN} || '|' || aporte from tienda_orden_vendedores where orden_id = {R6_ORD('m21b')}", f"B|{r6_s2(X1n['apo'])}"),
        check("FINX", "select count(*) from tienda_auditoria where accion = 'articulo.vendedor'", "1"),
        ("SA", f"update tienda_articulos set vendedor_id = null where id = '{R6_AID['X1']}'", ("err", "vendedor")),
    ])


# --- M23: informes y panel coherentes (sin doble conteo) ----------------------------------------------------------------------
@test("RC6-M23  Panel e informes: totales por vendedor = por operación = por línea = por pedido; filtros por vendedor y tipo")
def _():
    Ls = [r6_linea(1000, 2, 10, 18, 20), r6_linea(850, 1, 0, 0, 30), r6_linea(1250, 2, 5, 16, "12.5")]
    tot = r6_s2(r6_suma(Ls, "tot")); apo = r6_s2(r6_suma(Ls, "apo"))
    rep = lambda tipo, campo, f="": f"select sum((r ->> '{campo}')::numeric) from jsonb_array_elements(tienda_reporte({f}p_tipo => '{tipo}')) r"
    return r6_run(R6_MV + [
        r6_pedido("m23", ("X1", 2), ("X3", 1), ("X5", 2)),
        ("ORD_PAY", f"select tienda_confirmar_pago({R6_ORD('m23')})", "ok"),
        check("FVIEW", "select tienda_dashboard() ->> 'ventas_pagadas'", tot),
        check("FVIEW", rep("pedidos", "total"), tot), check("FVIEW", rep("operaciones", "total"), tot), check("FVIEW", rep("lineas", "total"), tot),
        check("FVIEW", rep("articulos", "total_pagado"), tot),
        check("FVIEW", rep("vendedores", "ventas_pagadas"), tot),
        check("FVIEW", rep("operaciones", "aporte"), apo), check("FVIEW", rep("lineas", "aporte"), apo),
        check("FVIEW", "select tienda_dashboard() #>> '{aportes,devengado}'", apo),
        check("FVIEW", f"select tienda_dashboard(p_vendedor => {R6_VB}) ->> 'ventas_pagadas'", r6_s2(Ls[1]["tot"] + Ls[2]["tot"])),
        check("FVIEW", rep("operaciones", "total", f"p_vendedor => '{R6_VA}', "), r6_s2(Ls[0]["tot"])),
        check("FVIEW", "select count(*) from jsonb_array_elements(tienda_reporte(p_tipo => 'operaciones')) r where r ->> 'estado_aporte' = 'devengado'", "2"),
        ("FVIEW", "select tienda_reporte(p_tipo => 'secretos')", ("err", "no válido")),
        ("FVIEW", "select tienda_reporte(p_para_exportar => true, p_tipo => 'lineas')", ("err", "permiso")),
        check("EXPORT", "select jsonb_array_length(tienda_reporte(p_para_exportar => true, p_tipo => 'lineas'))", "3"),
        check("EXPORT", "select detalle ->> 'filas' from tienda_auditoria where accion = 'informe.exportado'", "3"),
        check("FVIEW", "select count(*) from jsonb_array_elements(tienda_reporte(p_tipo => 'pedidos')) r where r::text ~* 'token|idempotency'", "0"),
    ])


# --- §31 Concurrencia real (sesiones simultáneas, datos CONFIRMADOS; al final se reinician las tablas de prueba) ----------------
def r6_commit(pasos):
    """Ejecuta pasos (usuario, sql, _) en UNA transacción confirmada; devuelve la salida (con ERROR si algo falla)."""
    lines = ["\\set ON_ERROR_STOP 1", "begin;"]
    for who, sql, _e in pasos:
        claims = {"role": "service_role"} if who == "service" else ({"role": "anon"} if who == "anon" else {"sub": U[who], "role": "authenticated"})
        role = "service_role" if who == "service" else ("anon" if who == "anon" else "authenticated")
        lines += ["reset role;", f"select set_config('request.jwt.claims', {lit(json.dumps(claims))}, true) \\g /dev/null",
                  f"set local role {role};", sql.rstrip().rstrip(";") + " \\g /dev/null"]
    lines += ["reset role;", "commit;"]
    return psql("\n".join(lines) + "\n")


def r6_hilos(quien, sentencias):
    """Lanza cada sentencia en su propia sesión, a la vez. quien: usuario común o lista de usuarios. Devuelve [(ok, salida)]."""
    import threading
    quienes = quien if isinstance(quien, list) else [quien] * len(sentencias)
    outs = [None] * len(sentencias)

    def run(i, st):
        q = quienes[i]
        claims = '{"role":"service_role"}' if q == "service" else f'{{"sub":"{U[q]}","role":"authenticated"}}'
        role = "service_role" if q == "service" else "authenticated"
        o = psql(f"\\set ON_ERROR_STOP 1\nselect set_config('request.jwt.claims', '{claims}', false) \\g /dev/null\nset role {role};\nselect '@@' || ({st});\n")
        outs[i] = ("@@" in o and "ERROR" not in o, o)
    ts = [threading.Thread(target=run, args=(i, s)) for i, s in enumerate(sentencias)]
    [t.start() for t in ts]; [t.join() for t in ts]
    return outs


def r6_val(sql):
    return psql(sql.rstrip(";") + ";").strip()


def r6_comprador(n):
    return '{"nombre":"Conc","apellido":"' + str(n) + '","telefono":"+1 809 888 ' + f"{n:04d}" + '","privacidad":true}'


@test("RC6-M24  Ninguna función no volátil escribe: PostgREST ejecuta STABLE/IMMUTABLE en solo lectura (exportación auditada)")
def _():
    # Defecto hallado en el E2E real: tienda_reporte (STABLE) auditaba la exportación → «read-only transaction» vía PostgREST.
    return r6_run([
        check("service", "select coalesce(string_agg(proname, ',' order by proname), 'ninguna') from pg_proc where pronamespace = 'public'::regnamespace "
                         "and proname like 'tienda%' and provolatile <> 'v' and (prosrc ~* '\\m(insert|update|delete)\\M' or prosrc ~* 'tienda_auditar')", "ninguna"),
        check("service", "select provolatile from pg_proc where proname = 'tienda_reporte'", "v"),
        # La exportación deja su rastro en la auditoría.
        ("FINX", "select jsonb_typeof(tienda_reporte(null, null, null, null, null, null, true, null, 'vendedores'))", ("val", "array")),
        check("service", "select count(*) > 0 from tienda_auditoria where accion = 'informe.exportado'", "t"),
    ])


@test("RC6-C31  Concurrencia: última unidad, reintentos idempotentes, pagos, reembolsos, liquidaciones, compensaciones y expiración")
def _():
    res = []
    psql(RESET_TABLES)
    out = r6_commit(R6_MV)
    if "ERROR" in out:
        return [(False, "preparación: " + out[:300])]
    vb = r6_val("select id from tienda_vendedores where nombre_comercial = 'Vendedor B'")
    crear = lambda clave, n, pares: f"tienda_crear_orden('{clave}', '{r6_comprador(n)}'::jsonb, '{items(*[(R6_VID[a], c) for a, c in pares])}'::jsonb)::text"
    oid = lambda clave: r6_val(f"select id from tienda_ordenes where idempotency_key = '{clave}'")
    opv = lambda clave, v: r6_val(f"select s.id from tienda_orden_vendedores s join tienda_ordenes o on o.id = s.orden_id where o.idempotency_key = '{clave}' and s.vendedor_id = '{v}'")

    # 1. Última unidad: 8 compras simultáneas de la única unidad → exactamente 1 orden, sin sobreventa.
    psql(f"update tienda_variantes set cantidad = 1 where id = '{R6_VID['X4']}';")
    outs = r6_hilos("service", [crear(f"conc-ultima-{i:02d}", 100 + i, [("X4", 1)]) for i in range(8)])
    st = r6_val(f"select cantidad || '/' || reservada from tienda_variantes where id = '{R6_VID['X4']}'")
    n = r6_val("select count(*) from tienda_ordenes where idempotency_key like 'conc-ultima-%'")
    res.append((sum(ok for ok, _ in outs) == 1 and n == "1" and st == "1/1", f"última unidad: {sum(ok for ok, _ in outs)} éxitos, {n} órdenes, stock {st} (esperado 1 · 1 · 1/1)"))

    # 2. Reintentos de la Edge Function con la MISMA clave: un solo pedido; todos reciben el mismo id.
    outs = r6_hilos("service", [crear("conc-reintento-01", 200, [("X1", 1), ("X3", 1)]) for _ in range(8)])
    ids = {re.search(r'"id": "([0-9a-f-]+)"', o).group(1) for ok, o in outs if ok and re.search(r'"id": "([0-9a-f-]+)"', o)}
    n = r6_val("select count(*) from tienda_ordenes where idempotency_key = 'conc-reintento-01'")
    nops = r6_val("select count(*) from tienda_orden_vendedores s join tienda_ordenes o on o.id = s.orden_id where o.idempotency_key = 'conc-reintento-01'")
    res.append((all(ok for ok, _ in outs) and len(ids) == 1 and n == "1" and nops == "2", f"reintentos idempotentes: {sum(ok for ok, _ in outs)}/8 respuestas, ids distintos {len(ids)}, órdenes {n}, operaciones {nops}"))

    # 3. Confirmaciones de pago simultáneas de la misma operación: 1 éxito; inventario consolidado una vez.
    opa = opv("conc-reintento-01", R6_VA)
    outs = r6_hilos("FINX", [f"tienda_op_confirmar_pago('{opa}', 'TRF-{i}')::text" for i in range(6)])
    st = r6_val(f"select cantidad || '/' || reservada from tienda_variantes where id = '{R6_VID['X1']}'")
    res.append((sum(ok for ok, _ in outs) == 1 and st == "99/0", f"pagos simultáneos: {sum(ok for ok, _ in outs)} éxitos, stock X1 {st} (esperado 1 · 99/0)"))

    # 4. Reembolsos simultáneos que juntos superarían el total: solo caben los que no exceden.
    r6_commit([("service", f"select {crear('conc-reemb-01', 300, [('X5', 4)])}", "ok")])
    opb = opv("conc-reemb-01", vb)
    lin = r6_val(f"select id from tienda_orden_lineas where orden_vendedor_id = '{opb}'")
    r6_commit([("FINX", f"select tienda_op_confirmar_pago('{opb}')", "ok"), ("FINX", f"select tienda_op_entregar('{opb}')", "ok")])
    outs = r6_hilos("FINX", [f"tienda_reembolsar('{opb}', jsonb_build_array(jsonb_build_object('linea_id', '{lin}', 'importe', 3000)), 'Reembolso concurrente {i}')::text" for i in range(6)])
    st = r6_val(f"select reemb_total || '/' || total from tienda_orden_lineas where id = '{lin}'")
    res.append((sum(ok for ok, _ in outs) == 1 and st == "3000.00/5510.00", f"reembolsos simultáneos (6 × 3000 sobre 5510): {sum(ok for ok, _ in outs)} éxitos, reembolsado {st}"))

    # 5. Liquidaciones simultáneas de la misma operación: una sola liquidación viva.
    r6_commit([("service", f"select {crear('conc-liq-01', 400, [('X3', 2)])}", "ok")])
    opl = opv("conc-liq-01", vb)
    r6_commit([("FINX", f"select tienda_op_confirmar_pago('{opl}')", "ok"), ("FINX", f"select tienda_op_entregar('{opl}')", "ok")])
    outs = r6_hilos("FINX", [f"tienda_liquidacion_preparar('{vb}', array['{opl}'::uuid])::text" for _ in range(6)])
    n = r6_val(f"select count(*) from tienda_liquidacion_items where orden_vendedor_id = '{opl}' and activo")
    res.append((sum(ok for ok, _ in outs) == 1 and n == "1", f"liquidaciones simultáneas: {sum(ok for ok, _ in outs)} éxitos, partidas vivas {n}"))

    # 6. Compensaciones simultáneas: un crédito de 510 y dos liquidaciones del mismo vendedor a la vez → nunca más de 510 aplicado.
    liq = r6_val(f"select id from tienda_liquidaciones_vendedor where vendedor_id = '{vb}' and estado = 'preparada'")
    r6_commit([("VALX", f"select tienda_liquidacion_validar('{liq}', true)", "ok"),       # RC7 (DEC-2): valida otra persona
               ("FINX", f"select tienda_conciliacion_registrar('{liq}', '{{\"fecha\":\"2026-12-01\",\"moneda\":\"DOP\",\"importe_bruto\":510,\"referencia_bancaria\":\"TRF-C31\"}}'::jsonb)", "ok")])
    conc = r6_val(f"select id from tienda_conciliaciones where liquidacion_id = '{liq}'")
    ruta = f"conciliaciones/{conc}/aaaaaaaa-0000-4000-8000-0000000000f1.pdf"
    out = r6_commit([("FINX", f"insert into storage.objects (bucket_id, name, owner, metadata) values ('tienda-justificantes', '{ruta}', auth.uid(), '{{\"mimetype\":\"application/pdf\",\"size\":10}}')", "ok"),
                     ("FINX", f"select tienda_justificante_registrar('conciliacion', '{conc}', '{ruta}', 'x.pdf')", "ok"),
                     ("VALX", f"select tienda_cobro_validar('{conc}', true)", "ok"),
                     ("VALX", f"select tienda_liquidacion_confirmar('{liq}')", "ok"),
                     ("FINX", f"select tienda_reembolsar_total('{opl}', 'Devolución tras liquidar', 'devolucion_reponer')", "ok")])
    for k, n_ in (("conc-comp-01", 500), ("conc-comp-02", 501)):
        r6_commit([("service", f"select {crear(k, n_, [('X3', 2)])}", "ok")])
        o = opv(k, vb)
        r6_commit([("FINX", f"select tienda_op_confirmar_pago('{o}')", "ok"), ("FINX", f"select tienda_op_entregar('{o}')", "ok")])
    o1, o2 = opv("conc-comp-01", vb), opv("conc-comp-02", vb)
    # RC8-06: sin compensación automática al preparar; el crédito se aplica con ajustes «crédito aplicado». Dos aprobaciones
    # simultáneas sobre el MISMO crédito de 510 (una por liquidación) nunca aplican más de 510.
    r6_commit([("FINX", f"select tienda_liquidacion_preparar('{vb}', array['{o1}'::uuid])", "ok"), ("FINX", f"select tienda_liquidacion_preparar('{vb}', array['{o2}'::uuid])", "ok")])
    liqs = r6_val(f"select string_agg(id::text, ',' order by numero) from tienda_liquidaciones_vendedor where vendedor_id = '{vb}' and estado = 'preparada'").split(",")
    regs = []
    for lq in liqs:
        r6_commit([("VALX", f"select tienda_liquidacion_validar('{lq}', true)", "ok")])
        claims = '{"sub":"' + U["FINX"] + '","role":"authenticated"}'
        regs.append(psql(f"\\set ON_ERROR_STOP 1\nselect set_config('request.jwt.claims', '{claims}', false) \\g /dev/null\nset role authenticated;\n"
                         f"select tienda_regularizacion_proponer('{lq}', 'credito_aplicado', 510, 'Aplicación simultánea del crédito (C31)');\n").strip().splitlines()[-1])
    outs = r6_hilos("VALX", [f"tienda_regularizacion_resolver('{rg}', true)::text" for rg in regs])
    st = r6_val("select coalesce(sum(importe), 0) || '|' || (select importe from tienda_ajustes_vendedor where tipo = 'credito_vendedor') from tienda_ajuste_aplicaciones where activo")
    res.append(("ERROR" not in out and sum(ok for ok, _ in outs) == 1 and st == "510.00|510.00",
                f"aplicaciones simultáneas del mismo crédito: {sum(ok for ok, _ in outs)} aprobada(s); aplicado|crédito {st} (esperado 1; 510.00|510.00)"))

    # 7. Pago contra expiración en un pedido de dos vendedores (varias rondas): resultado siempre coherente.
    for rnd in range(3):
        k = f"conc-exp-{rnd}"
        r6_commit([("service", f"select {crear(k, 600 + rnd, [('X2', 1), ('X5', 1)])}", "ok")])
        psql(f"update tienda_ordenes set reserva_vence_at = now() - interval '1 hour' where idempotency_key = '{k}';")
        oa = opv(k, R6_VA)
        a = r6_hilos(["FINX", "service", "service"], [f"tienda_op_confirmar_pago('{oa}')::text", "tienda_expirar_reservas()::text", "tienda_expirar_reservas()::text"])
        # La expiración usa SKIP LOCKED: si el pago tenía el pedido bloqueado, la operación vencida se expira en la siguiente ejecución.
        r6_hilos("service", ["tienda_expirar_reservas()::text"])
        est = r6_val(f"select string_agg(case when s.vendedor_id = '{R6_VA}' then 'A' else 'B' end || ':' || s.estado || '/' || s.estado_pago, ',' order by s.vendedor_id = '{R6_VA}' desc) "
                     f"from tienda_orden_vendedores s join tienda_ordenes o on o.id = s.orden_id where o.idempotency_key = '{k}'")
        ok = est in ("A:recibida/pagado,B:expirada/pendiente", "A:expirada/pendiente,B:expirada/pendiente")
        res.append((ok and (a[0][0] == est.startswith("A:recibida")), f"ronda {rnd}: pago {'ok' if a[0][0] else 'rechazado'}; {est}"))
    stock = r6_val(f"select bool_and(reservada >= 0 and cantidad >= 0 and reservada <= cantidad) from tienda_variantes")
    res.append((stock == "t", f"inventario coherente al final (reservada ≤ cantidad, sin negativos): {stock}"))
    psql(RESET_TABLES)
    return res
