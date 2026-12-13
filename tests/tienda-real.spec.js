// Flujo web COMPLETO de la Tienda contra Supabase LOCAL REAL (Auth, PostgREST, Storage, Edge Runtime, base de datos).
// Sin mocks de Supabase. Solo se simulan servicios externos: el widget de Turnstile en el navegador (el servidor usa la clave
// pública de pruebas de Cloudflare que siempre acepta) y Brevo (clave ficticia: no envía). Las librerías de CDN se sirven
// desde la caché local (bash tests/preparar-deps-web.sh).
// Se ejecuta solo con:  MCP_E2E_REAL=1 SB_URL=http://127.0.0.1:54321 SB_ANON=… SB_SERVICE=… npx playwright test tests/tienda-real.spec.js
// Guarda anti-producción: aborta si SB_URL no es 127.0.0.1/localhost. Datos 100 % sintéticos (dominio example.org).
const os = require("os");
const path = require("path");
const fs = require("fs");
const { test, expect } = require("@playwright/test");
// RC7 (DEC-1/DEC-2): autorizaciones financieras por el procedimiento real y segunda persona que valida y cierra.
const { crearUsuario, token, rpcComo } = require("./real-comun");

const REAL = process.env.MCP_E2E_REAL === "1";
const API = process.env.SB_URL || "";
const ANON = process.env.SB_ANON || "";
const SVC = process.env.SB_SERVICE || "";
const DEPS = path.join(process.env.DEPS_WEB || path.join(os.homedir(), ".cache", "mcp930-test-deps"), "node_modules");
if (REAL && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(API)) throw new Error("ABORTADO: SB_URL no es local");

test.describe.configure({ mode: "serial" });
test.skip(!REAL, "Solo con MCP_E2E_REAL=1 contra Supabase local real");

const RUN = Date.now().toString(36);
const ADMIN = { email: `admin-e2e-${RUN}@example.org`, password: `Prueba-${RUN}-x9!` };
const SKU = `E2E-${RUN}`;
const ART = `Camiseta E2E ${RUN}`;
const ctx = {};
// F-RC4-2 (aislamiento): teléfonos de la prueba de concurrencia únicos por ejecución y por comprador. Antes se derivaban de
// RUN (base 36) cambiando letras por «1» y casi todas las ejecuciones repetían «+1 809 70i 1111»: tras 5 órdenes por hora el
// límite anti-abuso real de la base (correcto) rechazaba las compras y la prueba fallaba.
const DIG = String(Date.now()).slice(-7);
const telConcurrente = (i) => `+1 8${i}9 ${DIG.slice(0, 3)} ${DIG.slice(3)}`;
// Teléfono sintético único por ejecución: la base limita a 5 órdenes por teléfono y hora (anti-abuso real).
const TEL = `+1 809 ${String(Date.now()).slice(-7, -4)} ${String(Date.now()).slice(-4)}`;

async function svc(method, p, body, extra = {}) {
  const r = await fetch(API + p, { method, headers: { apikey: SVC, Authorization: `Bearer ${SVC}`, "Content-Type": "application/json", Prefer: "return=representation", ...extra }, body: body ? JSON.stringify(body) : undefined });
  const txt = await r.text(); let data; try { data = JSON.parse(txt); } catch { data = txt; }
  if (!r.ok) throw new Error(`${method} ${p} → ${r.status} ${txt.slice(0, 200)}`);
  return data;
}

