// Cierre de brechas de la auditoría integral (2026-12-04) contra Supabase LOCAL REAL (Auth, PostgREST, RLS, Edge Functions).
// Cubre lo que las suites anteriores no tenían: ciclo de vida completo del colaborador (reenvío, duplicados, cuenta revocada,
// suspensión/reactivación, desactivación de la ficha, solicitudes sensibles aprobadas y rechazadas, acuerdo y avisos), cancelaciones
// y reembolsos frente a un cálculo independiente, y la matriz RBAC parametrizada (25 claves × acciones × capa) con revocación en
// sesión abierta y ausencia de efectos secundarios. Datos 100 % sintéticos; sin correo externo (Mailpit local + lista bloqueada).
//   MCP_E2E_REAL=1 SB_URL=http://127.0.0.1:58321 SB_ANON=… SB_SERVICE=… npx playwright test tests/tienda-real-cierre.spec.js --workers=1
const fs = require("fs");
const crypto = require("crypto");
const path = require("path");
const { test, expect } = require("@playwright/test");
const { REAL, API, ANON, svc, http, token, crearUsuario, prepararPagina } = require("./real-comun");

test.describe.configure({ mode: "serial", timeout: 240000 });
test.skip(!REAL, "Solo con MCP_E2E_REAL=1 contra Supabase local real");

const RUN = Date.now().toString(36);
const PASS = `Ci-${RUN}-k7!`;
const MAILPIT = process.env.MAILPIT_URL || "http://127.0.0.1:58324";
const OUT = process.env.CIERRE_EVIDENCIA || "";      // directorio de evidencias (matriz JSON); vacío = no se escribe
const M = "Motivo sintético de la auditoría de cierre 2026";
const Z = "00000000-0000-4000-8000-0000000000ff";      // UUID inexistente: autorizado → error de negocio; no autorizado → 401/403
const KEYS = ["store_agreements.manage", "store_articles.create", "store_articles.delete", "store_articles.edit", "store_articles.publish",
  "store_articles.review", "store_articles.view", "store_finance.adjust", "store_finance.contributions", "store_finance.export",
  "store_finance.prepare", "store_finance.receipts", "store_finance.refund", "store_finance.settle", "store_finance.view",
  "store_orders.cancel", "store_orders.confirm_payment", "store_orders.deliver", "store_orders.status", "store_orders.view",
  "store_portal.access", "store_settings.params", "store_settings.recipients", "store_vendors.manage", "store_vendors.view"];
const FIN = new Set(["store_orders.confirm_payment", "store_finance.refund", "store_finance.prepare", "store_finance.settle", "store_finance.receipts", "store_finance.export"]);
const kid = (k) => `K_${k.replace(/[._]/g, "")}`;

const U = {};
const add = (k, extra = {}) => { U[k] = { email: `ci-${k.toLowerCase().replace(/_/g, "")}-${RUN}@test.local`, password: PASS, ...extra }; };
["SA", "GES", "FIN1", "FIN2", "X", "CA", "CB", "CC", "ALL"].forEach((k) => add(k));
KEYS.forEach((k) => add(kid(k)));
const ctx = { tok: {}, uid: {}, v: {}, var: {} };
const tk = async (k) => (ctx.tok[k] = ctx.tok[k] || await token(U[k].email, U[k].password));
const call = async (k, fn, args) => k === "anon"
  ? http("POST", `/rest/v1/rpc/${fn}`, args || {}, { apikey: ANON, Authorization: `Bearer ${ANON}` })
  : http("POST", `/rest/v1/rpc/${fn}`, args || {}, { apikey: ANON, Authorization: `Bearer ${await tk(k)}` });
const rest = async (k, method, p, body) => http(method, p, body, { apikey: ANON, Authorization: `Bearer ${k === "anon" ? ANON : await tk(k)}`, Prefer: "return=representation" });
const denied = (r) => r.status === 401 || r.status === 403;
const edge = async (k, body) => {
  const r = await fetch(`${API}/functions/v1/manage-users`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${await tk(k)}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};
const vend = async (id) => (await svc("GET", `/rest/v1/tienda_vendedores?id=eq.${id}&select=*`))[0];
const variante = async (k) => (await svc("GET", `/rest/v1/tienda_variantes?id=eq.${ctx.var[k]}&select=cantidad,reservada`))[0];
const opv = async (id) => (await svc("GET", `/rest/v1/tienda_orden_vendedores?id=eq.${id}&select=*`))[0];
const avisos = async (k) => ((await call(k, "tienda_mis_avisos", { p_limite: 100 })).data || []);
const c2 = (n) => Math.round(Number(n) * 100);                  // céntimos enteros (comparación exacta)
const r2 = (x) => Math.round(x * 100 + Number.EPSILON * 100) / 100;

/** Oráculo independiente (regla aprobada: aporte sobre la base neta, después del descuento y antes del ITBIS; redondeo por línea). */
function linea(precio, cant, desc, itbis, aporte) {
  const sub = r2(precio * cant), d = r2(sub * desc / 100), net = r2(sub - d), it = r2(net * itbis / 100);
  return { sub, d, net, it, tot: r2(net + it), apo: r2(net * aporte / 100) };
}
async function pedido(clave, items, tel) {
  const res = await fetch(`${API}/functions/v1/submit-store-order`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json", Origin: "https://mcp930.org" },
    body: JSON.stringify({ turnstileToken: "XXXX.DUMMY.TOKEN.XXXX", idempotencyKey: `ci-${RUN}-${clave}`,
      comprador: { nombre: "Compradora", apellido: `Cierre ${clave}`, email: "", telefono: tel, whatsapp: false, observaciones: "", privacidad: true },
      items: items.map(([k, cantidad]) => ({ variante_id: ctx.var[k], cantidad })) }) });
  const body = await res.json();
  return { status: res.status, body };
}
async function contar(t, filtro = "") {
  const r = await fetch(`${API}/rest/v1/${t}?select=*${filtro}&limit=1`, { headers: { apikey: process.env.SB_SERVICE, Authorization: `Bearer ${process.env.SB_SERVICE}`, Prefer: "count=exact" } });
  return Number((r.headers.get("content-range") || "*/-1").split("/")[1]);
}
/** Estado comparable (antes/después de una tanda de llamadas denegadas). La auditoría se filtra a las cuentas de esta prueba para que
 *  la tarea programada de expiración (pg_cron, cada 15 min) no altere la comparación. */
async function snapshot() {
  const ids = Object.values(ctx.uid).filter(Boolean).join(",");
  // La exportación autorizada se audita (regla aprobada): se cuenta aparte y no es un efecto de una denegación.
  const out = { auditoria_pruebas: await contar("tienda_auditoria", `&user_id=in.(${ids})&accion=neq.informe.exportado`) };
  for (const t of ["tienda_reembolsos", "tienda_ajustes_vendedor", "tienda_liquidaciones_vendedor", "tienda_conciliaciones", "tienda_regularizaciones", "tienda_colab_invitaciones",
    "tienda_aportes_declarados", "tienda_articulos", "tienda_vendedores", "tienda_justificantes", "admin_role_assignments", "admin_user_permission_overrides", "notification_recipients"]) out[t] = await contar(t);
  const v = await svc("GET", `/rest/v1/tienda_vendedores?id=in.(${Object.values(ctx.v).join(",")})&select=id,updated_at,activo,acceso_estado,aporte_modo,aporte_pct,user_id&order=id`);
  out.fichas = JSON.stringify(v);
  out.ops = JSON.stringify(await svc("GET", `/rest/v1/tienda_orden_vendedores?vendedor_id=in.(${Object.values(ctx.v).join(",")})&select=id,estado,estado_pago,updated_at&order=id`));
  return out;
}

