// Mi Tienda Solidaria · Perfil (simulado, sin backend): los avisos opcionales ausentes no se escriben como texto «null».
// Defecto visto en la validación autenticada de la demo (2026-12-06): sin cambios en revisión ni rechazo, el panel mostraba «nullnull».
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

async function setup(page, perfil) {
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
    if (p === "/rest/v1/rpc/tienda_portal_perfil") return json(perfil);
    if (p === "/rest/v1/rpc/tienda_portal_config") return json({ moneda: "DOP", itbis_pct: 18 });
    if (p === "/rest/v1/rpc/tienda_mis_avisos") return json([]);
    if (p === "/rest/v1/rpc/tienda_portal_resumen") return json({});
    if (p.startsWith("/rest/v1/rpc/")) return json([]);
    return json([]);
  });
}

for (const [caso, perfil] of [["sin avisos de revisión", PERFIL], ["con cambio en revisión y rechazo", { ...PERFIL, perfil_pendiente: { pais: "ES" }, perfil_pendiente_at: "2026-12-01T10:00:00Z", perfil_revision_motivo: "Falta el documento." }]]) {
  test(`Perfil (${caso}): ningún «null» ni «undefined» visible`, async ({ page }) => {
    await setup(page, perfil);
    await page.goto("/mi-tienda.html");
    await page.getByRole("tab", { name: "Perfil" }).click();
    await expect(page.locator(".mt-p-nombre")).toHaveText("Costura Prueba");
    const texto = await page.locator("#panel").innerText();
    expect(texto).not.toMatch(/null|undefined|NaN/);
    if (perfil.perfil_revision_motivo) await expect(page.locator("#panel")).toContainText("Falta el documento.");
  });
}
