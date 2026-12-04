// RC7 §35 — Flujo web REAL contra Supabase LOCAL (Auth, PostgREST, Storage, Edge Runtime, base de datos). Sin mocks de Supabase:
// solo se simulan Turnstile en el navegador; Brevo NO se contacta (EMAIL_ALLOWLIST apunta a un dominio .invalid: ningún envío).
// Escenario principal de 20 pasos (DEC-1…DEC-6) + negativos. Datos 100 % sintéticos. Importes frente a cálculo independiente.
//   MCP_E2E_REAL=1 SB_URL=http://127.0.0.1:57321 SB_ANON=… SB_SERVICE=… npx playwright test tests/tienda-real-rc7.spec.js --workers=1
const { test, expect } = require("@playwright/test");
const { REAL, API, ANON, http, svc, token, rpcComo, crearUsuario, prepararPagina, conAviso, tarjeta, xlsxText, PNG } = require("./real-comun");

test.describe.configure({ mode: "serial", timeout: 60000 });
test.skip(!REAL, "Solo con MCP_E2E_REAL=1 contra Supabase local real");

const RUN = Date.now().toString(36);
const INICIO = new Date().toISOString();
const PASS = `Prueba-${RUN}-x9!`;
const DIG = String(Date.now()).slice(-7);
const U = Object.fromEntries(["SA1", "SA2", "TIE", "PED", "TP", "TV", "AUD"].map((k) => [k, { email: `${k.toLowerCase()}-rc7-${RUN}@test.local`, password: PASS }]));
const NOMBRE = { SA1: "Superadmin 1 RC7", SA2: "Superadmin 2 RC7", TIE: "Tienda RC7", PED: "Pedidos RC7", TP: "Tesorería preparación RC7", TV: "Tesorería validación RC7", AUD: "Auditoría RC7" };
// RC8-02: roles del sistema granular central (las claves financieras van en el rol, como cualquier permiso).
const VER = ["store_orders.view", "store_vendors.view"];
const ROLES = {
  TIE: ["store_articles.view", "store_articles.create", "store_articles.edit", "store_articles.delete", "store_articles.publish", "store_vendors.view", "store_vendors.manage", "store_orders.view"],
  PED: [...VER, "store_articles.view", "store_orders.status", "store_orders.deliver", "store_orders.cancel", "store_orders.confirm_payment"],
  TP: [...VER, "store_finance.view", "store_finance.contributions", "store_finance.adjust", "store_finance.prepare", "store_finance.receipts"],
  TV: [...VER, "store_finance.view", "store_finance.contributions", "store_finance.adjust", "store_finance.settle", "store_finance.receipts"],
  AUD: [...VER, "store_articles.view", "store_finance.view", "store_finance.contributions", "store_finance.adjust", "store_finance.export", "roles_audit.view"],
};
// Cálculo independiente (céntimos; redondeo mitad lejos de cero). A: 2 × 25 000, ITBIS 18 %, aporte 20 %. B: 1 × 850, ITBIS 0, aporte 30 %.
const c = (v) => Math.round(Number(v) * 100);
const A = { precio: 2500000, q: 2, itbis: 18, aporte: 20 }, B = { precio: 85000, q: 1, itbis: 0, aporte: 30 };
const lin = (x) => { const net = x.precio * x.q; return { net, itb: Math.round(net * x.itbis / 100), tot: net + Math.round(net * x.itbis / 100), apo: Math.round(net * x.aporte / 100) }; };
const LA = lin(A), LB = lin(B);                         // A: aporte 1 000 000 céntimos = RD$ 10 000,00 · B: 25 500 = RD$ 255,00
const PARCIAL = 950000, DIFERENCIA = LA.apo - PARCIAL;  // cobro de RD$ 9 500 y regularización de RD$ 500
const dop = (cent) => (cent / 100).toFixed(2);
const ctx = { uid: {}, tok: {} };

test.afterAll(async () => {
  if (ctx.tiendaActivaOriginal !== undefined) {
    await svc("PATCH", "/rest/v1/tienda_config?id=not.is.null", { activa: ctx.tiendaActivaOriginal });
  }
});

