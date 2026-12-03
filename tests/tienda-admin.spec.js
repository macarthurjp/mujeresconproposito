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
  "store_finance.view", "store_finance.contributions", "store_finance.settle", "store_finance.export", "store_settings.recipients", "store_settings.params"];
const CONFIG = { id: true, activa: true, moneda: "DOP", simbolo: "RD$", itbis_pct_default: 18, mensaje_confirmacion: "Gracias" };
const CATS = [{ id: "c1", nombre: "Ropa", activa: true, orden: 0 }];
const ART = { id: "a1", sku: "CAM-001", nombre: "Camiseta", descripcion: "Algodón", categoria_id: "c1", precio: 1000, descuento_pct: 0, itbis_pct: 18, aporte_pct: 10, usa_variantes: false, estado: "borrador",
  tienda_variantes: [{ id: "v1", talla: "", color: "", cantidad: 5, reservada: 0 }], tienda_imagenes: [{ id: "i1", url: "data:image/gif;base64,R0lGODlhAQABAAAAACw=", orden: 0, principal: true }] };
const ORD = { id: "o1", numero: "MCP-2026-000001", nombre: "Ana", apellido: "Pérez", telefono: "+18095550100", estado: "recibida", estado_pago: "pendiente", total: 1180, created_at: "2026-12-02T10:00:00Z", reserva_vence_at: new Date(Date.now() + 30 * 3600000).toISOString() };
const ORD_DETAIL = { id: "o1", numero: ORD.numero, fecha: ORD.created_at, estado: "recibida", estado_pago: "pendiente", moneda: "DOP", comprador: { nombre: "Ana", apellido: "Pérez", email: "ana@example.com", telefono: "+18095550100", whatsapp: true },
  reserva_vence_at: ORD.reserva_vence_at, prorrogas: [], observaciones: null, subtotal: 1000, descuento_total: 0, itbis_total: 180, total: 1180, aporte_total: 100,
  lineas: [{ nombre: "Camiseta", talla: "", color: "", cantidad: 1, precio_unitario: 1000, descuento: 0, itbis: 180, total: 1180, aporte: 100 }] };

async function setup(page, opts = {}) {
  const { perms = ALL, superAdmin = false, revoked = false, loggedIn = true } = opts;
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
    if (path === "/rest/v1/tienda_articulos" && req.method() === "GET") return json([ART]);
    if (path === "/rest/v1/tienda_ordenes") {
      // F-RC4-2: opts.retrasoRecarga retrasa las recargas de la lista posteriores a la primera (la recarga tras una acción).
      log.cargasOrdenes = (log.cargasOrdenes || 0) + 1;
      if (opts.retrasoRecarga && log.cargasOrdenes > 1) await new Promise((r) => setTimeout(r, opts.retrasoRecarga));
      await json([opts.orden || ORD]);
      log.ordenesServidas = (log.ordenesServidas || 0) + 1;
      return;
    }
    if (path === "/rest/v1/tienda_notificaciones") return json([]);
    if (path === "/rest/v1/tienda_liquidaciones" || path === "/rest/v1/tienda_ajustes") return json([]);
    if (path === "/rest/v1/rpc/tienda_orden_admin") return json(opts.detail || ORD_DETAIL);
    if (path === "/rest/v1/rpc/tienda_reservas_resumen") return json({ reserva_horas: 72, activas: 3, proximas: 1, vencidas_sin_liberar: 0, expiradas: 2 });
    if (path === "/rest/v1/rpc/tienda_dashboard") return json({ ordenes: { total: 1, recibidas: 1, en_proceso: 0, completadas: 0, entregadas: 0, canceladas: 0 }, ventas_pagadas: 0, ventas_pendientes_pago: 1180, total_descuentos: 0, total_itbis: 180,
      aportes: { estimado: 100, confirmado: 0, pendiente_entrega: 0, entregado: 0, ajustes_por_reembolso: 0 } });
    if (path === "/rest/v1/rpc/tienda_reporte") { log.rpc.reporte = log.rpc.reporte || []; log.rpc.reporte.push(body); return json([{ numero: ORD.numero, fecha: ORD.created_at, comprador: "Ana Pérez", telefono: ORD.telefono, estado: "recibida", estado_pago: "pendiente", subtotal: 1000, descuento: 0, itbis: 180, total: 1180, aporte: 100, aporte_tipo: "estimado" }]); }
    if (path === "/rest/v1/rpc/tienda_aportes_pendientes") return json([]);
    if (path.startsWith("/rest/v1/rpc/")) { log.rpc[path.split("/").pop()] = body; return json(null); }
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
  await expect.poll(() => tabNames(page)).toEqual(["Artículos", "Órdenes"]);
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
  await expect(page.locator("#toast")).toContainText("Artículo creado");
  const art = log.writes.find((w) => w.path.endsWith("/tienda_articulos") && w.method === "POST");
  expect(art.body).toMatchObject({ sku: "TAZ-1", precio: 500, aporte_pct: 10, estado: "borrador" });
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
