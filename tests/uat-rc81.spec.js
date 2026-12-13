// UAT local RC8.1 (Fase C) — escenarios del guion `docs/TIENDA-RC8-UAT.md` no cubiertos por las suites reales existentes:
// S1-S10 (superadministradoras con permisos financieros explícitos, en la pantalla web real), paso 20 (bloqueo del cambio de moneda),
// cancelación con recuperación de existencias y reintento de avisos sin envío real. Supabase LOCAL real, datos 100 % sintéticos.
//   MCP_E2E_REAL=1 SB_URL=http://127.0.0.1:58321 SB_ANON=… SB_SERVICE=… npx playwright test tests/uat-rc81.spec.js --workers=1
const { test, expect } = require("@playwright/test");
const { REAL, API, ANON, svc, token, rpcComo, crearUsuario, prepararPagina, conAviso, tarjeta } = require("./real-comun");

test.describe.configure({ mode: "serial", timeout: 180000 });
test.skip(!REAL, "Solo con MCP_E2E_REAL=1 contra Supabase local real");

const RUN = Date.now().toString(36);
const INICIO = new Date().toISOString();
const PASS = `Uat-${RUN}-x9!`;
const DIG = String(Date.now()).slice(-7);
const U = Object.fromEntries(["SA1", "SA2", "TIE", "PED", "TP", "TV"].map((k) => [k, { email: `uat-${k.toLowerCase()}-${RUN}@test.local`, password: PASS }]));
const VER = ["store_orders.view", "store_vendors.view"];
const ROLES = {
  TIE: ["store_articles.view", "store_articles.create", "store_articles.edit", "store_articles.publish", "store_vendors.view", "store_vendors.manage", "store_orders.view"],
  PED: [...VER, "store_articles.view", "store_orders.status", "store_orders.deliver", "store_orders.cancel", "store_orders.confirm_payment"],
  TP: [...VER, "store_finance.view", "store_finance.contributions", "store_finance.adjust", "store_finance.prepare", "store_finance.receipts"],
  TV: [...VER, "store_finance.view", "store_finance.contributions", "store_finance.adjust", "store_finance.settle", "store_finance.receipts"],
};
const ctx = { uid: {}, tok: {} };
const FIN = /confirm_payment|refund|prepare|settle|receipts|export/;

async function pedido(clave, items) {
  const res = await fetch(`${API}/functions/v1/submit-store-order`, { method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json", Origin: "https://mcp930.org" },
    body: JSON.stringify({ turnstileToken: "XXXX.DUMMY.TOKEN.XXXX", idempotencyKey: `uat-${RUN}-${clave}`,
      comprador: { nombre: "Compradora", apellido: `UAT ${clave}`, email: "", telefono: `+1 809 ${DIG.slice(0, 3)} ${String(Number(DIG.slice(3)) + clave.length).padStart(4, "0").slice(-4)}`, whatsapp: true, observaciones: "", privacidad: true },
      items }) });
  const body = await res.json();
  expect(res.status, JSON.stringify(body)).toBe(200);
  const [ord] = await svc("GET", `/rest/v1/tienda_ordenes?numero=eq.${encodeURIComponent(body.orden.numero)}&select=id,numero`);
  const ops = await svc("GET", `/rest/v1/tienda_orden_vendedores?orden_id=eq.${ord.id}&select=id,referencia,vendedor_id,estado,estado_pago`);
  return { ...ord, ops };
}
async function pagadaEntregada(op) {
  expect((await rpcComo(ctx.tok.PED, "tienda_op_confirmar_pago", { p_operacion: op.id, p_referencia: null })).ok).toBe(true);
  expect((await rpcComo(ctx.tok.PED, "tienda_op_entregar", { p_operacion: op.id })).ok).toBe(true);
}
async function preparar(tok, op) { return rpcComo(tok, "tienda_liquidacion_preparar", { p_vendedor: ctx.vA, p_operaciones: [op.id], p_desde: null, p_hasta: null, p_notas: null, p_excepcion: null }); }
const validar = (tok, liq) => rpcComo(tok, "tienda_liquidacion_validar", { p_liquidacion: liq, p_aprobar: true, p_motivo: null });
const resumenDe = async (k) => ((await rpcComo(ctx.tok.SA1, "admin_permisos_financieros_resumen", {})).data || []).filter((r) => r.user_id === ctx.uid[k]);