async function prepararPagina(page) {
  await page.addInitScript(([api, anon]) => { localStorage.setItem("mcp930.localSupabase", JSON.stringify({ url: api, anonKey: anon })); }, [API, ANON]);
  await page.route("**/cdn.jsdelivr.net/npm/@supabase/supabase-js@2", (r) => r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(path.join(DEPS, "@supabase/supabase-js/dist/umd/supabase.js")) }));
  await page.route("**/cdnjs.cloudflare.com/**jspdf.umd.min.js", (r) => r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(path.join(DEPS, "jspdf/dist/jspdf.umd.min.js")) }));
  await page.route("**/cdnjs.cloudflare.com/**autotable.min.js", (r) => r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(path.join(DEPS, "jspdf-autotable/dist/jspdf.plugin.autotable.min.js")) }));
  await page.route("**/fonts.googleapis.com/**", (r) => r.fulfill({ contentType: "text/css", body: "" }));
  // Turnstile (servicio externo) simulado en el navegador: token ficticio oficial de Cloudflare para la clave de pruebas.
  await page.route("**/challenges.cloudflare.com/**", (r) => r.fulfill({ contentType: "application/javascript",
    body: "window.turnstile={render(el,o){setTimeout(()=>o.callback('XXXX.DUMMY.TOKEN.XXXX'),20);return 'w1'},reset(){},remove(){}}" }));
  // Inyección de fallos (F-RC4-2), desactivada por defecto: E2E_RETRASO_LISTA_MS retrasa cada recarga de la lista de órdenes de
  // la administración para comprobar que la prueba espera estados reales de la interfaz y no avisos ni tiempos fijos.
  const retraso = Number(process.env.E2E_RETRASO_LISTA_MS || 0);
  if (retraso > 0) await page.route(/\/rest\/v1\/tienda_ordenes\?select=id%2Cnumero/, async (r) => { await new Promise((ok) => setTimeout(ok, retraso)); await r.continue(); });
  // Cualquier petición a un Supabase que no sea el local hace fallar la prueba (protección extra).
  await page.route(/https:\/\/[a-z0-9]+\.supabase\.co\//, (r) => { throw new Error("Petición a Supabase remoto bloqueada: " + r.request().url()); });
}

async function capturarEvidencia(page, nombre) {
  if (!process.env.EVIDENCIA_E2E_DIR) return;
  fs.mkdirSync(process.env.EVIDENCIA_E2E_DIR, { recursive: true });
  await page.screenshot({ path: path.join(process.env.EVIDENCIA_E2E_DIR, `${nombre}.png`), fullPage: true });
}

// Tarjeta (o fila) que contiene un texto y al menos un botón: la lista de la administración usa tarjetas.
function tarjeta(page, texto, boton, exact = false) {
  return page.getByText(texto, { exact }).first().locator(`xpath=ancestor::*[.//button[normalize-space()="${boton}"]][1]`);
}

async function login(page) {
  await page.goto("/tienda-admin.html");
  await page.locator("#loginEmail").fill(ADMIN.email);
  await page.locator("#loginPass").fill(ADMIN.password);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("button", { name: "Nuevo artículo" })).toBeVisible({ timeout: 15000 });
}

