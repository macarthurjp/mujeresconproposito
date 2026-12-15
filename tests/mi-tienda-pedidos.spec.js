// Mi Tienda · Pedidos (simulado, sin backend). Decisión 2026-12-13: el comprador paga al colaborador, así que el colaborador
// CONFIRMA el pago recibido, la entrega y la cancelación (ya no «informa a MCP930»). La etiqueta es «Pago por recibir».
const os = require("os");
const path = require("path");
const fs = require("fs");
const { test, expect } = require("@playwright/test");

const API = "http://127.0.0.1:54321";
const DEPS = path.join(process.env.DEPS_WEB || path.join(os.homedir(), ".cache", "mcp930-test-deps"), "node_modules");
const SB_JS = process.env.SB_JS || path.join(DEPS, "@supabase/supabase-js/dist/umd/supabase.js");
const UID = "99999999-9999-9999-9999-999999999999";
const PERFIL = { id: "v1", codigo: "V0001", nombre_comercial: "Costura Prueba", activo: true, pais: "DO", moneda: "DOP", aporte_modo: "por_articulo",
  frecuencia_liquidacion: "mensual", contacto_email: "c@test.local", contacto_telefono: "+18095550111", redes: {}, perfil_pendiente: {}, perfil_revision_motivo: null };

const OP = (o) => ({ id: "op1", referencia: "MCP-2026-000001-V0001", pedido: "MCP-2026-000001", fecha: "2026-12-13T17:39:05Z", estado: "recibida", estado_pago: "pendiente",
  comprador: { nombre: "Ana", apellido: "Pérez", telefono: "+18095550100", email: null }, lineas: [{ id: "l1", nombre: "Tasas Prueba", sku: "T1", talla: "", color: "Amarillo", cantidad: 1, precio_unitario: 450, descuento: 0, itbis: 81, total: 531, aporte: 67.5, aporte_pct: 15 }],
  venta_neta: 450, itbis: 81, total: 531, aporte: 67.5, liquidacion: null, reembolsos: [], colab_pago_declarado_at: null, colab_entrega_declarada_at: null, colab_cancelacion_solicitada_at: null, colab_reembolso_solicitado_at: null, colab_nota: null, ...o });

async function setup(page, op, calls) {
  await page.addInitScript(([api, uid]) => {
    localStorage.setItem("mcp930.localSupabase", JSON.stringify({ url: api, anonKey: "test-anon" }));
    localStorage.setItem("sb-127-auth-token", JSON.stringify({ access_token: "tok", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: uid, email: "c@test.local", aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01" } }));
  }, [API, UID]);
  await page.route("**/cdn.jsdelivr.net/npm/@supabase/supabase-js@2", (r) => r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(SB_JS) }));
  await page.route("**/fonts.googleapis.com/**", (r) => r.fulfill({ contentType: "text/css", body: "" }));
  await page.route(`${API}/**`, async (route) => {
    const req = route.request(); const p = new URL(req.url()).pathname;
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const json = (b) => route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify(b) });
    if (p === "/auth/v1/user") return json({ id: UID, email: "c@test.local", aud: "authenticated" });
    if (p === "/rest/v1/rpc/tienda_portal_perfil") return json(PERFIL);
    if (p === "/rest/v1/rpc/tienda_portal_config") return json({ moneda: "DOP", itbis_pct: 18 });
    if (p === "/rest/v1/rpc/tienda_portal_resumen") return json({});
    if (p === "/rest/v1/rpc/tienda_portal_pedidos") return json([op]);
    if (p === "/rest/v1/rpc/tienda_portal_reembolsar") { calls.push(req.postDataJSON()); return json({ efecto_aporte: "sin_efecto", aporte: 0 }); }
    if (p === "/rest/v1/rpc/tienda_portal_operacion_declarar") { calls.push(req.postDataJSON()); return json(null); }
    return json([]);
  });
}