async function adminRoles(browser, k) {
  const cx = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const p = await cx.newPage(); await prepararPagina(p);
  await p.goto("/admin.html");
  await p.locator("#adminAccessEmail").fill(U[k].email);
  await p.locator("#adminAccessCode").fill(U[k].password);
  await p.locator("#adminLoginBtn").click();
  await expect(p.locator("#adminDashboard")).toBeVisible({ timeout: 30000 });
  await p.locator('[data-admin-tab="permisos"]').click();
  await expect(p.locator(`[data-rp-safin="${ctx.uid.SA2}"]`)).toBeVisible({ timeout: 30000 });
  return p;
}
async function tiendaAdmin(browser, k) {
  const cx = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const p = await cx.newPage(); await prepararPagina(p);
  await p.goto("/tienda-admin.html");
  await p.locator("#loginEmail").fill(U[k].email); await p.locator("#loginPass").fill(U[k].password);
  await p.getByRole("button", { name: "Entrar" }).click();
  await expect(p.getByRole("tab", { name: "Órdenes" })).toBeVisible({ timeout: 20000 });
  return p;
}
const toastAdmin = (p, texto) => expect(p.locator(".admin-toast").filter({ hasText: texto }).last()).toBeVisible({ timeout: 20000 });

test("UAT-PREP: usuarios sintéticos A5 (dos superadministradoras solo para S1-S10), roles centrales concedidos por otra persona, vendedores y artículos", async () => {
  ctx.uid.SA1 = await crearUsuario({ ...U.SA1, nombre: "UAT Superadmin 1", superadmin: true });
  ctx.uid.SA2 = await crearUsuario({ ...U.SA2, nombre: "UAT Superadmin 2", superadmin: true });
  for (const k of ["TIE", "PED", "TP", "TV"]) ctx.uid[k] = await crearUsuario({ ...U[k], nombre: `UAT ${k}` });
  for (const k of Object.keys(U)) ctx.tok[k] = await token(U[k].email, PASS);
  for (const [k, claves] of Object.entries(ROLES)) {
    const rol = await rpcComo(ctx.tok.SA1, "admin_save_role", { p_name: `UAT ${k} ${RUN}`, p_description: "Rol sintético UAT", p_role_id: null });
    expect(rol.ok, rol.txt).toBe(true);
    expect((await rpcComo(ctx.tok.SA1, "admin_guardar_permisos_rol", { p_role_id: rol.data, p_permisos: claves, p_motivo: `Designación UAT ${RUN} (identidad verificada en el acto, sin datos del documento)` })).ok).toBe(true);
    expect((await rpcComo(ctx.tok.SA1, "admin_assign_role", { p_email: U[k].email, p_role_id: rol.data })).ok).toBe(true);
  }
  await svc("PATCH", "/rest/v1/tienda_config?id=not.is.null", { activa: true });
  expect((await svc("GET", "/rest/v1/tienda_config?select=moneda"))[0].moneda).toBe("DOP");
  const vend = async (nombre, extra) => (await rpcComo(ctx.tok.TIE, "tienda_vendedor_guardar", { p_id: null, p_datos: { nombre_comercial: nombre, telefono_publico: "+1 809 555 0101", instrucciones_pago: "Transferencia a la cuenta ficticia", ...extra } })).data;
  ctx.vA = await vend(`Taller A UAT ${RUN}`, { contacto_email: `taller-a-${RUN}@test.local` });
  ctx.vB = await vend(`Taller B UAT ${RUN}`, {});
  const [cat] = await svc("POST", "/rest/v1/tienda_categorias", { nombre: `UAT ${RUN}` });
  for (const [k, precio, itbis, aporte, v] of [["A", 25000, 18, 20, ctx.vA], ["B", 850, 0, 30, ctx.vB]]) {
    const [art] = await svc("POST", "/rest/v1/tienda_articulos", { sku: `UAT${k}-${RUN}`, nombre: `Artículo ${k} UAT ${RUN}`, descripcion: "Sintético", categoria_id: cat.id, precio, descuento_pct: 0, itbis_pct: itbis, aporte_pct: aporte, vendedor_id: v });
    await svc("POST", "/rest/v1/tienda_imagenes", { articulo_id: art.id, url: `https://example.org/uat-${k}.jpg`, orden: 0, principal: true });
    const [vr] = await svc("POST", "/rest/v1/tienda_variantes", { articulo_id: art.id, talla: "", color: "", cantidad: 10 });
    await svc("PATCH", `/rest/v1/tienda_articulos?id=eq.${art.id}`, { estado: "publicado" });
    ctx[`var${k}`] = vr.id;
  }
});

