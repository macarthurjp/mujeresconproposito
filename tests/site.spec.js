const { test, expect } = require("@playwright/test");

const SUPABASE_CDN = "**/supabase-js@2";

async function mockSupabase(page) {
  await page.route(SUPABASE_CDN, (route) => route.fulfill({
    contentType: "application/javascript",
    body: `
      window.supabase = {
        createClient() {
          const query = {
            select() { return this; },
            eq() { return this; },
            not() { return this; },
            order() { return Promise.resolve({ data: [], error: null }); },
            insert() { return Promise.resolve({ data: [], error: null }); },
            update() { return this; },
            delete() { return this; },
            maybeSingle() { return Promise.resolve({ data: { is_super_admin: false, permissions: ["read_only"], is_revoked: false, nombre: "", admin_roles: { name: "Viewer" } }, error: null }); }
          };
          return {
            from() { return Object.create(query); },
            rpc(name) { return Promise.resolve({ data: name === "admin_current_module_permissions" ? [{ permission_key: "dashboard.view", allowed: true }] : "read_only", error: null }); },
            functions: { invoke() { return Promise.resolve({ data: { ok: true, cumpleanerasHoy: [] }, error: null }); } },
            storage: { from() { return { upload() { return Promise.resolve({ error: null }); }, getPublicUrl(path) { return { data: { publicUrl: path } }; } }; } },
            auth: {
              getSession() { return Promise.resolve({ data: { session: null }, error: null }); },
              getUser() { return Promise.resolve({ data: { user: { email: "persona@example.com", user_metadata: { full_name: "Ana Pérez" } } }, error: null }); },
              signInWithPassword() { return Promise.resolve({ error: null }); },
              signOut() { return Promise.resolve({ error: null }); },
              resetPasswordForEmail() { return Promise.resolve({ error: null }); }
            }
          };
        }
      };
    `
  }));
}

test.beforeEach(async ({ page }) => {
  // On localhost the site refuses the hosted project and needs an explicit local
  // stack (see assets/js/supabase.js). Point it at a fake one; the client itself is mocked.
  await page.addInitScript(() => localStorage.setItem("mcp930.localSupabase", JSON.stringify({ url: "http://127.0.0.1:54321", anonKey: "test-anon-key" })));
  await mockSupabase(page);
});

