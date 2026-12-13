const os = require("os");
const path = require("path");
const { test, expect } = require("@playwright/test");
const fs = require("fs");

const API = "http://127.0.0.1:54321";
const DEPS = path.join(process.env.DEPS_WEB || path.join(os.homedir(), ".cache", "mcp930-test-deps"), "node_modules"); // bash tests/preparar-deps-web.sh
const PDF_LIBS = process.env.PDF_LIBS_DIR || DEPS;
const V = { m: "55555555-5555-5555-5555-000000000001", l: "55555555-5555-5555-5555-000000000002", taza: "55555555-5555-5555-5555-000000000003" };

const CONFIG = {
  activa: true, moneda: "DOP", simbolo: "RD$", contacto_email: "tienda@mcp930.org", contacto_telefono: "+1 809 555 0100",
  mensaje_confirmacion: "¡Gracias por comprar con propósito!\n\nHemos recibido tu orden correctamente. Nuestro equipo se pondrá en contacto contigo para coordinar la forma de pago y la entrega de tus artículos.\n\nCada compra contribuye al crecimiento de nuestra comunidad.",
  categorias: [{ id: "c1", nombre: "Ropa" }, { id: "c2", nombre: "Hogar" }],
};
const CATALOG = [
  { id: "a1", vendedor: { id: "vd1", codigo: "V0001", nombre: "Taller Ana" }, nombre: "Camiseta", descripcion: "Camiseta de algodón", categoria_id: "c1", precio: 1000, descuento_pct: 10, itbis_pct: 18, agotado: false, usa_variantes: true,
    imagenes: [{ url: "data:image/gif;base64,R0lGODlhAQABAAAAACw=", principal: true }],
    variantes: [{ id: V.m, talla: "M", color: "Blanco", disponible: 10 }, { id: V.l, talla: "L", color: "Negro", disponible: 2 }] },
  { id: "a2", vendedor: { id: "vd2", codigo: "V0002", nombre: "Cerámica Luz" }, nombre: "Taza solidaria", descripcion: "Taza", categoria_id: "c2", precio: 500, descuento_pct: 0, itbis_pct: 18, agotado: false, usa_variantes: false,
    imagenes: [{ url: "data:image/gif;base64,R0lGODlhAQABAAAAACw=", principal: true }], variantes: [{ id: V.taza, talla: "", color: "", disponible: 5 }] },
  { id: "a3", vendedor: { id: "vd1", codigo: "V0001", nombre: "Taller Ana" }, nombre: "Bolsa", descripcion: "Bolsa de tela", categoria_id: "c2", precio: 300, descuento_pct: 0, itbis_pct: 18, agotado: true, usa_variantes: false,
    imagenes: [{ url: "data:image/gif;base64,R0lGODlhAQABAAAAACw=", principal: true }], variantes: [{ id: "55555555-5555-5555-5555-000000000009", talla: "", color: "", disponible: 0 }] },
];
const ORDER = {
  numero: "MCP-2026-000123", fecha: "2026-12-02T10:00:00Z", estado: "recibida", estado_pago: "pendiente", moneda: "DOP",
  comprador: { nombre: "Ana", apellido: "Pérez", email: null, telefono: "+1 809 555 0100", whatsapp: true }, observaciones: null,
  subtotal: 2000, descuento_total: 200, itbis_total: 324, total: 2124,
  lineas: [{ nombre: "Camiseta", sku: "CAM-001", talla: "M", color: "Blanco", cantidad: 2, precio_unitario: 1000, descuento_pct: 10, descuento: 200, itbis_pct: 18, itbis: 324, total: 2124 }],
};
const TOKEN = "a".repeat(64);
const TOKEN_MULTI = "c".repeat(64);
// RC6: pedido con dos colaboradores tal como lo devuelve tienda_orden_publica (sin aportes ni datos internos).
const ORDER_MULTI = { ...ORDER, numero: "MCP-2026-000124", subtotal: 2500, itbis_total: 414, total: 2714,
  lineas: [{ ...ORDER.lineas[0], operacion: "MCP-2026-000124-V0001", vendedor: "Taller Ana" },
    { nombre: "Taza solidaria", sku: "TAZ-1", talla: "", color: "", cantidad: 1, precio_unitario: 500, descuento_pct: 0, descuento: 0, itbis_pct: 18, itbis: 90, total: 590, operacion: "MCP-2026-000124-V0002", vendedor: "Cerámica Luz" }],
  operaciones: [{ referencia: "MCP-2026-000124-V0001", vendedor: "Taller Ana", telefono: "+1 809 222 0001", instrucciones_pago: "Transferencia cuenta A", estado: "recibida", estado_pago: "pendiente", subtotal: 2000, descuento: 200, itbis: 324, total: 2124 },
    { referencia: "MCP-2026-000124-V0002", vendedor: "Cerámica Luz", telefono: null, instrucciones_pago: null, estado: "recibida", estado_pago: "pendiente", subtotal: 500, descuento: 0, itbis: 90, total: 590 }] };