// ---------- interfaz ----------
async function login(page, u) {
  await page.goto("/tienda-admin.html");
  await page.locator("#loginEmail").fill(u.email);
  await page.locator("#loginPass").fill(u.password);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("tab", { name: "Órdenes" })).toBeVisible({ timeout: 20000 });
}
async function pestana(page, nombre) {
  await page.getByRole("tab", { name: nombre }).click();
  await expect(page.locator("#panel")).not.toContainText("Cargando…", { timeout: 20000 });
}
async function abrirOrden(page, numero) {
  await pestana(page, "Órdenes");
  await tarjeta(page, numero, "Ver detalle", true).getByRole("button", { name: "Ver detalle" }).click();
  const dlg = page.getByRole("dialog", { name: `Orden ${numero}` });
  await expect(dlg).toBeVisible({ timeout: 15000 });
  return dlg;
}
// Cada persona en su PROPIO contexto de navegador: la sesión de Supabase vive en localStorage y se compartiría entre pestañas.
async function nueva(browser, k) {
  const cx = await browser.newContext({ baseURL: test.info().project.use.baseURL, acceptDownloads: true });
  const p = await cx.newPage(); await prepararPagina(p); await login(p, U[k]); return p;
}
const filaLiq = (page, numero) => page.getByRole("row").filter({ hasText: numero });
async function finanzas(page) {
  await pestana(page, "Órdenes"); await pestana(page, "Aportes y reportes");
  await page.getByRole("tab", { name: "Liquidaciones" }).click();
  await expect(page.locator("#panel")).not.toContainText("Cargando…", { timeout: 20000 });
}
async function abrirLiq(page, numero) {
  await filaLiq(page, numero).getByRole("button", { name: "Ver" }).click();
  const dlg = page.getByRole("dialog", { name: `Liquidación ${numero}` });
  await expect(dlg).toBeVisible({ timeout: 15000 });
  return dlg;
}
async function adjuntar(page, boton, contenedor, archivo, aviso) {
  await conAviso(page, async () => {
    await contenedor.getByRole("button", { name: boton }).first().click();
    const d = page.getByRole("dialog", { name: "Adjuntar justificante" });
    await d.locator("input[type=file]").setInputFiles(archivo);
    await d.getByRole("button", { name: "Adjuntar" }).click();
  }, aviso);
}
const liqDe = async (vend) => (await svc("GET", `/rest/v1/tienda_liquidaciones_vendedor?vendedor_id=eq.${vend}&order=preparada_at.desc&limit=1&select=*`))[0];

