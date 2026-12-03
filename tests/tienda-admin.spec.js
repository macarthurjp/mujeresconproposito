const os = require("os");
const path = require("path");
const { test, expect } = require("@playwright/test");
const fs = require("fs");

const API = "http://127.0.0.1:54321";
const DEPS = path.join(process.env.DEPS_WEB || path.join(os.homedir(), ".cache", "mcp930-test-deps"), "node_modules"); // bash tests/preparar-deps-web.sh
const SB_JS = process.env.SB_JS || path.join(DEPS, "@supabase/supabase-js/dist/umd/supabase.js");
const PDF_LIBS = process.env.PDF_LIBS_DIR || DEPS;
const UID = "99999999-9999-9999-9999-999999999999";
const ALL = ["store_articles.view", "store_articles.create", "store_articles.edit", "store_articles.delete", "store_articles.publish",
  "store_orders.view", "store_orders.status", "store_orders.confirm_payment", "store_orders.cancel", "store_orders.deliver",
  "store_finance.view", "store_finance.contributions", "store_finance.settle", "store_finance.export", "store_settings.recipients", "store_settings.params",
  "store_vendors.view", "store_vendors.manage", "store_finance.refund", "store_finance.prepare", "store_finance.receipts", "store_finance.adjust"];
const FIN_ALL = ["adjust", "contributions", "export", "prepare", "receipts", "refund", "settle", "view"];
const VENDEDORES = [{ id: "vd1", codigo: "V0001", nombre: "Taller Ana", activo: true }, { id: "vd2", codigo: "V0002", nombre: "Cerámica Luz", activo: true }];
const CONFIG = { id: true, activa: true, moneda: "DOP", simbolo: "RD$", itbis_pct_default: 18, mensaje_confirmacion: "Gracias" };
const CATS = [{ id: "c1", nombre: "Ropa", activa: true, orden: 0 }];
const ART = { id: "a1", vendedor_id: "vd1", sku: "CAM-001", nombre: "Camiseta", descripcion: "Algodón", categoria_id: "c1", precio: 1000, descuento_pct: 0, itbis_pct: 18, aporte_pct: 10, usa_variantes: false, estado: "borrador",
  tienda_variantes: [{ id: "v1", talla: "", color: "", cantidad: 5, reservada: 0 }], tienda_imagenes: [{ id: "i1", url: "data:image/gif;base64,R0lGODlhAQABAAAAACw=", orden: 0, principal: true }] };
const ORD = { id: "o1", numero: "MCP-2026-000001", nombre: "Ana", apellido: "Pérez", telefono: "+18095550100", estado: "recibida", estado_pago: "pendiente", total: 1180, created_at: "2026-12-02T10:00:00Z", reserva_vence_at: new Date(Date.now() + 30 * 3600000).toISOString() };
const ORD_DETAIL = { id: "o1", numero: ORD.numero, fecha: ORD.created_at, estado: "recibida", estado_pago: "pendiente", moneda: "DOP", comprador: { nombre: "Ana", apellido: "Pérez", email: "ana@example.com", telefono: "+18095550100", whatsapp: true },
  reserva_vence_at: ORD.reserva_vence_at, prorrogas: [], observaciones: null, subtotal: 1000, descuento_total: 0, itbis_total: 180, total: 1180, aporte_total: 100,
  lineas: [{ nombre: "Camiseta", talla: "", color: "", cantidad: 1, precio_unitario: 1000, descuento: 0, itbis: 180, total: 1180, aporte: 100 }] };

async function setup(page, opts = {}) {
  const { perms = ALL, superAdmin = false, revoked = false, loggedIn = true, fin = FIN_ALL } = opts;
  const log = { rpc: {}, writes: [] };
  await page.addInitScript(([api, uid, loggedIn]) => {
    localStorage.setItem("mcp930.localSupabase", JSON.stringify({ url: api, anonKey: "test-anon" }));
    if (loggedIn) localStorage.setItem("sb-127-auth-token", JSON.stringify({ access_token: "tok", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: uid, email: "admin@x.org", aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01" } }));
  }, [API, UID, loggedIn]);
  await page.route("**/cdn.jsdelivr.net/npm/@supabase/supabase-js@2", (r) => r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(SB_JS) }));
  await page.route("**/cdnjs.cloudflare.com/**jspdf.umd.min.js", (r) => r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(`${PDF_LIBS}/jspdf/dist/jspdf.umd.min.js`) }));
  await page.route("**/cdnjs.cloudflare.com/**autotable.min.js", (r) => r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(`${PDF_LIBS}/jspdf-autotable/dist/jspdf.plugin.autotable.min.js`) }));
  await page.route("**/fonts.googleapis.com/**", (r) => r.fulfill({ contentType: "text/css", body: "" }));
  await page.route(`${API}/**`, async (route) => {
    const req = route.request(); const url = new URL(req.url()); const path = url.pathname;
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const json = (b, s = 200) => route.fulfill({ status: s, headers: cors, contentType: "application/json", body: JSON.stringify(b) });
    let body = {}; try { body = req.postData() ? JSON.parse(req.postData()) : {}; } catch { /* subidas de archivos (multipart) */ }
    const single = req.headers().accept && req.headers().accept.includes("vnd.pgrst.object");
    if (path === "/auth/v1/user") return json({ id: UID, email: "admin@x.org", aud: "authenticated" });
    if (path === "/auth/v1/token") return json({ access_token: "tok", refresh_token: "r", token_type: "bearer", expires_in: 3600, user: { id: UID, email: "admin@x.org" } });
    if (path === "/rest/v1/user_roles") return json({ is_super_admin: superAdmin, is_revoked: revoked });
    if (path === "/rest/v1/rpc/admin_current_module_permissions") return json(perms.map((p) => ({ permission_key: p, allowed: true })));
    if (path === "/rest/v1/tienda_config" && req.method() === "GET") return json(single ? CONFIG : [CONFIG]);
    if (path === "/rest/v1/tienda_categorias") return json(CATS);
    if (path === "/rest/v1/tienda_articulos" && req.method() === "GET") return json(opts.articulos || [ART]);
    if (path === "/rest/v1/tienda_ordenes") {
      // F-RC4-2: opts.retrasoRecarga retrasa las recargas de la lista posteriores a la primera (la recarga tras una acción).
      log.cargasOrdenes = (log.cargasOrdenes || 0) + 1;
      if (opts.retrasoRecarga && log.cargasOrdenes > 1) await new Promise((r) => setTimeout(r, opts.retrasoRecarga));
      await json([opts.orden || ORD]);
      log.ordenesServidas = (log.ordenesServidas || 0) + 1;
      return;
    }
    if (path === "/rest/v1/tienda_notificaciones") return json(opts.avisos || []);
    if (path === "/rest/v1/tienda_liquidaciones" || path === "/rest/v1/tienda_ajustes") return json([]);
    // RC6
    if (path === "/rest/v1/rpc/tienda_mis_permisos_financieros") return json({ superadministrador: superAdmin, explicitos: fin });
    if (path === "/rest/v1/rpc/tienda_vendedores_opciones") return json(VENDEDORES);
    if (path === "/rest/v1/rpc/tienda_articulos_sin_vendedor") return json(opts.sinVendedor || []);
    if (path === "/rest/v1/rpc/tienda_liquidables") { log.rpc.tienda_liquidables = body; return json(opts.liquidables || []); }
    if (path === "/rest/v1/tienda_vendedores" && req.method() === "GET") return json(opts.vendedoresTabla || []);
    if (path === "/rest/v1/tienda_liquidaciones_vendedor" && req.method() === "GET") return json(opts.liquidaciones || []);
    // RC7: el panel lee las liquidaciones (saldo, cobros, regularizaciones, responsables) con una sola RPC.
    if (path === "/rest/v1/rpc/tienda_liquidaciones_admin") return json(opts.liquidaciones || []);
    if (path === "/functions/v1/send-store-notifications") { (log.avisos = log.avisos || []).push(body); return json({ ok: true, sent: 0, failed: 0 }); }
    if (path === "/rest/v1/tienda_ajustes_vendedor" && req.method() === "GET") return json([]);
    if (path === "/rest/v1/tienda_justificantes" && req.method() === "GET") return json(opts.justificantes || []);
    if (path === "/rest/v1/rpc/tienda_orden_admin") return json(opts.detail || ORD_DETAIL);
    if (path === "/rest/v1/rpc/tienda_reservas_resumen") return json({ reserva_horas: 72, activas: 3, proximas: 1, vencidas_sin_liberar: 0, expiradas: 2 });
    if (path === "/rest/v1/rpc/tienda_dashboard") return json({ ordenes: { total: 1, recibidas: 1, en_proceso: 0, completadas: 0, entregadas: 0, canceladas: 0 }, ventas_pagadas: 0, ventas_pendientes_pago: 1180, total_descuentos: 0, total_itbis: 180,
      aportes: { estimado: 100, confirmado: 0, pendiente_entrega: 0, entregado: 0, ajustes_por_reembolso: 0 } });
    if (path === "/rest/v1/rpc/tienda_reporte") { log.rpc.reporte = log.rpc.reporte || []; log.rpc.reporte.push(body); return json([{ numero: ORD.numero, fecha: ORD.created_at, comprador: opts.comprador || "Ana Pérez", telefono: ORD.telefono, estado: "recibida", estado_pago: "pendiente", subtotal: 1000, descuento: 0, itbis: 180, total: 1180, aporte: 100, aporte_tipo: "estimado" }]); }
    if (path === "/rest/v1/rpc/tienda_aportes_pendientes") return json([]);
    if (path.startsWith("/rest/v1/rpc/")) { const fn = path.split("/").pop(); log.rpc[fn] = body; (log.calls = log.calls || []).push(fn); return json(opts.rpcResult && opts.rpcResult[fn] !== undefined ? opts.rpcResult[fn] : null); }
    if (opts.failInsert && path === "/rest/v1/tienda_articulos" && req.method() === "POST") return json({ code: "XX000", message: "boom" }, 500);
    if (req.method() !== "GET") { log.writes.push({ method: req.method(), path, body }); return json(body, 201); }
    return json([]);
  });
  return log;
}