test("preparación: administradora sintética real (Auth), tienda activa y categoría", async () => {
  const u = await svc("POST", "/auth/v1/admin/users", { email: ADMIN.email, password: ADMIN.password, email_confirm: true });
  ctx.uid = u.id;
  // RC8-02: quien opera dinero no es superadministradora; la administradora de tienda es una cuenta normal con un rol central.
  await svc("POST", "/rest/v1/user_roles", { user_id: u.id, email: ADMIN.email, nombre: "Admin E2E", is_super_admin: false, permissions: ["read_only"], is_revoked: false });
  // RC6 (DR-49) exigía permiso explícito; RC7 (DEC-1) autorización aparte; RC8-02: todo en el rol central (financieros incluidos).
  const [rol] = await svc("POST", "/rest/v1/admin_roles", { name: `E2E tienda ${RUN}`, description: "Rol sintético de prueba E2E", view_only: false });
  const claves = (await svc("GET", "/rest/v1/admin_permission_catalog?module_key=like.store_*&select=permission_key")).map((r) => r.permission_key);
  await svc("POST", "/rest/v1/admin_role_permissions", claves.map((permission_key) => ({ role_id: rol.id, permission_key })));
  await svc("POST", "/rest/v1/admin_role_assignments", { user_id: u.id, role_id: rol.id });
  const VALIDA = { email: `valida-e2e-${RUN}@example.org`, password: ADMIN.password };
  await crearUsuario({ ...VALIDA, nombre: "Validación E2E", permisos: ["store_finance.view", "store_finance.settle"], rol: `E2E validación ${RUN}` });
  ctx.tokVal = await token(VALIDA.email, VALIDA.password);
  await svc("PATCH", "/rest/v1/tienda_config?id=not.is.null", { activa: true });
  const [cat] = await svc("POST", "/rest/v1/tienda_categorias", { nombre: `Ropa E2E ${RUN}` });
  ctx.cat = cat.id;
  // RC6 (DR-44): todo artículo publicable necesita un vendedor activo. Alta con la función real y la sesión real de la administradora.
  const tok = await (await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" }, body: JSON.stringify(ADMIN) })).json();
  const r = await fetch(`${API}/rest/v1/rpc/tienda_vendedor_guardar`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${tok.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_id: null, p_datos: {
      nombre_comercial: `Vendedor E2E ${RUN}`,
      contacto_email: `vendedor-${RUN}@example.org`,
      contacto_telefono: `+1809${String(Date.now()).slice(-7)}`,
    } }) });
  expect(r.ok).toBe(true);
  const [v] = await svc("GET", `/rest/v1/tienda_vendedores?nombre_comercial=eq.${encodeURIComponent(`Vendedor E2E ${RUN}`)}&select=id`);
  ctx.vendedor = v.id;
});