test("pago por recibir: el colaborador confirma el pago recibido y puede cancelar; no hay «Informar a MCP930»", async ({ page }) => {
  const calls = [];
  await setup(page, OP({ colab_pago_declarado_at: "2026-12-13T17:42:49Z" }), calls);
  await page.goto("/mi-tienda.html");
  await page.getByRole("tab", { name: "Pedidos y ventas" }).click();
  await expect(page.locator("#panel")).toContainText("Pago por recibir");
  await expect(page.locator("#panel")).toContainText("Tú coordinas con el comprador");
  await page.getByRole("button", { name: "Ver detalle" }).click();
  await expect(page.getByRole("button", { name: "Cancelar pedido" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Marcar entregado" })).toHaveCount(0);   // la entrega, después del pago
  await expect(page.getByText(/Informar|Enviar a MCP930|Solicitar cancelación/)).toHaveCount(0);
  await page.getByRole("button", { name: "Confirmar pago recibido" }).click();
  await page.getByLabel(/Referencia del pago/).fill("transferencia 123");
  await page.getByRole("button", { name: "Confirmar pago", exact: true }).click();
  await expect.poll(() => calls).toEqual([{ p_operacion: "op1", p_tipo: "pago", p_texto: "transferencia 123" }]);
});

test("pagado: el colaborador marca la entrega", async ({ page }) => {
  const calls = [];
  await setup(page, OP({ estado_pago: "pagado" }), calls);
  await page.goto("/mi-tienda.html");
  await page.getByRole("tab", { name: "Pedidos y ventas" }).click();
  await page.getByRole("button", { name: "Ver detalle" }).click();
  await expect(page.getByRole("button", { name: "Confirmar pago recibido" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancelar pedido" })).toHaveCount(0);
  await page.getByRole("button", { name: "Marcar entregado" }).click();
  await page.getByRole("button", { name: "Marcar entregado" }).last().click();
  await expect.poll(() => calls).toEqual([{ p_operacion: "op1", p_tipo: "entrega", p_texto: null }]);
});

async function abrirPagado(page, calls, extra = {}) {
  await setup(page, OP({ estado_pago: "pagado", ...extra }), calls);
  await page.goto("/mi-tienda.html");
  await page.getByRole("tab", { name: "Pedidos y ventas" }).click();
  await page.getByRole("button", { name: "Ver detalle" }).click();
}

test("reembolso por unidades: lo registra el colaborador, con motivo y cómo devolvió el dinero", async ({ page }) => {
  const calls = [];
  const linea = { ...OP({}).lineas[0], cantidad: 2, total: 1062 };
  await abrirPagado(page, calls, { lineas: [linea] });
  await page.getByRole("button", { name: "Reembolsar artículos" }).click();
  const dlg = page.getByRole("dialog", { name: /Registrar reembolso/ });
  const registrar = dlg.getByRole("button", { name: "Registrar e informar a MCP930" });
  await dlg.getByLabel(/Unidades reembolsadas/).fill("3");   // más de las vendidas
  await dlg.getByLabel("Motivo").fill("Talla equivocada, la devuelve");
  await dlg.getByLabel(/Cómo devolviste el dinero/).fill("transferencia 777");
  await registrar.click();
  await expect(dlg).toContainText("Revisa las unidades");
  expect(calls).toEqual([]);
  await dlg.getByLabel(/Unidades reembolsadas/).fill("1");
  await dlg.getByLabel(/El comprador devolvió los artículos/).check();
  await registrar.click();
  await expect(page.locator("#toast")).toContainText("Reembolso registrado");
  expect(calls).toEqual([{ p_operacion: "op1", p_lineas: [{ linea_id: "l1", cantidad: 1, tratamiento: "devolucion_reponer" }],
    p_motivo: "Talla equivocada, la devuelve", p_referencia: "transferencia 777", p_fecha: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }]);
});

test("devolver parte del precio: 0 o más de lo pagado no llega al servidor; el importe correcto sí", async ({ page }) => {
  const calls = [];
  await abrirPagado(page, calls);
  await page.getByRole("button", { name: "Devolver parte del precio" }).click();
  const dlg = page.getByRole("dialog", { name: /Devolver parte del precio/ });
  const registrar = dlg.getByRole("button", { name: "Registrar e informar a MCP930" });
  await dlg.getByLabel("Motivo").fill("Descuento por un defecto");
  await dlg.getByLabel(/Cómo devolviste el dinero/).fill("efectivo en mano");
  await dlg.getByLabel(/Importe devuelto/).fill("0");
  await registrar.click();
  await expect(dlg).toContainText("Indica el importe que devolviste");
  await dlg.getByLabel(/Importe devuelto/).fill("600");
  await registrar.click();
  await expect(dlg).toContainText("como máximo puedes devolver");
  expect(calls).toEqual([]);
  await dlg.getByLabel(/Importe devuelto/).fill("150.50");
  await registrar.click();
  await expect(page.locator("#toast")).toContainText("Reembolso registrado");
  expect(calls).toEqual([{ p_operacion: "op1", p_lineas: [{ linea_id: "l1", importe: 150.5, tratamiento: "sin_devolucion" }],
    p_motivo: "Descuento por un defecto", p_referencia: "efectivo en mano", p_fecha: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }]);
});

test("sin pago confirmado no hay reembolso", async ({ page }) => {
  await abrirPagado(page, [], { estado_pago: "pendiente" });
  await expect(page.getByRole("button", { name: "Confirmar pago recibido" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Reembolsar|Devolver parte/ })).toHaveCount(0);
});