async function setup(page, opts = {}) {
  const calls = { orders: [], rpc: [] };
  await page.addInitScript((api) => { localStorage.setItem("mcp930.localSupabase", JSON.stringify({ url: api, anonKey: "test-anon" })); }, API);
  await page.route("**/challenges.cloudflare.com/**", (route) => route.fulfill({ contentType: "application/javascript",
    body: "window.turnstile={render(el,o){window.__tsCb=o.callback;setTimeout(()=>o.callback('tok-ok'),20);return 'w1'},reset(){setTimeout(()=>window.__tsCb('tok-nuevo'),20)}}" }));
  await page.route("**/cdnjs.cloudflare.com/**jspdf.umd.min.js", (r) => r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(`${PDF_LIBS}/jspdf/dist/jspdf.umd.min.js`) }));
  await page.route("**/cdnjs.cloudflare.com/**autotable.min.js", (r) => r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(`${PDF_LIBS}/jspdf-autotable/dist/jspdf.plugin.autotable.min.js`) }));
  await page.route("**/fonts.googleapis.com/**", (r) => r.fulfill({ contentType: "text/css", body: "" }));
  await page.route(`${API}/**`, async (route) => {
    const url = route.request().url();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const json = (body, status = 200) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });
    const body = route.request().postData() ? JSON.parse(route.request().postData()) : {};
    if (url.endsWith("/rpc/tienda_publica_config")) return json({ ...CONFIG, activa: opts.activa !== false });
    if (url.endsWith("/rpc/tienda_catalogo")) return json(opts.catalog || CATALOG);
    if (url.endsWith("/rpc/tienda_orden_publica")) { calls.rpc.push(body); return json(body.p_token === TOKEN && body.p_numero === ORDER.numero ? ORDER : body.p_token === TOKEN_MULTI && body.p_numero === ORDER_MULTI.numero ? ORDER_MULTI : null); }
    if (url.endsWith("/functions/v1/submit-store-order")) {
      calls.orders.push(body);
      if (opts.failFirst && calls.orders.length === 1) return json({ ok: false, error: "No hay existencias suficientes de «Camiseta»." }, 400);
      await new Promise((r) => setTimeout(r, opts.delay || 0));
      if (opts.multi) return json({ ok: true, orden: { numero: ORDER_MULTI.numero, token: TOKEN_MULTI, total: 2714, moneda: "DOP" }, operaciones: ORDER_MULTI.operaciones.map((o) => ({ referencia: o.referencia, vendedor: o.vendedor, total: o.total })), duplicada: false, notificationsSent: true });
      return json({ ok: true, orden: { numero: ORDER.numero, token: TOKEN, total: 2124, moneda: "DOP" }, duplicada: false, notificationsSent: true });
    }
    return json({}, 404);
  });
  return calls;
}

async function addCamiseta(page) {
  await page.getByRole("button", { name: /^Camiseta/ }).click();
  await page.getByRole("button", { name: "M", exact: true }).click();
  await page.getByRole("button", { name: "Blanco" }).click();
  await page.getByRole("button", { name: "Más" }).click();
  await page.getByRole("button", { name: "Agregar al carrito" }).click();
}

test("la tienda cerrada muestra un aviso y no el catálogo", async ({ page }) => {
  await setup(page, { activa: false });
  await page.goto("/tienda.html");
  await expect(page.getByRole("heading", { name: "La tienda no está disponible por ahora" })).toBeVisible();
  await expect(page.locator("#productGrid .t-card")).toHaveCount(0);
});