test("UAT-S1/S8/S2/S9: web real — solo OTRAS superadministradoras; sin motivo no guarda; concesión explícita con motivo e identidad verificada", async ({ browser }) => {
  const p = await adminRoles(browser, "SA1");
  const otra = p.locator(`[data-rp-safin="${ctx.uid.SA2}"]`);
  await expect(p.locator(`[data-rp-safin="${ctx.uid.SA1}"]`)).toHaveCount(0);                                   // S1: nunca a sí misma
  await expect(otra.locator("input[type=checkbox]")).toHaveCount(6);
  await expect(otra.locator("input[type=checkbox]:checked")).toHaveCount(0);                                     // ser Super Admin no concede nada
  // S8: sin motivo, no se guarda.
  await otra.locator('input[value="store_finance.settle"]').check();
  await otra.getByRole("button", { name: "Guardar permisos financieros" }).click();
  await toastAdmin(p, "Indica el motivo");
  expect(await resumenDe("SA2")).toEqual([]);
  // S9 + S2: con motivo que deja constancia de la verificación de identidad.
  await otra.locator('input[value="store_finance.receipts"]').check();
  const motivo = `Designación UAT ${RUN}: identidad verificada por videollamada (sin datos del documento)`;
  await otra.locator("[data-rp-safin-motivo]").fill(motivo);
  await otra.getByRole("button", { name: "Guardar permisos financieros" }).click();
  await toastAdmin(p, "Permisos financieros guardados");
  const r = await resumenDe("SA2");
  expect(r.map((x) => x.permiso).sort()).toEqual(["store_finance.receipts", "store_finance.settle"]);
  expect(r.every((x) => x.via === "excepcion" && x.superadministradora === true && x.concedido_por === U.SA1.email)).toBe(true);
  const h = await svc("GET", `/rest/v1/admin_permisos_historial?afectado=eq.${ctx.uid.SA2}&evento=eq.excepcion.insert&created_at=gte.${encodeURIComponent(INICIO)}&select=actor,motivo`);
  expect(h.filter((x) => x.actor === ctx.uid.SA1 && x.motivo === motivo).length).toBe(2);
  await p.context().close();
});

