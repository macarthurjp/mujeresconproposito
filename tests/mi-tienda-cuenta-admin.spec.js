// Mi Tienda Solidaria · cuenta SIN perfil de colaborador (simulado, sin backend). Una cuenta de administración de la tienda
// (p. ej. el superadministrador) no debe ver «Sin acceso»: se le explica que es una cuenta de administración y se le ofrece
// su panel. Cualquier otra cuenta conserva el mensaje de siempre. Visto en producción el 2026-12-13.
const os = require("os");
const path = require("path");
const fs = require("fs");
const { test, expect } = require("@playwright/test");

const API = "http://127.0.0.1:54321";
const DEPS = path.join(process.env.DEPS_WEB || path.join(os.homedir(), ".cache", "mcp930-test-deps"), "node_modules");
const SB_JS = process.env.SB_JS || path.join(DEPS, "@supabase/supabase-js/dist/umd/supabase.js");
const UID = "88888888-8888-8888-8888-888888888888";

async function setup(page, permisos) {
  await page.addInitScript(([api, uid]) => {
    localStorage.setItem("mcp930.localSupabase", JSON.stringify({ url: api, anonKey: "test-anon" }));
    localStorage.setItem("sb-127-auth-token", JSON.stringify({ access_token: "tok", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: uid, email: "sa@test.local", aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01" } }));
  }, [API, UID]);
  await page.route("**/cdn.jsdelivr.net/npm/@supabase/supabase-js@2", (r) => r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(SB_JS) }));
  await page.route("**/fonts.googleapis.com/**", (r) => r.fulfill({ contentType: "text/css", body: "" }));
  await page.route(`${API}/**`, async (route) => {
    const req = route.request(); const p = new URL(req.url()).pathname;
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const json = (b, status = 200) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(b) });
    if (p === "/auth/v1/user") return json({ id: UID, email: "sa@test.local", aud: "authenticated" });
    if (p === "/rest/v1/rpc/tienda_portal_perfil") return json({ code: "42501", message: "Tu cuenta no tiene acceso activo a Mi Tienda Solidaria." }, 403);
    if (p === "/rest/v1/rpc/tienda_colab_mi_invitacion") return json(null);
    if (p === "/rest/v1/rpc/admin_current_module_permissions") return json(permisos.map((k) => ({ permission_key: k, allowed: true })));
    return json([]);
  });
}

test("cuenta de administración de la tienda: explicación y acceso a su panel, nunca «Sin acceso»", async ({ page }) => {
  await setup(page, ["store_portal.access", "store_orders.view", "store_articles.view"]);
  await page.goto("/mi-tienda.html");
  await expect(page.getByRole("heading", { name: "Esta es una cuenta de administración" })).toBeVisible();
  await expect(page.getByText("Sin acceso a Mi Tienda Solidaria")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Abrir la administración de la tienda" })).toHaveAttribute("href", "tienda-admin.html");
  await expect(page.getByRole("link", { name: "Volver a la tienda" })).toHaveAttribute("href", "tienda.html");
});

test("cuenta sin permisos de la tienda: mensaje de siempre, sin enlace a la administración", async ({ page }) => {
  await setup(page, ["events.view"]);
  await page.goto("/mi-tienda.html");
  await expect(page.getByRole("heading", { name: "Sin acceso a Mi Tienda Solidaria" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Abrir la administración de la tienda" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Volver a la tienda" })).toBeVisible();
});