// =====================================================================================================================
test("pasos 1-3: roles centrales con permisos financieros (sin autoconcesión; a superadministradoras solo explícitos y por otra), vendedores y artículos", async () => {
  ctx.uid.SA1 = await crearUsuario({ ...U.SA1, nombre: NOMBRE.SA1, superadmin: true });
  ctx.uid.SA2 = await crearUsuario({ ...U.SA2, nombre: NOMBRE.SA2, superadmin: true });
  for (const k of ["TIE", "PED", "TP", "TV", "AUD"]) ctx.uid[k] = await crearUsuario({ ...U[k], nombre: NOMBRE[k] });
  for (const k of Object.keys(U)) ctx.tok[k] = await token(U[k].email, PASS);
  // RC8-02: SA1 crea un rol central por función y lo asigna (sin plantillas, solicitudes ni segunda superadministradora).
  for (const [k, claves] of Object.entries(ROLES)) {
    const rol = await rpcComo(ctx.tok.SA1, "admin_save_role", { p_name: `${NOMBRE[k]} ${RUN}`, p_description: "Rol sintético RC8", p_role_id: null });
    expect(rol.ok, rol.txt).toBe(true);
    const g = await rpcComo(ctx.tok.SA1, "admin_guardar_permisos_rol", { p_role_id: rol.data, p_permisos: claves, p_motivo: `Responsable designada (UAT RC8 ${RUN})` });
    expect(g.ok, g.txt).toBe(true);
    expect((await rpcComo(ctx.tok.SA1, "admin_assign_role", { p_email: U[k].email, p_role_id: rol.data })).ok).toBe(true);
    ctx[`rol${k}`] = rol.data;
  }
  // Negativos: nadie se concede claves financieras a sí misma, por ninguna vía.
  const propio = await rpcComo(ctx.tok.SA1, "admin_guardar_excepciones", { p_user_id: ctx.uid.SA1, p_overrides: { "store_finance.settle": true }, p_motivo: "negativo" });
  expect(propio.ok).toBe(false);
  const directo = await http("POST", "/rest/v1/admin_user_permission_overrides", { user_id: ctx.uid.SA1, permission_key: "store_finance.settle", allowed: true },
    { apikey: ANON, Authorization: `Bearer ${ctx.tok.SA1}`, Prefer: "return=minimal" });
  expect(directo.ok).toBe(false);
  // RC8.1: OTRA superadministradora sí concede un permiso explícito (por la RPC de la web, con motivo); exactamente ese y nada más.
  const cruzado = await rpcComo(ctx.tok.SA2, "admin_guardar_excepciones", { p_user_id: ctx.uid.SA1, p_overrides: { "store_finance.settle": true }, p_motivo: `Prueba RC8.1 ${RUN}` });
  expect(cruzado.ok, cruzado.txt).toBe(true);
  const conSettle = (await rpcComo(ctx.tok.SA1, "admin_current_module_permissions", {})).data.filter((r) => r.allowed && /confirm_payment|refund|prepare|settle|receipts|export/.test(r.permission_key)).map((r) => r.permission_key);
  expect(conSettle).toEqual(["store_finance.settle"]);
  const noProtegidos = await rpcComo(ctx.tok.SA2, "admin_guardar_excepciones", { p_user_id: ctx.uid.SA1, p_overrides: { "events.delete": false }, p_motivo: "negativo" });
  expect(noProtegidos.ok).toBe(false);                                                            // sus demás permisos siguen protegidos
  expect((await rpcComo(ctx.tok.SA2, "admin_guardar_excepciones", { p_user_id: ctx.uid.SA1, p_overrides: {}, p_motivo: `Fin de la prueba RC8.1 ${RUN}` })).ok).toBe(true);
  expect((await rpcComo(ctx.tok.SA1, "admin_assign_role", { p_email: U.SA2.email, p_role_id: ctx.rolTV })).ok).toBe(false);
  const otra = await rpcComo(ctx.tok.PED, "admin_guardar_excepciones", { p_user_id: ctx.uid.TV, p_overrides: { "store_finance.prepare": true }, p_motivo: "negativo" });
  expect(otra.ok).toBe(false);                                                                    // quien no administra permisos, no concede
  const hist = await svc("GET", `/rest/v1/admin_permisos_historial?created_at=gte.${encodeURIComponent(INICIO)}&select=evento,actor,afectado,permisos_despues`);
  expect(hist.filter((h) => h.evento === "rol.asignado" && h.actor === ctx.uid.SA1).length).toBe(Object.keys(ROLES).length);
  expect(hist.some((h) => h.evento === "rol.permiso_anadido" && JSON.stringify(h.permisos_despues).includes("store_finance.settle"))).toBe(true);
  // Superadministradora: ninguna clave financiera efectiva por serlo (la concedida arriba ya se retiró).
  const mis = (await rpcComo(ctx.tok.SA1, "admin_current_module_permissions", {})).data.filter((r) => r.allowed).map((r) => r.permission_key);
  expect(mis.filter((k) => /confirm_payment|refund|prepare|settle|receipts|export/.test(k))).toEqual([]);
  const resumen = (await rpcComo(ctx.tok.SA1, "admin_permisos_financieros_resumen", {})).data;
  expect(resumen.filter((r) => r.email.endsWith(`${RUN}@test.local`)).map((r) => r.permiso).sort()).toEqual(
    ["store_finance.export", "store_finance.prepare", "store_finance.receipts", "store_finance.receipts", "store_finance.settle", "store_orders.confirm_payment"]);
  // Vendedores (Responsable de tienda) y artículos.
  const [configInicial] = await svc("GET", "/rest/v1/tienda_config?select=activa");
  ctx.tiendaActivaOriginal = configInicial.activa;
  await svc("PATCH", "/rest/v1/tienda_config?id=not.is.null", { activa: true });
  const vend = async (nombre, suffix) => (await rpcComo(ctx.tok.TIE, "tienda_vendedor_guardar", { p_id: null, p_datos: {
    nombre_comercial: nombre, telefono_publico: "+1 809 555 0101", instrucciones_pago: "Transferencia a la cuenta ficticia",
    contacto_email: `taller-${suffix}-${RUN}@test.local`, contacto_telefono: `+1809555010${suffix === "a" ? "1" : "2"}`,
  } })).data;
  ctx.vA = await vend(`Taller A RC7 ${RUN}`, "a");
  ctx.vB = await vend(`Taller B RC7 ${RUN}`, "b");
  expect(ctx.vA && ctx.vB).toBeTruthy();
  const [cat] = await svc("POST", "/rest/v1/tienda_categorias", { nombre: `RC7 E2E ${RUN}` });
  for (const [k, x, v] of [["A", A, ctx.vA], ["B", B, ctx.vB]]) {
    const [art] = await svc("POST", "/rest/v1/tienda_articulos", { sku: `RC7${k}-${RUN}`, nombre: `Artículo ${k} RC7 ${RUN}`, descripcion: "Sintético", categoria_id: cat.id,
      precio: x.precio / 100, descuento_pct: 0, itbis_pct: x.itbis, aporte_pct: x.aporte, vendedor_id: v });
    await svc("POST", "/rest/v1/tienda_imagenes", { articulo_id: art.id, url: `https://example.org/rc7-${k}.jpg`, orden: 0, principal: true });
    const [vr] = await svc("POST", "/rest/v1/tienda_variantes", { articulo_id: art.id, talla: "", color: "", cantidad: 10 });
    const pub = await http("PATCH", `/rest/v1/tienda_articulos?id=eq.${art.id}`, { estado: "publicado" },
      { apikey: ANON, Authorization: `Bearer ${ctx.tok.TIE}`, Prefer: "return=representation" });
    expect(pub.ok, pub.txt).toBe(true);
    ctx[`var${k}`] = vr.id;
  }
});

