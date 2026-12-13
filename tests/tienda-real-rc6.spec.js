// RC6 §32 — Flujo web REAL multivendedor contra Supabase LOCAL (Auth, PostgREST, Storage, Edge Runtime, base de datos). Sin
// mocks de Supabase: solo se simulan Turnstile en el navegador y Brevo (clave ficticia, no envía). Datos 100 % sintéticos.
// Escenario principal (19 pasos del directivo RC6) + escenarios negativos y de permisos. Cada importe se compara con un
// cálculo independiente (aritmética entera en céntimos, redondeo mitad lejos de cero = round(numeric) de PostgreSQL).
// Se ejecuta solo con:  MCP_E2E_REAL=1 SB_URL=http://127.0.0.1:56321 SB_ANON=… SB_SERVICE=… npx playwright test tests/tienda-real-rc6.spec.js
const fs = require("fs");
const { test, expect } = require("@playwright/test");
const { REAL, API, ANON, http, svc, token, rpcComo, crearUsuario, prepararPagina, conAviso, tarjeta, xlsxText, PNG } = require("./real-comun");

test.describe.configure({ mode: "serial", timeout: 60000 });
test.skip(!REAL, "Solo con MCP_E2E_REAL=1 contra Supabase local real");

const RUN = Date.now().toString(36);
const INICIO = new Date().toISOString();
const DIG = String(Date.now()).slice(-7);
const TEL1 = `+1 809 ${DIG.slice(0, 3)} ${DIG.slice(3)}`;
const TEL2 = `+1 829 ${DIG.slice(0, 3)} ${DIG.slice(3)}`;
const PASS = `Prueba-${RUN}-x9!`;
const FIN = { email: `fin-rc6-${RUN}@example.org`, password: PASS };     // permisos explícitos de tienda (finanzas incluidas)
const SA = { email: `sa-rc6-${RUN}@example.org`, password: PASS };       // superadministrador SIN permisos financieros explícitos
const VER = { email: `ver-rc6-${RUN}@example.org`, password: PASS };     // solo consulta
// RC7 (DEC-2): segunda persona de tesorería. Quien prepara (FIN) no valida ni cierra; lo hace VAL.
const VAL = { email: `val-rc6-${RUN}@example.org`, password: PASS };
const PERMISOS_VAL = ["store_orders.view", "store_vendors.view", "store_finance.view", "store_finance.contributions", "store_finance.adjust", "store_finance.settle", "store_finance.receipts"];
const PERMISOS = ["store_articles.view", "store_articles.create", "store_articles.edit", "store_articles.publish", "store_orders.view", "store_orders.status",
  "store_orders.confirm_payment", "store_orders.deliver", "store_orders.cancel", "store_vendors.view", "store_vendors.manage", "store_finance.view",
  "store_agreements.manage", "store_finance.contributions", "store_finance.export", "store_finance.refund", "store_finance.prepare", "store_finance.settle", "store_finance.adjust", "store_finance.receipts"];
const VA = `Taller A ${RUN}`;
const VB = `Taller B ${RUN}`;
// Tasas distintas por artículo (paso 2): descuento, ITBIS y aporte.
const ART = {
  A1: { nombre: `Blusa A1 ${RUN}`, sku: `R6A1-${RUN}`, precio: 1000, descuento: 10, itbis: 18, aporte: 15, v: "A", stock: 10 },
  A2: { nombre: `Bolso A2 ${RUN}`, sku: `R6A2-${RUN}`, precio: 500, descuento: 0, itbis: 18, aporte: 10, v: "A", stock: 10 },
  B1: { nombre: `Libro B1 ${RUN}`, sku: `R6B1-${RUN}`, precio: 850, descuento: 0, itbis: 0, aporte: 30, v: "B", stock: 10 },
};
const ctx = { vend: {}, art: {}, var: {}, tok: {} };

// ---------- cálculo independiente (céntimos enteros) ----------
const rnd = (num, den) => Math.floor((2 * num + den) / (2 * den));            // num, den > 0: mitad lejos de cero
const dop = (c) => (c / 100).toFixed(2);
function linea(k, qty) {
  const a = ART[k]; const sub = a.precio * 100 * qty; const des = rnd(sub * a.descuento, 100); const net = sub - des;
  const itb = rnd(net * a.itbis, 100); const apo = rnd(net * a.aporte, 100);
  return { sub, des, net, itb, tot: net + itb, apo };
}
const suma = (ls) => ls.reduce((t, l) => ({ sub: t.sub + l.sub, des: t.des + l.des, net: t.net + l.net, itb: t.itb + l.itb, tot: t.tot + l.tot, apo: t.apo + l.apo }), { sub: 0, des: 0, net: 0, itb: 0, tot: 0, apo: 0 });
/** Primer reembolso parcial por unidades de una línea (fracción acumulada, como DR-46). */
function reembolsoUnidades(l, cantidad, unidades) {
  const m = unidades === cantidad ? l.tot : rnd(l.tot * unidades, cantidad);
  const n = rnd(l.net * m, l.tot); const d = rnd(l.des * m, l.tot); const i = m - n; const a = rnd(l.apo * n, l.net);
  return { tot: m, net: n, des: d, itb: i, apo: a };
}
// Pedido 1: A1×2 + A2×1 (vendedor A) y B1×2 (vendedor B). Pedido 2: A2×2 + A1×1 (vendedor A).
const P1A = [linea("A1", 2), linea("A2", 1)], P1B = [linea("B1", 2)], P2A = [linea("A2", 2), linea("A1", 1)];
const OPA = suma(P1A), OPB = suma(P1B), OPA2 = suma(P2A), PED1 = suma([...P1A, ...P1B]);
const REEMB = reembolsoUnidades(P1A[0], 2, 1);                                  // 1 unidad de A1 del pedido 1
// RC8-01: la 2.ª liquidación de A se cobra en la moneda única (DOP), sin tipo de cambio: 100,00 recibidos y 0,50 de comisión aparte.
// (RC7 la cobraba en EUR con tipo de cambio 62,5.) RC8-06: el crédito del reembolso (REEMB.apo) se aplica con un ajuste autorizado.
const COMISION2 = 50;
const c = (v) => Math.round(Number(v) * 100);                                   // importe de la base (texto/número) → céntimos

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
/** Acción de una operación (vendedor) desde el detalle del pedido; espera el aviso que sale cuando la lista ya está recargada. */
async function accionOp(page, numero, ref, boton, confirmar) {
  const dlg = await abrirOrden(page, numero);
  await conAviso(page, async () => {
    await dlg.getByRole("region", { name: `Operación ${ref}` }).getByRole("button", { name: boton, exact: true }).click();
    if (confirmar) await confirmar();
  }, "Orden actualizada");
}
const pagar = (page, numero, ref) => accionOp(page, numero, ref, "Confirmar pago", async () => {
  const d = page.getByRole("dialog", { name: "Confirmar pago" });
  await d.getByLabel("Referencia del pago (opcional)").fill(`TRF-${ref.slice(-5)}`);
  await d.getByRole("button", { name: "Confirmar pago" }).click();
});
const entregar = (page, numero, ref) => accionOp(page, numero, ref, "Marcar entregada", async () => {
  await page.getByRole("dialog", { name: "Marcar entregada" }).getByRole("button", { name: "Entregada" }).click();
});
const op = async (ref) => (await svc("GET", `/rest/v1/tienda_orden_vendedores?referencia=eq.${ref}&select=*`))[0];
const variante = async (k) => (await svc("GET", `/rest/v1/tienda_variantes?id=eq.${ctx.var[k]}&select=cantidad,reservada`))[0];
const liqAbierta = async (v) => (await svc("GET", `/rest/v1/tienda_liquidaciones_vendedor?vendedor_id=eq.${ctx.vend[v]}&estado=in.(preparada,validada,conciliada_parcial)&select=*`))[0];
async function irLiquidaciones(page) {
  await pestana(page, "Órdenes"); await pestana(page, "Aportes y reportes");
  await page.getByRole("tab", { name: "Liquidaciones" }).click();
  await expect(page.locator("#panel")).not.toContainText("Cargando…", { timeout: 20000 });
}
async function abrirLiq(page, l) {
  await irLiquidaciones(page);
  await filaLiq(page, l.numero).getByRole("button", { name: "Ver" }).click();
  const dlg = page.getByRole("dialog", { name: `Liquidación ${l.numero}` });
  await expect(dlg).toBeVisible({ timeout: 15000 }); return dlg;
}