test("catálogo: búsqueda, categorías, descuento y artículo agotado", async ({ page }) => {
  await setup(page);
  await page.goto("/tienda.html");
  await expect(page.locator("#productGrid .t-card")).toHaveCount(3);
  await expect(page.locator('#productGrid [role="img"][aria-label*="imagen no disponible"]').first()).toBeVisible(); // una imagen de 1×1 no se presenta como fotografía
  await expect(page.getByRole("button", { name: /^Camiseta/ })).toContainText("-10%");
  await expect(page.getByRole("button", { name: /^Camiseta/ })).toContainText("RD$ 900.00");
  await expect(page.getByRole("button", { name: /^Camiseta/ })).toContainText("RD$ 1,000.00");
  await page.getByPlaceholder("Buscar por nombre…").fill("taza");
  await expect(page.locator("#productGrid .t-card")).toHaveCount(1);
  await page.getByPlaceholder("Buscar por nombre…").fill("");
  await page.getByRole("tab", { name: "Hogar" }).click();
  await expect(page.locator("#productGrid .t-card")).toHaveCount(2);
  await page.getByRole("button", { name: /^Bolsa/ }).click();
  await expect(page.getByRole("button", { name: "Agotado", exact: true })).toBeDisabled();
});

test("agotado: publicado pero sin existencias en ningún color se muestra «Agotado» en la tarjeta y el detalle", async ({ page }) => {
  const sinStock = { ...CATALOG[0], id: "a4", nombre: "Tasas Prueba", agotado: false, descuento_pct: 0,
    variantes: [{ id: V.m, talla: "", color: "Amarillo", disponible: 0 }, { id: V.l, talla: "", color: "Beige", disponible: 0 }] };
  await setup(page, { catalog: [sinStock, CATALOG[1]] });
  await page.goto("/tienda.html");
  await expect(page.getByRole("button", { name: /^Tasas Prueba, agotado/ })).toContainText("Agotado");
  await expect(page.getByRole("button", { name: /^Taza solidaria/ })).not.toContainText("Agotado");
  await page.getByRole("button", { name: /^Tasas Prueba/ }).click();
  await expect(page.getByRole("button", { name: "Agotado", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Agregar al carrito" })).toHaveCount(0);
});

test("detalle: pide talla y color, y suma la cantidad al carrito con totales correctos", async ({ page }) => {
  await setup(page);
  await page.goto("/tienda.html");
  await page.getByRole("button", { name: /^Camiseta/ }).click();
  await expect(page.getByRole("button", { name: "Agregar al carrito" })).toBeDisabled();
  await expect(page.getByText("Elige una talla y un color.")).toBeVisible();
  await page.getByRole("button", { name: "M", exact: true }).click();
  await page.getByRole("button", { name: "Blanco" }).click();
  await page.getByRole("button", { name: "Más" }).click();
  await page.getByRole("button", { name: "Agregar al carrito" }).click();
  await expect(page.locator("#cartCount")).toHaveText("2");
  await page.locator("#openCart").click();
  await expect(page.locator(".t-totals")).toContainText("RD$ 2,000.00");
  await expect(page.locator(".t-totals")).toContainText("− RD$ 200.00");
  await expect(page.locator(".t-totals")).toContainText("RD$ 324.00");
  await expect(page.locator(".t-totals .total")).toContainText("RD$ 2,124.00");
  // Persiste al recargar
  await page.reload();
  await expect(page.locator("#cartCount")).toHaveText("2");
});

test("orden: valida datos, no envía importes y no se duplica con varios clics", async ({ page }) => {
  const calls = await setup(page, { delay: 400 });
  await page.goto("/tienda.html");
  await addCamiseta(page);
  await page.locator("#openCart").click();
  await page.getByRole("button", { name: "Procesar orden" }).click();
  await expect(page.getByText("no constituye una confirmación de pago")).toBeVisible();
  // Como en la app (revisión del propietario): «Confirmar orden» queda desactivado hasta completar los datos y se indica qué falta.
  await expect(page.getByRole("button", { name: /Confirmar orden/ })).toBeDisabled();
  await expect(page.locator("#faltaOrden")).toHaveText("Falta: nombre, apellido, teléfono, privacidad");
  expect(calls.orders).toHaveLength(0);
  await page.locator("#f_nombre").fill("Ana");
  await page.locator("#f_apellido").fill("Pérez");
  // Número completo pero no válido para República Dominicana: se explica en el campo y la barra pide revisarlo.
  await page.locator("#f_telefono").fill("(258) 465-4828");
  await expect(page.locator(".ui-field-error", { hasText: "809, 829 u 849" })).toBeVisible();
  await expect(page.locator("#faltaOrden")).toContainText("Revisa: teléfono");
  await page.locator("#f_telefono").fill("+1 809 555 0100");
  await page.locator("#f_whatsapp").check();
  await page.locator("#f_priv").check();
  await page.waitForFunction(() => document.querySelector("#orderTurnstile") !== null);
  const submit = page.getByRole("button", { name: /Confirmar orden/ });
  await submit.dblclick();
  await expect(page.getByRole("heading", { name: "¡Gracias por comprar con propósito!" })).toBeVisible();
  expect(calls.orders).toHaveLength(1);
  const sent = calls.orders[0];
  expect(sent.items).toEqual([{ variante_id: V.m, cantidad: 2 }]);              // solo variante y cantidad
  expect(JSON.stringify(sent)).not.toMatch(/precio|total|itbis|descuento|aporte/i); // nada de importes del cliente
  expect(sent.idempotencyKey.length).toBeGreaterThanOrEqual(8);
  expect(sent.comprador.email).toBe("");                                            // el correo es opcional
  expect(sent.comprador.telefono).toBe("+18095550100");                              // normalizado a E.164
  await expect(page.getByText("Orden MCP-2026-000123")).toBeVisible();
  await expect(page.locator("#cartCount")).toBeHidden();
});

test("orden: un fallo muestra el mensaje y el reintento reutiliza la misma clave", async ({ page }) => {
  const calls = await setup(page, { failFirst: true });
  await page.goto("/tienda.html");
  await addCamiseta(page);
  await page.locator("#openCart").click();
  await page.getByRole("button", { name: "Procesar orden" }).click();
  await page.locator("#f_nombre").fill("Ana"); await page.locator("#f_apellido").fill("Pérez");
  await page.locator("#f_telefono").fill("+34 600 111 222"); await page.locator("#f_priv").check();
  await page.waitForFunction(() => document.querySelector("#orderTurnstile") !== null);
  await page.waitForTimeout(100);
  await page.getByRole("button", { name: /Confirmar orden/ }).click();
  await expect(page.getByText("No hay existencias suficientes de «Camiseta».")).toBeVisible();
  await page.waitForTimeout(100);
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByRole("heading", { name: "¡Gracias por comprar con propósito!" })).toBeVisible();
  expect(calls.orders).toHaveLength(2);
  expect(calls.orders[1].idempotencyKey).toBe(calls.orders[0].idempotencyKey);
});

test("confirmación: descarga del PDF sin correo y con token", async ({ page }) => {
  const calls = await setup(page);
  await page.goto("/tienda.html");
  await addCamiseta(page);
  await page.locator("#openCart").click();
  await page.getByRole("button", { name: "Procesar orden" }).click();
  await page.locator("#f_nombre").fill("Ana"); await page.locator("#f_apellido").fill("Pérez");
  await page.locator("#f_telefono").fill("+1 809 555 0100"); await page.locator("#f_priv").check();
  await page.waitForTimeout(150);
  await page.getByRole("button", { name: /Confirmar orden/ }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Descargar mi orden" }).click()]);
  expect(download.suggestedFilename()).toBe("orden-MCP-2026-000123.pdf");
  const path = await download.path();
  const pdf = fs.readFileSync(path);
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  expect(calls.rpc[0]).toEqual({ p_numero: "MCP-2026-000123", p_token: TOKEN });
});

test("orden.html: enlace seguro válido, inválido y token fuera de la URL", async ({ page }) => {
  await setup(page);
  await page.goto(`/orden.html?n=MCP-2026-000123&t=${TOKEN}`);
  await expect(page.getByRole("heading", { name: "Orden MCP-2026-000123" })).toBeVisible();
  expect(page.url()).not.toContain(TOKEN);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Descargar mi orden/ }).click()]);
  expect(download.suggestedFilename()).toBe("orden-MCP-2026-000123.pdf");
  await page.goto(`/orden.html?n=MCP-2026-000123&t=${"b".repeat(64)}`);
  await expect(page.getByRole("heading", { name: "No encontramos tu orden" })).toBeVisible();
  await page.goto("/orden.html?n=MCP-2026-000001&t=corto");
  await expect(page.getByText("El enlace no es válido")).toBeVisible();
});