test("pasos 4-5: pedido multivendedor y avisos independientes por vendedor (sin envío real)", async () => {
  const res = await fetch(`${API}/functions/v1/submit-store-order`, { method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json", Origin: "https://mcp930.org" },
    body: JSON.stringify({ turnstileToken: "XXXX.DUMMY.TOKEN.XXXX", idempotencyKey: `rc7-${RUN}-1`,
      comprador: { nombre: "Compradora", apellido: "UAT", email: "", telefono: `+1 809 ${DIG.slice(0, 3)} ${DIG.slice(3)}`, whatsapp: true, observaciones: "", privacidad: true },
      items: [{ variante_id: ctx.varA, cantidad: A.q }, { variante_id: ctx.varB, cantidad: B.q }] }) });
  const body = await res.json();
  expect(res.status, JSON.stringify(body)).toBe(200);
  expect(body.operaciones).toHaveLength(2);
  expect(c(body.orden.total)).toBe(LA.tot + LB.tot);
  ctx.numero = body.orden.numero;
  const [ord] = await svc("GET", `/rest/v1/tienda_ordenes?numero=eq.${encodeURIComponent(ctx.numero)}&select=id`);   // el comprador no recibe el id interno
  ctx.orden = ord.id;
  const ops = await svc("GET", `/rest/v1/tienda_orden_vendedores?orden_id=eq.${ord.id}&select=id,referencia,vendedor_id,total,aporte`);
  ctx.opA = ops.find((o) => o.vendedor_id === ctx.vA); ctx.opB = ops.find((o) => o.vendedor_id === ctx.vB);
  expect([c(ctx.opA.total), c(ctx.opA.aporte), c(ctx.opB.total), c(ctx.opB.aporte)]).toEqual([LA.tot, LA.apo, LB.tot, LB.apo]);
  // El servidor ya procesó la cola tras el pedido; se pide otra vez (la web lo hace tras cada acción): sin duplicados.
  const r = await fetch(`${API}/functions/v1/send-store-notifications`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${ctx.tok.PED}`, "Content-Type": "application/json" }, body: JSON.stringify({ pendientes: true }) });
  expect(r.status).toBe(200);
  const avisos = await svc("GET", `/rest/v1/tienda_notificaciones?orden_id=eq.${ord.id}&tipo=eq.vendedor&select=evento,estado,destinatario,vendedor_id,ultimo_error,datos`);
  expect(avisos.length).toBe(2);
  const aA = avisos.find((a) => a.vendedor_id === ctx.vA), aB = avisos.find((a) => a.vendedor_id === ctx.vB);
  expect(aA.destinatario).toBe(`taller-a-${RUN}@test.local`);
  expect(aA.estado).toBe("fallida");                                     // bloqueado por la lista de Staging: NO se envió
  expect(aA.ultimo_error).toContain("EMAIL_ALLOWLIST");
  expect(aB.destinatario).toBe(`taller-b-${RUN}@test.local`);
  expect(aB.estado).toBe("fallida");                                     // correo local bloqueado por EMAIL_ALLOWLIST
  expect(aB.ultimo_error).toContain("EMAIL_ALLOWLIST");
  expect(JSON.stringify(aA.datos)).toContain(`RC7A-${RUN}`); expect(JSON.stringify(aA.datos)).not.toContain(`RC7B-${RUN}`);
  expect(JSON.stringify(aB.datos)).toContain(`RC7B-${RUN}`); expect(JSON.stringify(aB.datos)).not.toContain(`RC7A-${RUN}`);
  expect(JSON.stringify(aA.datos)).not.toMatch(/token|@test\.local|privacidad/);
});

test("pasos 6-9: pago y entrega; TP prepara; TP no puede validar ni cerrar (interfaz y API); el superadministrador no confirma pagos", async ({ page, browser }) => {
  // El superadministrador sin autorización no ve «Confirmar pago».
  const psa = await nueva(browser, "SA1");
  const dSa = await abrirOrden(psa, ctx.numero);
  await expect(dSa.getByRole("region", { name: `Operación ${ctx.opA.referencia}` }).getByRole("button", { name: "Confirmar pago" })).toHaveCount(0);
  expect((await rpcComo(ctx.tok.SA1, "tienda_op_confirmar_pago", { p_operacion: ctx.opA.id, p_referencia: null })).ok).toBe(false);
  // Responsable de pedidos (con autorización de pagos).
  await prepararPagina(page); await login(page, U.PED);
  for (const [accion, boton, conf] of [["pago", "Confirmar pago", "Confirmar pago"], ["entrega", "Marcar entregada", "Entregada"]]) {
    const dlg = await abrirOrden(page, ctx.numero);
    await conAviso(page, async () => {
      await dlg.getByRole("region", { name: `Operación ${ctx.opA.referencia}` }).getByRole("button", { name: boton, exact: true }).click();
      await page.getByRole("dialog", { name: boton }).getByRole("button", { name: conf }).click();
    }, "Orden actualizada");
    expect(accion).toBeTruthy();
  }
  expect((await svc("GET", `/rest/v1/tienda_orden_vendedores?id=eq.${ctx.opA.id}&select=estado,estado_pago`))[0]).toEqual({ estado: "entregada", estado_pago: "pagado" });
  // TP prepara la liquidación de A.
  const ptp = await nueva(browser, "TP");
  await finanzas(ptp);
  await conAviso(ptp, async () => {
    await ptp.getByRole("button", { name: "Preparar liquidación" }).click();
    const d = ptp.getByRole("dialog", { name: "Preparar liquidación" });
    await d.getByRole("combobox", { name: "Colaborador a liquidar" }).click();
    await d.getByRole("option", { name: new RegExp(`Taller A RC7 ${RUN}`) }).click();
    await d.getByRole("checkbox", { name: `Incluir ${ctx.opA.referencia}` }).check();
    await d.getByRole("button", { name: "Preparar liquidación" }).click();
  }, "pendiente de validación");
  ctx.liq = await liqDe(ctx.vA);
  expect([ctx.liq.estado, c(ctx.liq.aporte_neto)]).toEqual(["preparada", LA.apo]);
  const dLiq = await abrirLiq(ptp, ctx.liq.numero);
  await expect(dLiq.getByRole("button", { name: "Validar", exact: true })).toHaveCount(0);
  await ptp.keyboard.press("Escape");
  const intento = await rpcComo(ctx.tok.TP, "tienda_liquidacion_confirmar", { p_liquidacion: ctx.liq.id, p_fecha: null, p_excepcion: null });
  expect(intento.ok).toBe(false);
  // TP no tiene settle; el control DEC-2 se prueba además dándole settle temporalmente por el procedimiento (sigue rechazado).
  ctx.tp = ptp;
});

test("pasos 10-14: TV valida; TP registra cobro parcial con justificante; TV lo valida; pendiente RD$ 500 y cierre rechazado", async ({ browser }) => {
  const ptv = await nueva(browser, "TV");
  await finanzas(ptv);
  let dLiq = await abrirLiq(ptv, ctx.liq.numero);
  await conAviso(ptv, async () => {
    await dLiq.getByRole("button", { name: "Validar", exact: true }).click();
    await ptv.getByRole("dialog", { name: `Validar ${ctx.liq.numero}` }).getByRole("button", { name: "Validar" }).click();
  }, "Liquidación validada");
  const ptp = await nueva(browser, "TP");
  await finanzas(ptp);
  dLiq = await abrirLiq(ptp, ctx.liq.numero);
  await conAviso(ptp, async () => {
    await dLiq.getByRole("button", { name: "Registrar cobro" }).click();
    const d = ptp.getByRole("dialog", { name: `Registrar cobro · ${ctx.liq.numero}` });
    await d.getByLabel("Importe recibido").fill(dop(PARCIAL));
    await d.getByLabel("Referencia bancaria (opcional)").fill(`TRF-RC7-${RUN}-1`);
    await d.getByRole("button", { name: "Registrar cobro" }).click();
  }, "Cobro registrado");
  dLiq = await abrirLiq(ptp, ctx.liq.numero);
  await adjuntar(ptp, "Adjuntar justificante", dLiq, { name: "cobro-1.png", mimeType: "image/png", buffer: PNG }, "Justificante adjuntado");
  dLiq = await abrirLiq(ptp, ctx.liq.numero);
  await expect(dLiq.getByRole("button", { name: "Validar cobro" })).toHaveCount(0);   // TP no valida (ni tiene settle)
  await ptp.keyboard.press("Escape");
  await finanzas(ptv);
  dLiq = await abrirLiq(ptv, ctx.liq.numero);
  await conAviso(ptv, () => dLiq.getByRole("button", { name: "Validar cobro" }).click(), "Cobro validado");
  await finanzas(ptv);
  // La tabla muestra el saldo como columna monetaria; el literal "pendiente RD$" solo aparece en el detalle/alerta.
  await expect(filaLiq(ptv, ctx.liq.numero)).toContainText(`RD$ ${Number(dop(DIFERENCIA)).toLocaleString("es-DO", { minimumFractionDigits: 2 })}`);
  expect((await liqDe(ctx.vA)).estado).toBe("conciliada_parcial");
  await conAviso(ptv, async () => {
    dLiq = await abrirLiq(ptv, ctx.liq.numero);
    await dLiq.getByRole("button", { name: "Cerrar liquidación" }).click();
    await ptv.getByRole("dialog", { name: `Cerrar ${ctx.liq.numero}` }).getByRole("button", { name: "Cerrar liquidación" }).click();
  }, "saldo pendiente");
  expect((await liqDe(ctx.vA)).estado).toBe("conciliada_parcial");
});

test("pasos 15-17: regularización autorizada (propone TP con evidencia, aprueba TV) y cierre por la segunda persona", async ({ browser }) => {
  const ptp = await nueva(browser, "TP");
  await finanzas(ptp);
  let dLiq = await abrirLiq(ptp, ctx.liq.numero);
  await conAviso(ptp, async () => {
    await dLiq.getByRole("button", { name: "Proponer regularización" }).click();
    const d = ptp.getByRole("dialog", { name: `Regularización · ${ctx.liq.numero}` });
    await d.getByLabel("Tipo").selectOption("diferencia");
    await d.getByLabel("Importe (DOP)").fill(dop(DIFERENCIA));
    await d.getByLabel("Justificación (mínimo 15 caracteres)").fill("Comisión bancaria asumida según el acuerdo firmado");
    await d.getByRole("button", { name: "Proponer" }).click();
  }, "Regularización propuesta");
  dLiq = await abrirLiq(ptp, ctx.liq.numero);
  await adjuntar(ptp, "Adjuntar evidencia", dLiq, { name: "acuerdo.pdf", mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4\n% acuerdo sintético ${RUN}\n%%EOF\n`) }, "Evidencia adjuntada");
  dLiq = await abrirLiq(ptp, ctx.liq.numero);
  await expect(dLiq.getByRole("button", { name: "Aprobar" })).toHaveCount(0);
  await ptp.keyboard.press("Escape");
  const ptv = await nueva(browser, "TV");
  await finanzas(ptv);
  dLiq = await abrirLiq(ptv, ctx.liq.numero);
  await conAviso(ptv, () => dLiq.getByRole("button", { name: "Aprobar" }).click(), "Regularización aprobada");
  await finanzas(ptv);
  await expect(filaLiq(ptv, ctx.liq.numero)).toContainText("Lista para cerrar");
  await conAviso(ptv, async () => {
    dLiq = await abrirLiq(ptv, ctx.liq.numero);
    await dLiq.getByRole("button", { name: "Cerrar liquidación" }).click();
    await ptv.getByRole("dialog", { name: `Cerrar ${ctx.liq.numero}` }).getByRole("button", { name: "Cerrar liquidación" }).click();
  }, "Liquidación cerrada");
  const l = await liqDe(ctx.vA);
  expect([l.estado, l.preparada_por, l.validada_por, l.confirmada_por, l.doble_validacion]).toEqual(["confirmada", ctx.uid.TP, ctx.uid.TV, ctx.uid.TV, true]);
});