async function prepararLiquidacion(page, v, refs) {
  await pestana(page, "Aportes y reportes");
  await page.getByRole("button", { name: "Preparar liquidación" }).click();
  const dlg = page.getByRole("dialog", { name: "Preparar liquidación" });
  await dlg.getByRole("combobox", { name: "Colaborador a liquidar" }).click();
  await dlg.getByRole("option", { name: new RegExp(v === "A" ? VA : VB) }).click();
  if (!refs.length) return dlg;
  for (const r of refs) await dlg.getByRole("checkbox", { name: `Incluir ${r}` }).check();
  await conAviso(page, async () => {
    await dlg.getByRole("button", { name: "Preparar liquidación" }).click();
  }, "Liquidación preparada");
  return liqAbierta(v);
}
const filaLiq = (page, numero) => page.getByRole("row").filter({ hasText: numero });
// RC7: el cobro se registra en una liquidación ya VALIDADA por otra persona (antes: «Registrar conciliación» sobre una preparada).
async function conciliar(page, l, datos) {
  let liqDlg = await abrirLiq(page, l);
  await conAviso(page, async () => {
    await liqDlg.getByRole("button", { name: "Registrar cobro" }).click();
    const d = page.getByRole("dialog", { name: `Registrar cobro · ${l.numero}` });
    await d.getByLabel("Importe recibido").fill(datos.bruto);
    if (datos.comision) await d.getByLabel("Comisión bancaria (opcional)").fill(datos.comision);
    await d.getByLabel("Referencia bancaria (opcional)").fill(datos.ref);
    await d.getByRole("button", { name: "Registrar cobro" }).click();
  }, "Cobro registrado");
}
async function adjuntar(page, contenedor, archivo, aviso = "Justificante adjuntado") {
  await conAviso(page, async () => {
    await contenedor.getByRole("button", { name: "Adjuntar justificante" }).first().click();
    const d = page.getByRole("dialog", { name: "Adjuntar justificante" });
    await d.locator("input[type=file]").setInputFiles(archivo);
    await d.getByRole("button", { name: "Adjuntar" }).click();
  }, aviso);
}
async function adjuntarLiq(page, l, archivo, aviso = "Justificante adjuntado") {
  const dlg = await abrirLiq(page, l);
  await adjuntar(page, dlg, archivo, aviso);
}
// RC7: cerrar (antes «Confirmar») lo hace la segunda persona (página de VAL), tras validar los cobros.
async function confirmarLiq(pv, l, avisoEsperado = "Liquidación cerrada") {
  const dlg = await abrirLiq(pv, l);
  await conAviso(pv, async () => {
    await dlg.getByRole("button", { name: "Cerrar liquidación" }).click();
    await pv.getByRole("dialog", { name: `Cerrar ${l.numero}` }).getByRole("button", { name: "Cerrar liquidación" }).click();
  }, avisoEsperado);
  if (await dlg.isVisible().catch(() => false)) await dlg.getByRole("button", { name: "Cerrar", exact: true }).click();
}
async function recargarFin(pv) { await irLiquidaciones(pv); }
/** Página de la segunda persona (VAL) en el mismo navegador de prueba (otra pestaña, otra sesión). */
// Otro CONTEXTO de navegador (la sesión vive en localStorage: en la misma ventana se compartiría con FIN).
async function paginaVal(browser) {
  const cx = await browser.newContext({ baseURL: test.info().project.use.baseURL, acceptDownloads: true });
  const pv = await cx.newPage(); await prepararPagina(pv); await login(pv, VAL); await irLiquidaciones(pv); return pv;
}
async function validarLiq(pv, l) {
  const dlg = await abrirLiq(pv, l);
  await conAviso(pv, async () => {
    await dlg.getByRole("button", { name: "Validar", exact: true }).click();
    await pv.getByRole("dialog", { name: `Validar ${l.numero}` }).getByRole("button", { name: "Validar" }).click();
  }, "Liquidación validada");
}
async function validarCobros(pv, l) {
  const dlg = await abrirLiq(pv, l);
  await expect(dlg.getByRole("button", { name: "Validar cobro" }).first()).toBeVisible({ timeout: 20000 });
  await conAviso(pv, () => dlg.getByRole("button", { name: "Validar cobro" }).first().click(), "Cobro validado");
}
const PDF = (nombre) => ({ name: nombre, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4\n% justificante sintético ${RUN}\n%%EOF\n`) });

// =====================================================================================================================
test("preparación: usuarios reales (finanzas explícitas, superadministrador, consulta), tienda activa y categoría", async () => {
  ctx.uid = {
    FIN: await crearUsuario({ ...FIN, nombre: "Finanzas RC6", permisos: PERMISOS, rol: `E2E RC6 tienda ${RUN}` }),
    SA: await crearUsuario({ ...SA, nombre: "Superadmin RC6", superadmin: true }),
    VER: await crearUsuario({ ...VER, nombre: "Consulta RC6", permisos: ["store_articles.view", "store_orders.view", "store_vendors.view", "store_finance.view"], rol: `E2E RC6 consulta ${RUN}` }),
    VAL: await crearUsuario({ ...VAL, nombre: "Validación RC7", permisos: PERMISOS_VAL, rol: `E2E RC7 validación ${RUN}` }),
  };
  for (const k of ["FIN", "SA", "VER", "VAL"]) ctx.tok[k] = await token({ FIN, SA, VER, VAL }[k].email, PASS);
  const [config] = await svc("GET", "/rest/v1/tienda_config?select=activa&limit=1");
  ctx.tiendaActivaOriginal = config?.activa ?? true;
  await svc("PATCH", "/rest/v1/tienda_config?id=not.is.null", { activa: true });
  const [cat] = await svc("POST", "/rest/v1/tienda_categorias", { nombre: `RC6 E2E ${RUN}` });
  ctx.cat = cat.id; ctx.catName = `RC6 E2E ${RUN}`;
  const f = (await rpcComo(ctx.tok.FIN, "tienda_mis_permisos_financieros", {})).data;
  expect(f.superadministrador).toBe(false);
  expect([...f.explicitos].sort()).toEqual(["adjust", "contributions", "export", "prepare", "receipts", "refund", "settle", "view"]);
});

test("paso 1: crear dos vendedores desde la web (y validación sin nombre)", async ({ page }) => {
  await prepararPagina(page);
  await login(page, FIN);
  await pestana(page, "Colaboradores");
  await page.getByRole("button", { name: "Nuevo colaborador" }).click();
  let d = page.getByRole("dialog", { name: "Nuevo colaborador" });
  await d.getByRole("button", { name: "Crear colaborador" }).click();
  await expect(d.getByText("El nombre comercial es obligatorio.", { exact: true })).toBeVisible(); // negativo
  await d.getByRole("button", { name: "Cancelar" }).click();
  for (const [k, nombre, tel, instr] of [["A", VA, "+1 809 555 0101", "Transferencia a la cuenta sintética A"], ["B", VB, "+1 809 555 0202", "Depósito en la cuenta sintética B"]]) {
    await page.getByRole("button", { name: "Nuevo colaborador" }).click();
    d = page.getByRole("dialog", { name: "Nuevo colaborador" });
    await d.getByLabel("Nombre comercial").fill(nombre);
    await d.getByRole("combobox", { name: "País", exact: true }).click();
    await d.getByRole("option", { name: /República Dominicana/ }).click();
    await d.getByLabel("Correo de contacto").fill(`contacto-${k.toLowerCase()}-${RUN}@example.org`);
    await d.getByLabel("Teléfono de contacto").fill(tel.replace(/^\+1\s*/, ""));
    await d.getByLabel("Teléfono para compradores").fill(tel.replace(/^\+1\s*/, ""));
    await d.getByLabel("Instrucciones de pago").fill(instr);
    await conAviso(page, () => d.getByRole("button", { name: "Crear colaborador" }).click(), "Colaborador creado");
    const [v] = await svc("GET", `/rest/v1/tienda_vendedores?nombre_comercial=eq.${encodeURIComponent(nombre)}&select=id,codigo,activo,telefono_publico`);
    expect(v).toMatchObject({ activo: true, telefono_publico: tel.replace(/\s/g, "") });
    expect(v.codigo).toMatch(/^V\d{4}$/);
    ctx.vend[k] = v.id; ctx.codigo = { ...(ctx.codigo || {}), [k]: v.codigo };
  }
  // Negativo (API): un vendedor no se borra físicamente.
  const del = await http("DELETE", `/rest/v1/tienda_vendedores?id=eq.${ctx.vend.B}`, undefined, { apikey: ANON, Authorization: `Bearer ${ctx.tok.FIN}`, Prefer: "return=representation" });
  expect(Array.isArray(del.data) ? del.data.length : 0).toBe(0);
  expect((await svc("GET", `/rest/v1/tienda_vendedores?id=eq.${ctx.vend.B}&select=id`)).length).toBe(1);
});

test("pasos 2-3: artículos con tasas distintas, vendedor obligatorio, y publicación", async ({ page }) => {
  await prepararPagina(page);
  await login(page, FIN);
  await pestana(page, "Artículos");
  for (const k of ["A1", "A2", "B1"]) {
    const a = ART[k];
    await page.getByRole("button", { name: "Nuevo artículo" }).click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Nombre").fill(a.nombre);
    await d.getByLabel("Código SKU").fill(a.sku);
    await d.getByLabel("Descripción").fill(`Artículo sintético RC6 (${k})`);
    await d.getByRole("combobox", { name: "Categoría", exact: true }).click();
    await d.getByRole("option", { name: ctx.catName, exact: true }).click();
    await d.getByLabel("Precio sin ITBIS").fill(String(a.precio));
    await d.getByLabel("Descuento").fill(String(a.descuento));
    await d.getByLabel("ITBIS").fill(String(a.itbis));
    await d.getByLabel("Aporte solidario").fill(String(a.aporte));
    await d.getByLabel("Cantidad disponible").fill(String(a.stock));
    await page.locator("#imgFiles").setInputFiles({ name: `${k}.png`, mimeType: "image/png", buffer: PNG });   // publicar exige 1-10 imágenes
    if (k === "A1") {                                                                               // negativo: sin vendedor
      await d.getByRole("button", { name: "Crear artículo" }).click();
      await expect(d.getByText("Elige el colaborador del artículo.", { exact: true })).toBeVisible();
    }
    await d.getByRole("combobox", { name: "Colaborador", exact: true }).click();
    await d.getByRole("option", { name: new RegExp(a.v === "A" ? VA : VB) }).click();
    await conAviso(page, () => d.getByRole("button", { name: "Crear artículo" }).click(), "Artículo creado");
    const [art] = await svc("GET", `/rest/v1/tienda_articulos?sku=eq.${a.sku}&select=id,estado,vendedor_id,precio,descuento_pct,itbis_pct,aporte_pct,tienda_variantes(id)`);
    expect(art).toMatchObject({ estado: "borrador", vendedor_id: ctx.vend[a.v], precio: a.precio, descuento_pct: a.descuento, itbis_pct: a.itbis, aporte_pct: a.aporte });
    ctx.art[k] = art.id; ctx.var[k] = art.tienda_variantes[0].id;
  }
  for (const k of ["A1", "A2", "B1"]) {
    await conAviso(page, () => tarjeta(page, ART[k].sku, "Publicar").getByRole("button", { name: "Publicar" }).click(), "Artículo actualizado");
    expect((await svc("GET", `/rest/v1/tienda_articulos?id=eq.${ctx.art[k]}&select=estado`))[0].estado).toBe("publicado");
  }
  // Negativo (API real, mismo usuario): no se puede publicar un artículo sin vendedor.
  const r = await http("POST", "/rest/v1/tienda_articulos", { sku: `R6X-${RUN}`, nombre: `Sin vendedor ${RUN}`, descripcion: "x", categoria_id: ctx.cat, precio: 10, aporte_pct: 10, estado: "publicado" },
    { apikey: ANON, Authorization: `Bearer ${ctx.tok.FIN}`, Prefer: "return=representation" });
  expect(r.ok).toBe(false);
});

test("pasos 4-6: carrito multivendedor, pedido confirmado (Edge real), operaciones por vendedor y reservas", async ({ page }) => {
  await prepararPagina(page);
  await page.goto("/tienda.html");
  for (const [k, qty] of [["A1", 2], ["A2", 1], ["B1", 2]]) {
    await page.getByRole("button", { name: new RegExp(`^${ART[k].nombre}`) }).click();
    await expect(page.getByText(`Ofrecido por ${ART[k].v === "A" ? VA : VB}`)).toBeVisible();
    for (let i = 1; i < qty; i++) await page.getByRole("button", { name: "Más" }).click();
    await page.getByRole("button", { name: "Agregar al carrito" }).click();
  }
  await expect(page.locator("#cartCount")).toHaveText("5");
  await page.locator("#openCart").click();
  await expect(page.locator("#multiVendedor")).toContainText("incluye 2 colaboradores");
  const totalUI = (await page.locator(".t-totals .total").innerText()).replace(/[^0-9.]/g, "");
  expect(totalUI).toBe(dop(PED1.tot));
  await page.getByRole("button", { name: "Procesar orden" }).click();
  await page.locator("#f_nombre").fill("Compradora"); await page.locator("#f_apellido").fill("Multivendedor");
  await page.locator("#f_telefono").fill(TEL1); await page.locator("#f_priv").check();
  await page.waitForTimeout(150);                                                                   // el widget simulado entrega el token a los 20 ms
  await page.getByRole("button", { name: /Confirmar orden/ }).dblclick();                          // doble clic: un solo pedido
  await expect(page.getByRole("heading", { name: "¡Gracias por comprar con propósito!" })).toBeVisible({ timeout: 20000 });
  ctx.numero = (await page.getByText(/^Orden MCP-/).first().innerText()).replace("Orden ", "").trim();
  await expect(page.locator("#operacionesOrden")).toContainText(VA);
  await expect(page.locator("#operacionesOrden")).toContainText(VB);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Descargar mi orden" }).click()]);
  expect(fs.readFileSync(await dl.path()).subarray(0, 5).toString()).toBe("%PDF-");
  const ords = await svc("GET", `/rest/v1/tienda_ordenes?numero=eq.${ctx.numero}&select=id,total,aporte_total,estado,estado_pago`);
  expect(ords).toHaveLength(1);
  ctx.orden = ords[0].id;
  const ops = await svc("GET", `/rest/v1/tienda_orden_vendedores?orden_id=eq.${ctx.orden}&select=referencia,vendedor_id,total,aporte,estado,estado_pago&order=referencia`);
  expect(ops).toHaveLength(2);
  ctx.refA = ops.find((o) => o.vendedor_id === ctx.vend.A).referencia;
  ctx.refB = ops.find((o) => o.vendedor_id === ctx.vend.B).referencia;
  expect(ctx.refA).toBe(`${ctx.numero}-${ctx.codigo.A}`);
  // Paso 6: reservas por variante.
  expect(await variante("A1")).toMatchObject({ cantidad: 10, reservada: 2 });
  expect(await variante("A2")).toMatchObject({ cantidad: 10, reservada: 1 });
  expect(await variante("B1")).toMatchObject({ cantidad: 10, reservada: 2 });
});

test("pasos 7-9: pago y entrega de A; B sigue pendiente y no es liquidable (DR-45)", async ({ page }) => {
  await prepararPagina(page);
  await login(page, FIN);
  await pagar(page, ctx.numero, ctx.refA);
  await expect.poll(async () => (await op(ctx.refA)).estado_pago, { timeout: 15000 }).toBe("pagado");
  expect(await variante("A1")).toMatchObject({ cantidad: 8, reservada: 0 });                    // pago A: se descuenta solo lo de A
  expect(await variante("B1")).toMatchObject({ cantidad: 10, reservada: 2 });
  await entregar(page, ctx.numero, ctx.refA);
  await expect.poll(async () => (await op(ctx.refA)).estado, { timeout: 15000 }).toBe("entregada");
  const b = await op(ctx.refB);
  expect(b).toMatchObject({ estado: "recibida", estado_pago: "pendiente" });
  ctx.opB = b.id; ctx.opA = (await op(ctx.refA)).id;
  // Negativos (API, mismo usuario con permiso): no se liquida B (sin pagar ni entregar) ni se mezcla de vendedor.
  const r1 = await rpcComo(ctx.tok.FIN, "tienda_liquidacion_preparar", { p_vendedor: ctx.vend.B, p_operaciones: [ctx.opB] });
  expect(r1.ok).toBe(false);
  const r2 = await rpcComo(ctx.tok.FIN, "tienda_liquidacion_preparar", { p_vendedor: ctx.vend.A, p_operaciones: [ctx.opB] });
  expect(r2.ok).toBe(false);
  const r3 = await rpcComo(ctx.tok.FIN, "tienda_liquidacion_preparar", { p_vendedor: ctx.vend.B, p_operaciones: [ctx.opA] });
  expect(r3.ok).toBe(false);
  ctx.negativos = { b_no_exigible: r1.txt.slice(0, 160), cruce_vendedor: r2.txt.slice(0, 160) };
});

test("paso 10: liquidar exclusivamente el aporte de A (conciliación DOP, justificante obligatorio)", async ({ page, browser }) => {
  await prepararPagina(page);
  await login(page, FIN);
  await pestana(page, "Aportes y reportes");
  await page.getByRole("button", { name: "Preparar liquidación" }).click();
  const dlgPrep = page.getByRole("dialog", { name: "Preparar liquidación" });
  await dlgPrep.getByRole("combobox", { name: "Colaborador a liquidar" }).click();
  await dlgPrep.getByRole("option", { name: new RegExp(VB) }).click();
  await expect(dlgPrep.getByText("Este colaborador no tiene operaciones pagadas, entregadas y sin liquidar.")).toBeVisible();
  await dlgPrep.getByRole("button", { name: "Cancelar" }).click();
  const l = await prepararLiquidacion(page, "A", [ctx.refA]);
  expect([c(l.aporte_bruto), c(l.ajustes_aplicados), c(l.aporte_neto)]).toEqual([OPA.apo, 0, OPA.apo]);
  ctx.liq1 = l;
  // RC7 (DEC-2): quien preparó no ve «Validar» ni «Cerrar»; valida otra persona.
  const dlgPropia = await abrirLiq(page, l);
  await expect(dlgPropia.getByRole("button", { name: "Validar", exact: true })).toHaveCount(0);
  await expect(dlgPropia).toContainText("La preparaste tú: debe validarla otra persona.");
  await dlgPropia.getByRole("button", { name: "Cerrar" }).click();
  const pv = await paginaVal(browser);
  await validarLiq(pv, l);
  // Negativo (DEC-3): cerrar sin cobro validado → saldo pendiente.
  await confirmarLiq(pv, l, "saldo pendiente");
  await recargarFin(page);
  await conciliar(page, l, { moneda: "DOP", bruto: dop(OPA.apo), ref: `BANCO-A1-${RUN}` });
  await confirmarLiq(pv, l, "pendientes de validar");                                            // negativo: cobro sin validar
  // Negativo: tipo de archivo no admitido.
  const dlgAdj = await abrirLiq(page, l);
  await dlgAdj.getByRole("button", { name: "Adjuntar justificante" }).first().click();
  let d = page.getByRole("dialog", { name: "Adjuntar justificante" });
  await d.locator("input[type=file]").setInputFiles({ name: "nota.txt", mimeType: "text/plain", buffer: Buffer.from("x") });
  await d.getByRole("button", { name: "Adjuntar" }).click();
  await expect(d.getByRole("alert")).toContainText("Tipo de archivo no admitido");
  await d.getByRole("button", { name: "Cancelar" }).click();
  await dlgAdj.getByRole("button", { name: "Cerrar", exact: true }).click();
  await adjuntarLiq(page, l, { name: "transferencia-a.png", mimeType: "image/png", buffer: PNG });
  await validarCobros(pv, l);
  await confirmarLiq(pv, l);
  const [fin] = await svc("GET", `/rest/v1/tienda_liquidaciones_vendedor?id=eq.${l.id}&select=estado,aporte_neto`);
  expect(fin.estado).toBe("confirmada");
  expect((await op(ctx.refB)).estado_pago).toBe("pendiente");                                       // B intacta
});

test("paso 11: reembolso parcial de A tras liquidar → crédito a favor del vendedor y reposición", async ({ page }) => {
  await prepararPagina(page);
  await login(page, FIN);
  const dlg = await abrirOrden(page, ctx.numero);
  await dlg.getByRole("region", { name: `Operación ${ctx.refA}` }).getByRole("button", { name: "Reembolsar" }).click();
  const d = page.getByRole("dialog", { name: `Reembolso · ${ctx.refA}` });
  await d.getByLabel("Motivo (mínimo 5 caracteres)").fill("Talla equivocada (prueba RC6)");
  await d.getByRole("button", { name: "Registrar reembolso" }).click();
  await expect(d.getByRole("alert")).toContainText("Elige al menos una línea");                     // negativo
  await d.getByLabel(`Reembolso de ${ART.A1.nombre}`).selectOption("unidades");
  await d.getByLabel(`Cantidad o importe de ${ART.A1.nombre}`).fill("3");
  await d.getByRole("button", { name: "Registrar reembolso" }).click();
  await expect(d.getByRole("alert")).toContainText("Unidades a reembolsar no válidas");             // negativo (servidor)
  await d.getByLabel(`Cantidad o importe de ${ART.A1.nombre}`).fill("1");
  await d.getByLabel(`Inventario de ${ART.A1.nombre}`).selectOption("devolucion_reponer");
  await d.getByLabel("Referencia (opcional)").fill(`REEMB-${RUN}`);
  await conAviso(page, () => d.getByRole("button", { name: "Registrar reembolso" }).click(), "Orden actualizada");
  const [r] = await svc("GET", `/rest/v1/tienda_reembolsos?orden_vendedor_id=eq.${ctx.opA}&select=*`);
  ctx.reembolso = r.id;
  expect([c(r.total), c(r.venta_neta), c(r.descuento), c(r.itbis), c(r.aporte)]).toEqual([REEMB.tot, REEMB.net, REEMB.des, REEMB.itb, REEMB.apo]);
  expect(r.aporte_ya_liquidado).toBe(true);
  const aj = await svc("GET", `/rest/v1/tienda_ajustes_vendedor?reembolso_id=eq.${r.id}&select=tipo,importe,vendedor_id`);
  expect(aj).toEqual([{ tipo: "credito_vendedor", importe: Number(dop(REEMB.apo)), vendedor_id: ctx.vend.A }]);
  expect(await variante("A1")).toMatchObject({ cantidad: 9, reservada: 0 });                    // repuesto 1
  expect((await op(ctx.refA)).estado_pago).toBe("reembolsado_parcial");
});

test("pasos 12-13: nueva operación de A y compensación FIFO del crédito en su siguiente liquidación", async ({ page }) => {
  const res = await fetch(`${API}/functions/v1/submit-store-order`, { method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json", Origin: "https://mcp930.org" },
    body: JSON.stringify({ turnstileToken: "XXXX.DUMMY.TOKEN.XXXX", idempotencyKey: `rc6-${RUN}-2`,
      comprador: { nombre: "Segunda", apellido: "Compra", email: "", telefono: TEL2, whatsapp: false, observaciones: "", privacidad: true },
      items: [{ variante_id: ctx.var.A2, cantidad: 2 }, { variante_id: ctx.var.A1, cantidad: 1 }] }) });
  const body = await res.json();
  expect(res.status).toBe(200);
  expect(body.operaciones).toHaveLength(1);
  expect(JSON.stringify(body)).not.toMatch(/aporte/i);                                              // el comprador no ve el aporte
  ctx.numero2 = body.orden.numero; ctx.refA2 = body.operaciones[0].referencia;
  expect(c(body.operaciones[0].total)).toBe(OPA2.tot);
  await prepararPagina(page);
  await login(page, FIN);
  await pagar(page, ctx.numero2, ctx.refA2);
  await expect.poll(async () => (await op(ctx.refA2)).estado_pago, { timeout: 15000 }).toBe("pagado");
  await entregar(page, ctx.numero2, ctx.refA2);
  await expect.poll(async () => (await op(ctx.refA2)).estado, { timeout: 15000 }).toBe("entregada");
  const l = await prepararLiquidacion(page, "A", [ctx.refA2]);
  // RC8-06: sin compensación automática al preparar (RC6/RC7: ajustes = REEMB.apo).
  expect([c(l.aporte_bruto), c(l.ajustes_aplicados), c(l.aporte_neto)]).toEqual([OPA2.apo, 0, OPA2.apo]);
  await expect(filaLiq(page, l.numero)).toContainText(dop(OPA2.apo));
  ctx.liq2 = l;
});

test("paso 14: confirmar pago y entrega de B", async ({ page }) => {
  await prepararPagina(page);
  await login(page, FIN);
  await pagar(page, ctx.numero, ctx.refB);
  await expect.poll(async () => (await op(ctx.refB)).estado_pago, { timeout: 15000 }).toBe("pagado");
  await entregar(page, ctx.numero, ctx.refB);
  await expect.poll(async () => (await op(ctx.refB)).estado, { timeout: 15000 }).toBe("entregada");
  expect(await variante("B1")).toMatchObject({ cantidad: 8, reservada: 0 });
});

test("pasos 15-16: crédito aplicado (ajuste autorizado), cobros en moneda única con comisión, justificantes privados y cierre", async ({ page, context, browser }) => {
  await prepararPagina(page);
  await login(page, FIN);
  const pv = await paginaVal(browser);
  const l2 = ctx.liq2;
  await validarLiq(pv, l2);
  await pestana(page, "Aportes y reportes");
  // RC8-06: FIN propone aplicar el crédito del reembolso; VAL (otra persona) lo aprueba.
  let dlgLiq2 = await abrirLiq(page, l2);
  await expect(dlgLiq2).toContainText("Crédito a favor del colaborador disponible");
  await expect(dlgLiq2).toContainText(dop(REEMB.apo));
  await conAviso(page, async () => {
    await dlgLiq2.getByRole("button", { name: "Proponer regularización" }).click();
    const d = page.getByRole("dialog", { name: `Regularización · ${l2.numero}` });
    await d.getByLabel("Tipo").selectOption("credito_aplicado");
    await d.getByLabel("Importe (DOP)").fill(dop(REEMB.apo));
    await d.getByLabel("Justificación (mínimo 15 caracteres)").fill("Crédito por el reembolso parcial del pedido 1");
    await d.getByRole("button", { name: "Proponer" }).click();
  }, "Regularización propuesta");
  dlgLiq2 = await abrirLiq(page, l2);
  await expect(dlgLiq2.getByRole("button", { name: "Aprobar" })).toHaveCount(0);
  await dlgLiq2.getByRole("button", { name: "Cerrar", exact: true }).click();
  const dlgLiq2v = await abrirLiq(pv, l2);
  await conAviso(pv, () => dlgLiq2v.getByRole("button", { name: "Aprobar" }).click(), "Regularización aprobada");
  await recargarFin(page);
  await conciliar(page, l2, { bruto: dop(OPA2.apo - REEMB.apo), comision: dop(COMISION2), ref: `TRF-A2-${RUN}` });
  const [cz] = await svc("GET", `/rest/v1/tienda_conciliaciones?liquidacion_id=eq.${l2.id}&select=*`);
  expect([cz.moneda, c(cz.tipo_cambio), c(cz.importe_bruto), c(cz.importe_neto), c(cz.comision)]).toEqual(["DOP", 100, OPA2.apo - REEMB.apo, OPA2.apo - REEMB.apo - COMISION2, COMISION2]);
  ctx.conc = cz.id;
  await adjuntarLiq(page, l2, PDF("extracto-a2.pdf"));
  await validarCobros(pv, l2);
  await confirmarLiq(pv, l2);
  // B: liquidación propia, conciliación DOP y justificante.
  const l3 = await prepararLiquidacion(page, "B", [ctx.refB]);
  expect([c(l3.aporte_bruto), c(l3.ajustes_aplicados), c(l3.aporte_neto)]).toEqual([OPB.apo, 0, OPB.apo]);
  ctx.liq3 = l3;
  await validarLiq(pv, l3);
  await recargarFin(page);
  await conciliar(page, l3, { moneda: "DOP", bruto: dop(OPB.apo), ref: `BANCO-B-${RUN}` });
  await adjuntarLiq(page, l3, PDF("deposito-b.pdf"));
  await validarCobros(pv, l3);
  await confirmarLiq(pv, l3);
  // Justificante del reembolso (desde el detalle de la operación).
  const dlg = await abrirOrden(page, ctx.numero);
  await adjuntar(page, dlg.getByRole("region", { name: `Operación ${ctx.refA}` }), PDF("reembolso-a.pdf"), "Orden actualizada");
  // El detalle reabierto muestra ya el justificante (sin estado obsoleto).
  const dlgR = await abrirOrden(page, ctx.numero);
  await expect(dlgR.getByRole("region", { name: `Operación ${ctx.refA}` }).getByRole("button", { name: "Ver reembolso-a.pdf" })).toBeVisible();
  await dlgR.getByRole("button", { name: "Cerrar" }).first().click();
  // Lectura: URL firmada de corta duración del bucket PRIVADO.
  await pestana(page, "Aportes y reportes");
  const dlgLiq2Priv = await abrirLiq(page, l2);
  const [popup] = await Promise.all([context.waitForEvent("page"), dlgLiq2Priv.getByRole("button", { name: "Ver extracto-a2.pdf" }).click()]);
  expect(popup.url()).toContain("/storage/v1/object/sign/tienda-justificantes/");
  await popup.close();
  const js = await svc("GET", `/rest/v1/tienda_justificantes?select=id,storage_path&or=(conciliacion_id.eq.${ctx.conc},reembolso_id.eq.${ctx.reembolso})`);
  expect(js.length).toBe(2);
  // El objeto NO es público: la URL pública no lo sirve.
  const ruta = js[0].storage_path;
  expect(ruta).toMatch(/^(conciliaciones|reembolsos)\//);
  expect((await fetch(`${API}/storage/v1/object/public/tienda-justificantes/${ruta}`)).ok).toBe(false);
});

test("paso 17: exportar informes (Excel por tipo y PDF) con datos y sin fórmulas", async ({ page }) => {
  await prepararPagina(page);
  await login(page, FIN);
  await pestana(page, "Aportes y reportes");
  await page.getByRole("tab", { name: "Informes" }).click();
  await expect(page.locator("#panel")).not.toContainText("Cargando…", { timeout: 20000 });
  ctx.exportaciones = [];
  const esperado = { operaciones: [ctx.refA, ctx.refB, ctx.refA2], vendedores: [VA, VB], liquidaciones: [ctx.liq1.numero, ctx.liq2.numero, ctx.liq3.numero],
    conciliaciones: [`TRF-A2-${RUN}`, `BANCO-B-${RUN}`], reembolsos: [ctx.refA], ajustes: [VA], lineas: [ART.A1.sku, ART.B1.sku] };
  for (const [tipo, textos] of Object.entries(esperado)) {
    await page.getByLabel("Tipo de informe").selectOption(tipo);
    await expect(page.getByLabel("Tipo de informe")).toHaveValue(tipo);
    await expect(page.locator("#panel")).toContainText(textos[0], { timeout: 15000 });
    const [d] = await Promise.all([page.waitForEvent("download", { timeout: 20000 }), page.getByRole("button", { name: "Exportar Excel" }).click()])
      .catch(async (e) => { throw new Error(`${tipo}: sin descarga; avisos: ${JSON.stringify(await page.evaluate(() => window.__avisos.slice(-4)))} · ${e.message}`); });
    expect(d.suggestedFilename()).toMatch(new RegExp(`^tienda-solidaria-${tipo}-\\d{4}-\\d{2}-\\d{2}\\.xlsx$`));
    const xml = xlsxText(fs.readFileSync(await d.path()));
    for (const t of textos) expect(xml, `${tipo} contiene ${t}`).toContain(t);
    expect(xml).not.toMatch(/<f>/);
    ctx.exportaciones.push(d.suggestedFilename());
  }
  await page.getByLabel("Tipo de informe").selectOption("vendedores");
  await expect(page.locator("#panel")).toContainText(VB, { timeout: 15000 });
  const [p] = await Promise.all([page.waitForEvent("download", { timeout: 20000 }), page.getByRole("button", { name: "Exportar PDF" }).click()]);
  expect(fs.readFileSync(await p.path()).subarray(0, 5).toString()).toBe("%PDF-");
  ctx.exportaciones.push(p.suggestedFilename());
});

test("permisos: usuario de consulta (interfaz y API) no ejecuta acciones financieras ni lee justificantes", async ({ page }) => {
  await prepararPagina(page);
  await login(page, VER);
  const dlg = await abrirOrden(page, ctx.numero);
  for (const ref of [ctx.refA, ctx.refB]) {
    const reg = dlg.getByRole("region", { name: `Operación ${ref}` });
    await expect(reg).toBeVisible();
    for (const b of ["Reembolsar", "Confirmar pago", "Marcar entregada", "Adjuntar justificante", "Marcar ejecutado"]) await expect(reg.getByRole("button", { name: b })).toHaveCount(0);
  }
  await page.getByRole("button", { name: "Cerrar" }).first().click();
  await pestana(page, "Aportes y reportes");
  await expect(page.getByRole("button", { name: "Exportar Excel" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Preparar liquidación" })).toHaveCount(0);
  for (const b of ["Registrar cobro", "Validar", "Cerrar liquidación", "Registrar conciliación"]) await expect(page.getByRole("button", { name: b, exact: true })).toHaveCount(0);
  await pestana(page, "Colaboradores");
  await expect(page.getByRole("button", { name: "Nuevo colaborador" })).toHaveCount(0);
  const t = ctx.tok.VER;
  const denegado = {
    reembolsar: await rpcComo(t, "tienda_reembolsar_total", { p_operacion: ctx.opB, p_motivo: "intento sin permiso", p_tratamiento: "sin_devolucion" }),
    preparar: await rpcComo(t, "tienda_liquidacion_preparar", { p_vendedor: ctx.vend.A, p_operaciones: [ctx.opA] }),
    vendedor: await rpcComo(t, "tienda_vendedor_guardar", { p_id: null, p_datos: { nombre_comercial: "Intruso" } }),
    exportar: await rpcComo(t, "tienda_reporte", { p_desde: null, p_hasta: null, p_estado: null, p_pago: null, p_articulo: null, p_categoria: null, p_para_exportar: true, p_vendedor: null, p_tipo: "vendedores" }),
    justificante: await rpcComo(t, "tienda_justificante_acceso", { p_justificante: (await svc("GET", "/rest/v1/tienda_justificantes?select=id&limit=1"))[0].id }),
  };
  for (const [k, r] of Object.entries(denegado)) expect(r.ok, `${k} debe denegarse`).toBe(false);
  const subida = await fetch(`${API}/storage/v1/object/tienda-justificantes/conciliaciones/${ctx.conc}/intruso.pdf`, { method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${t}`, "Content-Type": "application/pdf" }, body: "%PDF-1.4" });
  expect(subida.ok).toBe(false);
  const lectura = await http("GET", "/rest/v1/tienda_justificantes?select=id", undefined, { apikey: ANON, Authorization: `Bearer ${t}` });
  expect(Array.isArray(lectura.data) ? lectura.data.length : 0).toBe(0);
  // Anónimo: nada de finanzas ni datos privados de vendedores.
  const anon = await http("GET", "/rest/v1/tienda_liquidaciones_vendedor?select=id", undefined, { apikey: ANON, Authorization: `Bearer ${ANON}` });
  expect(Array.isArray(anon.data) ? anon.data.length : 0).toBe(0);
  const anonV = await http("GET", "/rest/v1/tienda_vendedores?select=identificacion_fiscal,contacto_email", undefined, { apikey: ANON, Authorization: `Bearer ${ANON}` });
  expect(Array.isArray(anonV.data) ? anonV.data.length : 0).toBe(0);
});