test("UAT-S3/S4/S5/S6: la superadministradora autorizada valida lo ajeno; no prepara sin permiso; no se concede nada; nunca valida lo propio", async () => {
  const o1 = await pedido("s3", [{ variante_id: ctx.varA, cantidad: 1 }]);
  await pagadaEntregada(o1.ops[0]);
  expect((await preparar(ctx.tok.TP, o1.ops[0])).ok).toBe(true);
  const liq1 = (await svc("GET", `/rest/v1/tienda_liquidaciones_vendedor?vendedor_id=eq.${ctx.vA}&estado=eq.preparada&select=id,preparada_por`))[0];
  const v = await validar(ctx.tok.SA2, liq1.id);
  expect(v.ok, v.txt).toBe(true);                                                                                 // S3
  const o2 = await pedido("s4", [{ variante_id: ctx.varA, cantidad: 1 }]);
  await pagadaEntregada(o2.ops[0]);
  const s4 = await preparar(ctx.tok.SA2, o2.ops[0]);
  expect(s4.ok).toBe(false); expect(s4.txt).toContain("permiso explícito");                                     // S4
  const s5 = await rpcComo(ctx.tok.SA2, "admin_guardar_excepciones", { p_user_id: ctx.uid.SA2, p_overrides: { "store_finance.prepare": true }, p_motivo: "autoconcesión" });
  expect(s5.ok).toBe(false); expect(s5.txt).toContain("tus propios permisos");                                    // S5 (RPC)
  const s5b = await fetch(`${API}/rest/v1/admin_user_permission_overrides`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${ctx.tok.SA2}`, "Content-Type": "application/json" },
    body: JSON.stringify({ user_id: ctx.uid.SA2, permission_key: "store_finance.prepare", allowed: true }) });
  expect(s5b.ok).toBe(false);                                                                                     // S5 (API directa)
  // S6: SA1 le concede también «preparar»; SA2 prepara y NO puede validar lo propio; lo valida TV.
  expect((await rpcComo(ctx.tok.SA1, "admin_guardar_excepciones", { p_user_id: ctx.uid.SA2, p_overrides: { "store_finance.settle": true, "store_finance.receipts": true, "store_finance.prepare": true }, p_motivo: `Ampliación UAT ${RUN}` })).ok).toBe(true);
  expect((await preparar(ctx.tok.SA2, o2.ops[0])).ok).toBe(true);
  const liq2 = (await svc("GET", `/rest/v1/tienda_liquidaciones_vendedor?vendedor_id=eq.${ctx.vA}&estado=eq.preparada&select=id,preparada_por`))[0];
  expect(liq2.preparada_por).toBe(ctx.uid.SA2);
  const propia = await validar(ctx.tok.SA2, liq2.id);
  expect(propia.ok).toBe(false); expect(propia.txt).toContain("Doble validación");
  expect((await validar(ctx.tok.TV, liq2.id)).ok).toBe(true);
  ctx.o3 = await pedido("s7", [{ variante_id: ctx.varA, cantidad: 1 }]);
  await pagadaEntregada(ctx.o3.ops[0]);
  expect((await preparar(ctx.tok.TP, ctx.o3.ops[0])).ok).toBe(true);
  ctx.liq3 = (await svc("GET", `/rest/v1/tienda_liquidaciones_vendedor?vendedor_id=eq.${ctx.vA}&estado=eq.preparada&select=id`))[0].id;
});

test("UAT-S7/S10: retirada desde la web con motivo → la siguiente operación se rechaza; resumen e historial con autor", async ({ browser }) => {
  const p = await adminRoles(browser, "SA1");
  const otra = p.locator(`[data-rp-safin="${ctx.uid.SA2}"]`);
  await expect(otra.locator("input[type=checkbox]:checked")).toHaveCount(3);
  for (const cb of await otra.locator("input[type=checkbox]").all()) await cb.uncheck();   // todas (desmarcar una ya desmarcada no hace nada)
  await otra.locator("[data-rp-safin-motivo]").fill(`Fin de la designación UAT ${RUN}`);
  await otra.getByRole("button", { name: "Guardar permisos financieros" }).click();
  await toastAdmin(p, "Permisos financieros guardados");
  expect(await resumenDe("SA2")).toEqual([]);
  const tras = await validar(ctx.tok.SA2, ctx.liq3);
  expect(tras.ok).toBe(false); expect(tras.txt).toContain("permiso explícito");                                  // S7
  const h = await svc("GET", `/rest/v1/admin_permisos_historial?afectado=eq.${ctx.uid.SA2}&created_at=gte.${encodeURIComponent(INICIO)}&select=evento,actor,motivo`);
  expect(h.filter((x) => x.evento.startsWith("excepcion.") && x.actor === ctx.uid.SA1).length).toBeGreaterThanOrEqual(3);    // S10
  expect(h.some((x) => x.motivo === `Fin de la designación UAT ${RUN}`)).toBe(true);
  expect((await rpcComo(ctx.tok.SA1, "admin_current_module_permissions", {})).data.filter((r) => r.allowed && FIN.test(r.permission_key))).toEqual([]);   // SA1 nunca tuvo nada
  await p.context().close();
});

test("UAT-20/R12: cambiar la moneda a EUR con operaciones pendientes queda bloqueado (interfaz y servidor) y se informa del motivo", async ({ browser }) => {
  const p = await tiendaAdmin(browser, "SA1");
  await p.getByRole("tab", { name: "Configuración" }).click();
  const sel = p.getByLabel("Moneda de la tienda");
  await expect(sel).toBeVisible({ timeout: 20000 });
  await expect(p.locator("#panel")).toContainText("Para cambiarla no puede haber operaciones pendientes");
  await sel.selectOption("EUR");
  await conAviso(p, () => p.getByRole("button", { name: "Guardar parámetros" }).click(), "No se puede cambiar la moneda");
  expect((await svc("GET", "/rest/v1/tienda_config?select=moneda"))[0].moneda).toBe("DOP");
  await p.context().close();
});

test("UAT-CANC: cancelar una operación sin pagar desde la web libera las existencias reservadas; las demás operaciones no cambian", async ({ browser }) => {
  const reservadaAntes = (await svc("GET", `/rest/v1/tienda_variantes?id=eq.${ctx.varB}&select=reservada,cantidad`))[0];
  const o = await pedido("canc", [{ variante_id: ctx.varA, cantidad: 1 }, { variante_id: ctx.varB, cantidad: 2 }]);
  expect((await svc("GET", `/rest/v1/tienda_variantes?id=eq.${ctx.varB}&select=reservada`))[0].reservada).toBe(reservadaAntes.reservada + 2);
  const p = await tiendaAdmin(browser, "PED");
  await p.getByRole("tab", { name: "Órdenes" }).click();
  await tarjeta(p, o.numero, "Ver detalle", true).getByRole("button", { name: "Ver detalle" }).click();
  const dlg = p.getByRole("dialog", { name: `Orden ${o.numero}` });
  await expect(dlg).toBeVisible({ timeout: 15000 });
  const opB = o.ops.find((x) => x.vendedor_id === ctx.vB);
  await dlg.getByText(opB.referencia).first().locator("xpath=ancestor::*[.//button[normalize-space()='Cancelar operación']][1]").getByRole("button", { name: "Cancelar operación" }).click();
  const ask = p.getByRole("dialog", { name: "Cancelar operación" });
  await ask.getByRole("textbox").first().fill("El comprador desiste de esta parte (UAT)");
  await ask.getByRole("button", { name: "Cancelar operación" }).click();
  await expect.poll(async () => (await svc("GET", `/rest/v1/tienda_orden_vendedores?id=eq.${opB.id}&select=estado`))[0].estado, { timeout: 20000 }).toBe("cancelada");
  expect((await svc("GET", `/rest/v1/tienda_variantes?id=eq.${ctx.varB}&select=reservada,cantidad`))[0]).toEqual(reservadaAntes);   // existencias recuperadas
  const opA = o.ops.find((x) => x.vendedor_id === ctx.vA);
  expect((await svc("GET", `/rest/v1/tienda_orden_vendedores?id=eq.${opA.id}&select=estado,estado_pago`))[0]).toEqual({ estado: opA.estado, estado_pago: "pendiente" });
  await p.context().close();
});

test("UAT-AVISOS: aviso fallido por la lista de Staging → reintento autorizado desde la web, sin envío real ni duplicados", async ({ browser }) => {
  const suma = async () => (await svc("GET", `/rest/v1/tienda_notificaciones?tipo=eq.vendedor&estado=eq.fallida&created_at=gte.${encodeURIComponent(INICIO)}&select=intentos`)).reduce((s, n) => s + n.intentos, 0);
  const antes = await suma();
  expect(antes).toBeGreaterThan(0);                                                                               // hay avisos fallidos (lista de Staging)
  const p = await tiendaAdmin(browser, "PED");
  await p.getByRole("tab", { name: "Avisos" }).click();
  await expect(p.locator("#panel")).not.toContainText("Cargando…", { timeout: 20000 });
  await p.getByRole("button", { name: "Reintentar" }).first().click();
  await expect.poll(suma, { timeout: 30000 }).toBeGreaterThan(antes);                                              // se reintentó y volvió a fallar (sin envío)
  const todos = await svc("GET", `/rest/v1/tienda_notificaciones?created_at=gte.${encodeURIComponent(INICIO)}&select=estado,clave`);
  expect(todos.filter((n) => n.estado === "enviada").length).toBe(0);                                             // ningún envío real
  const claves = todos.map((n) => n.clave).filter(Boolean);
  expect(new Set(claves).size).toBe(claves.length);                                                                // sin duplicados
  await p.context().close();
});
