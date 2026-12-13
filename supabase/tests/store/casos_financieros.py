#!/usr/bin/env python3
"""Casos financieros SINTÉTICOS (DOP) calculados por el propio sistema y verificados con un cálculo independiente.

- Ejecuta las funciones reales (tienda_crear_orden, confirmar pago, cancelar, reembolsar, liquidar, expirar,
  dashboard, reporte) contra un Supabase LOCAL (staging Docker). Todo ocurre en UNA transacción que termina en
  ROLLBACK: no queda ningún dato en la base.
- Compara cada importe con un cálculo independiente en Python (Decimal, redondeo por línea a 2 decimales,
  mitad lejos de cero = `round(numeric)` de PostgreSQL).
- Escribe la tabla Markdown de resultados en la ruta indicada con --salida.

Uso:
  DB_URL=postgresql://postgres:postgres@127.0.0.1:55322/postgres python3 supabase/tests/store/casos_financieros.py \
      --salida docs/TIENDA-CASOS-FINANCIEROS.resultados.md
Solo acepta bases en 127.0.0.1/localhost (nunca producción).
"""
import argparse, json, os, re, subprocess, sys, uuid
from decimal import Decimal as D, ROUND_HALF_UP
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from permisos_financieros_prueba import FINANCIERAS, sql_conceder  # noqa: E402

DB = os.environ.get("DB_URL", "postgresql://postgres:postgres@127.0.0.1:55322/postgres")
if not re.match(r"^postgres(ql)?://[^@]+@(127\.0\.0\.1|localhost):\d+/", DB) or "supabase.co" in DB:
    sys.exit("ABORTADO: DB_URL debe ser un Postgres local (127.0.0.1/localhost).")

NS = uuid.UUID("6b7a0d1e-0000-4000-8000-00000000f1a0")
SA = "00000000-0000-0000-0000-00000000fa01"
# RC6 (DR-49): las acciones financieras exigen permiso EXPLÍCITO; el super admin solo crea el catálogo.
FIN = "00000000-0000-0000-0000-00000000fa02"
VAL = "00000000-0000-0000-0000-00000000fa03"   # RC7 (DEC-2): valida y cierra
VEND = str(uuid.uuid5(uuid.UUID("6b7a0d1e-0000-4000-8000-00000000f1a0"), "vendedor"))
CAT = str(uuid.uuid5(NS, "categoria"))
q2 = lambda x: D(x).quantize(D("0.01"), rounding=ROUND_HALF_UP)


def lit(t):
    return "'" + str(t).replace("'", "''") + "'"


# Artículos sintéticos: precio (sin ITBIS, DR regla), descuento %, ITBIS %, aporte %.
ART = {
    "A1": ("1000.00", "0", "18", "20"), "A2": ("1000.00", "10", "18", "20"), "A3": ("333.33", "0", "18", "15"),
    "A4": ("850.00", "0", "0", "20"), "A5": ("500.00", "0", "18", "100"), "A6": ("1250.00", "5", "18", "1"),
    "A7": ("0.05", "0", "18", "10"), "A8": ("0.35", "0", "18", "10"), "A9": ("750.00", "100", "18", "20"),
    "A10": ("99999.99", "0", "18", "20"), "A11": ("199.99", "15", "18", "12.5"), "A12": ("2400.00", "25", "16", "30"),
}