// RC7 (DEC-1) sustituye la intervención excepcional de DR-49: el superadministrador sin autorización financiera es rechazado
// SIEMPRE (con o sin motivo), no ve acciones financieras y no queda ningún «acceso_excepcional». La declaración de ejecución la
// registra quien tiene la autorización (FIN), y se presenta como DECLARACIÓN, no como verificación.
test("permisos: superadministrador sin autorización financiera es rechazado aunque indique un motivo (DEC-1 sustituye DR-49)", async ({ page, browser }) => {
  const sin = await rpcComo(ctx.tok.SA, "tienda_reembolso_ejecutado", { p_reembolso: ctx.reembolso, p_referencia: "DEV-1", p_excepcion: null });
  expect(sin.ok).toBe(false);
  expect(sin.txt).toContain("permiso explícito");
  const conMotivo = await rpcComo(ctx.tok.SA, "tienda_reembolso_ejecutado", { p_reembolso: ctx.reembolso, p_referencia: "DEV-1", p_excepcion: "La tesorera está de baja; registro excepcional E2E" });
  expect(conMotivo.ok).toBe(false);
  await prepararPagina(page);
  await login(page, SA);
  const dlgSa = await abrirOrden(page, ctx.numero);
  for (const b of ["Marcar ejecutado", "Reembolsar", "Adjuntar justificante"]) await expect(dlgSa.getByRole("region", { name: `Operación ${ctx.refA}` }).getByRole("button", { name: b })).toHaveCount(0);
  expect((await svc("GET", `/rest/v1/tienda_auditoria?user_id=eq.${ctx.uid.SA}&accion=eq.acceso_excepcional&select=id`)).length).toBe(0);
  // Con autorización (FIN): declaración de ejecución.
  const cx2 = await browser.newContext({ baseURL: test.info().project.use.baseURL }); const p2 = await cx2.newPage(); await prepararPagina(p2); await login(p2, FIN);
  const dlg = await abrirOrden(p2, ctx.numero);
  await dlg.getByRole("region", { name: `Operación ${ctx.refA}` }).getByRole("button", { name: "Marcar ejecutado" }).click();
  const d = p2.getByRole("dialog", { name: "Declarar reembolso ejecutado" });
  await d.getByLabel("Referencia del pago del reembolso").fill(`DEV-${RUN}`);
  await conAviso(p2, () => d.getByRole("button", { name: "Registrar declaración" }).click(), "Orden actualizada");
  const [r] = await svc("GET", `/rest/v1/tienda_reembolsos?id=eq.${ctx.reembolso}&select=ejecutado_at,ejecutado_referencia,excepcional`);
  expect(r.ejecutado_referencia).toBe(`DEV-${RUN}`);
  expect(r.excepcional).toBe(false);
  const dlg2 = await abrirOrden(p2, ctx.numero);
  await expect(dlg2.getByRole("region", { name: `Operación ${ctx.refA}` })).toContainText("no verificado");
});

