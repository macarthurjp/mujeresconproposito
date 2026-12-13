// Tienda Solidaria oculta en la web pública: el acceso desde «Apóyanos» solo aparece si el backend la declara ACTIVA y VISIBLE
// (tienda_config.activa y .visible, false por defecto). El resto de «Donar» no cambia. Sin red: Supabase y PayPal simulados.
const { test, expect } = require("@playwright/test");

async function abrirDonar(page, { activa, visible = true, error = false, configurado = true }) {
  if (configurado) {
    await page.addInitScript(() => localStorage.setItem("mcp930.localSupabase", JSON.stringify({ url: "http://127.0.0.1:54321", anonKey: "clave-anonima-de-prueba" })));
  }
  await page.route("**/supabase-js@2", (route) => route.fulfill({ contentType: "application/javascript", body: `
    window.__rpcs = [];
    window.supabase = { createClient() {
      const q = { select() { return this; }, eq() { return this; }, not() { return this; }, order() { return Promise.resolve({ data: [], error: null }); },
        maybeSingle() { return Promise.resolve({ data: null, error: null }); } };
      return { from() { return Object.create(q); },
        rpc(name) { window.__rpcs.push(name);
          if (name === "tienda_publica_config") return Promise.resolve(${error} ? { data: null, error: { message: "función inexistente" } } : { data: { activa: ${activa}, visible: ${visible} }, error: null });
          return Promise.resolve({ data: null, error: null }); },
        functions: { invoke() { return Promise.resolve({ data: { ok: true, cumpleanerasHoy: [] }, error: null }); } },
        auth: { getSession() { return Promise.resolve({ data: { session: null }, error: null }); }, onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; } } };
    } };` }));
  await page.route("**/donate-sdk.js", (route) => route.fulfill({ contentType: "application/javascript",
    body: "window.PayPal = { Donation: { Button() { return { render(s) { document.querySelector(s).textContent = 'PayPal listo'; } }; } } };" }));
  await page.goto("/index.html");
  await page.locator("#openDonateFromMenu").click();
  await expect(page.locator("#donateModal")).toHaveClass(/open/);
}

test("tienda INACTIVA (por defecto): «Donar» no muestra el acceso a la tienda y sigue funcionando", async ({ page }) => {
  await abrirDonar(page, { activa: false });
  await expect.poll(() => page.evaluate(() => window.__rpcs.includes("tienda_publica_config"))).toBe(true);
  await expect(page.locator(".donate-store-link")).toBeHidden();
  await expect(page.locator("#donate-button")).toContainText("PayPal listo");
  await expect(page.locator(".donate-amounts .amount").first()).toBeVisible();
});

test("backend sin tienda (error) o sin configuración: el acceso permanece oculto", async ({ page }) => {
  await abrirDonar(page, { activa: true, error: true });
  await expect.poll(() => page.evaluate(() => window.__rpcs.includes("tienda_publica_config"))).toBe(true);
  await expect(page.locator(".donate-store-link")).toBeHidden();
});

test("sin Supabase configurado: el acceso permanece oculto", async ({ page }) => {
  await abrirDonar(page, { activa: true, configurado: false });
  await expect(page.locator(".donate-store-link")).toBeHidden();
});

test("tienda ACTIVA y VISIBLE en el backend: el acceso aparece", async ({ page }) => {
  await abrirDonar(page, { activa: true });
  await expect(page.locator(".donate-store-link")).toBeVisible();
  await expect(page.locator(".donate-store-link")).toHaveAttribute("href", "tienda.html");
});

test("tienda ACTIVA pero OCULTA (prueba en vivo con enlace directo): el acceso NO aparece", async ({ page }) => {
  await abrirDonar(page, { activa: true, visible: false });
  await expect.poll(() => page.evaluate(() => window.__rpcs.includes("tienda_publica_config"))).toBe(true);
  await expect(page.locator(".donate-store-link")).toBeHidden();
  await expect(page.locator("#donate-button")).toContainText("PayPal listo");
});