# Casos: (id, descripción, líneas [(art, cantidad)], acciones aplicadas tras crear la orden)
CASOS = [
    ("C01", "Venta simple, sin descuento, ITBIS 18 %, aporte 20 %", [("A1", 1)], []),
    ("C02", "Descuento 10 % sobre el precio", [("A2", 1)], []),
    ("C03", "Cantidad 3 con precio periódico (333,33) y aporte 15 %", [("A3", 3)], []),
    ("C04", "Artículo exento (ITBIS 0 %)", [("A4", 2)], []),
    ("C05", "Aporte del 100 % de la venta neta", [("A5", 1)], []),
    ("C06", "Aporte mínimo 1 % con descuento 5 %", [("A6", 4)], []),
    ("C07", "Redondeo en la mitad: ITBIS 0,009 → 0,01 y aporte 0,005 → 0,01", [("A7", 1)], []),
    ("C08", "Redondeo POR LÍNEA: 3 líneas de 0,35 (aporte 0,035 → 0,04 c/u = 0,12; por orden sería 0,11)", [("A8", 1), ("A8b", 1), ("A8c", 1)], []),
    ("C09", "Descuento 100 % (regalo): neta, ITBIS y aporte 0", [("A9", 1)], []),
    ("C10", "Importe alto: 99 999,99 × 50", [("A10", 50)], []),
    ("C11", "Descuento 15 %, aporte 12,5 %, cantidad 7 (redondeos intermedios)", [("A11", 7)], []),
    ("C12", "Orden mixta: 3 artículos con porcentajes distintos (ITBIS 18 % y 16 %)", [("A1", 1), ("A4", 1), ("A12", 2)], []),
    ("C13", "Misma variante enviada dos veces en el carrito: se suma en una línea", [("A3", 1), ("A3", 2)], []),
    ("C14", "Pago confirmado: aporte confirmado y pendiente de entregar", [("A1", 2)], ["pagar"]),
    ("C15", "Pago confirmado, entregado y aporte liquidado (RC6: solo se liquida lo entregado, DR-45)", [("A2", 3)], ["pagar", "entregar", "liquidar"]),
    ("C16", "Orden cancelada con pago pendiente: sin aporte", [("A1", 1)], ["cancelar"]),
    ("C17", "Reembolso ANTES de liquidar: aporte anulado, sin ajuste", [("A6", 2)], ["pagar", "reembolsar"]),
    ("C18", "Reembolso DESPUÉS de liquidar: crédito a favor del vendedor (ajuste) visible", [("A12", 1)], ["pagar", "entregar", "liquidar", "reembolsar"]),
    ("C19", "Reserva vencida (expirada): no suma ventas ni aporte estimado", [("A5", 2)], ["expirar"]),
    ("C20", "Pagada y entregada al comprador (estado entregada) sin liquidar", [("A11", 2)], ["pagar", "entregar"]),
]
# Variantes adicionales del mismo artículo (para C08 como líneas distintas)
VARIANTES = {"A8": "A8", "A8b": "A8", "A8c": "A8"}


def esperado(lineas):
    agg = {}
    for art, qty in lineas:
        agg[art] = agg.get(art, 0) + qty   # mismas variantes se suman
    res = {k: D(0) for k in ("subtotal", "descuento", "neta", "itbis", "total", "aporte")}
    detalle = []
    for art, qty in agg.items():
        p, d, i, a = (D(x) for x in ART[VARIANTES.get(art, art)])
        sub = q2(p * qty); des = q2(sub * d / 100); net = sub - des; itb = q2(net * i / 100); apo = q2(net * a / 100)
        detalle.append(dict(art=VARIANTES.get(art, art), qty=qty, sub=sub, des=des, net=net, itb=itb, tot=net + itb, apo=apo))
        for k, v in zip(("subtotal", "descuento", "neta", "itbis", "total", "aporte"), (sub, des, net, itb, net + itb, apo)):
            res[k] += v
    return res, detalle


def psql(script):
    p = subprocess.run(["psql", DB, "-qtA", "-v", "ON_ERROR_STOP=1"], input=script, capture_output=True, text=True)
    if p.returncode != 0:
        sys.exit("ERROR SQL:\n" + p.stderr[-2000:])
    return p.stdout