test("paso 18: auditoría de todo el recorrido", async () => {
  const filas = await svc("GET", `/rest/v1/tienda_auditoria?at=gte.${encodeURIComponent(INICIO)}&select=accion,user_id,entidad,entidad_id&limit=1000`);
  const acciones = new Set(filas.map((f) => f.accion));
  ctx.auditoria = [...acciones].sort();
  for (const a of ["orden.creada", "operacion.pago_confirmado", "operacion.entregada", "liquidacion.preparada", "justificante.registrado",
    "liquidacion.confirmada", "reembolso.registrado", "reembolso.ejecutado", "informe.exportado", "justificante.consultado",
    "liquidacion.validada", "cobro.registrado", "cobro.validado"]) expect(acciones, a).toContain(a);           // RC7: sin «acceso_excepcional»
  expect(acciones.has("acceso_excepcional")).toBe(false);
  const deFin = filas.filter((f) => f.user_id === ctx.uid.FIN && f.accion === "informe.exportado").length;
  expect(deFin).toBeGreaterThanOrEqual(ctx.exportaciones.length);
});

test("paso 19: todos los importes frente al cálculo independiente", async () => {
  const [o1] = await svc("GET", `/rest/v1/tienda_ordenes?id=eq.${ctx.orden}&select=subtotal,descuento_total,itbis_total,total,aporte_total`);
  expect([c(o1.subtotal), c(o1.descuento_total), c(o1.itbis_total), c(o1.total), c(o1.aporte_total)]).toEqual([PED1.sub, PED1.des, PED1.itb, PED1.tot, PED1.apo]);
  for (const [ref, e] of [[ctx.refA, OPA], [ctx.refB, OPB], [ctx.refA2, OPA2]]) {
    const s = await op(ref);
    expect([c(s.subtotal), c(s.descuento), c(s.venta_neta), c(s.itbis), c(s.total), c(s.aporte)], ref).toEqual([e.sub, e.des, e.net, e.itb, e.tot, e.apo]);
  }
  const lineas = await svc("GET", `/rest/v1/tienda_orden_lineas?orden_id=eq.${ctx.orden}&select=sku,cantidad,total,aporte,reemb_total,reemb_aporte,reemb_aporte_liquidado`);
  const l1 = lineas.find((l) => l.sku === ART.A1.sku);
  expect([c(l1.total), c(l1.aporte), c(l1.reemb_total), c(l1.reemb_aporte), c(l1.reemb_aporte_liquidado)]).toEqual([P1A[0].tot, P1A[0].apo, REEMB.tot, REEMB.apo, REEMB.apo]);
  const liqs = await svc("GET", `/rest/v1/tienda_liquidaciones_vendedor?id=in.(${ctx.liq1.id},${ctx.liq2.id},${ctx.liq3.id})&select=id,estado,aporte_bruto,ajustes_aplicados,aporte_neto`);
  const L = (id) => liqs.find((x) => x.id === id);
  expect([L(ctx.liq1.id), L(ctx.liq2.id), L(ctx.liq3.id)].map((x) => [x.estado, c(x.aporte_bruto), c(x.ajustes_aplicados), c(x.aporte_neto)])).toEqual([
    ["confirmada", OPA.apo, 0, OPA.apo], ["confirmada", OPA2.apo, 0, OPA2.apo], ["confirmada", OPB.apo, 0, OPB.apo]]);   // RC8-06: el crédito va en un ajuste
  // Informe por vendedor (saldos) con el token de finanzas, tal como lo consulta la web.
  const rep = await rpcComo(ctx.tok.FIN, "tienda_reporte", { p_desde: null, p_hasta: null, p_estado: null, p_pago: null, p_articulo: null, p_categoria: null, p_para_exportar: false, p_vendedor: null, p_tipo: "vendedores" });
  expect(rep.ok).toBe(true);
  const V = (id) => rep.data.find((r) => r.codigo === ctx.codigo[id]);
  const recibidoA = OPA.apo + (OPA2.apo - REEMB.apo);                                              // 320,00 + 100,00 (el resto lo cubre el crédito)
  expect([c(V("A").ventas_pagadas), c(V("A").reembolsos), c(V("A").liquidado_neto), c(V("A").recibido), c(V("A").saldo_pendiente), c(V("A").saldo_favor_vendedor)])
    .toEqual([OPA.tot - REEMB.tot + OPA2.tot, REEMB.tot, OPA.apo + OPA2.apo, recibidoA, 0, 0]);                 // liquidado = esperado de cada cierre
  expect([c(V("B").ventas_pagadas), c(V("B").reembolsos), c(V("B").liquidado_neto), c(V("B").recibido), c(V("B").saldo_pendiente), c(V("B").saldo_favor_vendedor)])
    .toEqual([OPB.tot, 0, OPB.apo, OPB.apo, 0, 0]);
  ctx.importes = { pedido1: dop(PED1.tot), opA: dop(OPA.tot), opB: dop(OPB.tot), opA2: dop(OPA2.tot), aporteA: dop(OPA.apo), aporteB: dop(OPB.apo), aporteA2: dop(OPA2.apo),
    reembolso: dop(REEMB.tot), credito: dop(REEMB.apo), cobroLiq2: dop(OPA2.apo - REEMB.apo), comisionLiq2: dop(COMISION2) };
});

test.afterAll(async () => {
  if (!REAL) return;
  if (ctx.tiendaActivaOriginal !== undefined) await svc("PATCH", "/rest/v1/tienda_config?id=not.is.null", { activa: ctx.tiendaActivaOriginal });
});
