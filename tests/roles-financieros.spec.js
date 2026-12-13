// RC8.1 · Pantalla «Roles y permisos» (web): permisos financieros explícitos de superadministradoras (red simulada).
// Ser Super Admin no concede nada; otra superadministradora los concede, con motivo, y nunca a sí misma.
const { test, expect } = require("@playwright/test");

const YO = "00000000-0000-0000-0000-0000000000a1";
const OTRA = "00000000-0000-0000-0000-0000000000a2";

async function abrir(page, resumen) {
  await page.goto("/admin.html");
  await page.evaluate(({ YO, OTRA, resumen }) => {
    window.__rpc = [];
    const tablas = {
      admin_roles: [{ id: "r1", name: "Tienda", description: "", view_only: false }],
      admin_role_permissions: [{ role_id: "r1", permission_key: "store_orders.view" }],
      admin_role_assignments: [{ user_id: "u1", role_id: "r1" }],
      admin_user_permission_overrides: [],
      admin_permisos_historial: [],
    };
    const query = (t) => {
      const q = { select: () => q, order: () => q, eq: () => q, limit: () => q, range: () => q,
        then: (ok, ko) => Promise.resolve({ data: (tablas[t] || []).map((r) => ({ ...r })), error: null }).then(ok, ko) };
      return q;
    };
    const users = [
      { userId: YO, email: "yo@test.local", nombre: "Superadmin Yo", isSuperAdmin: true, isRevoked: false },
      { userId: OTRA, email: "otra@test.local", nombre: "Superadmin Otra", isSuperAdmin: true, isRevoked: false },
      { userId: "u1", email: "tienda@test.local", nombre: "Tienda", isSuperAdmin: false, isRevoked: false },
    ];
    window.McpSupabase.getSupabaseBrowserClient = () => ({
      from: query,
      rpc: (name, args) => { window.__rpc.push([name, args]); return Promise.resolve({ data: name === "admin_permisos_financieros_resumen" ? resumen : null, error: null }); },
      functions: { invoke: (name, { body }) => Promise.resolve(name === "manage-users" && body.action === "list" ? { data: { users }, error: null } : { data: null, error: new Error("inesperado") }) },
      auth: { getUser: () => Promise.resolve({ data: { user: { id: YO } } }) },
    });
    document.getElementById("adminLoginCard").style.display = "none";
    document.getElementById("adminDashboard").style.display = "block";
    document.body.classList.remove("admin-locked");
    document.body.classList.add("admin-unlocked");
    document.querySelector('[data-admin-tab="permisos"]').click();
    return window.initRolesAdmin({ is_super_admin: true, permissions: [] });
  }, { YO, OTRA, resumen });
}

test("RC8.1: solo OTRAS superadministradoras aparecen; se conceden permisos financieros explícitos con motivo", async ({ page }) => {
  await abrir(page, []);
  const otra = page.locator(`[data-rp-safin="${OTRA}"]`);
  await expect(otra).toBeVisible();
  await expect(page.locator(`[data-rp-safin="${YO}"]`)).toHaveCount(0);            // nunca a una misma
  await expect(otra.locator("input[type=checkbox]")).toHaveCount(6);               // solo las seis claves financieras
  await expect(otra.locator("input[type=checkbox]:checked")).toHaveCount(0);       // ser Super Admin no concede nada
  await otra.locator('input[value="store_finance.settle"]').check();
  await otra.getByRole("button", { name: "Guardar permisos financieros" }).click();
  await expect(page.locator(".admin-toast.error").last()).toContainText("Indica el motivo");   // sin motivo no se guarda
  expect((await page.evaluate(() => window.__rpc)).some(([n]) => n === "admin_guardar_excepciones")).toBe(false);
  await otra.locator("[data-rp-safin-motivo]").fill("Designación del propietario");
  await otra.getByRole("button", { name: "Guardar permisos financieros" }).click();
  await expect.poll(async () => (await page.evaluate(() => window.__rpc)).find(([n]) => n === "admin_guardar_excepciones")?.[1])
    .toEqual({ p_user_id: OTRA, p_overrides: { "store_finance.settle": true }, p_motivo: "Designación del propietario" });
});

test("RC8.1: el panel marca los permisos que la otra superadministradora ya tiene", async ({ page }) => {
  await abrir(page, [{ user_id: OTRA, email: "otra@test.local", nombre: "Superadmin Otra", permiso: "store_finance.prepare", superadministradora: true, via: "excepcion", concedido_por: "yo@test.local" }]);
  const otra = page.locator(`[data-rp-safin="${OTRA}"]`);
  await expect(otra.locator('input[value="store_finance.prepare"]')).toBeChecked();
  await expect(otra.locator("input[type=checkbox]:checked")).toHaveCount(1);
});