const tabNames = (page) => page.locator("#tabs .ta-tab").allTextContents();

test("sin sesión se muestra el acceso y no el panel", async ({ page }) => {
  await setup(page, { loggedIn: false });
  await page.goto("/tienda-admin.html");
  await expect(page.getByRole("heading", { name: "Acceso privado" })).toBeVisible();
  await expect(page.locator("#app")).toBeHidden();
});

test("un rol sin permisos de tienda ve el aviso de acceso denegado", async ({ page }) => {
  await setup(page, { perms: [] });
  await page.goto("/tienda-admin.html");
  await expect(page.locator("#denied")).toBeVisible();
  await expect(page.locator("#tabs .ta-tab")).toHaveCount(0);
});

test("las pestañas dependen de los permisos del rol", async ({ page }) => {
  await setup(page, { perms: ["store_articles.view", "store_orders.view"] });
  await page.goto("/tienda-admin.html");
  // RC7 (DEC-4): quien consulta pedidos ve también la pestaña «Avisos» (historial de notificaciones).
  await expect.poll(() => tabNames(page)).toEqual(["Artículos", "Órdenes", "Avisos"]);
  // Solo lectura: sin botón de crear ni de publicar.
  await expect(page.getByRole("button", { name: "Nuevo artículo" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Publicar" })).toHaveCount(0);
});

test("un usuario revocado no entra aunque tenga sesión", async ({ page }) => {
  await setup(page, { revoked: true });
  await page.goto("/tienda-admin.html");
  await expect(page.getByRole("heading", { name: "Acceso privado" })).toBeVisible();
});

test("crear artículo valida los campos y guarda como borrador", async ({ page }) => {
  const log = await setup(page);
  await page.goto("/tienda-admin.html");
  await page.getByRole("button", { name: "Nuevo artículo" }).click();
  await page.getByRole("button", { name: "Crear artículo" }).click();
  await expect(page.locator(".t-error:visible")).toContainText("El nombre es obligatorio");
  expect(log.writes).toHaveLength(0);
  const dlg = page.getByRole("dialog");
  await dlg.locator("label:has-text('Nombre') input").fill("Taza");
  await dlg.locator("label:has-text('SKU') input").fill("TAZ-1");
  await dlg.locator("label:has-text('Descripción') textarea").fill("Taza solidaria");
  await dlg.locator("label:has-text('Categoría') select").selectOption("c1");
  await dlg.locator("label:has-text('Precio unitario') input").fill("500");
  await dlg.locator("label:has-text('Aporte a la comunidad') input").fill("10");
  await page.getByRole("button", { name: "Crear artículo" }).click();
  await expect(page.locator(".t-error:visible")).toContainText("Elige el vendedor del artículo");
  expect(log.writes).toHaveLength(0);
  await dlg.getByLabel("Vendedor").selectOption("vd2");
  await page.getByRole("button", { name: "Crear artículo" }).click();
  await expect(page.locator("#toast")).toContainText("Artículo creado");
  const art = log.writes.find((w) => w.path.endsWith("/tienda_articulos") && w.method === "POST");
  expect(art.body).toMatchObject({ sku: "TAZ-1", precio: 500, aporte_pct: 10, estado: "borrador", vendedor_id: "vd2" });
});

test("rechaza aporte en 0 y archivos que no son imagen", async ({ page }) => {
  await setup(page);
  await page.goto("/tienda-admin.html");
  await page.getByRole("button", { name: "Nuevo artículo" }).click();
  await page.locator("#imgFiles").setInputFiles({ name: "x.pdf", mimeType: "application/pdf", buffer: Buffer.from("x") });
  await expect(page.locator(".t-error:visible")).toContainText("solo se admiten JPG, PNG o WebP");
  await page.getByRole("dialog").locator("label:has-text('Aporte a la comunidad') input").fill("0");
  await page.getByRole("button", { name: "Crear artículo" }).click();
  await expect(page.locator(".t-error:visible")).toContainText("aporte debe ser mayor que 0");
});

test("publicar desde la lista envía solo el cambio de estado", async ({ page }) => {
  const log = await setup(page);
  await page.goto("/tienda-admin.html");
  await page.getByRole("button", { name: "Publicar" }).click();
  await expect(page.locator("#toast")).toContainText("Artículo actualizado");
  const w = log.writes.find((x) => x.method === "PATCH" && x.path.endsWith("/tienda_articulos"));
  expect(w.body).toEqual({ estado: "publicado" });
});

test("confirmar pago pide referencia y llama a la función del servidor", async ({ page }) => {
  const log = await setup(page);
  await page.goto("/tienda-admin.html");
  await page.getByRole("tab", { name: "Órdenes" }).click();
  await page.getByRole("button", { name: "Ver detalle" }).click();
  await expect(page.getByRole("dialog", { name: /Orden MCP-2026-000001/ })).toBeVisible();
  await page.getByRole("button", { name: "Confirmar pago" }).click();
  await page.getByLabel("Referencia del pago (opcional)").fill("TRF-889");
  await page.getByRole("dialog", { name: "Confirmar pago" }).getByRole("button", { name: "Confirmar pago" }).click();
  await expect(page.locator("#toast")).toContainText("Orden actualizada");
  expect(log.rpc.tienda_confirmar_pago).toEqual({ p_orden: "o1", p_referencia: "TRF-889" });
});

test("F-RC4-2: «Orden actualizada» solo aparece cuando la lista ya se recargó y el siguiente «Ver detalle» responde", async ({ page }) => {
  // Antes: el aviso salía ANTES de recargar la lista y el clic siguiente se descartaba en silencio (protección de doble clic).
  const log = await setup(page, { retrasoRecarga: 1500 });
  await page.goto("/tienda-admin.html");
  await page.getByRole("tab", { name: "Órdenes" }).click();
  await page.getByRole("button", { name: "Ver detalle" }).click();
  await page.getByRole("button", { name: "Marcar en proceso" }).click();
  await expect(page.locator("#toast")).toContainText("Orden actualizada", { timeout: 5000 });
  expect(log.ordenesServidas).toBeGreaterThanOrEqual(2);   // la recarga ya se había servido cuando apareció el aviso
  await page.getByRole("button", { name: "Ver detalle" }).click();
  await expect(page.getByRole("dialog", { name: `Orden ${ORD.numero}` })).toBeVisible({ timeout: 1000 });
});

test("cancelar exige un motivo y sin permiso no aparece el botón", async ({ page }) => {
  const log = await setup(page);
  await page.goto("/tienda-admin.html");
  await page.getByRole("tab", { name: "Órdenes" }).click();
  await page.getByRole("button", { name: "Ver detalle" }).click();
  await page.getByRole("button", { name: "Cancelar orden" }).click();
  await page.getByRole("dialog", { name: "Cancelar orden" }).getByRole("button", { name: "Cancelar orden" }).click();
  await expect(page.locator(".t-error:visible")).toContainText("Motivo: campo obligatorio");
  expect(log.rpc.tienda_cancelar_orden).toBeUndefined();
});

test("sin permiso de cancelar o confirmar no hay botones sensibles", async ({ page }) => {
  await setup(page, { perms: ["store_orders.view"] });
  await page.goto("/tienda-admin.html");
  await page.getByRole("button", { name: "Ver detalle" }).click();
  await expect(page.getByRole("button", { name: "Descargar PDF" })).toBeVisible();
  for (const n of ["Confirmar pago", "Cancelar orden", "Marcar en proceso", "Reembolsar"]) await expect(page.getByRole("button", { name: n })).toHaveCount(0);
});

test("exportar solo aparece con el permiso y pide los datos como exportación", async ({ page }) => {
  const log = await setup(page);
  await page.goto("/tienda-admin.html");
  await page.getByRole("tab", { name: "Aportes y reportes" }).click();
  await expect(page.getByText("Aporte estimado (sin pagar)")).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Exportar Excel" }).click()]);
  await expect(page.locator("#toast")).toContainText("Exportación lista");
  expect(log.rpc.reporte.some((b) => b.p_para_exportar === true)).toBe(true);
  expect(dl.suggestedFilename()).toMatch(/^tienda-solidaria-\d{4}-\d{2}-\d{2}\.xlsx$/);
  const path = await dl.path(); const buf = fs.readFileSync(path);
  expect(buf.slice(0, 2).toString()).toBe("PK"); // un .xlsx real es un zip
  expect(buf.length).toBeGreaterThan(1000);
});

test("sin permiso de exportar no hay botones de exportación", async ({ page }) => {
  await setup(page, { perms: ["store_finance.view"] });
  await page.goto("/tienda-admin.html");
  await expect(page.getByText("Aporte estimado (sin pagar)")).toBeVisible();
  await expect(page.getByRole("button", { name: /Exportar/ })).toHaveCount(0);
});

test("la pantalla de administración es usable en móvil", async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto("/tienda-admin.html");
  await expect(page.getByRole("button", { name: "Nuevo artículo" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test("reservas: indicadores, tiempo restante y prórroga con motivo (llama a la función del servidor)", async ({ page }) => {
  const log = await setup(page);
  await page.goto("/tienda-admin.html");
  await page.getByRole("tab", { name: "Órdenes" }).click();
  await expect(page.getByText("Reservas activas: 3")).toBeVisible();
  await expect(page.getByText("Por vencer (24 h): 1")).toBeVisible();
  await expect(page.getByText("Expiradas: 2")).toBeVisible();
  await expect(page.locator(".reserva").first()).toContainText("restan 29 h");
  await page.getByRole("button", { name: "Ver detalle" }).click();
  await expect(page.getByRole("heading", { name: "Reserva de inventario" })).toBeVisible();
  await page.getByRole("button", { name: "Prorrogar reserva" }).click();
  await page.getByLabel("Horas a añadir (1 a 720)").fill("48");
  await page.getByLabel("Motivo de la prórroga").fill("La compradora confirmó que paga el viernes");
  await page.getByRole("dialog", { name: "Prorrogar reserva" }).getByRole("button", { name: "Prorrogar" }).click();
  await expect(page.locator("#toast")).toContainText("Orden actualizada");
  expect(log.rpc.tienda_prorrogar_reserva).toEqual({ p_orden: "o1", p_horas: 48, p_motivo: "La compradora confirmó que paga el viernes" });
});

test("reservas: sin permiso de estados no hay prórroga; una orden expirada no ofrece pagar ni prorrogar", async ({ page }) => {
  await setup(page, { perms: ["store_orders.view", "store_orders.confirm_payment"] });
  await page.goto("/tienda-admin.html");
  await page.getByRole("tab", { name: "Órdenes" }).click();
  await page.getByRole("button", { name: "Ver detalle" }).click();
  await expect(page.getByRole("button", { name: "Prorrogar reserva" })).toHaveCount(0);
});

test("reservas: orden expirada muestra el aviso y ninguna acción de cobro ni prórroga", async ({ page }) => {
  const exp = { ...ORD, estado: "expirada", expirada_at: "2026-12-05T10:00:00Z", reserva_vence_at: "2026-12-05T09:00:00Z" };
  await setup(page, { orden: exp, detail: { ...ORD_DETAIL, estado: "expirada", expirada_at: exp.expirada_at, reserva_vence_at: exp.reserva_vence_at } });
  await page.goto("/tienda-admin.html");
  await page.getByRole("tab", { name: "Órdenes" }).click();
  await expect(page.getByText("inventario liberado").first()).toBeVisible();
  await page.getByRole("button", { name: "Ver detalle" }).click();
  await expect(page.getByText("debe generar una orden nueva")).toBeVisible();
  for (const n of ["Confirmar pago", "Prorrogar reserva", "Cancelar orden", "Marcar en proceso"]) await expect(page.getByRole("button", { name: n })).toHaveCount(0);
});

test("configuración: la duración de la reserva se guarda como número", async ({ page }) => {
  const log = await setup(page);
  await page.goto("/tienda-admin.html");
  await page.getByRole("tab", { name: "Configuración" }).click();
  await page.getByLabel("Duración de la reserva (horas)").fill("48");
  await page.getByRole("button", { name: "Guardar parámetros" }).click();
  await expect(page.locator("#toast")).toContainText("Parámetros guardados");
  const w = log.writes.find((x) => x.method === "PATCH" && x.path.endsWith("/tienda_config"));
  expect(w.body.reserva_horas).toBe(48);
});

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
async function llenarArticuloConImagen(page) {
  await page.goto("/tienda-admin.html");
  await page.getByRole("button", { name: "Nuevo artículo" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.locator("label:has-text('Nombre') input").fill("Taza");
  await dlg.locator("label:has-text('SKU') input").fill("TAZ-9");
  await dlg.locator("label:has-text('Descripción') textarea").fill("Taza solidaria");
  await dlg.locator("label:has-text('Categoría') select").selectOption("c1");
  await dlg.locator("label:has-text('Precio unitario') input").fill("500");
  await dlg.locator("label:has-text('Aporte a la comunidad') input").fill("10");
  await dlg.getByLabel("Vendedor").selectOption("vd1");
  await page.locator("#imgFiles").setInputFiles({ name: "t.png", mimeType: "image/png", buffer: PNG });
}

test("imágenes: si el guardado falla, las imágenes ya subidas se borran de Storage (sin huérfanos)", async ({ page }) => {
  const log = await setup(page, { failInsert: true });
  await llenarArticuloConImagen(page);
  await page.getByRole("button", { name: "Crear artículo" }).click();
  await expect.poll(() => log.writes.filter((w) => w.method === "DELETE" && w.path.includes("/storage/v1/object/mcp930-images")).length).toBeGreaterThan(0);
  const subida = log.writes.find((w) => w.method === "POST" && w.path.includes("/storage/v1/object/mcp930-images/tienda/"));
  expect(subida).toBeTruthy();
  expect(log.writes.some((w) => w.path.endsWith("/tienda_imagenes"))).toBe(false);
});

test("imágenes: un guardado correcto NO borra las imágenes que acaba de subir", async ({ page }) => {
  const log = await setup(page);
  await llenarArticuloConImagen(page);
  await page.getByRole("button", { name: "Crear artículo" }).click();
  await expect(page.locator("#toast")).toContainText("Artículo creado");
  expect(log.writes.some((w) => w.path.endsWith("/tienda_imagenes") && w.method === "POST")).toBe(true);
  expect(log.writes.some((w) => w.method === "DELETE" && w.path.includes("/storage/v1/object/"))).toBe(false);
});

// ======================================================================================================
// RC6 · vendedores, operaciones por vendedor, reembolsos, liquidaciones, conciliación y exportaciones
// ======================================================================================================
const OPA = { id: "opA", referencia: "MCP-2026-000001-V0001", vendedor_id: "vd1", vendedor_nombre: "Taller Ana", legado: false, estado: "entregada", estado_pago: "pagado", total: 1180, aporte: 100, exigible: 100, liquidacion: null, liquidada_rc5: false, reembolsos: [] };
const OPB = { id: "opB", referencia: "MCP-2026-000001-V0002", vendedor_id: "vd2", vendedor_nombre: "Cerámica Luz", legado: false, estado: "recibida", estado_pago: "pendiente", total: 590, aporte: 50, exigible: 0, liquidacion: null, liquidada_rc5: false, reembolsos: [] };
const MULTI = { ...ORD_DETAIL, estado: "en_proceso", estado_pago: "parcial", total: 1770, aporte_total: 150, operaciones: [OPA, OPB],
  lineas: [{ id: "l1", orden_vendedor_id: "opA", nombre: "Camiseta", talla: "", color: "", cantidad: 2, cantidad_reembolsada: 0, precio_unitario: 500, descuento: 0, itbis: 180, total: 1180, reemb_total: 0, aporte: 100 },
    { id: "l2", orden_vendedor_id: "opB", nombre: "Taza", talla: "", color: "", cantidad: 1, cantidad_reembolsada: 0, precio_unitario: 500, descuento: 0, itbis: 90, total: 590, reemb_total: 0, aporte: 50 }] };
const opCard = (page, ref) => page.getByRole("region", { name: `Operación ${ref}` });
async function abrirMulti(page, opts = {}) {
  const log = await setup(page, { detail: MULTI, ...opts });
  await page.goto("/tienda-admin.html");
  await page.getByRole("tab", { name: "Órdenes" }).click();
  await page.getByRole("button", { name: "Ver detalle" }).click();
  await expect(page.getByRole("dialog", { name: /Orden MCP-2026-000001/ })).toBeVisible();
  return log;
}

test("RC6: pedido con dos vendedores → una tarjeta por operación y el pago se confirma SOLO en la operación elegida", async ({ page }) => {
  const log = await abrirMulti(page);
  await expect(page.getByText("2 vendedores").first()).toBeVisible();
  await expect(opCard(page, OPA.referencia)).toContainText("Taller Ana");
  await expect(opCard(page, OPB.referencia)).toContainText("Cerámica Luz");
  // A está pagada y entregada: sin «Confirmar pago»; B pendiente: sí, y sin «Reembolsar».
  await expect(opCard(page, OPA.referencia).getByRole("button", { name: "Confirmar pago" })).toHaveCount(0);
  await expect(opCard(page, OPB.referencia).getByRole("button", { name: "Reembolsar" })).toHaveCount(0);
  await opCard(page, OPB.referencia).getByRole("button", { name: "Confirmar pago" }).click();
  await page.getByLabel("Referencia del pago (opcional)").fill("TRF-B-1");
  await page.getByRole("dialog", { name: "Confirmar pago" }).getByRole("button", { name: "Confirmar pago" }).click();
  await expect(page.locator("#toast")).toContainText("Orden actualizada");
  expect(log.rpc.tienda_op_confirmar_pago).toEqual({ p_operacion: "opB", p_referencia: "TRF-B-1" });
  expect(log.rpc.tienda_confirmar_pago).toBeUndefined();   // nunca la función del pedido completo
});

test("RC6: reembolso parcial por unidades de una línea → tienda_reembolsar con línea, cantidad y tratamiento", async ({ page }) => {
  const log = await abrirMulti(page);
  await opCard(page, OPA.referencia).getByRole("button", { name: "Reembolsar" }).click();
  const dlg = page.getByRole("dialog", { name: `Reembolso · ${OPA.referencia}` });
  await dlg.getByLabel("Reembolso de Camiseta").selectOption("unidades");
  await dlg.getByLabel("Cantidad o importe de Camiseta").fill("1");
  await dlg.getByLabel("Inventario de Camiseta").selectOption("devolucion_reponer");
  await dlg.getByRole("button", { name: "Registrar reembolso" }).click();
  await expect(dlg.locator(".t-error")).toContainText("mínimo 5 caracteres");
  expect(log.rpc.tienda_reembolsar).toBeUndefined();
  await dlg.getByLabel("Motivo (mínimo 5 caracteres)").fill("Talla equivocada, devuelve una unidad");
  await dlg.getByRole("button", { name: "Registrar reembolso" }).click();
  await expect(page.locator("#toast")).toContainText("Orden actualizada");
  expect(log.rpc.tienda_reembolsar).toMatchObject({ p_operacion: "opA", p_lineas: [{ linea_id: "l1", cantidad: 1, tratamiento: "devolucion_reponer" }], p_motivo: "Talla equivocada, devuelve una unidad", p_excepcion: null });
});

test("RC6: reembolso por importe y total; un importe 0 no llega al servidor", async ({ page }) => {
  const log = await abrirMulti(page);
  await opCard(page, OPA.referencia).getByRole("button", { name: "Reembolsar" }).click();
  const dlg = page.getByRole("dialog", { name: `Reembolso · ${OPA.referencia}` });
  await dlg.getByLabel("Reembolso de Camiseta").selectOption("importe");
  await dlg.getByLabel("Motivo (mínimo 5 caracteres)").fill("Compensación por retraso");
  await dlg.getByRole("button", { name: "Registrar reembolso" }).click();
  await expect(dlg.locator(".t-error")).toContainText("mayor que 0");
  await dlg.getByLabel("Cantidad o importe de Camiseta").fill("150.50");
  await dlg.getByRole("button", { name: "Registrar reembolso" }).click();
  await expect(page.locator("#toast")).toContainText("Orden actualizada");
  expect(log.rpc.tienda_reembolsar.p_lineas).toEqual([{ linea_id: "l1", importe: 150.5, tratamiento: "sin_devolucion" }]);
  // Total de la operación.
  await page.getByRole("button", { name: "Ver detalle" }).click();
  await opCard(page, OPA.referencia).getByRole("button", { name: "Reembolsar" }).click();
  const dlg2 = page.getByRole("dialog", { name: `Reembolso · ${OPA.referencia}` });
  await dlg2.getByLabel("Tipo de reembolso").selectOption("total");
  await dlg2.getByLabel("Inventario", { exact: true }).selectOption("defectuoso");
  await dlg2.getByLabel("Motivo (mínimo 5 caracteres)").fill("Producto defectuoso");
  await dlg2.getByRole("button", { name: "Registrar reembolso" }).click();
  await expect(page.locator("#toast")).toContainText("Orden actualizada");
  expect(log.rpc.tienda_reembolsar_total).toMatchObject({ p_operacion: "opA", p_tratamiento: "defectuoso", p_motivo: "Producto defectuoso" });
});

test("RC6 (DR-49): sin store_finance.refund explícito (y sin ser superadministrador) no hay «Reembolsar»", async ({ page }) => {
  await abrirMulti(page, { fin: ["view"] });
  await expect(page.getByRole("button", { name: "Reembolsar" })).toHaveCount(0);
});

// RC7 (DEC-1) sustituye DR-49: el superadministrador ya no actúa con motivo excepcional. Sin autorización financiera no hay
// «Reembolsar» (ni campo de motivo); con ella, el reembolso se envía sin p_excepcion.
test("RC7 (DEC-1): superadministrador sin autorización financiera → sin «Reembolsar» ni intervención excepcional", async ({ page }) => {
  await abrirMulti(page, { superAdmin: true, fin: [], perms: ALL.filter((k) => !["store_orders.confirm_payment", "store_finance.refund", "store_finance.prepare", "store_finance.settle", "store_finance.receipts", "store_finance.export"].includes(k)) });
  await expect(opCard(page, OPA.referencia).getByRole("button", { name: "Reembolsar" })).toHaveCount(0);
  await expect(opCard(page, OPB.referencia).getByRole("button", { name: "Confirmar pago" })).toHaveCount(0);
  await expect(page.getByText(/intervención excepcional/)).toHaveCount(0);
});

test("RC7 (DEC-1): superadministrador CON autorización financiera reembolsa sin motivo excepcional", async ({ page }) => {
  const log = await abrirMulti(page, { superAdmin: true, fin: ["refund"] });
  await opCard(page, OPA.referencia).getByRole("button", { name: "Reembolsar" }).click();
  const dlg = page.getByRole("dialog", { name: `Reembolso · ${OPA.referencia}` });
  await dlg.getByLabel("Tipo de reembolso").selectOption("total");
  await dlg.getByLabel("Motivo (mínimo 5 caracteres)").fill("Error de cobro duplicado");
  await expect(dlg.getByLabel(/intervención excepcional/)).toHaveCount(0);
  await dlg.getByRole("button", { name: "Registrar reembolso" }).click();
  await expect(page.locator("#toast")).toContainText("Orden actualizada");
  expect(log.rpc.tienda_reembolsar_total.p_excepcion ?? null).toBeNull();
  await expect.poll(() => (log.avisos || []).length).toBeGreaterThan(0);   // DEC-4: se pide enviar los avisos registrados
});

test("RC6: cancelar una operación pendiente no toca la otra", async ({ page }) => {
  const log = await abrirMulti(page);
  await expect(opCard(page, OPA.referencia).getByRole("button", { name: "Cancelar operación" })).toHaveCount(0);
  await opCard(page, OPB.referencia).getByRole("button", { name: "Cancelar operación" }).click();
  await page.getByRole("dialog", { name: "Cancelar operación" }).getByLabel("Motivo").fill("El comprador ya no la quiere");
  await page.getByRole("dialog", { name: "Cancelar operación" }).getByRole("button", { name: "Cancelar operación" }).click();
  await expect(page.locator("#toast")).toContainText("Orden actualizada");
  expect(log.rpc.tienda_op_cancelar).toEqual({ p_operacion: "opB", p_motivo: "El comprador ya no la quiere" });
});

test("RC6: cerrar un diálogo con × no deja la pantalla bloqueada (las acciones siguientes responden)", async ({ page }) => {
  const log = await abrirMulti(page);
  await opCard(page, OPB.referencia).getByRole("button", { name: "Confirmar pago" }).click();
  await page.getByRole("dialog", { name: "Confirmar pago" }).getByRole("button", { name: "Cerrar" }).click();
  await opCard(page, OPB.referencia).getByRole("button", { name: "Marcar en proceso" }).click();
  await expect(page.locator("#toast")).toContainText("Orden actualizada");
  expect(log.rpc.tienda_op_cambiar_estado).toEqual({ p_operacion: "opB", p_estado: "en_proceso" });
});

test("RC6: artículos sin vendedor → aviso y asignación con motivo", async ({ page }) => {
  const log = await setup(page, { articulos: [{ ...ART, vendedor_id: null }], sinVendedor: [{ id: "a1", sku: "CAM-001", nombre: "Camiseta", estado: "borrador", ventas: 3 }] });
  await page.goto("/tienda-admin.html");
  await expect(page.getByText("1 artículo no tiene vendedor asignado")).toBeVisible();
  await page.getByRole("button", { name: "Revisar y asignar" }).click();
  await page.getByRole("dialog", { name: "Artículos sin vendedor" }).getByRole("button", { name: "Asignar" }).click();
  const d = page.getByRole("dialog", { name: "Asignar vendedor · Camiseta" });
  await d.getByLabel("Vendedor").selectOption("vd2");
  await d.getByLabel("Motivo").fill("Pieza confeccionada por Cerámica Luz");
  await d.getByRole("button", { name: "Asignar" }).click();
  await expect(page.locator("#toast")).toContainText("Vendedor asignado");
  expect(log.rpc.tienda_asignar_vendedor_articulo).toEqual({ p_articulo: "a1", p_vendedor: "vd2", p_motivo: "Pieza confeccionada por Cerámica Luz" });
});

test("RC6: pestaña Vendedores → alta (solo campos con dato) y desactivación con motivo", async ({ page }) => {
  const log = await setup(page, { vendedoresTabla: [{ id: "vd1", codigo: "V0001", nombre_comercial: "Taller Ana", pais: "DO", moneda: "DOP", frecuencia_liquidacion: "mensual", activo: true }] });
  await page.goto("/tienda-admin.html");
  await page.getByRole("tab", { name: "Vendedores" }).click();
  await expect(page.getByText("V0001 · DO · DOP · liquidación mensual")).toBeVisible();
  await page.getByRole("button", { name: "Nuevo vendedor" }).click();
  const d = page.getByRole("dialog", { name: "Nuevo vendedor" });
  await d.getByRole("button", { name: "Crear vendedor" }).click();
  await expect(d.locator(".t-error")).toContainText("nombre comercial es obligatorio");
  await d.getByLabel("Nombre comercial (público)").fill("Cerámica Luz");
  await d.getByLabel("Instrucciones de pago").fill("Transferencia a la cuenta 123");
  await d.getByRole("button", { name: "Crear vendedor" }).click();
  await expect(page.locator("#toast")).toContainText("Vendedor creado");
  expect(log.rpc.tienda_vendedor_guardar).toEqual({ p_id: null, p_datos: { nombre_comercial: "Cerámica Luz", instrucciones_pago: "Transferencia a la cuenta 123", pais: "DO", moneda: "DOP", frecuencia_liquidacion: "a_demanda" } });
  await page.getByRole("button", { name: "Desactivar" }).click();
  const x = page.getByRole("dialog", { name: "Desactivar Taller Ana" });
  await x.getByRole("button", { name: "Desactivar" }).click();
  await expect(x.locator(".t-error")).toContainText("Motivo: campo obligatorio");
  await x.getByLabel("Motivo").fill("Fin del acuerdo");
  await x.getByRole("button", { name: "Desactivar" }).click();
  await expect(page.locator("#toast")).toContainText("Vendedor actualizado");
  expect(log.rpc.tienda_vendedor_activar).toEqual({ p_id: "vd1", p_activo: false, p_motivo: "Fin del acuerdo" });
});

test("RC6: solo con store_vendors.view la ficha es de lectura y no hay alta ni desactivación", async ({ page }) => {
  await setup(page, { perms: ["store_vendors.view"], vendedoresTabla: [{ id: "vd1", codigo: "V0001", nombre_comercial: "Taller Ana", pais: "DO", moneda: "DOP", frecuencia_liquidacion: "mensual", activo: true }] });
  await page.goto("/tienda-admin.html");
  await expect.poll(() => tabNames(page)).toEqual(["Vendedores"]);
  await expect(page.getByRole("button", { name: "Nuevo vendedor" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Desactivar" })).toHaveCount(0);
  await page.getByRole("button", { name: "Ver" }).click();
  await expect(page.getByRole("dialog").getByLabel("Nombre comercial (público)")).toBeDisabled();
});

// RC7: liquidaciones tal como las devuelve tienda_liquidaciones_admin (saldo, cobros y responsables calculados en el servidor).
const OTRA = "11111111-1111-1111-1111-111111111111";
const SALDO0 = { esperado: 80, validado: 0, en_validacion: 0, regularizado: 0, pendiente: 80, exceso: 0, exceso_tratado: 0, exceso_pendiente: 0, comisiones_dop: 0, elegible_cierre: false };
const LIQ = { id: "lq1", numero: "LIQ-V0001-000001", vendedor_id: "vd1", vendedor: "Taller Ana", codigo: "V0001", estado: "validada", aporte_bruto: 100, ajustes_aplicados: 20, aporte_neto: 80,
  preparada_at: "2026-12-04T10:00:00Z", preparada_por: OTRA, preparada_por_nombre: "Tesorería A", validada_por: UID, validada_por_nombre: "Tesorería B", validada_at: "2026-12-04T11:00:00Z",
  doble_validacion: true, saldo: SALDO0, operaciones: [{ referencia: "MCP-2026-000001-V0001", aporte_exigible: 100, vigente: true }], cobros: [], regularizaciones: [] };

test("RC6: preparar liquidación por vendedor con las operaciones elegidas (nunca tienda_liquidar)", async ({ page }) => {
  const log = await setup(page, { liquidables: [{ id: "opA", referencia: OPA.referencia, pedido: ORD.numero, entregada_at: "2026-12-03T10:00:00Z", total: 1180, aporte: 100, exigible: 100 }] });
  await page.goto("/tienda-admin.html");
  await page.getByRole("tab", { name: "Aportes y reportes" }).click();
  await page.getByLabel("Vendedor a liquidar").selectOption("vd1");
  await expect(page.getByRole("checkbox", { name: `Incluir ${OPA.referencia}` })).toBeVisible();
  expect(log.rpc.tienda_liquidables).toEqual({ p_vendedor: "vd1" });
  await page.getByRole("checkbox", { name: `Incluir ${OPA.referencia}` }).check();
  await page.getByRole("button", { name: "Preparar liquidación" }).click();
  await page.getByRole("dialog", { name: "Preparar liquidación" }).getByRole("button", { name: "Preparar" }).click();
  await expect(page.locator("#toast")).toContainText("pendiente de validación por otra persona");
  expect(log.rpc.tienda_liquidacion_preparar).toEqual({ p_vendedor: "vd1", p_operaciones: ["opA"], p_desde: null, p_hasta: null, p_notas: null, p_excepcion: null });
  expect(log.calls).not.toContain("tienda_liquidar");
});

// RC6 registraba la conciliación sobre una liquidación preparada y la confirmaba con cualquier diferencia. RC7 (DEC-2/DEC-3):
// cobro sobre una liquidación VALIDADA y cierre solo cuando el servidor la marca como lista. RC8-01: sin moneda ni tipo de cambio.
test("RC8: cobro en la moneda única (sin tipo de cambio); «Cerrar» por otra persona que quien preparó", async ({ page }) => {
  const log = await setup(page, { liquidaciones: [{ ...LIQ, moneda: "DOP" }] });
  await page.goto("/tienda-admin.html");
  await page.getByRole("tab", { name: "Aportes y reportes" }).click();
  const row = page.getByLabel(`Liquidación ${LIQ.numero}`);
  await expect(row).toContainText("Esperado RD$ 80.00");
  await expect(row).toContainText("Preparó Tesorería A");
  await row.getByRole("button", { name: "Registrar cobro" }).click();
  const d = page.getByRole("dialog", { name: `Registrar cobro · ${LIQ.numero}` });
  await expect(d.getByLabel("Moneda recibida")).toHaveCount(0);                                   // RC8-01: sin otra moneda
  await expect(d.getByLabel(/Tipo de cambio/)).toHaveCount(0);
  await d.getByRole("button", { name: "Registrar cobro" }).click();
  await expect(d.locator(".t-error")).toContainText("obligatorio");
  await d.getByLabel("Importe recibido").fill("80");
  await d.getByLabel("Comisión bancaria (opcional)").fill("1.50");
  await d.getByRole("button", { name: "Registrar cobro" }).click();
  await expect(page.locator("#toast")).toContainText("Cobro registrado");
  expect(log.rpc.tienda_conciliacion_registrar.p_datos).toMatchObject({ importe_bruto: "80", comision: "1.50", metodo: "transferencia" });
  expect(log.rpc.tienda_conciliacion_registrar.p_datos.moneda).toBeUndefined();
  expect(log.rpc.tienda_conciliacion_registrar.p_datos.tipo_cambio).toBeUndefined();
  await page.getByLabel(`Liquidación ${LIQ.numero}`).getByRole("button", { name: "Cerrar liquidación" }).click();
  await page.getByRole("dialog", { name: `Cerrar ${LIQ.numero}` }).getByRole("button", { name: "Cerrar liquidación" }).click();
  await expect(page.locator("#toast")).toContainText("Liquidación cerrada");
  expect(log.rpc.tienda_liquidacion_confirmar).toMatchObject({ p_liquidacion: "lq1", p_excepcion: null });
});

test("RC8-06: ajuste «Aplicar crédito a favor del vendedor» con el crédito disponible a la vista", async ({ page }) => {
  const log = await setup(page, { liquidaciones: [{ ...LIQ, saldo: { ...SALDO0, credito_disponible: 30 } }] });
  await page.goto("/tienda-admin.html");
  await page.getByRole("tab", { name: "Aportes y reportes" }).click();
  await expect(page.getByLabel(`Liquidación ${LIQ.numero}`)).toContainText("crédito a favor disponible RD$ 30.00");
  await page.getByLabel(`Liquidación ${LIQ.numero}`).getByRole("button", { name: "Proponer regularización" }).click();
  const d = page.getByRole("dialog", { name: `Regularización · ${LIQ.numero}` });
  await d.getByLabel("Tipo").selectOption("credito_aplicado");
  await d.getByLabel("Importe").fill("30");
  await d.getByLabel(/Justificación/).fill("Crédito por el reembolso del pedido anterior");
  await d.getByRole("button", { name: "Proponer" }).click();
  await expect(page.locator("#toast")).toContainText("Regularización propuesta");
  expect(log.rpc.tienda_regularizacion_proponer).toMatchObject({ p_liquidacion: "lq1", p_tipo: "credito_aplicado", p_importe: 30 });
});

test("RC8-01: configuración con moneda DOP/EUR; el cambio se explica si hay pendientes", async ({ page }) => {
  const log = await setup(page, { rpcResult: { tienda_monedas_resumen: { activa: "DOP", historicas: [{ moneda: "DOP", pedidos: 3 }], cambio_permitido: false, pendientes: { pedidos_sin_pagar: 2, liquidaciones_abiertas: 1 } } } });
  await page.goto("/tienda-admin.html");
  await page.getByRole("tab", { name: "Configuración" }).click();
  const sel = page.getByLabel("Moneda de la tienda");
  await expect(sel).toHaveValue("DOP");
  await expect(page.getByText(/2 pedidos sin pagar, 1 liquidaciones abiertas/)).toBeVisible();
  await expect(page.getByRole("option", { name: /EUR/ })).toHaveCount(1);
  await sel.selectOption("EUR");
  await page.getByRole("button", { name: "Guardar parámetros" }).click();
  await expect.poll(() => (log.writes || []).some((w) => JSON.stringify(w).includes('"moneda":"EUR"'))).toBe(true);
});

test("RC7 (DEC-2): quien preparó no ve «Validar» ni «Cerrar»; otra persona valida y valida cobros ajenos", async ({ page }) => {
  const mia = { ...LIQ, id: "lq2", numero: "LIQ-V0001-000002", estado: "preparada", preparada_por: UID, validada_por: null, validada_por_nombre: null };
  const ajena = { ...LIQ, id: "lq3", numero: "LIQ-V0001-000003", estado: "preparada", validada_por: null, validada_por_nombre: null };
  const cobro = { id: "c1", fecha: "2026-12-04", metodo: "transferencia", referencia_bancaria: "TRF-1", moneda: "DOP", importe_bruto: 80, comision: 0, comision_moneda: "DOP",
    tipo_cambio: 1, equivalente_dop: 80, estado: "registrada", created_by: OTRA, registrado_por_nombre: "Tesorería A", justificantes: [{ id: "j1", nombre: "extracto.pdf", mime: "application/pdf" }] };
  const conCobro = { ...LIQ, id: "lq4", numero: "LIQ-V0001-000004", cobros: [cobro, { ...cobro, id: "c2", referencia_bancaria: "TRF-2", created_by: UID, registrado_por_nombre: "yo" }] };
  const log = await setup(page, { liquidaciones: [mia, ajena, conCobro] });
  await page.goto("/tienda-admin.html");
  await page.getByRole("tab", { name: "Aportes y reportes" }).click();
  const rMia = page.getByLabel(`Liquidación ${mia.numero}`);
  await expect(rMia.getByRole("button", { name: "Validar" })).toHaveCount(0);
  await expect(rMia).toContainText("debe validarla otra persona");
  await page.getByLabel(`Liquidación ${ajena.numero}`).getByRole("button", { name: "Validar", exact: true }).click();
  await page.getByRole("dialog", { name: `Validar ${ajena.numero}` }).getByRole("button", { name: "Validar" }).click();
  await expect(page.locator("#toast")).toContainText("Liquidación validada");
  expect(log.rpc.tienda_liquidacion_validar).toEqual({ p_liquidacion: "lq3", p_aprobar: true, p_motivo: null });
  const rCobro = page.getByLabel(`Liquidación ${conCobro.numero}`);
  await expect(rCobro.getByRole("button", { name: "Validar cobro" })).toHaveCount(1);          // solo el registrado por otra persona
  await rCobro.getByRole("button", { name: "Validar cobro" }).click();
  await expect(page.locator("#toast")).toContainText("Cobro validado");
  expect(log.rpc.tienda_cobro_validar).toEqual({ p_cobro: "c1", p_aprobar: true, p_motivo: null });
});

test("RC6/RC7: sin prepare/settle explícitos no hay acciones de liquidación (solo consulta)", async ({ page }) => {
  await setup(page, { fin: ["view", "contributions"], liquidaciones: [LIQ, { ...LIQ, id: "lq9", numero: "LIQ-V0001-000009", estado: "preparada" }] });
  await page.goto("/tienda-admin.html");
  await page.getByRole("tab", { name: "Aportes y reportes" }).click();
  await expect(page.getByLabel(`Liquidación ${LIQ.numero}`)).toBeVisible();
  for (const n of ["Registrar cobro", "Cerrar liquidación", "Validar", "Devolver para corrección", "Proponer regularización", "Descartar", "Preparar liquidación", "Registrar conciliación", "Confirmar"]) await expect(page.getByRole("button", { name: n, exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Vendedor a liquidar")).toHaveCount(0);
});

test("RC7 (DEC-4): «Avisos» muestra el historial; reenvío con motivo, reintento de fallidos y «aceptada» ≠ «entregada»", async ({ page }) => {
  const base = { tipo: "vendedor", intentos: 1, financiero: false, reenvio_de: null, proveedor_id: null, ultimo_error: null, enviada_at: null };
  const avisos = [
    { ...base, id: "n1", created_at: "2026-12-05T10:00:00Z", evento: "pedido_nuevo", destinatario: "taller@example.org", estado: "enviada", enviada_at: "2026-12-05T10:00:05Z", datos: { operacion: "MCP-2026-000001-V0001" } },
    { ...base, id: "n2", created_at: "2026-12-05T11:00:00Z", evento: "pago_registrado", destinatario: "taller@example.org", estado: "fallida", ultimo_error: "Brevo 401", datos: { operacion: "MCP-2026-000001-V0001" } },
    { ...base, id: "n3", created_at: "2026-12-05T12:00:00Z", evento: "pedido_nuevo", destinatario: "", estado: "omitida", intentos: 0, ultimo_error: "El vendedor no tiene correo", datos: { operacion: "MCP-2026-000001-V0002" } },
  ];
  const log = await setup(page, { avisos });
  await page.goto("/tienda-admin.html");
  await page.getByRole("tab", { name: "Avisos" }).click();
  await expect(page.getByText("Aceptada por Brevo", { exact: true })).toBeVisible();
  await expect(page.getByText("Omitida · contacto manual")).toBeVisible();
  await expect(page.getByText(/no confirma la entrega/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Reintentar" })).toHaveCount(1);          // solo el fallido
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.locator("#toast")).toContainText("Reintento solicitado");
  expect(log.rpc.tienda_notificacion_reintentar).toEqual({ p_id: "n2" });
  await page.getByRole("button", { name: "Reenviar" }).first().click();
  const d = page.getByRole("dialog", { name: "Reenviar aviso al vendedor" });
  await d.getByRole("button", { name: "Reenviar" }).click();
  await expect(d.locator(".t-error")).toContainText("obligatorio");
  await d.getByLabel("Motivo (mínimo 10 caracteres)").fill("El vendedor no encuentra el correo");
  await d.getByRole("button", { name: "Reenviar" }).click();
  await expect(page.locator("#toast")).toContainText("Reenvío solicitado");
  expect(log.rpc.tienda_notificacion_reenviar).toEqual({ p_id: "n1", p_motivo: "El vendedor no encuentra el correo" });
  expect((log.avisos || []).every((b) => b.pendientes === true)).toBe(true);
});

test("RC7 (DEC-4): sin permiso de estados no hay reintento ni reenvío de avisos de pedido", async ({ page }) => {
  await setup(page, { perms: ["store_orders.view"], fin: [], avisos: [{ id: "n2", tipo: "vendedor", evento: "pago_registrado", destinatario: "t@example.org", estado: "fallida", intentos: 1, financiero: false, created_at: "2026-12-05T11:00:00Z", datos: {} }] });
  await page.goto("/tienda-admin.html");
  await page.getByRole("tab", { name: "Avisos" }).click();
  await expect(page.getByText("Fallida", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reintentar" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reenviar" })).toHaveCount(0);
});

// Lector mínimo de .xlsx (zip): devuelve el texto de todas las entradas XML.
function xlsxText(buf) {
  const zlib = require("zlib");
  let eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const n = buf.readUInt16LE(eocd + 10); let off = buf.readUInt32LE(eocd + 16); let out = "";
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(off + 10), csize = buf.readUInt32LE(off + 20), nlen = buf.readUInt16LE(off + 28), xlen = buf.readUInt16LE(off + 30), clen = buf.readUInt16LE(off + 32), local = buf.readUInt32LE(off + 42);
    const lnlen = buf.readUInt16LE(local + 26), lxlen = buf.readUInt16LE(local + 28);
    const data = buf.slice(local + 30 + lnlen + lxlen, local + 30 + lnlen + lxlen + csize);
    out += (method === 8 ? zlib.inflateRawSync(data) : data).toString("utf8");
    off += 46 + nlen + xlen + clen;
  }
  return out;
}

test("RC6 (§24): la exportación a Excel neutraliza fórmulas inyectadas en textos", async ({ page }) => {
  await setup(page, { comprador: "=HYPERLINK(\"http://evil.test\",\"x\")" });
  await page.goto("/tienda-admin.html");
  await page.getByRole("tab", { name: "Aportes y reportes" }).click();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Exportar Excel" }).click()]);
  const xml = xlsxText(fs.readFileSync(await dl.path()));
  expect(xml).toContain("'=HYPERLINK");
  expect(xml).not.toMatch(/<f>/);   // ninguna celda con fórmula
});

test("RC6: el informe se elige por tipo y la exportación pide ese tipo", async ({ page }) => {
  const log = await setup(page);
  await page.goto("/tienda-admin.html");
  await page.getByRole("tab", { name: "Aportes y reportes" }).click();
  await page.getByLabel("Tipo de informe").selectOption("liquidaciones");
  await expect(page.getByRole("heading", { name: "Liquidaciones", exact: true }).first()).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Exportar Excel" }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^tienda-solidaria-liquidaciones-\d{4}-\d{2}-\d{2}\.xlsx$/);
  expect(log.rpc.reporte.at(-1)).toMatchObject({ p_tipo: "liquidaciones", p_para_exportar: true });
});

test("RC6 (§34): un informe lento que termina tras cambiar de pestaña no sobrescribe «Órdenes» (turno de pintado)", async ({ page }) => {
  // Defecto hallado en el E2E real RC6: «Aportes y reportes» tardaba, la persona pasaba a «Órdenes» y, al terminar, el panel de
  // finanzas reemplazaba la lista de órdenes (pestaña «Órdenes» marcada con contenido de otra; «Ver detalle» desaparecía).
  await setup(page);
  let soltar; const retenido = new Promise((ok) => { soltar = ok; });
  await page.route("**/rest/v1/rpc/tienda_reporte", async (r) => { await retenido; await r.fallback(); });
  await page.goto("/tienda-admin.html");
  await page.getByRole("tab", { name: "Aportes y reportes" }).click();
  await page.getByRole("tab", { name: "Órdenes" }).click();
  await expect(page.getByRole("button", { name: "Ver detalle" })).toBeVisible();
  const respuesta = page.waitForResponse("**/rest/v1/rpc/tienda_reporte");
  soltar();
  await respuesta;
  await page.evaluate(() => new Promise((ok) => setTimeout(ok, 300)));   // deja terminar el render tardío (aserción negativa)
  await expect(page.getByRole("button", { name: "Ver detalle" })).toBeVisible();
  await expect(page.locator("#panel")).not.toContainText("Aportes a la comunidad");
});