// ------------------------------------------------------------------------------------------------------------------------------
test("CI-PREP: personal con roles centrales, 25 cuentas de una sola clave, colaboradores, fichas y artículos publicados", async () => {
  ctx.uid.SA = await crearUsuario({ ...U.SA, nombre: "CI Superadmin (sin finanzas)", superadmin: true });
  ctx.uid.GES = await crearUsuario({ ...U.GES, nombre: "CI Gestión", rol: `CI GES ${RUN}`, permisos: ["store_vendors.view", "store_vendors.manage", "store_agreements.manage",
    "store_articles.view", "store_articles.create", "store_articles.edit", "store_articles.publish", "store_articles.review", "store_orders.view", "store_orders.status", "store_orders.cancel"] });
  ctx.uid.FIN1 = await crearUsuario({ ...U.FIN1, nombre: "CI Tesorería prepara", rol: `CI F1 ${RUN}`, permisos: ["store_orders.view", "store_orders.confirm_payment", "store_orders.deliver",
    "store_finance.view", "store_finance.contributions", "store_finance.prepare", "store_finance.refund", "store_finance.receipts"] });
  ctx.uid.FIN2 = await crearUsuario({ ...U.FIN2, nombre: "CI Tesorería valida", rol: `CI F2 ${RUN}`, permisos: ["store_orders.view", "store_finance.view", "store_finance.contributions", "store_finance.settle", "store_finance.receipts"] });
  ctx.uid.X = await crearUsuario({ ...U.X, nombre: "CI Sin acceso a la tienda" });
  ctx.uid.ALL = await crearUsuario({ ...U.ALL, nombre: "CI Todas las claves", rol: `CI ALL ${RUN}`, permisos: KEYS });
  for (const k of KEYS) ctx.uid[kid(k)] = await crearUsuario({ ...U[kid(k)], nombre: `CI solo ${k}`, rol: `CI ${k} ${RUN}`, permisos: [k] });
  ctx.uid.CB = await crearUsuario({ ...U.CB, nombre: "CI Colab B" });
  ctx.uid.CC = await crearUsuario({ ...U.CC, nombre: "CI Colab C (será revocada)" });
  const suf = String(Date.now()).slice(-4);
  for (const [k, n, modo] of [["A", "Atelier Aurora", "por_articulo"], ["B", "Barro Bonito", "por_articulo"], ["C", "Cerámica Cielo", "por_articulo"], ["D", "Dulce Desactivada", "por_articulo"]]) {
    const [v] = await svc("POST", "/rest/v1/tienda_vendedores", { codigo: `V7${"ABCD".indexOf(k)}${suf}`, nombre_comercial: `${n} CI ${RUN}`, pais: "DO", activo: true, aporte_modo: modo,
      contacto_email: `${k.toLowerCase()}-ci-${RUN}@test.local`, contacto_telefono: `+1809556${"ABCD".indexOf(k)}${suf.slice(-3)}` });
    ctx.v[k] = v.id;
  }
  const [cat] = await svc("POST", "/rest/v1/tienda_categorias", { nombre: `CI ${RUN}`, activa: true }); ctx.cat = cat.id;
  // Artículos (alta interna del servicio; publicación por una cuenta con store_articles.publish): A1 de A; P y Q de B.
  for (const [k, v, precio, desc, itbis, aporte] of [["A1", "A", 900, 0, 18, 10], ["P", "B", 1250, 10, 18, 20], ["Q", "B", 333.33, 0, 18, 15]]) {
    const [art] = await svc("POST", "/rest/v1/tienda_articulos", { sku: `CI${k}-${RUN}`, nombre: `Artículo ${k} CI ${RUN}`, descripcion: "Sintético cierre", categoria_id: ctx.cat,
      precio, descuento_pct: desc, itbis_pct: itbis, aporte_pct: aporte, vendedor_id: ctx.v[v] });
    await svc("POST", "/rest/v1/tienda_imagenes", { articulo_id: art.id, url: `https://example.org/ci-${k}.jpg`, orden: 0, principal: true });
    const [vr] = await svc("POST", "/rest/v1/tienda_variantes", { articulo_id: art.id, talla: "", color: "", cantidad: 10 });
    const pub = await rest("GES", "PATCH", `/rest/v1/tienda_articulos?id=eq.${art.id}`, { estado: "publicado" });
    expect(pub.ok, pub.txt).toBe(true);
    ctx.var[k] = vr.id; ctx[`art${k}`] = art.id;
  }
});

