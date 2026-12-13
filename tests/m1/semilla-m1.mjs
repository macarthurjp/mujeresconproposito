// Fase M1 · Datos SINTÉTICOS para la validación móvil de RC8.1 contra Supabase LOCAL (127.0.0.1). No es una prueba.
// Crea cuentas, vendedores, artículos (con imagen real en Storage local), pedidos y liquidaciones en los estados que usan los flujos
// Maestro de tests/m1/. Las concesiones financieras las hace siempre OTRA persona por las RPC públicas (como en la web).
//   SB_URL=http://127.0.0.1:58321 SB_ANON=… SB_SERVICE=… M1_PASS=… M1_RUN=… node tests/m1/semilla-m1.mjs > salida.json
const API = process.env.SB_URL || "", ANON = process.env.SB_ANON || "", SVC = process.env.SB_SERVICE || "";
const PASS = process.env.M1_PASS || "", RUN = process.env.M1_RUN || "";
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(API)) throw new Error("ABORTADO: SB_URL no es local");
if (!PASS || !RUN) throw new Error("Faltan M1_PASS y M1_RUN");

async function http(method, p, body, headers = {}) {
  const r = await fetch(API + p, { method, headers: { "Content-Type": "application/json", ...headers }, body: body === undefined ? undefined : (body instanceof Uint8Array ? body : JSON.stringify(body)) });
  const txt = await r.text(); let data; try { data = JSON.parse(txt); } catch { data = txt; }
  return { ok: r.ok, status: r.status, data, txt };
}
const svc = async (m, p, b, extra = {}) => { const r = await http(m, p, b, { apikey: SVC, Authorization: `Bearer ${SVC}`, Prefer: "return=representation", ...extra }); if (!r.ok) throw new Error(`${m} ${p} → ${r.status} ${r.txt.slice(0, 300)}`); return r.data; };
const token = async (email) => { const r = await http("POST", "/auth/v1/token?grant_type=password", { email, password: PASS }, { apikey: ANON }); if (!r.ok) throw new Error(`login ${email}`); return r.data.access_token; };
const rpc = async (tok, fn, args) => { const r = await http("POST", `/rest/v1/rpc/${fn}`, args, { apikey: ANON, Authorization: `Bearer ${tok}` }); if (!r.ok) throw new Error(`${fn} → ${r.status} ${r.txt.slice(0, 300)}`); return r.data; };

const VER = ["store_orders.view", "store_vendors.view"];
const CUENTAS = {
  sa1: { nombre: "M1 Superadmin sin finanzas", superadmin: true, permisos: null },
  sa2: { nombre: "M1 Superadmin con permiso explícito", superadmin: true, permisos: null },
  tienda: { nombre: "M1 Catálogo y vendedores", permisos: ["store_articles.view", "store_articles.create", "store_articles.edit", "store_articles.publish", "store_vendors.view", "store_vendors.manage", "store_orders.view", "store_settings.params"] },
  ped: { nombre: "M1 Pedidos", permisos: [...VER, "store_articles.view", "store_orders.status", "store_orders.deliver", "store_orders.cancel", "store_orders.confirm_payment"] },
  tp: { nombre: "M1 Tesorería preparación", permisos: [...VER, "store_finance.view", "store_finance.contributions", "store_finance.adjust", "store_finance.prepare", "store_finance.receipts", "store_finance.refund"] },
  tv: { nombre: "M1 Tesorería validación", permisos: [...VER, "store_finance.view", "store_finance.contributions", "store_finance.adjust", "store_finance.settle", "store_finance.receipts"] },
  ver: { nombre: "M1 Consulta limitada", permisos: [...VER, "store_finance.view"] },
  sin: { nombre: "M1 Sin tienda", permisos: ["events.view"] },
};
const email = (k) => `m1-${k}-${RUN}@test.local`;
const out = { run: RUN, cuentas: {}, uid: {} };

for (const [k, c] of Object.entries(CUENTAS)) {
  const u = await svc("POST", "/auth/v1/admin/users", { email: email(k), password: PASS, email_confirm: true });
  await svc("POST", "/rest/v1/user_roles", { user_id: u.id, email: email(k), nombre: c.nombre, is_super_admin: !!c.superadmin, permissions: ["read_only"], is_revoked: false });
  out.uid[k] = u.id; out.cuentas[k] = email(k);
}
const tok = {}; for (const k of Object.keys(CUENTAS)) tok[k] = await token(email(k));
// Roles centrales: los crea y asigna sa1 (otra persona); a sa2 le concede sa1 un permiso financiero explícito (RC8.1).
for (const [k, c] of Object.entries(CUENTAS)) {
  if (!c.permisos) continue;
  const rol = await rpc(tok.sa1, "admin_save_role", { p_name: `M1 ${k} ${RUN}`, p_description: "Rol sintético M1", p_role_id: null });
  await rpc(tok.sa1, "admin_guardar_permisos_rol", { p_role_id: rol, p_permisos: c.permisos, p_motivo: `Designación sintética M1 ${RUN}` });
  await rpc(tok.sa1, "admin_assign_role", { p_email: email(k), p_role_id: rol });
}
await rpc(tok.sa1, "admin_guardar_excepciones", { p_user_id: out.uid.sa2, p_overrides: { "store_finance.settle": true, "store_finance.receipts": true }, p_motivo: `Concesión explícita M1 ${RUN} (identidad sintética)` });

