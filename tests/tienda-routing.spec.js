// Verificación focalizada de la navegación entre el panel de tienda y el portal.
// Auth/RPC se simulan para probar el flujo visual sin modificar cuentas ni datos.
const { test, expect } = require("@playwright/test");
const path = require("path");

const evidence = path.resolve(__dirname, "../EVIDENCIA-DEMO-MCP930-2026-12-04");

async function abrirConRol(page, rol) {
  await page.route("https://cdn.jsdelivr.net/**", (route) => route.fulfill({ contentType: "application/javascript", body: "" }));
  await page.route("**/assets/js/supabase.js", (route) => route.fulfill({ contentType: "application/javascript", body: `
    (() => {
      let signedIn = localStorage.getItem("qa.auth") === "1";
      const portal = ${JSON.stringify(rol === "colaborador")};
      const user = { id: portal ? "qa-colaborador" : "qa-admin", email: portal ? "colaborador@test.local" : "admin@test.local" };
      const perfil = { id: "qa-vendedor", codigo: "VQA0001", activo: true, acceso_estado: "activo", pais: "DO", moneda: "DOP", aporte_modo: "por_articulo", nombre_comercial: "Taller de Prueba" };
      const builder = (table) => {
        const q = { select() { return q; }, eq() { return q; }, order() { return q; }, maybeSingle: async () => ({ data: table === "user_roles" ? { is_super_admin: false, is_revoked: false } : {}, error: null }),
          then(resolve, reject) { return Promise.resolve({ data: table === "tienda_categorias" ? [] : [], error: null }).then(resolve, reject); } };
        return q;
      };
      const client = {
        auth: {
          getUser: async () => ({ data: { user: signedIn ? user : null } }),
          getSession: async () => ({ data: { session: signedIn ? { access_token: "qa-token" } : null } }),
          signInWithPassword: async () => { signedIn = true; localStorage.setItem("qa.auth", "1"); return { error: null }; },
          signOut: async () => { signedIn = false; localStorage.removeItem("qa.auth"); return { error: null }; },
        },
        from: builder,
        rpc: async (name) => {
          if (name === "admin_current_module_permissions") return { data: portal ? [{ permission_key: "store_portal.access", allowed: true }] : [{ permission_key: "store_articles.view", allowed: true }], error: null };
          if (name === "tienda_mis_permisos_financieros") return { data: { superadministrador: false, explicitos: [] }, error: null };
          if (name === "tienda_portal_perfil") return { data: perfil, error: null };
          if (name === "tienda_portal_resumen") return { data: { acuerdo: {}, ventas_registradas: 0, ventas_pagadas: 0, ventas_completadas: 0, pedidos_recibidos: 0, pendientes_pago: 0, pendientes_entrega: 0, completados: 0, articulos_activos: 0, aporte_generado: 0, aporte_exigible: 0, aporte_recibido: 0, aporte_pendiente: 0, creditos: 0 }, error: null };
          if (name === "tienda_portal_config" || name === "tienda_mis_avisos") return { data: name === "tienda_mis_avisos" ? [] : {}, error: null };
          return { data: [], error: null };
        },
      };
      window.McpSupabase = { SUPABASE_URL: "http://127.0.0.1:58321", SUPABASE_ANON_KEY: "qa-anon", hasSupabaseConfig: () => true, getSupabaseBrowserClient: () => client };
    })();
  ` }));
}

test("colaborador: login desde administración abre Mi Tienda y permite volver a entrar", async ({ page }) => {
  await abrirConRol(page, "colaborador");
  await page.goto("/tienda-admin.html");
  await expect(page.getByRole("heading", { name: "Acceso privado" })).toBeVisible();
  await page.screenshot({ path: path.join(evidence, "22-login-colaborador-visual-smoke.png"), fullPage: true });
  await page.locator("#loginEmail").fill("colaborador@test.local");
  await page.locator("#loginPass").fill("sintetica");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/mi-tienda\.html$/);
  await expect(page.locator("#hero")).toContainText("Taller de Prueba");
  await expect(page.getByRole("tab", { name: "Mis artículos" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Pedidos y ventas" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Aportes y liquidaciones" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Colaboradores" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Resumen" })).toBeVisible();
  await page.screenshot({ path: path.join(evidence, "23-mi-tienda-colaborador-visual-smoke.png"), fullPage: true });
  await page.getByRole("button", { name: "Salir" }).click();
  await expect(page.getByRole("heading", { name: "Mi Tienda Solidaria" })).toBeVisible();
  await page.locator("#loginEmail").fill("colaborador@test.local");
  await page.locator("#loginPass").fill("sintetica");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("heading", { name: "Resumen" })).toBeVisible();
});

test("administración: un permiso de tienda conserva el panel administrativo", async ({ page }) => {
  await abrirConRol(page, "admin");
  await page.goto("/tienda-admin.html");
  await page.locator("#loginEmail").fill("admin@test.local");
  await page.locator("#loginPass").fill("sintetica");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/tienda-admin\.html$/);
  await expect(page.getByRole("tab", { name: "Artículos" })).toBeVisible();
  await expect(page.locator("#denied")).toBeHidden();
});