for (const viewport of [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 768, height: 900 },
  { width: 1440, height: 1000 }
]) {
  test(`public site fits ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/index.html");
    await expect(page.locator("h1").first()).toBeVisible();

    const dimensions = await page.evaluate(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth
    }));
    expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport);
  });
}

test("join and donation modals open and close", async ({ page }) => {
  await page.goto("/index.html");

  await page.locator("#openJoinModalHero").click();
  await expect(page.locator("#joinModal")).toHaveClass(/open/);
  await page.locator("#closeJoinModal").click();
  await expect(page.locator("#joinModal")).not.toHaveClass(/open/);

  await page.route("**/donate-sdk.js", (route) => route.fulfill({
    contentType: "application/javascript",
    body: `
      window.PayPal = {
        Donation: {
          Button() {
            return { render(selector) { document.querySelector(selector).textContent = "PayPal listo"; } };
          }
        }
      };
    `
  }));
  await page.locator("#openDonateFromMenu").click();
  await expect(page.locator("#donateModal")).toHaveClass(/open/);
  await expect(page.locator("#donate-button")).toContainText("PayPal listo");
});

test("external media is deferred", async ({ page }) => {
  await page.goto("/index.html");

  const initial = await page.evaluate(() => ({
    paypal: Array.from(document.scripts).some((script) => script.src.includes("paypalobjects")),
    soundcloud: Array.from(document.scripts).some((script) => script.src.includes("w.soundcloud.com/player/api.js")),
    iframe: document.querySelector("#soundcloudWidget")?.getAttribute("src")
  }));
  expect(initial).toEqual({ paypal: false, soundcloud: false, iframe: null });
});

test("Google Analytics loads only after consent", async ({ page }) => {
  await page.route("**/googletagmanager.com/gtag/js**", (route) => route.fulfill({
    contentType: "application/javascript",
    body: ""
  }));
  await page.goto("/index.html");

  await expect(page.locator("#analyticsConsentBanner")).toBeVisible();
  await expect(page.locator('script[data-ga-id="G-Y4EMQGHWVQ"]')).toHaveCount(0);
  await page.locator(".analytics-consent-accept").click();
  await expect(page.locator("#analyticsConsentBanner")).toHaveCount(0);
  await expect(page.locator('script[data-ga-id="G-Y4EMQGHWVQ"]')).toHaveCount(1);
  expect(await page.evaluate(() => localStorage.getItem("mcp930-analytics-consent"))).toBe("granted");
});

test("an empty YouTube catalog stays empty", async ({ page }) => {
  await page.goto("/index.html");
  await expect(page.locator("#ytGrid .yt-card")).toHaveCount(0);
});

test("devotional library page loads directly by link", async ({ page }) => {
  // La tarjeta "Devocionales" del home todavía no enlaza aquí a propósito
  // (lanzamiento por etapas) — esta prueba cubre la página en sí, accedida
  // por su link directo, como la usan los editores mientras se prepara.
  await page.goto("/devocionales.html");
  await expect(page.getByRole("heading", { name: "Devocional", level: 1 })).toBeVisible();
});

test("private login and password reset keep only the intended controls", async ({ page }) => {
  await page.goto("/admin.html");
  await expect(page.locator(".admin-site-header")).toBeHidden();
  await expect(page.locator(".admin-hero-premium")).toBeHidden();
  await expect(page.locator("#adminLoginCard")).toBeVisible();
  await expect(page.locator("#adminLoginCard .glass-avatar")).toBeVisible();   // login de cristal (2026-12-14)

  await page.goto("/reset-password.html");
  await expect(page.getByRole("button", { name: "Guardar" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Admin" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Página principal" })).toHaveCount(0);
  await expect(page.locator("button")).toHaveCount(1);
});

test("private access is invitation-only: Apple and Google stay hidden even if the providers are enabled", async ({ page }) => {
  // Simulate Supabase Auth reporting both providers as enabled: the UI must still hide them.
  await page.route("**/auth/v1/settings", (route) => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ external: { apple: true, google: true, email: true }, disable_signup: true }),
  }));
  for (const [path, card] of [["/admin.html", "#adminLoginCard"], ["/dashboard.html", "#dashboardAccessScreen"]]) {
    await page.goto(path);
    await expect(page.locator(card).first()).toContainText("solo por invitación");
    await page.waitForTimeout(300);
    await expect(page.locator(".social-login-apple:visible, .social-login-google:visible")).toHaveCount(0);
    await expect(page.locator(".social-login-divider:visible")).toHaveCount(0);
    expect(await page.evaluate(() => window.McpSocialAuth?.enabled)).toBe(false);
  }
});

test("admin includes the devotional editorial workspace", async ({ page }) => {
  await page.goto("/admin.html");
  await expect(page.locator('[data-admin-tab="devocionales"]')).toHaveCount(1);
  await expect(page.locator("#adminDevocionalForm")).toHaveCount(1);
  await expect(page.locator('[data-dev-save="draft"]')).toHaveCount(1);
  await expect(page.locator('[data-dev-save="submit"]')).toHaveCount(1);
  await expect(page.locator('[data-dev-save="publish"]')).toHaveCount(1);
  // Module access comes from roles now: the retired per-user toggles must be gone.
  await expect(page.locator('.admin-invite-form input[data-permission="editor"]')).toHaveCount(0);
  await expect(page.locator('.admin-invite-form input[data-permission="reviewer"]')).toHaveCount(0);
  await expect(page.locator('.admin-invite-form input[data-permission="read_export"]')).toHaveCount(0);
  await expect(page.locator('.admin-invite-form')).toContainText("Roles y permisos");
  await expect(page.locator("#adminDevocionalVersiculo")).toHaveCount(1);
  await expect(page.locator(".admin-rich-editor")).toHaveCount(3); // introducción, reflexión, oración final
  await expect(page.locator('input[name="devCategoria"]')).toHaveCount(7);
});

test("dashboard shows the signed-in user and friendly role name", async ({ page }) => {
  await page.goto("/dashboard.html");
  await page.evaluate(() => loadDashboardRole());
  await expect(page.locator("#dashboardUserName")).toHaveText("Ana Pérez");
  await expect(page.locator("#dashboardRoleBadge")).toHaveText("Viewer");
});

test("contact verification appears immediately before submit", async ({ page }) => {
  await page.goto("/index.html");

  const order = await page.locator("#contactForm").evaluate((form) =>
    Array.from(form.children).map((element) => element.id)
  );
  expect(order.indexOf("contactTurnstile")).toBe(order.indexOf("cSubmitBtn") - 1);

  const visualOrder = await page.evaluate(() => ({
    messageBottom: document.getElementById("cMensaje").getBoundingClientRect().bottom,
    turnstileTop: document.getElementById("contactTurnstile").getBoundingClientRect().top,
    turnstileBottom: document.getElementById("contactTurnstile").getBoundingClientRect().bottom,
    submitTop: document.getElementById("cSubmitBtn").getBoundingClientRect().top
  }));
  expect(visualOrder.turnstileTop).toBeGreaterThanOrEqual(visualOrder.messageBottom);
  expect(visualOrder.submitTop).toBeGreaterThanOrEqual(visualOrder.turnstileBottom);
});

test("mission and values copy is justified on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/index.html");
  await page.locator("#openVisionModal").click();

  await expect(page.locator("#visionModal")).toHaveClass(/open/);
  const alignment = await page.evaluate(() => ({
    paragraph: getComputedStyle(document.querySelector("#visionModal .modal-content > p")).textAlign,
    value: getComputedStyle(document.querySelector("#visionModal .modal-values-list li")).textAlign
  }));
  expect(alignment).toEqual({ paragraph: "justify", value: "justify" });
});

test("mission and vision paragraphs begin with an indent", async ({ page }) => {
  await page.goto("/index.html");
  await page.locator("#openVisionModal").click();

  const indents = await page.locator("#visionModal .modal-content h3 + p").evaluateAll((paragraphs) =>
    paragraphs.map((paragraph) => parseFloat(getComputedStyle(paragraph).textIndent))
  );
  expect(indents).toHaveLength(2);
  indents.forEach((indent) => expect(indent).toBeGreaterThan(0));
});

test("mobile timeline shows every year in a vertical list", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/index.html");

  const years = page.locator("#timeline .timeline-step .year");
  await expect(years).toHaveCount(4);
  await expect(years).toHaveText(["2023", "2024", "2025", "2026"]);
  for (let index = 0; index < 4; index += 1) {
    await expect(years.nth(index)).toBeVisible();
  }

  const layout = await page.locator("#timeline .timeline-horizontal").evaluate((timeline) => ({
    overflowX: getComputedStyle(timeline).overflowX,
    columns: getComputedStyle(timeline).gridTemplateColumns,
    width: timeline.getBoundingClientRect().width,
    scrollWidth: timeline.scrollWidth
  }));
  expect(layout.overflowX).toBe("visible");
  expect(layout.scrollWidth).toBeLessThanOrEqual(Math.ceil(layout.width));
});

test("join image overlay copy remains white", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/index.html");

  const colors = await page.evaluate(() => ({
    title: getComputedStyle(document.querySelector(".join-image-overlay span")).color,
    copy: getComputedStyle(document.querySelector(".join-image-overlay p")).color
  }));
  expect(colors).toEqual({ title: "rgb(255, 255, 255)", copy: "rgb(255, 255, 255)" });
});

test("layout hides the decorative background watermark", async ({ page }) => {
  await page.goto("/index.html");

  const watermarkDisplay = await page.evaluate(() => getComputedStyle(document.body, "::before").display);
  expect(watermarkDisplay).toBe("none");
});

test("image uploads are converted and resized", async ({ page }) => {
  await page.goto("/admin.html");

  const result = await page.evaluate(async () => {
    const response = await fetch("assets/images/IMG_8287.jpeg");
    const blob = await response.blob();
    const original = new File([blob], "Prueba.jpeg", { type: blob.type });
    const optimized = await window.McpSupabase.optimizeImageForUpload(original, "eventos");
    const bitmap = await createImageBitmap(optimized);
    const output = {
      type: optimized.type,
      size: optimized.size,
      originalSize: original.size,
      width: bitmap.width,
      height: bitmap.height
    };
    bitmap.close();
    return output;
  });

  expect(result.type).toBe("image/webp");
  expect(result.size).toBeLessThan(result.originalSize);
  expect(result.width).toBeLessThanOrEqual(512);
  expect(result.height).toBeLessThanOrEqual(512);
});

test("dashboard layout is responsive without a live session", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard.html");
  await page.evaluate(() => {
    document.getElementById("dashboardAccessScreen").style.display = "none";
    document.getElementById("pdfArea").style.display = "block";
    // Contact details are only rendered for roles that may export data.
    applyDashboardRole({ is_super_admin: false, permissions: ["read_only"], modulePermissions: ["dashboard.view", "dashboard.contacts"], is_revoked: false });
    renderTable([{
      nombreCompleto: "Xiomery Mercedes de Jean Pierre",
      email: "xiomerymjeanpierre@icloud.com",
      telefono: "621 000",
      paisResidencia: "Luxemburgo",
      comunidad: "Europa",
      cristiana: "Sí",
      timestamp: "2026-07-29"
    }]);
  });

  await expect(page.locator(".user-row")).toHaveCount(1);
  await expect(page.locator(".mobile-dashboard-brand img")).toBeVisible();
  await expect(page.locator(".user-row-name")).toContainText("Xiomery Mercedes");
  await expect(page.locator(".user-row-sub")).toContainText("xiomerymjeanpierre@icloud.com");
  await expect(page.locator(".user-row-fields")).toBeHidden();
  await expect(page.locator(".user-row-extra")).toBeHidden();

  await page.locator(".user-row-toggle").click();
  await expect(page.locator(".user-row")).toHaveClass(/expanded/);
  await expect(page.locator(".user-row-fields")).toBeVisible();
  await expect(page.locator(".user-row-extra")).toBeVisible();
  await expect(page.locator(".user-row-fields").getByText("+352 621000")).toBeVisible();
  await expect(page.locator('.user-quick-actions a[href^="mailto:"]')).toHaveCount(1);
  await expect(page.locator('.user-quick-actions a[href="tel:+352621000"]')).toHaveCount(1);
  await expect(page.locator('.user-quick-actions a[href="https://wa.me/352621000"]')).toHaveCount(1);

  await page.evaluate(() => applyDashboardRole({ is_super_admin: false, permissions: ["read_only"], roleName: "Viewer", modulePermissions: ["dashboard.view"], is_revoked: false }));
  await expect(page.locator("#exportCsvBtn")).toBeHidden();
  await expect(page.locator("#exportPdfBtn")).toBeHidden();
  await expect(page.locator("#dashboardRoleBadge")).toHaveText("Viewer");
  await page.evaluate(() => applyDashboardRole({ is_super_admin: false, permissions: ["read_only"], roleName: "Manager", modulePermissions: ["dashboard.view", "dashboard.contacts"], is_revoked: false }));
  await expect(page.locator("#exportCsvBtn")).toBeVisible();
  await expect(page.locator("#exportPdfBtn")).toBeVisible();
  await expect(page.locator("#dashboardRoleBadge")).toHaveText("Manager");

  const layout = await page.evaluate(() => {
    const row = document.querySelector(".user-row").getBoundingClientRect();
    const panel = document.querySelector(".table-panel").getBoundingClientRect();
    const nameStyle = getComputedStyle(document.querySelector(".user-row-name"));
    return {
      pageOverflows: document.documentElement.scrollWidth > window.innerWidth,
      rowInsidePanel: row.left >= panel.left && row.right <= panel.right + 1,
      nameWhiteSpace: nameStyle.whiteSpace,
      toggleLabel: document.querySelector(".user-row-toggle").getAttribute("aria-label"),
      fieldColumns: getComputedStyle(document.querySelector(".user-row-fields")).gridTemplateColumns.split(" ").length
    };
  });
  expect(layout).toEqual({
    pageOverflows: false,
    rowInsidePanel: true,
    nameWhiteSpace: "normal",
    toggleLabel: "Ocultar detalles",
    fieldColumns: 2
  });
});

test("dashboard mobile filters and pagination stay compact", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard.html");
  await page.evaluate(() => {
    document.getElementById("dashboardAccessScreen").style.display = "none";
    document.getElementById("pdfArea").style.display = "block";
    allUsers = Array.from({ length: 12 }, (_, index) => normalizeUser({
      nombre: `Mujer ${index + 1}`,
      email: `mujer${index + 1}@example.com`,
      telefono: `+352621000${index}`,
      pais_residencia: "Luxemburgo",
      comunidad: "Europa",
      cristiana: "Sí"
    }, index));
    filteredUsers = [...allUsers];
    currentPage = 1;
    renderCurrentPage();

    const upcoming = new Date();
    upcoming.setDate(upcoming.getDate() + 5);
    allUsers[0].fechaNacimiento = `1990-${String(upcoming.getMonth() + 1).padStart(2, "0")}-${String(upcoming.getDate()).padStart(2, "0")}`;
    renderDashboardInsights();
  });

  await expect(page.locator(".user-row")).toHaveCount(10);
  await expect(page.locator("#paginationSummary")).toHaveText("Mostrando 1–10 de 12");
  await expect(page.locator(".birthday-date-tag")).toHaveCount(1);
  await expect(page.locator(".birthday-days-tag")).toHaveText("En 5 días");
  await page.locator("#paginationNextBtn").click();
  await expect(page.locator(".user-row")).toHaveCount(2);
  await expect(page.locator("#paginationSummary")).toHaveText("Mostrando 11–12 de 12");
  await page.locator("#pageSizeSelect").selectOption("25");
  await expect(page.locator(".user-row")).toHaveCount(12);
  await expect(page.locator("#dashboardPagination")).toBeHidden();

  await expect(page.locator("#paisFilter")).toBeHidden();
  await page.locator("#mobileFiltersBtn").click();
  await expect(page.locator("#paisFilter")).toBeVisible();
});

test("CRUD can edit or delete a member while read-only roles cannot", async ({ page }) => {
  await page.goto("/dashboard.html");
  await page.evaluate(() => {
    document.getElementById("dashboardAccessScreen").style.display = "none";
    document.getElementById("pdfArea").style.display = "block";
    applyDashboardRole({ is_super_admin: true, permissions: ["read_only"], is_revoked: false });
    allUsers = [normalizeUser({
      id: 42,
      nombre: "Díomeris",
      apellido: "Ferrer",
      email: "diomeris@example.com",
      telefono: "+18096941260",
      pais_residencia: "República Dominicana",
      comunidad: "República Dominicana",
      cristiana: "Sí"
    }, 0)];
    filteredUsers = [...allUsers];
    renderCurrentPage();
  });

  await page.locator(".user-row-toggle").click();
  await expect(page.getByRole("button", { name: "Editar" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Eliminar" })).toBeVisible();
  await page.getByRole("button", { name: "Editar" }).click();
  await expect(page.locator("#dashboardRecordModal")).toBeVisible();
  await expect(page.locator("#dashboardRecordNombre")).toHaveValue("Díomeris");
  await expect(page.locator("#dashboardRecordEmail")).toHaveValue("diomeris@example.com");
  await expect(page.locator("#dashboardRecordPaisResidencia")).toHaveValue("República Dominicana");
  const countryCatalogCounts = await page.evaluate(() => ({
    shared: window.McpFormOptions.countries.length,
    birth: document.querySelector("#dashboardRecordPaisNacimiento").options.length - 1,
    residence: document.querySelector("#dashboardRecordPaisResidencia").options.length - 1
  }));
  expect(countryCatalogCounts.birth).toBe(countryCatalogCounts.shared);
  expect(countryCatalogCounts.residence).toBe(countryCatalogCounts.shared);
  expect(countryCatalogCounts.shared).toBeGreaterThan(190);
  await expect(page.locator("#dashboardRecordComunidad option")).toHaveText(["Seleccione una comunidad", "Europa", "Estados Unidos", "República Dominicana"]);
  await expect(page.locator("#dashboardRecordEstatusMatrimonial option")).toHaveText(["Seleccione una opción", "Casada", "Soltera", "Divorciada", "Viuda"]);
  await page.getByRole("button", { name: "Cancelar" }).click();

  await page.evaluate(() => applyDashboardRole({ is_super_admin: false, permissions: ["read_only"], is_revoked: false }));
  await page.locator(".user-row-toggle").click();
  await expect(page.getByRole("button", { name: "Editar" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Eliminar" })).toHaveCount(0);
});

test("dashboard PDF exports a clean data table instead of the full page", async ({ page }) => {
  await page.route("**/jspdf.umd.min.js", (route) => route.fulfill({
    contentType: "application/javascript",
    body: `
      class MockPdf {
        static API = { autoTable() {} };
        constructor() {
          this.internal = { pageSize: { getWidth: () => 297, getHeight: () => 210 }, getNumberOfPages: () => 1 };
        }
        setTextColor() {} setFont() {} setFontSize() {} text() {} setPage() {}
        autoTable(options) { window.__pdfTableOptions = options; }
        save(name) { window.__pdfSavedName = name; }
      }
      window.jspdf = { jsPDF: MockPdf };
    `
  }));
  await page.route("**/jspdf.plugin.autotable.min.js", (route) => route.fulfill({ contentType: "application/javascript", body: "" }));
  await page.goto("/dashboard.html");
  await page.evaluate(() => {
    applyDashboardRole({ is_super_admin: false, permissions: ["read_only"], modulePermissions: ["dashboard.view", "dashboard.contacts"], is_revoked: false });
    filteredUsers = [normalizeUser({
      nombre: "Ana",
      apellido: "Pérez",
      email: "ana@example.com",
      telefono: "621000",
      pais_residencia: "Luxemburgo",
      comunidad: "Europa",
      cristiana: "Sí"
    }, 0)];
  });

  await page.evaluate(() => exportPDF());
  await expect.poll(() => page.evaluate(() => window.__pdfSavedName || "")).toMatch(/^lista-usuarias-\d{4}-\d{2}-\d{2}\.pdf$/);
  const table = await page.evaluate(() => ({
    headers: window.__pdfTableOptions.head[0],
    firstRow: window.__pdfTableOptions.body[0]
  }));
  expect(table.headers).toContain("Nombre");
  expect(table.headers).toContain("País residencia");
  expect(table.headers).not.toContain("Comentarios");
  expect(table.headers).toHaveLength(11);
  expect(table.firstRow).toHaveLength(11);
  expect(table.firstRow).toContain("Ana Pérez");
  expect(table.firstRow).toContain("ana@example.com");
});

test("dashboard hides contact details from simple-view accounts", async ({ page }) => {
  await page.goto("/dashboard.html");
  await page.evaluate(() => {
    document.getElementById("dashboardAccessScreen").style.display = "none";
    document.getElementById("pdfArea").style.display = "block";
    applyDashboardRole({ is_super_admin: false, permissions: ["read_only"], is_revoked: false });
    renderTable([{ nombreCompleto: "Ana Prueba", email: "ana@example.com", telefono: "621 000", paisResidencia: "Luxemburgo", comunidad: "Europa", cristiana: "Sí", timestamp: "2026-07-29" }]);
  });
  await expect(page.locator(".user-row-name")).toContainText("Ana Prueba");
  await expect(page.locator(".user-row")).not.toContainText("ana@example.com");
  await expect(page.locator(".user-row")).not.toContainText("621");
});

test("super admin manages contact and join e-mail recipients by community", async ({ page }) => {
  await page.goto("/admin.html");
  await page.evaluate(() => {
    const rows = [
      { id: "1", form: "contact", comunidad: null, email: "contacto@example.org", nombre: "Oficina", active: true },
      { id: "2", form: "join", comunidad: "Europa", email: "europa@example.org", nombre: null, active: true },
      { id: "3", form: "join", comunidad: "República Dominicana", email: "rd@example.org", nombre: "Equipo RD", active: false },
    ];
    window.__recipientWrites = [];
    const builder = () => {
      const q = {
        select: () => q, order: () => Promise.resolve({ data: rows.map((r) => ({ ...r })), error: null }),
        insert: (value) => { window.__recipientWrites.push(["insert", value]); [].concat(value).forEach((v) => rows.push({ id: String(rows.length + 1), active: true, ...v })); return Promise.resolve({ error: null }); },
        update: (value) => ({ eq: (_c, id) => { window.__recipientWrites.push(["update", id, value]); Object.assign(rows.find((r) => r.id === id), value); return Promise.resolve({ error: null }); } }),
        delete: () => ({ eq: () => Promise.resolve({ error: null }) }),
      };
      return q;
    };
    // manage-users exposes the CONTACT_EMAIL backup to the Super Admin.
    const functions = { invoke: (name, { body }) => Promise.resolve(name === "manage-users" && body.action === "form_recipients_fallback" ? { data: { ok: true, fallback: ["principal@example.org"] }, error: null } : { data: null, error: new Error("unexpected") }) };
    window.McpSupabase.getSupabaseBrowserClient = () => ({ from: builder, functions });
    document.getElementById("adminLoginCard").style.display = "none";
    document.getElementById("adminDashboard").style.display = "block";
    document.body.classList.remove("admin-locked");
    document.body.classList.add("admin-unlocked");
    document.querySelector('[data-admin-tab="correos"]').click();
    return window.initRecipientsAdmin({ is_super_admin: true, permissions: [] });
  });

  const groups = page.locator(".admin-recipient-group");
  await expect(groups).toHaveCount(5);
  await expect(groups.nth(0)).toContainText("contacto@example.org");
  await expect(groups.filter({ hasText: "Únete · Europa" })).toContainText("europa@example.org");
  // Empty groups show who really receives today: the backup address.
  await expect(groups.nth(0)).not.toContainText("principal@example.org");
  await expect(groups.filter({ hasText: "Únete · Estados Unidos" })).toContainText("principal@example.org");
  await expect(groups.filter({ hasText: "Únete · Estados Unidos" }).locator(".admin-recipient-badge")).toHaveText("Principal");
  // RD only has a paused recipient, so the backup still receives.
  await expect(groups.filter({ hasText: "Únete · República Dominicana" })).toContainText("principal@example.org");

  // "Añadir" on the Europa group preselects Únete + Europa.
  await groups.filter({ hasText: "Únete · Europa" }).getByRole("button", { name: "Añadir" }).click();
  await expect(page.locator("#adminRecipientComunidadField")).toBeVisible();
  await expect(page.locator("#adminRecipientComunidad")).toHaveValue("Europa");
  await page.fill("#adminRecipientEmail", "Lider.EU@Example.org");
  await page.locator("#adminRecipientForm button[type=submit]").click();
  await expect(groups.filter({ hasText: "Únete · Europa" })).toContainText("lider.eu@example.org");

  await page.getByRole("switch", { name: "Activo rd@example.org" }).click();
  await expect(groups.filter({ hasText: "Únete · República Dominicana" })).not.toContainText("principal@example.org");

  // First recipient of a group that relied on the backup: the backup is kept too.
  await groups.filter({ hasText: "Únete · Todas las comunidades" }).getByRole("button", { name: "Añadir" }).click();
  await page.fill("#adminRecipientEmail", "todas@example.org");
  await page.locator("#adminRecipientForm button[type=submit]").click();
  await expect(groups.filter({ hasText: "Únete · Estados Unidos" })).toContainText("Reciben (Todas las comunidades): todas@example.org, principal@example.org");
  await expect(groups.filter({ hasText: "Únete · Europa" })).toContainText("También reciben (Todas las comunidades)");

  const writes = await page.evaluate(() => window.__recipientWrites);
  expect(writes[0]).toEqual(["insert", [{ form: "join", comunidad: "Europa", email: "lider.eu@example.org", nombre: null }]]);
  expect(writes[1]).toEqual(["update", "3", { active: true }]);
  expect(writes[2]).toEqual(["insert", [
    { form: "join", comunidad: null, email: "todas@example.org", nombre: null },
    { form: "join", comunidad: null, email: "principal@example.org", nombre: "Correo principal" },
  ]]);
});