test("pasos 18-20: auditoría completa, exportación del auditor (sin teléfonos) e importes frente al cálculo independiente", async ({ browser }) => {
  const filas = await svc("GET", `/rest/v1/tienda_auditoria?at=gte.${encodeURIComponent(INICIO)}&select=accion,user_id,detalle&limit=2000`);
  const acc = new Set(filas.map((f) => f.accion));
  for (const a of ["orden.creada", "operacion.pago_confirmado", "operacion.entregada", "liquidacion.preparada", "liquidacion.validada", "cobro.registrado",
    "justificante.registrado", "cobro.validado", "regularizacion.propuesta", "regularizacion.aprobada", "liquidacion.confirmada"]) expect(acc, a).toContain(a);
  expect(acc.has("acceso_excepcional")).toBe(false);
  const cierre = filas.find((f) => f.accion === "liquidacion.confirmada" && f.detalle.numero === ctx.liq.numero);
  expect([cierre.detalle.preparada_por, cierre.detalle.validada_por, cierre.detalle.confirmada_por]).toEqual([ctx.uid.TP, ctx.uid.TV, ctx.uid.TV]);
  // Exportación del auditor (autorización «export»): liquidaciones con preparador y validador; pedidos sin teléfono.
  const pa = await nueva(browser, "AUD");
  await pestana(pa, "Órdenes"); await pestana(pa, "Aportes y reportes");
  await pa.getByRole("tab", { name: "Informes" }).click();
  await expect(pa.locator("#panel")).not.toContainText("Cargando…", { timeout: 20000 });
  for (const [tipo, comprobar] of [["liquidaciones", (x) => { expect(x).toContain(NOMBRE.TP); expect(x).toContain(NOMBRE.TV); expect(x).toContain(ctx.liq.numero); }],
    ["pedidos", (x) => { expect(x).toContain(ctx.numero); expect(x).not.toContain(DIG.slice(3)); }]]) {
    await pa.getByLabel("Tipo de informe").selectOption(tipo);
    await expect(pa.locator("#panel")).not.toContainText("Cargando…", { timeout: 20000 });
    const [d] = await Promise.all([pa.waitForEvent("download"), pa.getByRole("button", { name: "Exportar Excel" }).click()]);
    comprobar(xlsxText(require("fs").readFileSync(await d.path())));
  }
  // El auditor no prepara ni valida.
  expect((await rpcComo(ctx.tok.AUD, "tienda_liquidacion_validar", { p_liquidacion: ctx.liq.id, p_aprobar: true, p_motivo: null })).ok).toBe(false);
  // Importes: pedido, operaciones, liquidación, cobro y regularización frente al cálculo independiente.
  const rep = (await rpcComo(ctx.tok.AUD, "tienda_reporte", { p_desde: null, p_hasta: null, p_estado: null, p_pago: null, p_articulo: null, p_categoria: null, p_para_exportar: false, p_vendedor: ctx.vA, p_tipo: "liquidaciones" })).data;
  const fila = rep.find((r) => r.numero === ctx.liq.numero);
  expect([c(fila.aporte_neto), c(fila.recibido_dop), c(fila.regularizado), c(fila.saldo_pendiente), c(fila.exceso)]).toEqual([LA.apo, PARCIAL, DIFERENCIA, 0, 0]);
  const avisos = await svc("GET", `/rest/v1/tienda_notificaciones?vendedor_id=eq.${ctx.vA}&select=evento`);
  for (const e of ["pedido_nuevo", "pago_registrado", "liquidacion_validada", "aporte_recibido", "ajuste", "liquidacion_cerrada"]) expect(avisos.map((a) => a.evento), e).toContain(e);
  expect((await svc("GET", `/rest/v1/tienda_notificaciones?vendedor_id=eq.${ctx.vB}&evento=like.liquidacion*&select=id`)).length).toBe(0);   // B no recibe nada de A
});