test("responsive móvil: sin desbordamiento horizontal en tienda, detalle y carrito", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await setup(page);
  await page.goto("/tienda.html");
  await expect(page.locator("#productGrid .t-card")).toHaveCount(3);
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);
  await addCamiseta(page);
  await page.locator("#openCart").click();
  await page.getByRole("button", { name: "Procesar orden" }).click();
  expect(await overflow()).toBeLessThanOrEqual(0);
  const box = await page.locator(".t-drawer").boundingBox();
  expect(box.width).toBeLessThanOrEqual(375);
});

test("WhatsApp: enlace wa.me con teléfono normalizado y mensaje exacto; sin número válido no hay enlace", async ({ page }) => {
  await setup(page);
  await page.goto("/tienda.html");
  const r = await page.evaluate(() => ({
    ok: window.McpTienda.whatsappUrl("Ana", "TS-000123", "(809) 555-0100"),
    intl: window.McpTienda.whatsappUrl("Ana", "TS-000123", "+352 621 474 116"),
    doble0: window.McpTienda.whatsappNumber("00352621474116"),
    vacio: window.McpTienda.whatsappUrl("Ana", "TS-1", ""),
    corto: window.McpTienda.whatsappUrl("Ana", "TS-1", "123"),
  }));
  const msg = "Hola, Ana. Te contactamos de Mujeres con Propósito en relación con tu orden TS-000123 de nuestra Tienda Solidaria. Nos gustaría coordinar contigo la forma de pago y entrega. Muchas gracias por apoyar nuestra comunidad.";
  expect(r.ok).toBe(`https://wa.me/18095550100?text=${encodeURIComponent(msg)}`);
  expect(r.intl.startsWith("https://wa.me/352621474116?text=")).toBe(true);
  expect(r.doble0).toBe("352621474116");
  expect(r.vacio).toBeNull();
  expect(r.corto).toBeNull();
});