// Tienda activa en DOP; vendedores, categoría, artículos con imagen real en Storage local.
await svc("PATCH", "/rest/v1/tienda_config?id=not.is.null", { activa: true });
const vend = async (nombre, extra) => rpc(tok.tienda, "tienda_vendedor_guardar", { p_id: null, p_datos: { nombre_comercial: nombre, telefono_publico: "+1 809 555 0101", instrucciones_pago: "Transferencia a la cuenta ficticia", ...extra } });
out.vA = await vend(`Taller A M1 ${RUN}`, { contacto_email: `taller-a-m1-${RUN}@test.local`, contacto_telefono: "+1 809 555 0101" });
out.vB = await vend(`Taller B M1 ${RUN}`, {});
const [cat] = await svc("POST", "/rest/v1/tienda_categorias", { nombre: `M1 ${RUN}` });
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));
for (const [k, precio, itbis, aporte, v] of [["A", 25000, 18, 20, out.vA], ["B", 850, 0, 30, out.vB]]) {
  const [art] = await svc("POST", "/rest/v1/tienda_articulos", { sku: `M1${k}-${RUN}`, nombre: `Artículo ${k} M1`, descripcion: "Sintético M1", categoria_id: cat.id, precio, descuento_pct: 0, itbis_pct: itbis, aporte_pct: aporte, vendedor_id: v });
  const ruta = `tienda/m1-${RUN}-${k}.png`;
  const up = await http("POST", `/storage/v1/object/mcp930-images/${ruta}`, PNG, { apikey: SVC, Authorization: `Bearer ${SVC}`, "Content-Type": "image/png" });
  if (!up.ok) throw new Error("subida de imagen: " + up.txt.slice(0, 200));
  await svc("POST", "/rest/v1/tienda_imagenes", { articulo_id: art.id, url: `${API}/storage/v1/object/public/mcp930-images/${ruta}`, orden: 0, principal: true });
  const [vr] = await svc("POST", "/rest/v1/tienda_variantes", { articulo_id: art.id, talla: "", color: "", cantidad: 20 });
  await svc("PATCH", `/rest/v1/tienda_articulos?id=eq.${art.id}`, { estado: "publicado" });
  out[`var${k}`] = vr.id; out[`art${k}`] = art.id;
}
// Pedidos por la Edge Function real (Turnstile de prueba).
let n = 0;
async function pedido(items) {
  n += 1;
  const r = await fetch(`${API}/functions/v1/submit-store-order`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json", Origin: "https://mcp930.org" },
    body: JSON.stringify({ turnstileToken: "XXXX.DUMMY.TOKEN.XXXX", idempotencyKey: `m1-${RUN}-${n}`, comprador: { nombre: "Compradora", apellido: `M1 ${n}`, email: "", telefono: `+1 809 555 ${String(1000 + n).slice(-4)}`, whatsapp: true, observaciones: "", privacidad: true }, items }) });
  const b = await r.json(); if (r.status !== 200) throw new Error("pedido: " + JSON.stringify(b).slice(0, 300));
  const [ord] = await svc("GET", `/rest/v1/tienda_ordenes?numero=eq.${encodeURIComponent(b.orden.numero)}&select=id,numero`);
  const ops = await svc("GET", `/rest/v1/tienda_orden_vendedores?orden_id=eq.${ord.id}&select=id,referencia,vendedor_id`);
  return { numero: ord.numero, id: ord.id, opA: ops.find((o) => o.vendedor_id === out.vA), opB: ops.find((o) => o.vendedor_id === out.vB) };
}
const pagarEntregar = async (op) => { await rpc(tok.ped, "tienda_op_confirmar_pago", { p_operacion: op.id, p_referencia: null }); await rpc(tok.ped, "tienda_op_entregar", { p_operacion: op.id }); };
const preparar = (vend, op) => rpc(tok.tp, "tienda_liquidacion_preparar", { p_vendedor: vend, p_operaciones: [op.id], p_desde: null, p_hasta: null, p_notas: null, p_excepcion: null });
// P1: pendiente de pago (A + B) → confirmar pago / cancelar desde la app.
out.p1 = await pedido([{ variante_id: out.varA, cantidad: 1 }, { variante_id: out.varB, cantidad: 2 }]);
// L-A: preparada por TP (vendedor A) → la valida TV en la app; TP no puede.
const p2 = await pedido([{ variante_id: out.varA, cantidad: 1 }]); await pagarEntregar(p2.opA); out.liqA = await preparar(out.vA, p2.opA);
// L-B: preparada por TP (vendedor B) → TP ve «La preparaste tú» y no tiene «Validar».
const p3 = await pedido([{ variante_id: out.varB, cantidad: 3 }]); await pagarEntregar(p3.opB); out.liqB = await preparar(out.vB, p3.opB);
// P4: pagado y entregado sin liquidar (vendedor A) → TP lo prepara en la app.
out.p4 = await pedido([{ variante_id: out.varA, cantidad: 1 }]); await pagarEntregar(out.p4.opA);
const [{ numero: nA }] = await svc("GET", `/rest/v1/tienda_liquidaciones_vendedor?id=eq.${out.liqA}&select=numero`);
const [{ numero: nB }] = await svc("GET", `/rest/v1/tienda_liquidaciones_vendedor?id=eq.${out.liqB}&select=numero`);
out.numLiqA = nA; out.numLiqB = nB;
console.log(JSON.stringify(out, null, 1));