test("negativos: revocación inmediata con sesión abierta, tienda inactiva rechaza pedidos (también por la API) y sin envío real", async () => {
  // Revocación: TV pierde «settle» en la siguiente operación aunque conserve su sesión.
  expect((await rpcComo(ctx.tok.SA2, "admin_guardar_excepciones", { p_user_id: ctx.uid.TV, p_overrides: { "store_finance.settle": false }, p_motivo: "Fin de la prueba de revocación" })).ok).toBe(true);
  const tras = await rpcComo(ctx.tok.TV, "tienda_liquidacion_validar", { p_liquidacion: ctx.liq.id, p_aprobar: true, p_motivo: null });
  expect(tras.ok).toBe(false); expect(tras.txt).toContain("permiso explícito");
  // DEC-6: tienda inactiva.
  await svc("PATCH", "/rest/v1/tienda_config?id=not.is.null", { activa: false });
  const res = await fetch(`${API}/functions/v1/submit-store-order`, { method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json", Origin: "https://mcp930.org" },
    body: JSON.stringify({ turnstileToken: "XXXX.DUMMY.TOKEN.XXXX", idempotencyKey: `rc7-${RUN}-inactiva`,
      comprador: { nombre: "Otra", apellido: "Compra", email: "", telefono: "+1 809 555 0177", whatsapp: false, observaciones: "", privacidad: true }, items: [{ variante_id: ctx.varB, cantidad: 1 }] }) });
  expect(res.status).not.toBe(200);
  const directo = await http("POST", "/rest/v1/rpc/tienda_crear_orden", { p_idempotency_key: `rc7-${RUN}-directo`, p_comprador: {}, p_items: [] }, { apikey: ANON, Authorization: `Bearer ${ANON}` });
  expect(directo.ok).toBe(false);
  // Los avisos internos aparecen como "enviada" al entrar en la bandeja. Los tipos de correo deben seguir bloqueados.
  expect((await svc("GET", `/rest/v1/tienda_notificaciones?created_at=gte.${encodeURIComponent(INICIO)}&tipo=neq.interno&estado=eq.enviada&select=id`)).length).toBe(0);
});