// ------------------------------------------------------------------------------------------------------------------------------
test("CI-COL-1 invitación: sin permiso, envío (correo local), reenvío que sustituye, ficha vinculada/desactivada y cuenta ya vinculada", async () => {
  expect((await edge(kid("store_vendors.view"), { action: "invite_collaborator", vendedorId: ctx.v.A, email: U.CA.email })).status).toBe(403);
  const i1 = await edge("GES", { action: "invite_collaborator", vendedorId: ctx.v.A, email: U.CA.email, nombre: "Ana Aurora" });
  expect(i1).toMatchObject({ ok: true, cuentaExistente: false });
  const [ur] = await svc("GET", `/rest/v1/user_roles?email=eq.${encodeURIComponent(U.CA.email)}&select=user_id,is_super_admin,is_revoked`);
  expect(ur).toMatchObject({ is_super_admin: false, is_revoked: false }); ctx.uid.CA = ur.user_id;
  // El correo de invitación lo entrega Auth LOCAL a Mailpit (nunca a un proveedor externo).
  await expect.poll(async () => (await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${U.CA.email}"`)}`)).json()).messages_count ?? 0, { timeout: 15000 }).toBeGreaterThan(0);
  await svc("PUT", `/auth/v1/admin/users/${ctx.uid.CA}`, { password: PASS, email_confirm: true });
  // Reenvío = invitación nueva que sustituye a la pendiente (la anterior queda revocada y no se puede usar).
  const i2 = await edge("GES", { action: "invite_collaborator", vendedorId: ctx.v.A, email: U.CA.email, confirmExisting: true });
  expect(i2).toMatchObject({ ok: true }); expect(i2.invitacion).not.toBe(i1.invitacion);
  const invs = await svc("GET", `/rest/v1/tienda_colab_invitaciones?vendedor_id=eq.${ctx.v.A}&select=id,estado,motivo&order=created_at`);
  expect(invs.map((x) => x.estado)).toEqual(["revocada", "pendiente"]); expect(invs[0].motivo).toContain("Sustituida");
  expect((await call("CA", "tienda_colab_mi_invitacion")).data).toMatchObject({ id: i2.invitacion, vigente: true });
  expect((await call("CA", "tienda_colab_aceptar", { p_invitacion: i1.invitacion })).txt).toContain("ya no es válida");
  expect((await call("CA", "tienda_colab_aceptar", { p_invitacion: i2.invitacion })).data).toEqual({ vendedor: ctx.v.A });
  expect((await call("CA", "tienda_portal_perfil")).data).toMatchObject({ id: ctx.v.A, acceso_estado: "activo" });
  // Ficha ya vinculada; cuenta ya vinculada a otra ficha (una cuenta = una ficha); ficha desactivada.
  expect((await edge("GES", { action: "invite_collaborator", vendedorId: ctx.v.A, email: U.CB.email, confirmExisting: true })).error).toContain("ya tiene una cuenta vinculada");
  const dup = await edge("GES", { action: "invite_collaborator", vendedorId: ctx.v.B, email: U.CA.email, confirmExisting: true });
  expect(dup.status).toBe(400); expect(dup.error).toContain("ya está vinculada a otro colaborador");
  expect((await call("GES", "tienda_vendedor_activar", { p_id: ctx.v.D, p_activo: false, p_motivo: M })).ok).toBe(true);
  expect((await edge("GES", { action: "invite_collaborator", vendedorId: ctx.v.D, email: `nueva-d-${RUN}@test.local` })).error).toContain("desactivado");
  // Cuenta existente: exige confirmación expresa; revocar la invitación pendiente exige store_vendors.manage.
  expect(await edge("GES", { action: "invite_collaborator", vendedorId: ctx.v.B, email: U.CB.email })).toMatchObject({ status: 409, needsConfirmation: true });
  const ib = await edge("GES", { action: "invite_collaborator", vendedorId: ctx.v.B, email: U.CB.email, confirmExisting: true });
  expect(denied(await call(kid("store_vendors.view"), "tienda_colab_invitacion_revocar", { p_id: ib.invitacion, p_motivo: M }))).toBe(true);
  expect((await call("GES", "tienda_colab_invitacion_revocar", { p_id: ib.invitacion, p_motivo: M })).ok).toBe(true);
  expect((await call("CB", "tienda_colab_aceptar", { p_invitacion: ib.invitacion })).txt).toContain("ya no es válida");
  const ib2 = await edge("GES", { action: "invite_collaborator", vendedorId: ctx.v.B, email: U.CB.email, confirmExisting: true });
  expect((await call("CB", "tienda_colab_aceptar", { p_invitacion: ib2.invitacion })).ok).toBe(true);
  const aud = await svc("GET", `/rest/v1/tienda_auditoria?entidad_id=in.(${ctx.v.A},${ctx.v.B})&accion=in.(colaborador.invitado,colaborador.vinculado,colaborador.invitacion_revocada)&select=accion`);
  expect(aud.filter((a) => a.accion === "colaborador.invitado").length).toBe(4);
  expect(aud.filter((a) => a.accion === "colaborador.vinculado").length).toBe(2);
});

test("CI-COL-2 AUD-05: una cuenta revocada en MCP930 no se reactiva aceptando una invitación con su sesión abierta", async () => {
  const tCC = await tk("CC");                                                         // sesión abierta antes de revocar
  const inv = await edge("SA", { action: "invite_collaborator", vendedorId: ctx.v.C, email: U.CC.email, confirmExisting: true });
  expect(inv.ok).toBe(true);
  expect((await edge("SA", { action: "revoke", userId: ctx.uid.CC })).ok).toBe(true);
  expect(tCC).toBeTruthy();
  const r = await call("CC", "tienda_colab_aceptar", { p_invitacion: inv.invitacion });
  expect(r.data).toMatchObject({ bloqueada: true }); expect(r.data.mensaje).toContain("revocada");
  const [ur] = await svc("GET", `/rest/v1/user_roles?user_id=eq.${ctx.uid.CC}&select=is_revoked`); expect(ur.is_revoked).toBe(true);
  expect((await call("CC", "tienda_portal_perfil")).status).toBe(403);
  expect((await vend(ctx.v.C)).user_id).toBeNull();
  const [b] = await svc("GET", `/rest/v1/tienda_auditoria?entidad_id=eq.${ctx.v.C}&accion=eq.colaborador.vinculacion_bloqueada&select=detalle`);
  expect(b.detalle.motivo).toContain("revocada");
});

test("CI-COL-3 suspensión, reactivación, desactivación de la ficha y reactivación: efecto inmediato en la sesión abierta, sin tocar artículos ni pedidos", async () => {
  expect((await call("CA", "tienda_portal_perfil")).status).toBe(200);
  const ped = await pedido("col3", [["A1", 1]], `+1809557${String(Date.now()).slice(-4)}`); expect(ped.status).toBe(200);
  ctx.opCol = (await svc("GET", `/rest/v1/tienda_orden_vendedores?referencia=eq.${ped.body.operaciones[0].referencia}&select=id`))[0].id;
  // Suspender: requiere store_vendors.manage y motivo; quita el rol central del colaborador.
  expect(denied(await call(kid("store_vendors.view"), "tienda_colab_acceso", { p_vendedor: ctx.v.A, p_activo: false, p_motivo: M }))).toBe(true);
  expect((await call("GES", "tienda_colab_acceso", { p_vendedor: ctx.v.A, p_activo: false, p_motivo: "corto" })).txt).toContain("mínimo 10");
  expect((await call("GES", "tienda_colab_acceso", { p_vendedor: ctx.v.A, p_activo: false, p_motivo: M })).ok).toBe(true);
  expect((await call("CA", "tienda_portal_perfil")).status).toBe(403);                       // mismo token: denegado al instante
  expect((await call("CA", "tienda_portal_pedidos", { p_desde: null, p_hasta: null })).status).toBe(403);
  expect(await svc("GET", `/rest/v1/admin_role_assignments?user_id=eq.${ctx.uid.CA}&select=role_id`)).toEqual([]);
  expect((await svc("GET", `/rest/v1/tienda_articulos?id=eq.${ctx.artA1}&select=estado`))[0].estado).toBe("publicado");     // sus artículos siguen
  expect((await opv(ctx.opCol)).estado).toBe("recibida");                                                                    // y sus pedidos
  // Reactivar acceso: vuelve con la misma sesión.
  expect((await call("GES", "tienda_colab_acceso", { p_vendedor: ctx.v.A, p_activo: true, p_motivo: M })).ok).toBe(true);
  expect((await call("CA", "tienda_portal_perfil")).status).toBe(200);
  // Desactivar la ficha: sin portal y sin ventas nuevas; los pedidos existentes se conservan.
  expect((await call("GES", "tienda_vendedor_activar", { p_id: ctx.v.A, p_activo: false, p_motivo: M })).ok).toBe(true);
  expect((await call("CA", "tienda_portal_perfil")).status).toBe(403);
  const cat = (await call("anon", "tienda_catalogo", {})).data;
  expect(cat.map((a) => a.id)).not.toContain(ctx.artA1);
  expect((await pedido("col3b", [["A1", 1]], `+1809558${String(Date.now()).slice(-4)}`)).status).not.toBe(200);
  expect((await call("GES", "tienda_colab_acceso", { p_vendedor: ctx.v.A, p_activo: true, p_motivo: M })).txt).toContain("Activa primero la ficha");
  expect((await opv(ctx.opCol)).estado).toBe("recibida");
  expect((await call("GES", "tienda_vendedor_activar", { p_id: ctx.v.A, p_activo: true, p_motivo: M })).ok).toBe(true);
  expect((await call("CA", "tienda_portal_perfil")).status).toBe(200);
  expect((await call("anon", "tienda_catalogo", {})).data.map((a) => a.id)).toContain(ctx.artA1);
  const acc = (await svc("GET", `/rest/v1/tienda_auditoria?entidad_id=eq.${ctx.v.A}&accion=in.(colaborador.acceso_suspendido,colaborador.acceso_reactivado,vendedor.desactivado,vendedor.activado)&select=accion`)).map((a) => a.accion).sort();
  expect(acc).toEqual(["colaborador.acceso_reactivado", "colaborador.acceso_suspendido", "vendedor.activado", "vendedor.desactivado"]);
  expect((await call("FIN1", "tienda_op_cancelar", { p_operacion: ctx.opCol, p_motivo: M })).status).toBe(403);   // FIN1 no tiene store_orders.cancel
  expect((await call("GES", "tienda_op_cancelar", { p_operacion: ctx.opCol, p_motivo: M })).ok).toBe(true);
});

test("CI-COL-4 datos sensibles: aprobación y rechazo (con motivo), sin autoaprobación, avisos al colaborador y auditoría sin valores", async () => {
  const g = await call("CA", "tienda_portal_perfil_guardar", { p_datos: { descripcion_comercial: "Taller de costura CI", instrucciones_pago: "Transferencia CI-SECRETA-771" } });
  expect(g.data).toMatchObject({ aplicados: ["descripcion_comercial"], en_revision: ["instrucciones_pago"] });
  let v = await vend(ctx.v.A);
  expect(v.descripcion_comercial).toBe("Taller de costura CI"); expect(v.perfil_pendiente).toEqual({ instrucciones_pago: "Transferencia CI-SECRETA-771" });
  expect(v.instrucciones_pago).not.toBe("Transferencia CI-SECRETA-771");
  expect(denied(await call("CA", "tienda_vendedor_perfil_revisar", { p_vendedor: ctx.v.A, p_aprobar: true, p_motivo: M }))).toBe(true);   // sin autoaprobación
  expect(denied(await call(kid("store_vendors.view"), "tienda_vendedor_perfil_revisar", { p_vendedor: ctx.v.A, p_aprobar: true, p_motivo: M }))).toBe(true);
  expect((await call("GES", "tienda_vendedor_perfil_revisar", { p_vendedor: ctx.v.A, p_aprobar: false, p_motivo: "corto" })).txt).toContain("mínimo 10");
  expect((await call("GES", "tienda_vendedor_perfil_revisar", { p_vendedor: ctx.v.A, p_aprobar: false, p_motivo: "Falta el titular de la cuenta" })).ok).toBe(true);
  v = await vend(ctx.v.A);
  expect(v.perfil_pendiente).toBeNull(); expect(v.instrucciones_pago).not.toBe("Transferencia CI-SECRETA-771"); expect(v.perfil_revision_motivo).toBe("Falta el titular de la cuenta");
  expect((await avisos("CA")).some((a) => /rechazad/i.test(a.titulo))).toBe(true);
  expect((await call("CA", "tienda_portal_perfil_guardar", { p_datos: { datos_bancarios: "IBAN CI 0000 SECRETO 4242" } })).data.en_revision).toEqual(["datos_bancarios"]);
  expect((await call("GES", "tienda_vendedor_perfil_revisar", { p_vendedor: ctx.v.A, p_aprobar: true, p_motivo: M })).ok).toBe(true);
  v = await vend(ctx.v.A);
  expect(v.datos_bancarios).toBe("IBAN CI 0000 SECRETO 4242"); expect(v.perfil_pendiente).toBeNull();
  expect((await avisos("CA")).some((a) => /aprobad/i.test(a.titulo))).toBe(true);
  // AUD-04: la auditoría inmutable no guarda los valores personales o bancarios (solo que cambiaron).
  const aud = await svc("GET", `/rest/v1/tienda_auditoria?entidad_id=eq.${ctx.v.A}&select=accion,detalle`);
  const txt = JSON.stringify(aud);
  expect(txt).not.toMatch(/SECRETA-771|SECRETO 4242/);
  expect(aud.some((a) => a.accion === "perfil.rechazado") && aud.some((a) => a.accion === "perfil.aprobado")).toBe(true);
  // B no ve el perfil de A; el colaborador no modifica datos financieros del acuerdo.
  expect((await call("CB", "tienda_portal_perfil")).data.id).toBe(ctx.v.B);
  expect((await call("CA", "tienda_portal_perfil_guardar", { p_datos: { aporte_pct: 1 } })).ok).toBe(false);
});

test("CI-COL-5 acuerdo: cambio justificado con aviso al colaborador; historial solo propio o con permiso (AUD-01), anónimo sin acceso", async () => {
  expect(denied(await call(kid("store_vendors.manage"), "tienda_acuerdo_guardar", { p_vendedor: ctx.v.A, p_modo: "general", p_pct: 12.5, p_motivo: M }))).toBe(true);
  expect((await call("GES", "tienda_acuerdo_guardar", { p_vendedor: ctx.v.A, p_modo: "general", p_pct: 12.5, p_motivo: "corto" })).txt).toContain("mínimo 10");
  expect((await call("GES", "tienda_acuerdo_guardar", { p_vendedor: ctx.v.A, p_modo: "general", p_pct: 12.5, p_motivo: M })).ok).toBe(true);
  expect((await svc("GET", `/rest/v1/tienda_articulos?id=eq.${ctx.artA1}&select=aporte_pct`))[0].aporte_pct).toBe(12.5);
  const lin = (await svc("GET", `/rest/v1/tienda_orden_lineas?articulo_id=eq.${ctx.artA1}&select=aporte_pct`));
  expect(lin.every((l) => Number(l.aporte_pct) === 10)).toBe(true);                         // los pedidos anteriores conservan su porcentaje
  expect((await avisos("CA")).some((a) => /Acuerdo solidario modificado/.test(a.titulo))).toBe(true);
  const h = await call("CA", "tienda_acuerdo_historial", { p_vendedor: ctx.v.A });
  expect(h.ok).toBe(true); expect(h.data[0].detalle.motivo).toBe(M); expect(h.data[0].responsable).toBeTruthy();
  for (const k of ["CB", "X", kid("store_agreements.manage"), kid("store_portal.access"), kid("store_finance.view")]) {
    expect(denied(await call(k, "tienda_acuerdo_historial", { p_vendedor: ctx.v.A })), k).toBe(true);
  }
  expect(denied(await call("anon", "tienda_acuerdo_historial", { p_vendedor: ctx.v.A }))).toBe(true);
  expect((await call(kid("store_vendors.view"), "tienda_acuerdo_historial", { p_vendedor: ctx.v.A })).ok).toBe(true);
});

test("CI-COL-6 AUD-06: datos bancarios PROPUESTOS (pendientes de revisión) solo visibles con permiso financiero; la revisión sigue funcionando", async () => {
  const IBAN = `IBAN CI-PEND ${RUN} 9090`;
  expect((await call("CA", "tienda_portal_perfil_guardar", { p_datos: { datos_bancarios: IBAN } })).data.en_revision).toEqual(["datos_bancarios"]);
  const sinFin = kid("store_vendors.view");
  // Lectura directa (PostgREST): ni la columna bancaria ni la propuesta pendiente.
  for (const col of ["datos_bancarios", "perfil_pendiente"]) {
    const r = await rest(sinFin, "GET", `/rest/v1/tienda_vendedores?id=eq.${ctx.v.A}&select=${col}`);
    expect(r.txt, `${col} legible sin permiso financiero`).not.toContain("CI-PEND");
  }
  // Ficha administrativa (RPC): sin permiso financiero la propuesta bancaria se muestra protegida; con él, completa.
  const d1 = await call(sinFin, "tienda_vendedor_admin_detalle", { p_vendedor: ctx.v.A });
  expect(d1.ok).toBe(true); expect(d1.txt).not.toContain("CI-PEND");
  expect(d1.data.perfil.perfil_pendiente).toHaveProperty("datos_bancarios");
  const d2 = await call("SA", "tienda_vendedor_admin_detalle", { p_vendedor: ctx.v.A });     // superadmin: store_finance.view (no financiera)
  expect(d2.data.perfil.perfil_pendiente.datos_bancarios).toBe(IBAN);
  // El listado de colaboradores de la web sigue funcionando (badge por fecha de propuesta, sin la propuesta).
  const lista = await rest(sinFin, "GET", "/rest/v1/tienda_vendedores?select=id,codigo,nombre_comercial,perfil_pendiente_at&limit=5");
  expect(lista.ok, lista.txt).toBe(true);
  expect((await call("GES", "tienda_vendedor_perfil_revisar", { p_vendedor: ctx.v.A, p_aprobar: true, p_motivo: null })).ok).toBe(true);
  expect((await vend(ctx.v.A)).datos_bancarios).toBe(IBAN);
});

test("CI-AVI centro de avisos: lectura individual y total, solo los propios, idempotente; anónimo sin acceso", async () => {
  let a = await avisos("CA");
  expect(a.length).toBeGreaterThan(1);
  const objetivo = a.find((x) => !x.leida) || a[0];
  await svc("PATCH", `/rest/v1/tienda_notificaciones?id=eq.${objetivo.id}`, { leida_at: null });           // estado conocido
  expect((await call("CB", "tienda_mis_avisos_leer", { p_id: objetivo.id })).ok).toBe(true);              // otra cuenta: sin efecto
  expect((await svc("GET", `/rest/v1/tienda_notificaciones?id=eq.${objetivo.id}&select=leida_at`))[0].leida_at).toBeNull();
  expect((await call("CB", "tienda_mis_avisos", { p_limite: 100 })).data.map((x) => x.id)).not.toContain(objetivo.id);   // ni la ve
  expect((await call("CA", "tienda_mis_avisos_leer", { p_id: objetivo.id })).ok).toBe(true);
  a = await avisos("CA");
  expect(a.find((x) => x.id === objetivo.id).leida).toBe(true);
  expect((await call("CA", "tienda_mis_avisos_leer", { p_id: null })).ok).toBe(true);
  expect((await avisos("CA")).every((x) => x.leida)).toBe(true);
  expect((await call("CA", "tienda_mis_avisos_leer", { p_id: null })).ok).toBe(true);                    // idempotente
  expect(denied(await call("anon", "tienda_mis_avisos_leer", { p_id: null }))).toBe(true);
  // Sin duplicados por evento: cada aviso interno tiene su clave única (tienda_aviso_emitir).
  const ids = a.map((x) => x.id); expect(new Set(ids).size).toBe(ids.length);
});

// ------------------------------------------------------------------------------------------------------------------------------
test("CI-DEV-1 cancelación antes del pago: permiso, stock liberado una sola vez, sin aporte ni liquidación; importes = oráculo", async () => {
  const P2 = linea(1250, 2, 10, 18, 20), Q1 = linea(333.33, 1, 0, 18, 15);
  const r = await pedido("dev1", [["P", 2], ["Q", 1]], `+1809559${String(Date.now()).slice(-4)}`);
  expect(r.status).toBe(200); expect(JSON.stringify(r.body)).not.toMatch(/aporte/i);
  const op = (await svc("GET", `/rest/v1/tienda_orden_vendedores?referencia=eq.${r.body.operaciones[0].referencia}&select=*`))[0]; ctx.op1 = op.id;
  const ls = await svc("GET", `/rest/v1/tienda_orden_lineas?orden_vendedor_id=eq.${op.id}&select=articulo_id,subtotal,descuento,venta_neta,itbis,total,aporte`);
  const lp = ls.find((l) => l.articulo_id === ctx.artP), lq = ls.find((l) => l.articulo_id === ctx.artQ);
  expect([lp.subtotal, lp.descuento, lp.venta_neta, lp.itbis, lp.total, lp.aporte].map(c2)).toEqual([P2.sub, P2.d, P2.net, P2.it, P2.tot, P2.apo].map(c2));
  expect([lq.subtotal, lq.descuento, lq.venta_neta, lq.itbis, lq.total, lq.aporte].map(c2)).toEqual([Q1.sub, Q1.d, Q1.net, Q1.it, Q1.tot, Q1.apo].map(c2));
  expect([op.total, op.aporte].map(c2)).toEqual([c2(P2.tot + Q1.tot), c2(P2.apo + Q1.apo)]);
  expect(await variante("P")).toEqual({ cantidad: 10, reservada: 2 });
  const antes = await snapshot();
  for (const k of [kid("store_orders.view"), kid("store_orders.status"), kid("store_finance.refund"), "CB", "X"]) expect(denied(await call(k, "tienda_op_cancelar", { p_operacion: op.id, p_motivo: M })), k).toBe(true);
  expect(await snapshot()).toEqual(antes);
  expect((await call(kid("store_orders.cancel"), "tienda_op_cancelar", { p_operacion: op.id, p_motivo: M })).ok).toBe(true);
  expect(await variante("P")).toEqual({ cantidad: 10, reservada: 0 }); expect(await variante("Q")).toEqual({ cantidad: 10, reservada: 0 });
  expect((await call(kid("store_orders.cancel"), "tienda_op_cancelar", { p_operacion: op.id, p_motivo: M })).ok).toBe(false);   // no se cancela dos veces
  expect(await variante("P")).toEqual({ cantidad: 10, reservada: 0 });                                                          // ni se libera dos veces
  expect((await opv(op.id))).toMatchObject({ estado: "cancelada", estado_pago: "pendiente" });
  expect(((await call("FIN1", "tienda_liquidables", { p_vendedor: ctx.v.B })).data || []).map((x) => x.id)).not.toContain(op.id);
  expect((await svc("GET", `/rest/v1/tienda_auditoria?entidad_id=eq.${op.id}&select=accion`)).map((a) => a.accion).join(",")).toMatch(/cancel/);
});

test("CI-DEV-2 expiración de reserva: el servicio la ejecuta, repone stock, es idempotente y una expirada no se paga", async () => {
  const r = await pedido("dev2", [["Q", 3]], `+1809560${String(Date.now()).slice(-4)}`); expect(r.status).toBe(200);
  const op = (await svc("GET", `/rest/v1/tienda_orden_vendedores?referencia=eq.${r.body.operaciones[0].referencia}&select=id,orden_id`))[0];
  expect(await variante("Q")).toEqual({ cantidad: 10, reservada: 3 });
  expect(denied(await call("ALL", "tienda_expirar_reservas", { p_ahora: new Date().toISOString() }))).toBe(true);      // solo el servicio
  await svc("PATCH", `/rest/v1/tienda_ordenes?id=eq.${op.orden_id}`, { reserva_vence_at: new Date(Date.now() - 60000).toISOString() });
  const e1 = await http("POST", "/rest/v1/rpc/tienda_expirar_reservas", { p_ahora: new Date().toISOString() }, { apikey: process.env.SB_SERVICE, Authorization: `Bearer ${process.env.SB_SERVICE}` });
  expect(e1.ok, e1.txt).toBe(true); expect(Number(e1.data)).toBeGreaterThanOrEqual(1);
  expect(await variante("Q")).toEqual({ cantidad: 10, reservada: 0 });
  await http("POST", "/rest/v1/rpc/tienda_expirar_reservas", { p_ahora: new Date().toISOString() }, { apikey: process.env.SB_SERVICE, Authorization: `Bearer ${process.env.SB_SERVICE}` });
  expect(await variante("Q")).toEqual({ cantidad: 10, reservada: 0 });                                           // sin doble reposición
  expect((await opv(op.id)).estado).toBe("expirada");
  expect((await call("FIN1", "tienda_op_confirmar_pago", { p_operacion: op.id, p_referencia: "tarde" })).ok).toBe(false);
});

test("CI-DEV-3 reembolso TOTAL antes de liquidar: solo con store_finance.refund, stock repuesto una vez, sin aporte exigible, sin duplicados", async () => {
  const P3 = linea(1250, 3, 10, 18, 20);
  const r = await pedido("dev3", [["P", 3]], `+1809561${String(Date.now()).slice(-4)}`); expect(r.status).toBe(200);
  const op0 = (await svc("GET", `/rest/v1/tienda_orden_vendedores?referencia=eq.${r.body.operaciones[0].referencia}&select=id,orden_id`))[0]; const op = op0.id; ctx.op3 = op; ctx.ord3 = op0.orden_id;
  expect((await call("FIN1", "tienda_op_confirmar_pago", { p_operacion: op, p_referencia: "DEV3" })).ok).toBe(true);
  expect((await call("FIN1", "tienda_op_entregar", { p_operacion: op })).ok).toBe(true);
  expect(await variante("P")).toEqual({ cantidad: 7, reservada: 0 });
  const liq = ((await call("FIN1", "tienda_liquidables", { p_vendedor: ctx.v.B })).data || []).find((x) => x.id === op);
  expect(liq && c2(liq.aporte)).toBe(c2(P3.apo));                                                          // exigible = oráculo
  const antes = await snapshot();
  for (const k of [kid("store_orders.cancel"), kid("store_orders.confirm_payment"), kid("store_finance.view"), "SA", "CB"]) {
    expect(denied(await call(k, "tienda_reembolsar_total", { p_operacion: op, p_motivo: M, p_tratamiento: "devolucion_reponer" })), k).toBe(true);
  }
  expect(await snapshot()).toEqual(antes);
  expect((await call(kid("store_finance.refund"), "tienda_reembolsar_total", { p_operacion: op, p_motivo: M, p_tratamiento: "devolucion_reponer" })).ok).toBe(true);
  expect(await variante("P")).toEqual({ cantidad: 10, reservada: 0 });
  expect((await opv(op)).estado_pago).toBe("reembolsado");
  const dup = await call(kid("store_finance.refund"), "tienda_reembolsar_total", { p_operacion: op, p_motivo: M, p_tratamiento: "devolucion_reponer" });
  expect(dup.ok).toBe(false);
  expect(await variante("P")).toEqual({ cantidad: 10, reservada: 0 });                                           // sin doble reposición
  expect(((await call("FIN1", "tienda_liquidables", { p_vendedor: ctx.v.B })).data || []).map((x) => x.id)).not.toContain(op);
  const [re] = await svc("GET", `/rest/v1/tienda_reembolsos?orden_vendedor_id=eq.${op}&select=id,total,aporte,aporte_ya_liquidado,excepcional`);
  expect([c2(re.total), c2(re.aporte), re.aporte_ya_liquidado]).toEqual([c2(P3.tot), c2(P3.apo), false]);
  const aj = await svc("GET", `/rest/v1/tienda_ajustes_vendedor?reembolso_id=eq.${re.id}&select=tipo,importe`);
  expect(aj).toEqual([{ tipo: "reduccion_exigible", importe: P3.apo }]);                                            // antes de liquidar: no es crédito
  // OBS-3: el estado de ejecución se consulta en la ficha de la orden (con store_orders.view), no por la función interna.
  expect(denied(await call(kid("store_orders.view"), "tienda_reembolso_estado", { p_reembolso: re.id }))).toBe(true);
  expect(JSON.stringify((await call(kid("store_orders.view"), "tienda_orden_admin", { p_orden: ctx.ord3 })).data)).toContain("pendiente_ejecucion");
});

test("CI-DEV-4 reembolso PARCIAL excepcional (solo datos sintéticos) antes y después de liquidar: proporcional, exceso rechazado, crédito sin duplicar", async () => {
  const Q2 = linea(333.33, 2, 0, 18, 15);
  const r = await pedido("dev4", [["Q", 2]], `+1809562${String(Date.now()).slice(-4)}`); expect(r.status).toBe(200);
  const op = (await svc("GET", `/rest/v1/tienda_orden_vendedores?referencia=eq.${r.body.operaciones[0].referencia}&select=id`))[0].id;
  expect((await call("FIN1", "tienda_op_confirmar_pago", { p_operacion: op, p_referencia: "DEV4" })).ok).toBe(true);
  expect((await call("FIN1", "tienda_op_entregar", { p_operacion: op })).ok).toBe(true);
  const [l] = await svc("GET", `/rest/v1/tienda_orden_lineas?orden_vendedor_id=eq.${op}&select=id,total,venta_neta,aporte`);
  expect([l.total, l.venta_neta, l.aporte].map(c2)).toEqual([Q2.tot, Q2.net, Q2.apo].map(c2));
  // 1.er reembolso por importe (antes de liquidar): oráculo con la regla aprobada (proporción acumulada sobre la neta).
  const imp1 = 100;
  expect((await call(kid("store_finance.refund"), "tienda_reembolsar", { p_operacion: op, p_lineas: [{ linea_id: l.id, importe: imp1, tratamiento: "sin_devolucion" }], p_motivo: "Sintético: ajuste parcial" })).ok).toBe(true);
  const n1 = r2(Q2.net * imp1 / Q2.tot), a1 = r2(Q2.apo * n1 / Q2.net);
  let [lr] = await svc("GET", `/rest/v1/tienda_orden_lineas?id=eq.${l.id}&select=reemb_total,reemb_neta,reemb_aporte`);
  expect([lr.reemb_total, lr.reemb_neta, lr.reemb_aporte].map(c2)).toEqual([imp1, n1, a1].map(c2));
  expect(await variante("Q")).toEqual({ cantidad: 8, reservada: 0 });                                                 // sin devolución: no repone
  // Exceso rechazado; liquidación del resto con doble validación; reembolso posterior → crédito (no reescribe lo liquidado).
  expect((await call(kid("store_finance.refund"), "tienda_reembolsar", { p_operacion: op, p_lineas: [{ linea_id: l.id, importe: Q2.tot, tratamiento: "sin_devolucion" }], p_motivo: "Sintético exceso" })).txt).toContain("supera");
  const prep = await call("FIN1", "tienda_liquidacion_preparar", { p_vendedor: ctx.v.B, p_operaciones: [op], p_desde: null, p_hasta: null, p_notas: null, p_excepcion: null });
  expect(prep.ok, prep.txt).toBe(true); const liq = prep.data.id || prep.data;
  const [lv] = await svc("GET", `/rest/v1/tienda_liquidaciones_vendedor?id=eq.${liq}&select=aporte_neto,estado`);
  expect(c2(lv.aporte_neto)).toBe(c2(r2(Q2.apo - a1)));
  expect((await call("FIN1", "tienda_liquidacion_validar", { p_liquidacion: liq, p_aprobar: true, p_motivo: null })).ok).toBe(false);   // quien prepara no valida
  expect((await call("FIN2", "tienda_liquidacion_validar", { p_liquidacion: liq, p_aprobar: true, p_motivo: null })).ok).toBe(true);
  ctx.liqDev4 = liq; ctx.opDev4 = op; ctx.lDev4 = l.id; ctx.Q2 = Q2; ctx.a1 = a1; ctx.imp1 = imp1;
});

// ------------------------------------------------------------------------------------------------------------------------------
test("CI-DEV-5 reembolso PARCIAL tras liquidar (sintético): crédito al colaborador una sola vez; histórico liquidado intacto; informes coherentes", async () => {
  const liq = ctx.liqDev4, op = ctx.opDev4;
  // Cierre de la liquidación con cobro en moneda única (DOP) registrado por FIN1 y validado por FIN2 (doble validación).
  const [lv0] = await svc("GET", `/rest/v1/tienda_liquidaciones_vendedor?id=eq.${liq}&select=aporte_neto,estado`);
  const neto = Number(lv0.aporte_neto);
  const reg = await call("FIN1", "tienda_conciliacion_registrar", { p_liquidacion: liq, p_datos: { fecha: new Date().toISOString().slice(0, 10), metodo: "transferencia", importe_bruto: neto, comision: 0, referencia_bancaria: `CI-${RUN}` } });
  expect(reg.ok, reg.txt).toBe(true);
  const cob = reg.data.id || reg.data; ctx.cob = cob;
  const ruta = `conciliaciones/${cob}/${crypto.randomUUID()}.pdf`;
  const up = await fetch(`${API}/storage/v1/object/tienda-justificantes/${ruta}`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${await tk("FIN1")}`, "Content-Type": "application/pdf" }, body: Buffer.from("%PDF-1.4 sintetico") });
  expect(up.status).toBe(200);
  expect((await call("FIN1", "tienda_justificante_registrar", { p_tipo: "conciliacion", p_padre: cob, p_ruta: ruta, p_nombre: "cobro.pdf" })).ok).toBe(true);
  expect((await call("FIN2", "tienda_cobro_validar", { p_cobro: cob, p_aprobar: true, p_motivo: null })).ok).toBe(true);
  const conf = await call("FIN2", "tienda_liquidacion_confirmar", { p_liquidacion: liq });
  expect(conf.ok, conf.txt).toBe(true);
  // Reembolso parcial posterior: crédito a favor del colaborador por la diferencia de aporte (regla aprobada), una sola vez.
  const imp2 = 50, Q2 = ctx.Q2;
  const cum = r2(ctx.imp1 + imp2), n2 = r2(Q2.net * cum / Q2.tot), a2 = r2(Q2.apo * n2 / Q2.net), credito = r2(a2 - ctx.a1);
  const rr = await call(kid("store_finance.refund"), "tienda_reembolsar", { p_operacion: op, p_lineas: [{ linea_id: ctx.lDev4, importe: imp2, tratamiento: "sin_devolucion" }], p_motivo: "Sintético tras liquidar" });
  expect(rr.ok, rr.txt).toBe(true);
  const aj = await svc("GET", `/rest/v1/tienda_ajustes_vendedor?orden_vendedor_id=eq.${op}&select=tipo,importe&order=created_at`);
  expect(aj.map((x) => [x.tipo, c2(x.importe)])).toEqual([["reduccion_exigible", c2(ctx.a1)], ["credito_vendedor", c2(credito)]]);
  const [lv1] = await svc("GET", `/rest/v1/tienda_liquidaciones_vendedor?id=eq.${liq}&select=aporte_neto,estado`);
  expect([lv1.estado, c2(lv1.aporte_neto)]).toEqual(["confirmada", c2(neto)]);                     // lo liquidado no se reescribe
  // Informe del colaborador (portal) y panel de MCP930 coherentes con las líneas.
  const ops = (await call("CB", "tienda_portal_pedidos", { p_desde: null, p_hasta: null })).data;
  const mia = ops.find((o) => o.id === op); expect(mia.liquidacion).toMatchObject({ estado: "confirmada" });
  const rep = (await call("FIN1", "tienda_reporte", { p_vendedor: ctx.v.B })).data || [];   // FIN1 tiene store_finance.view
  const filaRep = rep.find((x) => x.numero === mia.pedido);                                   // el informe va por pedido
  expect(filaRep).toBeTruthy();
  expect(c2(filaRep.aporte)).toBe(c2(r2(Q2.apo - a2)));                                          // aporte neto tras reembolsos = oráculo
  expect(c2(filaRep.total)).toBe(c2(Q2.tot));                                                    // el total vendido no se reescribe
});

// ------------------------------------------------------------------------------------------------------------------------------
// Matriz RBAC: cada acción con sus claves (cualquiera de ellas basta). «Autorizado» = la comprobación de permisos se supera (el
// error posterior es de negocio porque el objetivo no existe); «Denegado» = 401/403 sin efectos. Las claves financieras nunca se
// obtienen por ser superadministradora.
const A = (fn, args, claves, notas = "") => ({ fn, args, claves, notas });
const ACCIONES = [
  A("tienda_acuerdo_guardar", { p_vendedor: Z, p_modo: "general", p_pct: 10, p_motivo: M }, ["store_agreements.manage"]),
  A("tienda_acuerdo_historial", { p_vendedor: Z }, ["store_vendors.view"]),
  A("tienda_admin_vinculos_usuarios", {}, ["store_vendors.view", "store_vendors.manage"]),
  A("tienda_aportes_declarados_admin", { p_liquidacion: Z }, ["store_finance.contributions", "store_finance.view"]),
  A("tienda_aportes_pendientes", {}, ["store_finance.contributions", "store_finance.view"]),
  A("tienda_articulo_aporte_fijar", { p_articulo: Z, p_pct: 10, p_motivo: M }, ["store_agreements.manage"]),
  A("tienda_articulo_revisar", { p_id: Z, p_aprobar: true, p_motivo: M }, ["store_articles.review"]),
  A("tienda_articulos_sin_vendedor", {}, ["store_articles.view"]),
  A("tienda_asignar_vendedor_articulo", { p_articulo: Z, p_vendedor: Z, p_motivo: M }, ["store_articles.edit"]),
  A("tienda_cambiar_estado", { p_orden: Z, p_estado: "en_proceso" }, ["store_orders.status"]),
  A("tienda_cancelar_orden", { p_orden: Z, p_motivo: M }, ["store_orders.cancel"]),
  A("tienda_clasificar_operacion", { p_operacion: Z, p_vendedor: Z, p_motivo: M }, ["store_vendors.manage"]),
  A("tienda_cobro_validar", { p_cobro: Z, p_aprobar: true, p_motivo: M }, ["store_finance.settle"]),
  A("tienda_colab_acceso", { p_vendedor: Z, p_activo: false, p_motivo: M }, ["store_vendors.manage"]),
  A("tienda_colab_acceso_admin", { p_vendedor: Z }, ["store_vendors.view", "store_vendors.manage"]),
  A("tienda_colab_invitacion_revocar", { p_id: Z, p_motivo: M }, ["store_vendors.manage"]),
  // Objeto real (cobro validado de CI-DEV-5, liquidación cerrada): el permiso depende del estado → settle; ningún efecto posible.
  A("tienda_conciliacion_anular", () => ({ p_conciliacion: ctx.cob, p_motivo: M }), ["store_finance.settle"], "cobro real validado"),
  A("tienda_conciliacion_registrar", { p_liquidacion: Z, p_datos: {} }, ["store_finance.prepare", "store_finance.settle"]),   // RC7: registra quien prepara o valida
  A("tienda_confirmar_pago", { p_orden: Z }, ["store_orders.confirm_payment"]),
  A("tienda_dashboard", {}, ["store_finance.view"]),
  A("tienda_destinatario_evento_guardar", { p_evento: "evento_inexistente", p_user: null, p_email: "rbac@test.local", p_activo: false }, ["store_settings.recipients"]),
  A("tienda_destinatarios_eventos", {}, ["store_settings.recipients"]),
  A("tienda_entregar_orden", { p_orden: Z }, ["store_orders.deliver"]),
  A("tienda_justificante_acceso", { p_justificante: Z }, ["store_finance.receipts", "store_finance.settle", "store_finance.prepare"]),
  A("tienda_justificante_registrar", { p_tipo: "conciliacion", p_padre: Z, p_ruta: "x", p_nombre: "x" }, ["store_finance.prepare", "store_finance.settle"]),
  A("tienda_liquidables", { p_vendedor: Z }, ["store_finance.contributions", "store_finance.view", "store_finance.prepare"]),
  A("tienda_liquidacion_confirmar", { p_liquidacion: Z }, ["store_finance.settle"]),
  A("tienda_liquidacion_descartar", { p_liquidacion: Z, p_motivo: M }, ["store_finance.prepare"]),
  A("tienda_liquidacion_devolver", { p_liquidacion: Z, p_motivo: M }, ["store_finance.settle"]),
  A("tienda_liquidacion_preparar", { p_vendedor: Z, p_operaciones: [Z] }, ["store_finance.prepare"]),
  A("tienda_liquidacion_reenviar", { p_liquidacion: Z }, ["store_finance.prepare"]),
  A("tienda_liquidacion_validar", { p_liquidacion: Z, p_aprobar: true }, ["store_finance.settle"]),
  A("tienda_liquidaciones_admin", {}, ["store_finance.contributions", "store_finance.view"]),
  A("tienda_monedas_resumen", {}, ["store_finance.view", "store_settings.params", "store_orders.view"]),
  A("tienda_op_cambiar_estado", { p_operacion: Z, p_estado: "en_proceso" }, ["store_orders.status"]),
  A("tienda_op_cancelar", { p_operacion: Z, p_motivo: M }, ["store_orders.cancel"]),
  A("tienda_op_confirmar_pago", { p_operacion: Z }, ["store_orders.confirm_payment"]),
  A("tienda_op_entregar", { p_operacion: Z }, ["store_orders.deliver"]),
  A("tienda_orden_admin", { p_orden: Z }, ["store_orders.view"]),
  A("tienda_prorrogar_reserva", { p_orden: Z, p_horas: 24, p_motivo: M }, ["store_orders.status"]),
  A("tienda_reembolsar", { p_operacion: Z, p_lineas: [{ linea_id: Z, importe: 1, tratamiento: "sin_devolucion" }], p_motivo: M }, ["store_finance.refund"]),
  A("tienda_reembolsar_orden", { p_orden: Z, p_nota: M }, ["store_finance.refund"]),
  // Operación real pagada con importe pendiente (CI-DEV-4); tratamiento no válido → el autorizado recibe un error de negocio, sin reembolso.
  A("tienda_reembolsar_total", () => ({ p_operacion: ctx.opDev4, p_motivo: M, p_tratamiento: "tratamiento_invalido" }), ["store_finance.refund"], "operación real"),
  A("tienda_reembolso_ejecutado", { p_reembolso: Z, p_referencia: "REF-RBAC" }, ["store_finance.refund"]),
  A("tienda_regularizacion_proponer", { p_liquidacion: Z, p_tipo: "ajuste", p_importe: 1, p_motivo: M }, ["store_finance.prepare", "store_finance.settle"]),
  // Regularización real ya resuelta (suites RC7): sin settle → 403; con settle → «ya está …» (sin efecto).
  A("tienda_regularizacion_resolver", () => ({ p_regularizacion: ctx.regu, p_aprobar: true }), ["store_finance.settle"], "regularización real"),
  A("tienda_reintentar_notificaciones", { p_orden: Z }, ["store_orders.status"]),
  A("tienda_reporte", {}, ["store_finance.view"]),
  A("tienda_reporte", { p_para_exportar: true }, ["store_finance.export"], "exportación"),
  A("tienda_reservas_resumen", {}, ["store_orders.view"]),
  A("tienda_vendedor_activar", { p_id: Z, p_activo: false, p_motivo: M }, ["store_vendors.manage"]),
  A("tienda_vendedor_admin_detalle", { p_vendedor: Z }, ["store_vendors.view", "store_vendors.manage"]),
  A("tienda_vendedor_admin_historial", { p_vendedor: Z }, ["store_vendors.view", "store_vendors.manage"]),
  A("tienda_vendedor_guardar", { p_id: Z, p_datos: { nombre_comercial: "RBAC" } }, ["store_vendors.manage"]),
  A("tienda_vendedor_perfil_revisar", { p_vendedor: Z, p_aprobar: false, p_motivo: M }, ["store_vendors.manage"]),
  A("tienda_vendedores_opciones", {}, ["store_articles.view", "store_vendors.view", "store_vendors.manage"]),
];

test("CI-RBAC-1 matriz por RPC: 25 cuentas de una sola clave, sin rol, colaboradora, superadmin sin finanzas, anónimo; sin efectos al denegar", async () => {
  const filas = [], fallos = [];
  const [rg] = await svc("GET", "/rest/v1/tienda_regularizaciones?estado=neq.propuesta&select=id&limit=1"); ctx.regu = rg && rg.id;
  expect(ctx.regu && ctx.cob && ctx.opDev4).toBeTruthy();
  const antes = await snapshot();
  for (const a of ACCIONES) {
    const fila = { accion: a.fn + (a.notas ? ` (${a.notas})` : ""), claves: a.claves, autorizados: [], denegados: [], inesperados: [] };
    const sujetos = [...KEYS.map((k) => [kid(k), [k]]), ["X", []], ["CB", ["store_portal.access"]], ["SA", "superadmin"], ["anon", []]];
    for (const [quien, tiene] of sujetos) {
      const r = await call(quien, a.fn, typeof a.args === "function" ? a.args() : a.args);
      const debe = tiene === "superadmin" ? a.claves.some((k) => !FIN.has(k)) : a.claves.some((k) => tiene.includes(k));
      const den = denied(r);
      if (debe && !den) fila.autorizados.push(quien); else if (!debe && den) fila.denegados.push(quien);
      else { fila.inesperados.push({ quien, status: r.status, msg: r.txt.slice(0, 160) }); fallos.push(`${fila.accion} · ${quien} → ${r.status} ${r.txt.slice(0, 120)}`); }
    }
    filas.push(fila);
  }
  const despues = await snapshot();
  const exportes = await contar("tienda_auditoria", `&user_id=eq.${ctx.uid[kid("store_finance.export")]}&accion=eq.informe.exportado`);
  expect(exportes).toBe(1);                                                             // la única exportación autorizada quedó auditada
  if (OUT) fs.writeFileSync(path.join(OUT, "matriz-rbac-rpc.json"), JSON.stringify({ run: RUN, acciones: filas.length, filas }, null, 1));
  expect(fallos, fallos.join("\n")).toEqual([]);
  expect(despues).toEqual(antes);                                                       // ninguna llamada (autorizada sobre objetivo inexistente o denegada) dejó efectos
});

test("CI-RBAC-2 revocación con sesión abierta: rol retirado y cuenta revocada → toda acción denegada al instante, sin efectos", async () => {
  await tk("ALL");
  const r0 = await call("ALL", "tienda_reservas_resumen", {}); expect(r0.ok).toBe(true);           // antes: autorizada
  const asg = await svc("GET", `/rest/v1/admin_role_assignments?user_id=eq.${ctx.uid.ALL}&select=role_id`);
  await svc("DELETE", `/rest/v1/admin_role_assignments?user_id=eq.${ctx.uid.ALL}`);
  const antes = await snapshot(); const vivos = [];
  const args = (a) => (typeof a.args === "function" ? a.args() : a.args);
  for (const a of ACCIONES) { const r = await call("ALL", a.fn, args(a)); if (!denied(r)) vivos.push(`${a.fn} → ${r.status}`); }
  expect(vivos, vivos.join("\n")).toEqual([]);
  expect(await snapshot()).toEqual(antes);
  // Cuenta revocada en el sistema central (con el rol restaurado): sigue sin poder nada.
  await svc("POST", "/rest/v1/admin_role_assignments", { user_id: ctx.uid.ALL, role_id: asg[0].role_id });
  expect((await call("ALL", "tienda_reservas_resumen", {})).ok).toBe(true);
  await svc("PATCH", `/rest/v1/user_roles?user_id=eq.${ctx.uid.ALL}`, { is_revoked: true });
  const antes2 = await snapshot();
  for (const a of ACCIONES) { const r = await call("ALL", a.fn, args(a)); if (!denied(r)) vivos.push(`revocada: ${a.fn} → ${r.status}`); }
  expect(vivos, vivos.join("\n")).toEqual([]);
  expect(await snapshot()).toEqual(antes2);
});

test("CI-RBAC-3 capa de tablas (PostgREST directo): lectura según la clave y ninguna escritura directa en tablas protegidas", async () => {
  const LECTURA = {   // tabla → claves que permiten leer (modelo aprobado); el resto obtiene [] (RLS) o 401/403 (sin privilegio)
    tienda_articulos: ["store_articles.view"], tienda_ordenes: ["store_orders.view"], tienda_orden_lineas: ["store_orders.view"],
    tienda_liquidaciones_vendedor: ["store_finance.view", "store_finance.contributions"], tienda_auditoria: ["store_finance.view"],
    tienda_reembolsos: ["store_orders.view", "store_finance.view"], tienda_colab_invitaciones: [], tienda_aportes_declarados: [],
    // Fichas: permiso por COLUMNA (sin datos_bancarios ni la propuesta pendiente) + RLS por clave.
    tienda_vendedores: ["store_vendors.view", "store_vendors.manage", "store_finance.view", "store_finance.contributions"],
  };
  const fallos = [];
  for (const [tabla, claves] of Object.entries(LECTURA)) {
    for (const k of [...KEYS, "X", "CB", "anon"]) {
      const r = await rest(k === "anon" || k === "X" || k === "CB" ? k : kid(k), "GET", `/rest/v1/${tabla}?select=id&limit=1`);
      const puede = KEYS.includes(k) && claves.includes(k);
      const lee = r.ok && Array.isArray(r.data) && r.data.length > 0;
      if (puede !== lee) fallos.push(`${tabla} · ${k} → ${r.status} ${r.txt.slice(0, 80)}`);
    }
  }
  for (const k of [...KEYS, "CB"]) {
    for (const col of ["datos_bancarios", "perfil_pendiente"]) {
      const r = await rest(k === "CB" ? k : kid(k), "GET", `/rest/v1/tienda_vendedores?select=${col}&limit=1`);
      if (r.ok) fallos.push(`columna ${col} legible · ${k}`);
    }
  }
  // Escritura directa: la cuenta con TODAS las claves, la colaboradora y el anónimo no modifican tablas financieras ni de acceso.
  const ESCRITURA = ["tienda_ordenes", "tienda_orden_vendedores", "tienda_orden_lineas", "tienda_liquidaciones_vendedor", "tienda_auditoria", "tienda_ajustes_vendedor",
    "tienda_reembolsos", "tienda_conciliaciones", "tienda_notificaciones", "tienda_colab_invitaciones", "tienda_aportes_declarados", "tienda_vendedores", "tienda_justificantes"];
  const antes = await snapshot();
  for (const tabla of ESCRITURA) {
    const [fila] = await svc("GET", `/rest/v1/${tabla}?select=id&limit=1`);
    for (const k of ["ALL", "CA", "anon"]) {
      if (fila) {
        const u = await rest(k, "PATCH", `/rest/v1/${tabla}?id=eq.${fila.id}`, { created_at: "2000-01-01T00:00:00Z" });
        if (u.ok && Array.isArray(u.data) && u.data.length) fallos.push(`UPDATE ${tabla} · ${k}`);
        const d = await rest(k, "DELETE", `/rest/v1/${tabla}?id=eq.${fila.id}`);
        if (d.ok && Array.isArray(d.data) && d.data.length) fallos.push(`DELETE ${tabla} · ${k}`);
      }
      const i = await rest(k, "POST", `/rest/v1/${tabla}`, { id: crypto.randomUUID() });
      if (i.ok) fallos.push(`INSERT ${tabla} · ${k}`);
    }
  }
  expect(fallos, fallos.join("\n")).toEqual([]);
  expect(await snapshot()).toEqual(antes);
});

test("CI-RBAC-5 claves que se aplican en tablas y triggers: crear, publicar, desactivar/borrar, ajustes y acceso al portal", async () => {
  const nuevoArt = (sku) => ({ sku, nombre: `RBAC ${sku}`, descripcion: "Sintético RBAC", categoria_id: ctx.cat, precio: 100, descuento_pct: 0, itbis_pct: 18, vendedor_id: ctx.v.B });
  // store_articles.create: alta en borrador; sin la clave, RLS la rechaza.
  const sinCrear = await rest(kid("store_articles.view"), "POST", "/rest/v1/tienda_articulos", nuevoArt(`RB-NO-${RUN}`));
  expect(sinCrear.ok).toBe(false);
  // Solo «crear» (sin «ver»): return=minimal, porque devolver la fila exigiría además la lectura (RLS de SELECT).
  const conCrear = await http("POST", "/rest/v1/tienda_articulos", nuevoArt(`RB-SI-${RUN}`), { apikey: ANON, Authorization: `Bearer ${await tk(kid("store_articles.create"))}`, Prefer: "return=minimal" });
  expect(conCrear.ok, conCrear.txt).toBe(true);
  const [creado] = await svc("GET", `/rest/v1/tienda_articulos?sku=eq.RB-SI-${RUN}&select=id,estado`); expect(creado.estado).toBe("borrador");
  const nid = creado.id;
  await svc("POST", "/rest/v1/tienda_imagenes", { articulo_id: nid, url: "https://example.org/rb.jpg", orden: 0, principal: true });
  await svc("POST", "/rest/v1/tienda_variantes", { articulo_id: nid, talla: "", color: "", cantidad: 1 });
  await svc("PATCH", `/rest/v1/tienda_articulos?id=eq.${nid}`, { aporte_pct: 10 });          // alta interna del aporte (guardia: auth.uid() nulo)
  // store_articles.publish: editar no basta para publicar (trigger); con edit+publish sí.
  expect((await rest(kid("store_articles.edit"), "PATCH", `/rest/v1/tienda_articulos?id=eq.${nid}`, { estado: "publicado" })).data).toEqual([]);   // sin «ver»: 0 filas
  add("EDV"); ctx.uid.EDV = await crearUsuario({ ...U.EDV, nombre: "CI ver+editar (sin publicar)", rol: `CI EDV ${RUN}`, permisos: ["store_articles.view", "store_articles.edit"] });
  const soloEdit = await rest("EDV", "PATCH", `/rest/v1/tienda_articulos?id=eq.${nid}`, { estado: "publicado" });
  expect(soloEdit.ok).toBe(false); expect(soloEdit.txt).toMatch(/publicar/i);
  expect((await rest(kid("store_articles.publish"), "PATCH", `/rest/v1/tienda_articulos?id=eq.${nid}`, { estado: "publicado" })).data).toEqual([]);   // sin edit: RLS, 0 filas
  expect((await rest("GES", "PATCH", `/rest/v1/tienda_articulos?id=eq.${nid}`, { estado: "publicado" })).ok).toBe(true);
  // store_articles.delete: desactivar exige su clave (trigger); el borrado físico nunca ocurre.
  const desSinClave = await rest("GES", "PATCH", `/rest/v1/tienda_articulos?id=eq.${nid}`, { estado: "desactivado" });
  expect(desSinClave.ok).toBe(false); expect(desSinClave.txt).toMatch(/desactivar/i);
  const borrar = await rest(kid("store_articles.delete"), "DELETE", `/rest/v1/tienda_articulos?id=eq.${nid}`);
  expect((await svc("GET", `/rest/v1/tienda_articulos?id=eq.${nid}&select=id`)).length, borrar.txt).toBe(1);
  // store_finance.adjust: consulta de ajustes y saldos (solo lectura); otras claves no la ven.
  const conAj = await rest(kid("store_finance.adjust"), "GET", `/rest/v1/tienda_ajustes_vendedor?vendedor_id=eq.${ctx.v.B}&select=tipo,importe`);
  expect(conAj.ok && conAj.data.length).toBeGreaterThan(0);
  expect((await rest(kid("store_orders.view"), "GET", `/rest/v1/tienda_ajustes_vendedor?vendedor_id=eq.${ctx.v.B}&select=tipo`)).data).toEqual([]);
  expect((await rest(kid("store_finance.adjust"), "PATCH", `/rest/v1/tienda_ajustes_vendedor?vendedor_id=eq.${ctx.v.B}`, { importe: 0 })).ok).toBe(false);
  // store_portal.access sin ficha vinculada: no da acceso a ningún portal ni a datos de colaboradores.
  for (const fn of ["tienda_portal_perfil", "tienda_portal_pedidos", "tienda_portal_liquidaciones"]) expect((await call(kid("store_portal.access"), fn, fn === "tienda_portal_pedidos" ? { p_desde: null, p_hasta: null } : {})).status).toBe(403);
  expect((await call(kid("store_portal.access"), "tienda_mi_vendedor", {})).data).toBeNull();
});

test("CI-RBAC-4 anónimo: solo las tres funciones públicas (catálogo, orden pública, configuración pública) — AUD-02", async () => {
  expect((await call("anon", "tienda_catalogo", {})).ok).toBe(true);
  expect((await call("anon", "tienda_publica_config", {})).ok).toBe(true);
  const CASOS = [["tienda_eventos_aviso", {}], ["tienda_rol_colaborador", {}], ["tienda_mi_vendedor", {}], ["tienda_colab_mi_invitacion", {}], ["tienda_mis_avisos", { p_limite: 5 }],
    ["tienda_portal_config", {}], ["tienda_reembolso_estado", { p_reembolso: Z }], ["tienda_acuerdo_historial", { p_vendedor: ctx.v.A }],
    ["tienda_portal_imagen_valida", { p_vendedor: Z, p_articulo: Z, p_url: "x" }], ["tienda_mis_permisos_financieros", {}], ["tienda_vendedores_opciones", {}],
    ["tienda_colab_aceptar", { p_invitacion: Z }], ["tienda_portal_perfil_guardar", { p_datos: {} }], ["tienda_crear_orden", { p_idempotency_key: "x", p_comprador: {}, p_items: [] }]];
  for (const [fn, args] of CASOS) { const r = await call("anon", fn, args); expect(denied(r), `${fn} → ${r.status} ${r.txt.slice(0, 80)}`).toBe(true); }
});

test("CI-OBS OBS-1/2/3: sin autorización, un id real y uno inexistente son indistinguibles; autorizada sin 500; sin efectos", async () => {
  const antes = await snapshot();
  const casos = [
    ["tienda_conciliacion_anular", (id) => ({ p_conciliacion: id, p_motivo: M }), ctx.cob],
    ["tienda_regularizacion_resolver", (id) => ({ p_regularizacion: id, p_aprobar: true }), ctx.regu],
    ["tienda_reembolsar_total", (id) => ({ p_operacion: id, p_motivo: M, p_tratamiento: "sin_devolucion" }), ctx.opDev4],
  ];
  const sinAut = ["X", "CB", "SA", kid("store_orders.view"), kid("store_finance.view")];
  for (const [fn, args, real] of casos) {
    for (const k of sinAut) {
      const a = await call(k, fn, args(real)), b = await call(k, fn, args(Z));
      expect([a.status, a.data?.message], `${fn} · ${k}`).toEqual([b.status, b.data?.message]);
      expect(a.status).toBe(403);
    }
  }
  // Autorización que depende del objeto: preparar no basta para anular un cobro validado ni para resolver una regularización.
  for (const [fn, args, real] of casos.slice(0, 2)) {
    const a = await call(kid("store_finance.prepare"), fn, args(real)), b = await call(kid("store_finance.prepare"), fn, args(Z));
    expect([a.status, a.data?.message], `${fn} · prepare`).toEqual([b.status, b.data?.message]);
  }
  // OBS-2: autorizada (settle) con id inexistente → 403 controlado, nunca 500 ni detalles internos.
  const r = await call(kid("store_finance.settle"), "tienda_regularizacion_resolver", { p_regularizacion: Z, p_aprobar: true });
  expect(r.status).toBe(403); expect(r.data.message).toBe("No tienes autorización sobre este registro o no existe.");
  expect(r.txt).not.toMatch(/P0002|Something went wrong|tienda_regularizaciones/);
  const v = await call(kid("store_finance.settle"), "tienda_regularizacion_resolver", { p_regularizacion: ctx.regu, p_aprobar: true });
  expect(v.status).toBe(400); expect(v.data.message).toMatch(/ya está/);                       // id válido y autorizada: regla de negocio
  // OBS-3: sin ejecución directa para ninguna sesión; el anónimo tampoco.
  for (const k of ["ALL", kid("store_orders.view"), "SA", "anon"]) expect(denied(await call(k, "tienda_reembolso_estado", { p_reembolso: Z })), k).toBe(true);
  expect(await snapshot()).toEqual(antes);
});

test("CI-WEB navegador real: la colaboradora suspendida pierde Mi Tienda Solidaria y la reactivada la recupera; RBAC en la interfaz de administración", async ({ page, browser }) => {
  await prepararPagina(page);
  await page.goto("/mi-tienda.html");
  await page.fill("#loginEmail", U.CA.email); await page.fill("#loginPass", PASS); await page.click("#loginForm button[type=submit]");
  await expect(page.locator("#app")).toBeVisible({ timeout: 20000 });
  expect((await call("GES", "tienda_colab_acceso", { p_vendedor: ctx.v.A, p_activo: false, p_motivo: M })).ok).toBe(true);
  await page.reload();
  await expect(page.locator("#denied")).toBeVisible({ timeout: 20000 });
  expect((await call("GES", "tienda_colab_acceso", { p_vendedor: ctx.v.A, p_activo: true, p_motivo: M })).ok).toBe(true);
  await page.reload();
  await expect(page.locator("#app")).toBeVisible({ timeout: 20000 });
  if (OUT) await page.screenshot({ path: path.join(OUT, "mi-tienda-reactivada.png"), fullPage: true });
  // Una cuenta con solo store_orders.view entra en la administración sin acciones de finanzas ni de colaboradores.
  const ctx2 = await browser.newContext(); const p2 = await ctx2.newPage(); await prepararPagina(p2);
  await p2.goto("/tienda-admin.html");
  await p2.fill("#loginEmail", U[kid("store_orders.view")].email); await p2.fill("#loginPass", PASS); await p2.click("#loginForm button[type=submit]");
  await expect(p2.locator("#tabs").getByRole("tab", { name: /Órdenes/ })).toBeVisible({ timeout: 20000 });
  for (const t of [/Colaboradores/, /Aportes y reportes/, /Configuración/, /Artículos/]) await expect(p2.locator("#tabs").getByRole("tab", { name: t })).toHaveCount(0);
  if (OUT) await p2.screenshot({ path: path.join(OUT, "admin-solo-pedidos.png"), fullPage: true });
  await ctx2.close();
});