def como(rol, sql):
    claims = {"role": "service_role"} if rol == "service" else {"sub": {"fin": FIN, "val": VAL}.get(rol, SA), "role": "authenticated"}
    r = "service_role" if rol == "service" else "authenticated"
    return (f"reset role; select set_config('request.jwt.claims', {lit(json.dumps(claims))}, true) \\g /dev/null\n"
            f"set local role {r};\n{sql}{'' if '\\g' in sql else ';'}\nreset role;\n")


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--salida"); args = ap.parse_args()
    s = ["begin;",
         # Aislamiento: dentro de la transacción (se revierte) se parte de tablas de tienda vacías.
         "truncate public.tienda_notificaciones, public.tienda_ajustes, public.tienda_liquidacion_ordenes, public.tienda_liquidaciones, "
         "public.tienda_reserva_prorrogas, public.tienda_orden_lineas, public.tienda_ordenes, public.tienda_liquidaciones_vendedor cascade;",
         f"insert into auth.users (id, email) values ({lit(SA)}, 'casos-financieros@example.org');",
         f"insert into public.user_roles (user_id, email, is_super_admin, is_revoked) values ({lit(SA)}, 'casos-financieros@example.org', true, false);",
         "update public.tienda_config set activa = true;",
         f"insert into auth.users (id, email) values ({lit(FIN)}, 'casos-financieros-fin@example.org');",
         f"insert into public.user_roles (user_id, email, is_super_admin, is_revoked) values ({lit(FIN)}, 'casos-financieros-fin@example.org', false, false);",
         "insert into public.admin_roles (name, view_only) values ('Casos financieros RC6 (sintético)', false);",
         "insert into public.admin_role_permissions select r.id, c.permission_key from public.admin_roles r, public.admin_permission_catalog c "
         "where r.name = 'Casos financieros RC6 (sintético)' and c.module_key in ('store_orders', 'store_finance') and not public.admin_es_permiso_financiero(c.permission_key);",
         f"insert into public.admin_role_assignments select {lit(FIN)}, id from public.admin_roles where name = 'Casos financieros RC6 (sintético)';",
         *sql_conceder(FIN, FINANCIERAS),   # RC7 (DEC-1): claves financieras por autorización, no por rol
         # RC7 (DEC-2): segunda persona que valida y cierra lo que prepara FIN.
         f"insert into auth.users (id, email) values ({lit(VAL)}, 'casos-financieros-val@example.org');",
         f"insert into public.user_roles (user_id, email, is_super_admin, is_revoked) values ({lit(VAL)}, 'casos-financieros-val@example.org', false, false);",
         f"insert into public.admin_role_assignments select {lit(VAL)}, id from public.admin_roles where name = 'Casos financieros RC6 (sintético)';",
         *sql_conceder(VAL, {"store_finance.settle", "store_finance.receipts"}),
         f"insert into public.tienda_vendedores (id, codigo, nombre_comercial) values ({lit(VEND)}, 'V9001', 'Vendedor de casos financieros (sintético)');",
         f"insert into public.tienda_categorias (id, nombre) values ({lit(CAT)}, 'Casos financieros (sintético)');"]
    var_id = {}
    for art, (p, d, i, a) in ART.items():
        aid = str(uuid.uuid5(NS, "art-" + art))
        s.append(como("sa", f"insert into public.tienda_articulos (id, sku, nombre, descripcion, categoria_id, precio, descuento_pct, itbis_pct, aporte_pct, vendedor_id) "
                            f"values ({lit(aid)}, {lit('CF-' + art)}, {lit('Artículo ' + art)}, 'Sintético', {lit(CAT)}, {p}, {d}, {i}, {a}, {lit(VEND)})"))
        s.append(como("sa", f"insert into public.tienda_imagenes (articulo_id, url, orden, principal) values ({lit(aid)}, 'https://example.org/{art}.jpg', 0, true)"))
        for v in [k for k, b in VARIANTES.items() if b == art] or [art]:
            vid = str(uuid.uuid5(NS, "var-" + v)); var_id[v] = vid
            s.append(como("sa", f"insert into public.tienda_variantes (id, articulo_id, talla, color, cantidad) values ({lit(vid)}, {lit(aid)}, {lit(v)}, '', 1000)"))
        s.append(como("sa", f"update public.tienda_articulos set estado = 'publicado' where id = {lit(aid)}"))
    # La expiración se ejecuta sola, primero, para que no afecte a otras órdenes pendientes.
    orden_casos = [c for c in CASOS if "expirar" in c[3]] + [c for c in CASOS if "expirar" not in c[3]]
    for n, (cid, _, lineas, acciones) in enumerate(orden_casos):
        oid_sql = f":'o_{cid.lower()}'::uuid"   # id resuelto como postgres (authenticated no ve idempotency_key, a propósito)
        items = json.dumps([{"variante_id": var_id[a], "cantidad": q} for a, q in lineas])
        comprador = json.dumps({"nombre": "Caso", "apellido": cid, "telefono": f"+1 809 555 {1000 + n:04d}", "privacidad": True})
        s.append(como("service", f"select public.tienda_crear_orden({lit('casos-fin-' + cid)}, {lit(comprador)}::jsonb, {lit(items)}::jsonb) \\g /dev/null"))
        s.append(f"reset role;\nselect id as o_{cid.lower()} from public.tienda_ordenes where idempotency_key = {lit('casos-fin-' + cid)} \\gset")
        c = cid.lower()
        for acc in acciones:
            if acc == "pagar": s.append(como("fin", f"select public.tienda_confirmar_pago({oid_sql}, 'REF-{cid}')"))
            elif acc == "cancelar": s.append(como("fin", f"select public.tienda_cancelar_orden({oid_sql}, 'Caso sintético')"))
            elif acc == "reembolsar": s.append(como("fin", f"select public.tienda_reembolsar_orden({oid_sql}, 'Reembolso sintético {cid}', false)"))
            elif acc == "liquidar":
                # RC6: preparar por vendedor → conciliación (DOP) → justificante privado → confirmar (P17).
                archivo = str(uuid.uuid5(NS, "justificante-" + cid)) + ".pdf"
                s.append(f"reset role;\nselect id as op_{c} from public.tienda_orden_vendedores where orden_id = {oid_sql} \\gset")
                s.append(como("fin", f"select public.tienda_liquidacion_preparar({lit(VEND)}, array[:'op_{c}'::uuid]) as l_{c} \\gset"))
                s.append(como("val", f"select public.tienda_liquidacion_validar(:'l_{c}'::uuid, true) \\g /dev/null"))   # RC7 (DEC-2)
                s.append(como("fin", f"select public.tienda_conciliacion_registrar(:'l_{c}'::uuid, jsonb_build_object('fecha', current_date, 'moneda', 'DOP', "
                                     f"'importe_bruto', (select aporte_neto from public.tienda_liquidaciones_vendedor where id = :'l_{c}'::uuid), 'referencia_bancaria', 'TRF-{cid}')) as c_{c} \\gset"))
                s.append(como("fin", f"insert into storage.objects (bucket_id, name, owner, metadata) values ('tienda-justificantes', 'conciliaciones/' || :'c_{c}' || '/{archivo}', "
                                     f"auth.uid(), '{{\"mimetype\": \"application/pdf\", \"size\": 1024}}')"))
                s.append(como("fin", f"select public.tienda_justificante_registrar('conciliacion', :'c_{c}'::uuid, 'conciliaciones/' || :'c_{c}' || '/{archivo}', 'extracto-{cid}.pdf') \\g /dev/null"))
                s.append(como("val", f"select public.tienda_cobro_validar(:'c_{c}'::uuid, true) \\g /dev/null"))       # RC7 (DEC-3)
                s.append(como("val", f"select public.tienda_liquidacion_confirmar(:'l_{c}'::uuid)"))
            elif acc == "entregar": s.append(como("fin", f"select public.tienda_entregar_orden({oid_sql})"))
            elif acc == "expirar": s.append(como("service", "select public.tienda_expirar_reservas(now() + interval '10000 hours')"))
    s.append("\\echo @@ORDENES")
    s.append("select json_agg(json_build_object('k', replace(idempotency_key, 'casos-fin-', ''), 'estado', estado, 'pago', estado_pago, "
             "'subtotal', subtotal, 'descuento', descuento_total, 'neta', venta_neta, 'itbis', itbis_total, 'total', total, 'aporte', aporte_total, "
             "'lineas', (select count(*) from public.tienda_orden_lineas l where l.orden_id = o.id))) from public.tienda_ordenes o;")
    s.append("\\echo @@LINEAS")
    s.append("select json_agg(json_build_object('k', replace(o.idempotency_key, 'casos-fin-', ''), 'sku', l.sku, 'qty', l.cantidad, 'sub', l.subtotal, "
             "'des', l.descuento, 'net', l.venta_neta, 'itb', l.itbis, 'tot', l.total, 'apo', l.aporte)) "
             "from public.tienda_orden_lineas l join public.tienda_ordenes o on o.id = l.orden_id;")
    s.append("\\echo @@AJUSTES")
    # RC6: el ajuste por reembolso de algo ya liquidado es un CRÉDITO del vendedor (importe positivo); se compara como −importe.
    s.append("select coalesce(json_agg(json_build_object('k', replace(o.idempotency_key, 'casos-fin-', ''), 'importe', -a.importe)), '[]') "
             "from public.tienda_ajustes_vendedor a join public.tienda_orden_vendedores sv on sv.id = a.orden_vendedor_id "
             "join public.tienda_ordenes o on o.id = sv.orden_id where a.tipo = 'credito_vendedor';")
    s.append("\\echo @@DASH")
    s.append(como("fin", "select public.tienda_dashboard()"))
    s.append("\\echo @@REPORTE")
    s.append(como("fin", "select public.tienda_reporte()"))
    s.append("\\echo @@FIN")
    s.append("rollback;")
    out = psql("\n".join(s) + "\n")
    sec = lambda a, b: out.split(a, 1)[1].split(b, 1)[0].strip()
    ordenes = {o["k"]: o for o in json.loads(sec("@@ORDENES", "@@LINEAS"), parse_float=D)}
    lineas_db = json.loads(sec("@@LINEAS", "@@AJUSTES"), parse_float=D)
    ajustes = {a["k"]: D(str(a["importe"])) for a in json.loads(sec("@@AJUSTES", "@@DASH"), parse_float=D)}
    dash = json.loads(sec("@@DASH", "@@REPORTE"), parse_float=D)
    reporte = {r["comprador"].split()[-1]: r for r in json.loads(sec("@@REPORTE", "@@FIN"), parse_float=D)}

    filas, fallos = [], []
    tot = {k: D(0) for k in ("pend_ventas", "pagadas", "desc", "itbis", "estimado", "confirmado", "pend_entrega", "entregado", "ajustes")}
    for cid, desc, lineas, acciones in CASOS:
        e, det = esperado(lineas); o = ordenes[cid]
        for k in ("subtotal", "descuento", "neta", "itbis", "total", "aporte"):
            if D(str(o[k])) != e[k]: fallos.append(f"{cid} {k}: sistema {o[k]} ≠ esperado {e[k]}")
        ld = sorted((D(str(l["sub"])), D(str(l["apo"]))) for l in lineas_db if l["k"] == cid)
        if ld != sorted((dl["sub"], dl["apo"]) for dl in det):
            fallos.append(f"{cid} líneas: sistema {ld} ≠ esperado")
        estado, pago = o["estado"], o["pago"]
        liquidada = "liquidar" in acciones
        excluida = estado in ("cancelada", "expirada")
        if pago == "pendiente" and not excluida:
            tot["pend_ventas"] += e["total"]; tot["estimado"] += e["aporte"]
        if pago == "pagado":
            tot["pagadas"] += e["total"]; tot["confirmado"] += e["aporte"]
            if not liquidada: tot["pend_entrega"] += e["aporte"]
        if liquidada: tot["entregado"] += e["aporte"]
        # RC6: un reembolso total resta su descuento e ITBIS (en RC5 la orden reembolsada quedaba cancelada: mismo resultado).
        if not excluida and pago != "reembolsado": tot["desc"] += e["descuento"]; tot["itbis"] += e["itbis"]
        aj = ajustes.get(cid, D(0)); tot["ajustes"] += aj
        exp_aj = -e["aporte"] if ("liquidar" in acciones and "reembolsar" in acciones) else D(0)
        if aj != exp_aj: fallos.append(f"{cid} ajuste: sistema {aj} ≠ esperado {exp_aj}")
        r = reporte[cid]
        exp_tipo = ("sin aporte" if (excluida or pago == "reembolsado") else "estimado" if pago == "pendiente" else "entregado" if liquidada else "confirmado")
        exp_rep_aporte = D(0) if (excluida or pago == "reembolsado") else e["aporte"]
        if r["aporte_tipo"] != exp_tipo or D(str(r["aporte"])) != exp_rep_aporte:
            fallos.append(f"{cid} reporte: {r['aporte_tipo']}/{r['aporte']} ≠ {exp_tipo}/{exp_rep_aporte}")
        filas.append((cid, desc, " + ".join(f"{q}×{a}" for a, q in lineas), o["subtotal"], o["descuento"], o["neta"], o["itbis"], o["total"],
                      o["aporte"], f"{estado}/{pago}", r["aporte_tipo"], str(aj) if aj else "—",
                      "OK" if not any(f.startswith(cid + " ") for f in fallos) else "FALLO"))
    d_a = dash["aportes"]
    comp = [("Ventas con pago pendiente", dash["ventas_pendientes_pago"], tot["pend_ventas"]),
            ("Ventas pagadas", dash["ventas_pagadas"], tot["pagadas"]),
            ("Descuentos (sin canceladas/expiradas)", dash["total_descuentos"], tot["desc"]),
            ("ITBIS (sin canceladas/expiradas)", dash["total_itbis"], tot["itbis"]),
            ("Aporte estimado", d_a["estimado"], tot["estimado"]), ("Aporte confirmado", d_a["confirmado"], tot["confirmado"]),
            ("Aporte pendiente de entregar", d_a["pendiente_entrega"], tot["pend_entrega"]),
            ("Aporte entregado", d_a["entregado"], tot["entregado"]), ("Ajustes por reembolso", d_a["ajustes_por_reembolso"], tot["ajustes"])]
    for n, s_, e_ in comp:
        if D(str(s_)) != e_: fallos.append(f"Dashboard {n}: sistema {s_} ≠ esperado {e_}")

    md = ["| Caso | Descripción | Líneas | Subtotal | Descuento | Venta neta | ITBIS | Total | Aporte | Estado/pago | Tipo de aporte (reporte) | Ajuste | Verificación |",
          "|---|---|---|---:|---:|---:|---:|---:|---:|---|---|---:|---|"]
    md += ["| " + " | ".join(str(x) for x in f) + " |" for f in filas]
    md += ["", "Totales del panel (dashboard) calculados por el sistema frente al cálculo independiente:", "",
           "| Indicador | Sistema (DOP) | Cálculo independiente (DOP) | Coincide |", "|---|---:|---:|---|"]
    md += [f"| {n} | {s_} | {e_} | {'sí' if D(str(s_)) == e_ else 'NO'} |" for n, s_, e_ in comp]
    md += ["", f"Resultado: **{len(CASOS)} casos, {len(fallos)} discrepancias.**"] + [f"- {f}" for f in fallos]
    texto = "\n".join(md) + "\n"
    if args.salida:
        open(args.salida, "w").write(texto)
    print(texto)
    print(f"{len(CASOS) - len({f.split()[0] for f in fallos if f.startswith('C')})}/{len(CASOS)} casos OK; dashboard "
          f"{sum(1 for n, s_, e_ in comp if D(str(s_)) == e_)}/{len(comp)}")
    sys.exit(0 if not fallos else 1)


if __name__ == "__main__":
    main()