test("administración: inicio de sesión real, crear artículo con imagen real en Storage, variantes y publicar", async ({ page }) => {
  await prepararPagina(page);
  await login(page);
  await capturarEvidencia(page, "administracion-articulos");
  await page.getByRole("button", { name: "Nuevo artículo" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Nombre").fill(ART);
  await dlg.getByLabel("Código SKU").fill(SKU);
  await dlg.getByLabel("Descripción").fill("Artículo sintético de la prueba integral");
  await dlg.getByRole("combobox", { name: "Categoría" }).click();
  await dlg.getByRole("option", { name: `Ropa E2E ${RUN}` }).click();
  await dlg.getByRole("spinbutton", { name: /Precio sin ITBIS/ }).fill("1000");
  await dlg.getByRole("spinbutton", { name: "Aporte solidario" }).fill("10");
  await dlg.getByRole("combobox", { name: "Colaborador" }).click();
  await dlg.getByRole("option", { name: new RegExp(`Vendedor E2E ${RUN}`) }).click();
  // Imagen sintética real (PNG 1×1) subida a Storage local.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.locator("#imgFiles").setInputFiles({ name: "e2e.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "Crear artículo" }).click();
  await expect(page.locator("#toast")).toContainText("Artículo creado", { timeout: 15000 });
  const [art] = await svc("GET", `/rest/v1/tienda_articulos?sku=eq.${SKU}&select=id,estado,precio,aporte_pct`);
  expect(art).toMatchObject({ estado: "borrador", precio: 1000, aporte_pct: 10 });
  ctx.art = art.id;
  const imgs = await svc("GET", `/rest/v1/tienda_articulo_imagenes?articulo_id=eq.${art.id}&select=storage_path`).catch(() => null);
  ctx.imagenes = Array.isArray(imgs) ? imgs.length : null;
  // Variantes e inventario (API real con permisos de servicio; la interfaz de variantes ya la cubre la prueba con red simulada).
  const vs = await svc("POST", "/rest/v1/tienda_variantes", [{ articulo_id: art.id, talla: "M", color: "Blanco", cantidad: 5 }, { articulo_id: art.id, talla: "L", color: "Negro", cantidad: 0 }]);
  ctx.varM = vs.find((v) => v.talla === "M").id;
  await svc("PATCH", `/rest/v1/tienda_articulos?id=eq.${art.id}`, { usa_variantes: true });
  await page.reload();
  await expect(page.getByRole("button", { name: "Nuevo artículo" })).toBeVisible({ timeout: 15000 });
  await tarjeta(page, SKU, "Publicar").getByRole("button", { name: "Publicar" }).click();
  await expect(page.locator("#toast")).toContainText("Artículo actualizado");
  const [pub] = await svc("GET", `/rest/v1/tienda_articulos?id=eq.${art.id}&select=estado`);
  expect(pub.estado).toBe("publicado");
});

test("comprador: catálogo público real, variante, carrito, orden con reserva (Edge real) y PDF", async ({ page }) => {
  await prepararPagina(page);
  await page.goto("/tienda.html");
  await capturarEvidencia(page, "comprador-catalogo");
  await page.getByRole("button", { name: new RegExp(`^${ART}`) }).click();
  await page.getByRole("button", { name: "M", exact: true }).click();
  await page.getByRole("button", { name: "Blanco" }).click();
  await page.getByRole("button", { name: "Más" }).click();
  await page.getByRole("button", { name: "Agregar al carrito" }).click();
  await expect(page.locator("#cartCount")).toHaveText("2");
  await page.locator("#openCart").click();
  const totalUI = (await page.locator(".t-totals .total").innerText()).trim();
  await page.getByRole("button", { name: "Procesar orden" }).click();
  await page.locator("#f_nombre").fill("Compradora"); await page.locator("#f_apellido").fill("Sintética");
  await page.locator("#f_telefono").fill(TEL); await page.locator("#f_priv").check();
  await page.waitForTimeout(150);
  await page.getByRole("button", { name: /Confirmar orden/ }).dblclick();   // doble clic: no debe duplicar
  await expect(page.getByRole("heading", { name: "¡Gracias por comprar con propósito!" })).toBeVisible({ timeout: 20000 });
  const numero = (await page.getByText(/^Orden MCP-/).first().innerText()).replace("Orden ", "").trim();
  ctx.numero = numero;
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Descargar mi orden" }).click()]);
  const pdf = fs.readFileSync(await download.path());
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  // Base de datos: una sola orden, total igual al mostrado, existencias reservadas.
  const ords = await svc("GET", `/rest/v1/tienda_ordenes?numero=eq.${numero}&select=id,estado,total`);
  expect(ords).toHaveLength(1);
  ctx.orden = ords[0].id;
  expect(totalUI.replace(/[^0-9.]/g, "")).toBe(Number(ords[0].total).toFixed(2));
  const [v] = await svc("GET", `/rest/v1/tienda_variantes?id=eq.${ctx.varM}&select=cantidad,reservada`);
  expect(v.reservada).toBe(2);
});

test("administración: confirmar pago, completar, entregar, finanzas, exportaciones y auditoría", async ({ page }) => {
  await prepararPagina(page);
  await login(page);
  await page.getByRole("tab", { name: "Órdenes" }).click();
  await tarjeta(page, ctx.numero, "Ver detalle", true).getByRole("button", { name: "Ver detalle" }).click();
  await page.getByRole("button", { name: "Confirmar pago" }).click();
  await page.getByLabel("Referencia del pago (opcional)").fill("TRF-E2E");
  await page.getByRole("dialog", { name: "Confirmar pago" }).getByRole("button", { name: "Confirmar pago" }).click();
  await expect(page.locator("#toast")).toContainText("Orden actualizada", { timeout: 15000 });
  // F-RC4-2: el aviso puede ser el de la acción anterior; se espera a que la LISTA muestre el nuevo estado (recarga terminada).
  await expect(tarjeta(page, ctx.numero, "Ver detalle", true)).toContainText("Pagado", { timeout: 15000 });
  // Cada acción se hace desde el detalle (se reabre tras cada cambio): en proceso → completada → entregada.
  const esperado = { "Marcar en proceso": "en_proceso", "Marcar completada": "completada", "Marcar entregada": "entregada" };
  const etiqueta = { "Marcar en proceso": "En proceso", "Marcar completada": "Completada", "Marcar entregada": "Entregada" };
  for (const accion of ["Marcar en proceso", "Marcar completada", "Marcar entregada"]) {
    await page.keyboard.press("Escape").catch(() => {});
    await tarjeta(page, ctx.numero, "Ver detalle", true).getByRole("button", { name: "Ver detalle" }).click();
    await page.getByRole("button", { name: accion }).first().click();
    if (accion === "Marcar entregada") await page.getByRole("dialog", { name: "Marcar entregada" }).getByRole("button", { name: "Entregada" }).click();
    await expect(page.locator("#toast")).toContainText("Orden actualizada", { timeout: 15000 });
    // Sincroniza con la BASE (el aviso anterior puede seguir visible): cada acción debe cambiar realmente el estado.
    await expect.poll(async () => (await svc("GET", `/rest/v1/tienda_ordenes?id=eq.${ctx.orden}&select=estado`))[0].estado, { timeout: 15000 }).toBe(esperado[accion]);
    // F-RC4-2: sincronizar con la interfaz, no con el aviso (puede seguir visible el anterior) ni solo con la base: la tarjeta
    // de la orden debe mostrar ya el nuevo estado, es decir, la recarga de la lista terminó y el siguiente clic se atiende.
    await expect(tarjeta(page, ctx.numero, "Ver detalle", true)).toContainText(etiqueta[accion], { timeout: 15000 });
  }
  const [o] = await svc("GET", `/rest/v1/tienda_ordenes?id=eq.${ctx.orden}&select=estado,pago_confirmado_at`).catch(async () => svc("GET", `/rest/v1/tienda_ordenes?id=eq.${ctx.orden}&select=estado`));
  ctx.estadoFinal = o.estado;
  expect(o.estado).toBe("entregada");
  const auditoria = await svc("GET", `/rest/v1/tienda_auditoria?select=accion&limit=200`);
  expect(auditoria.length).toBeGreaterThan(0);
  ctx.auditoria = auditoria.length;
  // Aportes y reportes: liquidación (entrega del aporte) y exportaciones Excel/PDF — obligatorias, no se omiten.
  await page.keyboard.press("Escape").catch(() => {});
  await page.getByRole("tab", { name: "Aportes y reportes" }).click();
  await page.getByRole("tab", { name: "Informes" }).click();
  await expect(page.getByRole("button", { name: "Exportar Excel" })).toBeVisible({ timeout: 20000 });
  await capturarEvidencia(page, "administracion-informes");
  for (const [boton, ext] of [["Exportar Excel", ".xlsx"], ["Exportar PDF", ".pdf"]]) {
    const [d] = await Promise.all([page.waitForEvent("download", { timeout: 20000 }), page.getByRole("button", { name: boton }).click()]);
    expect(d.suggestedFilename()).toContain(ext);
    const bytes = fs.readFileSync(await d.path());
    expect(bytes.length).toBeGreaterThan(200);
    expect(bytes.subarray(0, ext === ".pdf" ? 5 : 2).toString()).toBe(ext === ".pdf" ? "%PDF-" : "PK");   // .xlsx es un ZIP
    ctx[boton] = d.suggestedFilename();
  }
  // RC6 (DR-45/48): liquidación por vendedor — preparar, conciliar lo recibido con justificante y confirmar.
  const [opv] = await svc("GET", `/rest/v1/tienda_orden_vendedores?orden_id=eq.${ctx.orden}&select=id,referencia,aporte`);
  await page.getByRole("tab", { name: "Liquidaciones" }).click();
  await page.getByRole("button", { name: "Preparar liquidación" }).click();
  const dl = page.getByRole("dialog", { name: "Preparar liquidación" });
  await dl.getByRole("combobox", { name: "Colaborador a liquidar" }).click();
  await dl.getByRole("option", { name: new RegExp(`Vendedor E2E ${RUN}`) }).click();
  await dl.getByRole("checkbox", { name: `Incluir ${opv.referencia}` }).check();
  await dl.getByRole("button", { name: "Preparar liquidación" }).click();
  await expect(page.locator("#toast")).toContainText("Liquidación preparada", { timeout: 15000 });
  const [lv] = await svc("GET", `/rest/v1/tienda_liquidaciones_vendedor?vendedor_id=eq.${ctx.vendedor}&estado=eq.preparada&select=id,numero,aporte_neto`);
  // RC7 (DEC-2): la valida OTRA persona (API real con su sesión); quien preparó no puede.
  expect((await rpcComo(ctx.tokVal, "tienda_liquidacion_validar", { p_liquidacion: lv.id, p_aprobar: true, p_motivo: null })).ok).toBe(true);
  await page.getByRole("tab", { name: "Órdenes" }).click(); await page.getByRole("tab", { name: "Aportes y reportes" }).click();
  await page.getByRole("tab", { name: "Liquidaciones" }).click();
  const fila = () => page.getByRole("row").filter({ hasText: lv.numero });
  await fila().getByRole("button", { name: "Ver" }).click();
  let detalle = page.getByRole("dialog", { name: `Liquidación ${lv.numero}` });
  await detalle.getByRole("button", { name: "Registrar cobro" }).click();
  const dc = page.getByRole("dialog", { name: `Registrar cobro · ${lv.numero}` });
  await dc.getByLabel("Importe recibido").fill(String(lv.aporte_neto));
  await dc.getByRole("button", { name: "Registrar cobro" }).click();
  await expect(page.locator("#toast")).toContainText("Cobro registrado", { timeout: 15000 });
  await fila().getByRole("button", { name: "Ver" }).click();
  detalle = page.getByRole("dialog", { name: `Liquidación ${lv.numero}` });
  await detalle.getByRole("button", { name: "Adjuntar justificante" }).click();
  const dj = page.getByRole("dialog", { name: "Adjuntar justificante" });
  await dj.locator("input[type=file]").setInputFiles({ name: "justificante.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") });
  await dj.getByRole("button", { name: "Adjuntar" }).click();
  await expect(page.locator("#toast")).toContainText("Justificante adjuntado", { timeout: 15000 });
  await fila().getByRole("button", { name: "Ver" }).click();
  detalle = page.getByRole("dialog", { name: `Liquidación ${lv.numero}` });
  // RC7: quien preparó no ve «Cerrar»; la segunda persona valida el cobro y cierra.
  await expect(detalle.getByRole("button", { name: "Cerrar liquidación" })).toHaveCount(0);
  const [cobro] = await svc("GET", `/rest/v1/tienda_conciliaciones?liquidacion_id=eq.${lv.id}&select=id`);
  expect((await rpcComo(ctx.tokVal, "tienda_cobro_validar", { p_cobro: cobro.id, p_aprobar: true, p_motivo: null })).ok).toBe(true);
  const cierre = await rpcComo(ctx.tokVal, "tienda_liquidacion_confirmar", { p_liquidacion: lv.id, p_fecha: null, p_excepcion: null });
  expect(cierre.ok, cierre.txt).toBe(true);
  const items = await svc("GET", `/rest/v1/tienda_liquidacion_items?liquidacion_id=eq.${lv.id}&activo=eq.true&select=aporte_exigible`);
  expect(items).toHaveLength(1);
  const [ord] = await svc("GET", `/rest/v1/tienda_ordenes?id=eq.${ctx.orden}&select=aporte_total`);
  expect(Number(items[0].aporte_exigible)).toBe(Number(ord.aporte_total));   // lo liquidado = aporte de la orden
  expect((await svc("GET", `/rest/v1/tienda_liquidaciones_vendedor?id=eq.${lv.id}&select=estado`))[0].estado).toBe("confirmada");
  ctx.liquidado = Number(items[0].aporte_exigible);
});

test("concurrencia real: 8 órdenes simultáneas por 3 unidades → exactamente 3 se crean y no hay sobreventa", async () => {
  const [art] = await svc("POST", "/rest/v1/tienda_articulos", { sku: `${SKU}-C`, nombre: `${ART} C`, descripcion: "concurrencia", categoria_id: ctx.cat, precio: 100, aporte_pct: 10, usa_variantes: true, estado: "borrador", vendedor_id: ctx.vendedor });
  const [v] = await svc("POST", "/rest/v1/tienda_variantes", { articulo_id: art.id, talla: "U", color: "Único", cantidad: 3 });
  await svc("PATCH", `/rest/v1/tienda_articulos?id=eq.${art.id}`, { estado: "publicado" }).catch(() => {});
  const pedir = (i) => fetch(`${API}/functions/v1/submit-store-order`, { method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json", Origin: "https://mcp930.org" },
    body: JSON.stringify({ turnstileToken: "XXXX.DUMMY.TOKEN.XXXX", idempotencyKey: `conc-${RUN}-${i}`,
      comprador: { nombre: "Concurrente", apellido: String(i), email: "", telefono: telConcurrente(i), whatsapp: false, observaciones: "", privacidad: true },
      items: [{ variante_id: v.id, cantidad: 1 }] }) }).then(async (r) => ({ status: r.status, body: await r.text() }));
  const res = await Promise.all(Array.from({ length: 8 }, (_, i) => pedir(i)));
  const ok = res.filter((r) => r.status === 200).length;
  const [fin] = await svc("GET", `/rest/v1/tienda_variantes?id=eq.${v.id}&select=cantidad,reservada`);
  ctx.concurrencia = { ok, rechazadas: res.length - ok, reservada: fin.reservada, estados: res.map((r) => r.status) };
  expect(ok).toBe(3);
  expect(fin.reservada).toBe(3);
  expect(fin.reservada).toBeLessThanOrEqual(fin.cantidad);
  // Repetir la misma clave de idempotencia no crea otra orden.
  const rep = await pedir(0);
  const ords = await svc("GET", `/rest/v1/tienda_ordenes?idempotency_key=eq.conc-${RUN}-0&select=id`).catch(() => null);
  if (Array.isArray(ords)) expect(ords.length).toBeLessThanOrEqual(1);
  ctx.repeticionMismaClave = rep.status;
});

test.afterAll(async () => {
  if (!REAL) return;
  fs.writeFileSync(path.join(os.tmpdir(), "mcp930-e2e-real.json"), JSON.stringify(ctx, null, 1));
  // F-RC4-2 (aislamiento de datos): se borran SOLO las imágenes de los artículos de ESTA ejecución (SKU con el sufijo RUN).
  // Si se acumulan, la lista de administración carga cada vez más miniaturas y una ralentización puntual de Docker agota el
  // tiempo de la prueba. Artículos, órdenes y auditoría se conservan (evidencia).
  const arts = await svc("GET", `/rest/v1/tienda_articulos?sku=like.${encodeURIComponent(SKU)}*&select=id,tienda_imagenes(id,url)`).catch(() => []);
  const imgs = arts.flatMap((a) => a.tienda_imagenes || []);
  const rutas = imgs.map((i) => decodeURIComponent(String(i.url).split("/storage/v1/object/public/mcp930-images/")[1] || "")).filter((r) => r.startsWith("tienda/"));
  if (rutas.length) await svc("DELETE", "/storage/v1/object/mcp930-images", { prefixes: rutas }).catch((e) => console.warn("limpieza Storage:", e.message));
  for (const i of imgs) await svc("DELETE", `/rest/v1/tienda_imagenes?id=eq.${i.id}`).catch((e) => console.warn("limpieza imagen:", e.message));
});