// ---------------------------------------------------------------- RC6 · varios colaboradores (DR-47)
test("RC6: el colaborador se ve en el catálogo y en el detalle", async ({ page }) => {
  await setup(page);
  await page.goto("/tienda.html");
  await expect(page.getByRole("button", { name: /^Taza solidaria/ })).toContainText("Cerámica Luz");
  await page.getByRole("button", { name: /^Taza solidaria/ }).click();
  await expect(page.getByText("Ofrecido por Cerámica Luz")).toBeVisible();
});

test("RC6: un carrito con dos colaboradores se agrupa, avisa de una sola orden y la confirmación muestra próximos pasos y total; el PDF se genera", async ({ page }) => {
  const calls = await setup(page, { multi: true });
  await page.goto("/tienda.html");
  await addCamiseta(page);
  await page.getByRole("button", { name: /^Taza solidaria/ }).click();
  await page.getByRole("button", { name: "Agregar al carrito" }).click();
  await page.locator("#openCart").click();
  await expect(page.locator("#multiVendedor")).toContainText("Una sola orden");            // simplificado como en la app
  await expect(page.locator("#multiVendedor")).toContainText("Te contactaremos");
  await expect(page.locator(".t-vendor-head")).toHaveText([/Cerámica Luz/, /Taller Ana/]);
  await page.getByRole("button", { name: "Procesar orden" }).click();
  await page.locator("#f_nombre").fill("Ana"); await page.locator("#f_apellido").fill("Pérez"); await page.locator("#f_telefono").fill("+1 809 555 0100");
  await page.locator("#f_priv").check();
  await page.waitForFunction(() => !!window.__tsCb);
  await page.locator("#submitOrder").click();
  // Confirmación simplificada (el comprador no necesita la lista de colaboradores): próximos pasos y total del pedido.
  await expect(page.locator(".t-next")).toContainText("Te contactaremos");
  await expect(page.locator(".t-done-total")).toContainText("Total del pedido");
  await expect(page.locator("#operacionesOrden")).toHaveCount(0);
  // Un solo pedido con todas las líneas; el servidor lo divide por colaborador.
  expect(calls.orders).toHaveLength(1);
  expect(calls.orders[0].items).toHaveLength(2);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Descargar mi orden" }).click()]);
  expect(download.suggestedFilename()).toBe("orden-MCP-2026-000124.pdf");
  expect(fs.readFileSync(await download.path()).subarray(0, 5).toString()).toBe("%PDF-");
});

test("RC6: orden.html con dos colaboradores muestra cada operación con su forma de pago y nunca el aporte", async ({ page }) => {
  await setup(page);
  await page.goto(`/orden.html?n=MCP-2026-000124&t=${TOKEN_MULTI}`);
  const ops = page.locator("#operacionesOrden");
  await expect(ops).toContainText("2 colaboradores");
  await expect(ops).toContainText("Cómo pagar: Transferencia cuenta A");
  await expect(ops).toContainText("Contacto: +1 809 222 0001");
  await expect(page.locator("body")).not.toContainText(/aporte/i);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Descargar mi orden/ }).click()]);
  expect(download.suggestedFilename()).toBe("orden-MCP-2026-000124.pdf");
});
