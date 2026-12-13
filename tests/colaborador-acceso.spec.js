// Acceso del colaborador invitado (simulado, sin backend), 2026-12-13:
// - Mi Tienda (web) permite pedir un enlace nuevo si olvidó la contraseña o caducó el de la invitación.
// - Tras crear la contraseña desde la invitación, el colaborador CONSERVA la sesión y va directo a Mi Tienda; las demás
//   cuentas cierran sesión como antes.
const os = require("os");
const path = require("path");
const fs = require("fs");
const { test, expect } = require("@playwright/test");

const API = "http://127.0.0.1:54321";
const DEPS = path.join(process.env.DEPS_WEB || path.join(os.homedir(), ".cache", "mcp930-test-deps"), "node_modules");
const SB_JS = process.env.SB_JS || path.join(DEPS, "@supabase/supabase-js/dist/umd/supabase.js");
const UID = "77777777-7777-7777-7777-777777777777";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };

async function base(page, { sesion = false, rutas = {} } = {}) {
  await page.addInitScript(([api, uid, sesion]) => {
    localStorage.setItem("mcp930.localSupabase", JSON.stringify({ url: api, anonKey: "test-anon" }));
    if (sesion) localStorage.setItem("sb-127-auth-token", JSON.stringify({ access_token: "tok", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: uid, email: "ana@test.local", aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01" } }));
  }, [API, UID, sesion]);
  await page.route("**/cdn.jsdelivr.net/npm/@supabase/supabase-js@2", (r) => r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(SB_JS) }));
  await page.route("**/fonts.googleapis.com/**", (r) => r.fulfill({ contentType: "text/css", body: "" }));
  const llamadas = [];
  await page.route(`${API}/**`, async (route) => {
    const req = route.request(); const p = new URL(req.url()).pathname;
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    llamadas.push(`${req.method()} ${p}`);
    const json = (b, status = 200) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(b) });
    if (rutas[p]) return json(...[].concat(rutas[p]));
    if (p === "/auth/v1/user") return json({ id: UID, email: "ana@test.local", aud: "authenticated" });
    if (p === "/auth/v1/recover" || p === "/auth/v1/logout") return json({});
    return json(null);
  });
  return llamadas;
}

test("Mi Tienda: «¿Olvidaste tu contraseña o caducó el enlace?» pide el correo y envía el enlace de recuperación", async ({ page }) => {
  const llamadas = await base(page);
  await page.goto("/mi-tienda.html");
  const boton = page.getByRole("button", { name: "¿Olvidaste tu contraseña o caducó el enlace?" });
  await boton.click();
  await expect(page.locator("#loginError")).toContainText("Escribe arriba el correo");
  await page.locator("#loginEmail").fill("Ana@Test.local");
  await boton.click();
  await expect(page.locator("#loginOk")).toContainText("ana@test.local");
  expect(llamadas).toContain("POST /auth/v1/recover");
});

test("crear la contraseña desde la invitación: conserva la sesión y lleva a Mi Tienda", async ({ page }) => {
  const llamadas = await base(page, { sesion: true, rutas: { "/rest/v1/rpc/tienda_colab_mi_invitacion": { id: "inv1", colaborador: "Taller Ana", codigo: "V0001", vigente: true } } });
  await page.goto("/reset-password.html");
  await page.locator("#newPassword").fill("ClaveSegura123");
  await page.locator("#confirmPassword").fill("ClaveSegura123");
  await page.locator("#savePasswordBtn").click();
  await expect(page.getByRole("link", { name: "Entrar en Mi Tienda" })).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Tu cuenta está lista");
  expect(llamadas).toContain("PUT /auth/v1/user");
  expect(llamadas.some((l) => l.endsWith("/auth/v1/logout"))).toBe(false);
});

test("crear la contraseña sin invitación de colaborador: cierra la sesión como antes", async ({ page }) => {
  const llamadas = await base(page, { sesion: true, rutas: { "/rest/v1/rpc/tienda_portal_perfil": [{ message: "Sin acceso" }, 403] } });
  await page.goto("/reset-password.html");
  await page.locator("#newPassword").fill("ClaveSegura123");
  await page.locator("#confirmPassword").fill("ClaveSegura123");
  await page.locator("#savePasswordBtn").click();
  await expect(page.getByRole("link", { name: "Ir a la página principal" })).toBeVisible();
  await expect.poll(() => llamadas.some((l) => l.endsWith("/auth/v1/logout")) || "sin logout").toBe(true);
});
