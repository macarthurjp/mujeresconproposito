// Rediseño UX/UI de la Tienda (2026-12): validación dirigida de los cambios en la web real contra Supabase LOCAL.
// País del colaborador (ISO 3166-1), teléfonos internacionales (E.164), correos, tallas/colores estructurados, porcentaje de aporte,
// pedido del comprador, detalle de liquidación con doble validación y ausencia de desbordamiento horizontal en móvil.
//   MCP_E2E_REAL=1 SB_URL=http://127.0.0.1:58321 SB_ANON=… SB_SERVICE=… npx playwright test tests/tienda-real-ux.spec.js --workers=1
const { test, expect } = require("@playwright/test");
const { REAL, API, svc, rpcComo, token, crearUsuario, concederFinancieros, prepararPagina } = require("./real-comun");

test.describe.configure({ mode: "serial", timeout: 120000 });
test.skip(!REAL, "Solo con MCP_E2E_REAL=1 contra Supabase local real");

const RUN = Date.now().toString(36);
const PASS = `Ux-${RUN}-k7!`;
// Teléfono único por ejecución: la base limita a 5 órdenes por teléfono y hora (anti-abuso real).
const TEL4 = String(Date.now()).slice(-4);
const U = Object.fromEntries(["TIE", "TP", "TV", "SA"].map((k) => [k, { email: `ux-${k.toLowerCase()}-${RUN}@test.local`, password: PASS }]));
const VER = ["store_orders.view", "store_vendors.view"];
const ctx = { uid: {} };

async function entrar(browser, k, viewport) {
  const cx = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: viewport || { width: 1280, height: 900 } });
  const p = await cx.newPage(); await prepararPagina(p);
  await p.goto("/tienda-admin.html");
  await p.locator("#loginEmail").fill(U[k].email); await p.locator("#loginPass").fill(U[k].password);
  await p.getByRole("button", { name: "Entrar" }).click();
  await expect(p.locator("#tabs [role=tab]").first()).toBeVisible({ timeout: 20000 });
  return p;
}
const elegir = async (p, combo, texto) => { await combo.click(); await p.keyboard.type(texto); await p.keyboard.press("Enter"); };

test("UX-PREP: usuarios sintéticos con roles centrales", async () => {
  ctx.uid.SA = await crearUsuario({ ...U.SA, nombre: "UX Superadmin", superadmin: true });
  ctx.uid.TIE = await crearUsuario({ ...U.TIE, nombre: "UX Catálogo", permisos: ["store_articles.view", "store_articles.create", "store_articles.edit", "store_articles.publish", "store_vendors.view", "store_vendors.manage", "store_orders.view", "store_agreements.manage"], rol: `UX TIE ${RUN}` });
  ctx.uid.TP = await crearUsuario({ ...U.TP, nombre: "UX Tesorería prepara", permisos: [...VER, "store_finance.view", "store_finance.contributions", "store_finance.prepare", "store_finance.receipts"], rol: `UX TP ${RUN}` });
  ctx.uid.TV = await crearUsuario({ ...U.TV, nombre: "UX Tesorería valida", permisos: [...VER, "store_finance.view", "store_finance.contributions", "store_finance.settle", "store_finance.receipts"], rol: `UX TV ${RUN}` });
});

test("colaborador: país obligatorio al crear, teléfono internacional (E.164) y correo validado junto al campo", async ({ browser }) => {
  const p = await entrar(browser, "TIE");
  await p.getByRole("tab", { name: "Colaboradores" }).click();
  await p.getByRole("button", { name: "Nuevo colaborador" }).click();
  const dlg = p.getByRole("dialog");
  await dlg.getByLabel("Nombre comercial").fill(`Atelier UX ${RUN}`);
  await dlg.getByLabel("Correo de contacto").fill("correo-sin-dominio@");
  await dlg.getByRole("button", { name: "Crear colaborador" }).click();
  await expect(dlg.getByText("Elige el país del colaborador.")).toBeVisible();
  await expect(dlg.getByText("Introduce una dirección de correo electrónico válida.")).toBeVisible();
  await expect(dlg.getByText("El teléfono de contacto es obligatorio.")).toBeVisible();
  await elegir(p, dlg.getByRole("combobox", { name: "País", exact: true }), "Haití");
  await expect(dlg.getByRole("combobox", { name: "País", exact: true })).toContainText("Haití");
  await dlg.getByLabel("Correo de contacto").fill("  Atelier.UX@Example.org ");
  await dlg.getByLabel("Teléfono de contacto", { exact: true }).fill("12");
  await dlg.getByRole("button", { name: "Crear colaborador" }).click();
  await expect(dlg.locator(".ui-field-error").filter({ hasText: /Faltan dígitos|no es válido|no se reconoce/ })).toBeVisible();
  await dlg.getByLabel("Teléfono de contacto", { exact: true }).fill("34 12 3456");   // móvil de Haití (+509), prefijo sugerido por el país
  await dlg.getByLabel("Teléfono para compradores").fill("+352 621 123 456");          // número de otro país, escrito con «+»
  await dlg.getByRole("button", { name: "Crear colaborador" }).click();
  await expect(dlg).toBeHidden({ timeout: 15000 });
  const [v] = await svc("GET", `/rest/v1/tienda_vendedores?nombre_comercial=eq.${encodeURIComponent(`Atelier UX ${RUN}`)}&select=id,pais,contacto_email,contacto_telefono,telefono_publico,moneda`);
  expect(v).toMatchObject({ pais: "HT", contacto_email: "atelier.ux@example.org", contacto_telefono: "+50934123456", telefono_publico: "+352621123456", moneda: "DOP" });
  ctx.vendedor = v.id;
  await expect(p.getByText(`Atelier UX ${RUN}`)).toBeVisible();
  await expect(p.locator(".ta-row", { hasText: `Atelier UX ${RUN}` })).toContainText("Haití");
  // Filtro por país
  await p.getByLabel("País").selectOption("HT");
  await expect(p.locator(".ta-row", { hasText: `Atelier UX ${RUN}` })).toBeVisible();
});

test("colaborador existente sin país: se muestra «Sin país registrado» y se completa por edición", async ({ browser }) => {
  const [v] = await svc("POST", "/rest/v1/tienda_vendedores", { codigo: `V9${String(Date.now()).slice(-5)}`, nombre_comercial: `Sin país UX ${RUN}`, contacto_email: `sin-pais-${RUN}@test.local`, contacto_telefono: "+50934123457" });
  expect(v.pais).toBeNull();                                   // sin valor por defecto: no se supone ningún país
  const p = await entrar(browser, "TIE");
  await p.getByRole("tab", { name: "Colaboradores" }).click();
  const row = p.locator(".ta-row", { hasText: `Sin país UX ${RUN}` });
  await expect(row).toContainText("Sin país registrado");
  await row.getByRole("button", { name: "Ver detalle" }).click();
  await p.getByRole("dialog").getByRole("button", { name: "Editar", exact: true }).click();
  const dlg = p.getByRole("dialog");
  await expect(dlg.getByRole("combobox", { name: "País", exact: true })).toContainText("Sin país registrado");
  await elegir(p, dlg.getByRole("combobox", { name: "País", exact: true }), "Luxemburgo");
  await dlg.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(dlg).toBeHidden({ timeout: 15000 });
  const [w] = await svc("GET", `/rest/v1/tienda_vendedores?id=eq.${v.id}&select=pais`);
  expect(w.pais).toBe("LU");
});

test("artículo: tallas y colores por selección (sin texto libre), existencias por combinación y aporte en %", async ({ browser }) => {
  const [cat] = await svc("POST", "/rest/v1/tienda_categorias", { nombre: `UX ${RUN}`, activa: true });
  ctx.cat = cat.id;
  const p = await entrar(browser, "TIE");
  await p.getByRole("button", { name: "Nuevo artículo" }).click();
  const dlg = p.getByRole("dialog");
  await dlg.getByLabel("Nombre").fill(`Polo UX ${RUN}`); await dlg.getByLabel("Código SKU").fill(`UX-${RUN}`);
  await dlg.getByLabel("Descripción").fill("Polo de prueba del rediseño.");
  await elegir(p, dlg.getByRole("combobox", { name: "Categoría" }), `UX ${RUN}`);
  await elegir(p, dlg.getByRole("combobox", { name: "Colaborador" }), `Atelier UX ${RUN}`);
  await dlg.getByLabel("Precio sin ITBIS").fill("1000"); await dlg.getByLabel("Descuento").fill("10"); await dlg.getByLabel("ITBIS").fill("18");
  await dlg.getByLabel("Aporte solidario").fill("150");
  await dlg.getByRole("button", { name: "Crear artículo" }).click();
  await expect(dlg.getByText(/El aporte solidario debe ser mayor que 0 % y no superar el 100 %/)).toBeVisible();
  await dlg.getByLabel("Aporte solidario").fill("15");
  // Desglose informativo: neto 900,00 → aporte 15 % = 135,00
  await expect(dlg.locator(".ta-calc")).toContainText("Aporte solidario 15 %");
  await expect(dlg.locator(".ta-calc")).toContainText("135.00");
  await dlg.getByRole("radio", { name: "Por talla y color" }).click();
  for (const t of ["S", "M"]) await dlg.getByRole("group", { name: "Tallas" }).getByRole("button", { name: t, exact: true }).click();
  for (const c of ["Blanco", "Negro"]) await dlg.getByRole("group", { name: "Colores" }).getByRole("button", { name: c, exact: true }).click();
  const cantidades = dlg.locator(".ta-matrix input");
  await expect(cantidades).toHaveCount(4);
  for (let i = 0; i < 4; i++) await cantidades.nth(i).fill(String(i + 2));
  await dlg.getByRole("button", { name: "Crear artículo" }).click();
  await expect(dlg).toBeHidden({ timeout: 20000 });
  const [art] = await svc("GET", `/rest/v1/tienda_articulos?sku=eq.UX-${RUN}&select=id,aporte_pct,descuento_pct,usa_variantes,vendedor_id,tienda_variantes(talla,color,cantidad)`);
  expect(art).toMatchObject({ aporte_pct: 15, descuento_pct: 10, usa_variantes: true, vendedor_id: ctx.vendedor });
  expect(art.tienda_variantes.map((v) => `${v.talla}|${v.color}|${v.cantidad}`).sort()).toEqual(["M|Blanco|4", "M|Negro|5", "S|Blanco|2", "S|Negro|3"]);
  await expect(p.locator(".ta-row", { hasText: `Polo UX ${RUN}` })).toContainText("Aporte solidario 15 %");
  ctx.articulo = art.id;
  await svc("PATCH", `/rest/v1/tienda_articulos?id=eq.${art.id}`, { estado: "publicado" });   // necesita imagen para publicar desde la UI
});

test("comprador: variantes con muestra de color, teléfono validado y normalizado a E.164, correo sin espacios", async ({ browser }) => {
  await svc("POST", "/rest/v1/tienda_imagenes", { articulo_id: ctx.articulo, url: `${API}/storage/v1/object/public/mcp930-images/tienda/demo-camiseta-blanca.jpg`, orden: 0, principal: true }).catch(() => {});
  const cx = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 390, height: 844 } });
  const p = await cx.newPage(); await prepararPagina(p);
  await p.goto("/tienda.html");
  await p.getByRole("button", { name: new RegExp(`Polo UX ${RUN}`) }).click();
  await p.getByRole("group", { name: "Talla" }).getByRole("button", { name: "M", exact: true }).click();
  const negro = p.getByRole("group", { name: "Color" }).getByRole("button", { name: "Negro", exact: true });
  await expect(negro.locator(".ui-swatch")).toBeVisible();
  await negro.click();
  await p.getByRole("button", { name: "Agregar al carrito" }).click();
  await p.locator("#openCart").click(); await p.getByRole("button", { name: "Procesar orden" }).click();
  await expect(p.locator(".t-summary")).toContainText("Total");
  await p.locator("#f_nombre").fill("Lucía"); await p.locator("#f_apellido").fill(`UX ${RUN}`);
  await p.locator("#f_telefono").fill("555");
  await p.locator("#f_email").fill(" lucia.ux@ejemplo .com");
  await p.locator("#f_priv").check();
  await p.getByRole("button", { name: /Confirmar orden/ }).click();
  await expect(p.locator(".ui-field-error").filter({ hasText: /Faltan dígitos|no es válido|no se reconoce/ })).toBeVisible();
  await p.locator("#f_telefono").fill(`809 555 ${TEL4}`);
  await p.getByRole("button", { name: /Confirmar orden/ }).click();
  await expect(p.locator(".t-done")).toBeVisible({ timeout: 30000 });
  const [o] = await svc("GET", `/rest/v1/tienda_ordenes?apellido=eq.${encodeURIComponent(`UX ${RUN}`)}&select=id,telefono,email`);
  expect(o.telefono).toBe(`+1809555${TEL4}`);
  expect(o.email).toBe("lucia.ux@ejemplo.com");
  ctx.orden = o.id;
  const noDesborda = await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(noDesborda).toBe(true);
});

test("aportes: liquidación en vistas nuevas; quien la preparó no ve «Validar»; otra persona sí, con detalle por secciones", async ({ browser }) => {
  const ops = await svc("GET", `/rest/v1/tienda_orden_vendedores?orden_id=eq.${ctx.orden}&select=id`);
  // Pago (clave financiera explícita concedida a TV por el servicio local, como en las demás suites) y entrega (superadministradora).
  await concederFinancieros(ctx.uid.TV, ["store_orders.confirm_payment"]);
  const pago = await rpcComo(await token(U.TV.email, U.TV.password), "tienda_op_confirmar_pago", { p_operacion: ops[0].id, p_referencia: null });
  expect(pago.ok, pago.txt).toBe(true);
  const ent = await rpcComo(await token(U.SA.email, U.SA.password), "tienda_op_entregar", { p_operacion: ops[0].id });
  expect(ent.ok, ent.txt).toBe(true);
  const tTP = await token(U.TP.email, U.TP.password);
  const prep = await rpcComo(tTP, "tienda_liquidacion_preparar", { p_vendedor: ctx.vendedor, p_operaciones: [ops[0].id], p_desde: null, p_hasta: null, p_notas: null, p_excepcion: null });
  expect(prep.ok, prep.txt).toBe(true);
  const [liq] = await svc("GET", `/rest/v1/tienda_liquidaciones_vendedor?id=eq.${prep.data}&select=numero`);

  const pTP = await entrar(browser, "TP");
  await pTP.getByRole("tab", { name: /Aportes/ }).click();
  for (const v of ["Resumen", "Aportes", "Liquidaciones", "Créditos y ajustes", "Informes"]) await expect(pTP.getByRole("tab", { name: v, exact: true })).toBeVisible();
  await pTP.getByRole("tab", { name: "Liquidaciones", exact: true }).click();
  await pTP.locator("tr", { hasText: liq.numero }).getByRole("button", { name: "Ver" }).click();
  const d1 = pTP.getByRole("dialog");
  for (const h of ["Información general", "Desglose financiero", "Operaciones incluidas", "Recepciones (cobros)", "Justificantes", "Ajustes y créditos", "Historial y auditoría"]) await expect(d1.getByRole("heading", { name: h })).toBeVisible();
  await expect(d1.getByText("La preparaste tú: debe validarla otra persona.")).toBeVisible();
  await expect(d1.getByRole("button", { name: "Validar", exact: true })).toHaveCount(0);

  const pTV = await entrar(browser, "TV");
  await pTV.getByRole("tab", { name: /Aportes/ }).click();
  await pTV.getByRole("tab", { name: "Liquidaciones", exact: true }).click();
  await pTV.locator("tr", { hasText: liq.numero }).getByRole("button", { name: "Ver" }).click();
  await expect(pTV.getByRole("dialog").getByRole("button", { name: "Validar", exact: true })).toBeVisible();
  // Vista «Aportes»: porcentaje aplicado con unidad y base de cálculo
  await pTV.locator(".t-close").last().click();
  await pTV.getByRole("tab", { name: "Aportes", exact: true }).click();
  const fila = pTV.locator("tr", { hasText: /MCP-.*/ }).filter({ hasText: `Atelier UX ${RUN}` }).first();
  await expect(fila).toContainText("15 %");
});

test("acuerdo del colaborador: porcentaje general fijo para todos sus artículos (bloqueado en el catálogo) o por artículo", async ({ browser }) => {
  const p = await entrar(browser, "TIE");
  await p.getByRole("tab", { name: "Colaboradores" }).click();
  await p.locator(".ta-row", { hasText: `Atelier UX ${RUN}` }).getByRole("button", { name: "Ver detalle" }).click();
  await p.getByRole("dialog").getByRole("button", { name: "Editar", exact: true }).click();   // ficha en modo consulta → formulario
  const dlg = p.getByRole("dialog");
  await dlg.getByRole("radio", { name: "Porcentaje general del acuerdo" }).click();
  await dlg.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(dlg.locator(".ui-field-error", { hasText: /mayor que 0 %/ })).toBeVisible();     // obligatorio con acuerdo general
  await dlg.getByLabel("Porcentaje general del acuerdo").fill("12.5");
  await dlg.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(dlg.locator(".ui-field-error", { hasText: "Explica el cambio del acuerdo" })).toBeVisible();   // DR-UX04: justificación obligatoria
  await dlg.getByLabel("Justificación del cambio").fill("Acuerdo general firmado con el taller");
  await dlg.getByRole("button", { name: "Guardar cambios" }).click();
  await p.getByRole("dialog", { name: "Aplicar el acuerdo a sus artículos" }).getByRole("button", { name: "Aplicar acuerdo" }).click();
  await expect(p.locator(".ta-row", { hasText: `Atelier UX ${RUN}` })).toContainText("Aporte general del acuerdo: 12.5 %");
  const [v] = await svc("GET", `/rest/v1/tienda_vendedores?id=eq.${ctx.vendedor}&select=aporte_modo,aporte_pct`);
  expect(v).toEqual({ aporte_modo: "general", aporte_pct: 12.5 });
  const [a] = await svc("GET", `/rest/v1/tienda_articulos?id=eq.${ctx.articulo}&select=aporte_pct`);
  expect(a.aporte_pct).toBe(12.5);                                                                 // el artículo sigue el acuerdo
  const [linea] = await svc("GET", `/rest/v1/tienda_orden_lineas?orden_id=eq.${ctx.orden}&select=aporte_pct`);
  expect(linea.aporte_pct).toBe(15);                                                               // el pedido anterior conserva su porcentaje
  const hist = (await rpcComo(await token(U.TIE.email, U.TIE.password), "tienda_acuerdo_historial", { p_vendedor: ctx.vendedor })).data;   // antes/después, autor, motivo
  expect(hist[0].responsable).toBe("UX Catálogo");
  expect(hist[0]).toMatchObject({ accion: "acuerdo.modificado", detalle: { antes: { modo: "por_articulo" }, despues: { modo: "general", pct: 12.5 }, motivo: "Acuerdo general firmado con el taller" } });
  // En el catálogo el porcentaje queda fijado por el acuerdo
  await p.getByRole("tab", { name: "Artículos" }).click();
  await p.getByRole("combobox", { name: "Estado" }).selectOption("").catch(() => {});
  await p.locator(".ta-row", { hasText: `Polo UX ${RUN}` }).getByRole("button", { name: "Ver detalle" }).click();
  await p.getByRole("dialog").getByRole("button", { name: "Editar", exact: true }).click();   // ficha en modo consulta → formulario
  const art = p.getByRole("dialog");
  await expect(art.getByLabel("Aporte solidario")).toBeDisabled();
  await expect(art.getByText(/Fijado por el acuerdo general con Atelier UX/)).toBeVisible();
  // Al CREAR un artículo y elegir ese colaborador, el porcentaje del acuerdo aparece ya fijado y deshabilitado
  await art.locator(".t-close").click();
  await p.getByRole("button", { name: "Nuevo artículo" }).click();
  const nuevo = p.getByRole("dialog", { name: "Nuevo artículo" });
  await expect(nuevo.getByLabel("Aporte solidario")).toBeEnabled();
  await elegir(p, nuevo.getByRole("combobox", { name: "Colaborador", exact: true }), `Atelier UX ${RUN}`);
  await expect(nuevo.getByLabel("Aporte solidario")).toBeDisabled();
  await expect(nuevo.getByLabel("Aporte solidario")).toHaveValue("12.5");
  await nuevo.getByLabel("Precio sin ITBIS").fill("1000");
  await expect(nuevo.locator(".ta-calc")).toContainText("Aporte solidario 12.5 %");
  // Volver a «por artículo» libera el campo
  await nuevo.locator(".t-close").click();
  await p.getByRole("tab", { name: "Colaboradores" }).click();
  await p.locator(".ta-row", { hasText: `Atelier UX ${RUN}` }).getByRole("button", { name: "Ver detalle" }).click();
  await p.getByRole("dialog").getByRole("button", { name: "Editar", exact: true }).click();   // ficha en modo consulta → formulario
  await p.getByRole("dialog").getByRole("radio", { name: "Por artículo (catálogo)" }).click();
  await p.getByRole("dialog").getByLabel("Justificación del cambio").fill("Vuelve al aporte por artículo");
  await p.getByRole("dialog").getByRole("button", { name: "Guardar cambios" }).click();
  await expect(p.locator(".ta-row", { hasText: `Atelier UX ${RUN}` })).toContainText("Aporte por artículo");
  const [w] = await svc("GET", `/rest/v1/tienda_vendedores?id=eq.${ctx.vendedor}&select=aporte_modo,aporte_pct`);
  expect(w).toEqual({ aporte_modo: "por_articulo", aporte_pct: null });
});

test("configuración: moneda con selector (solo monedas admitidas) bloqueada con operaciones pendientes; teléfono y correo validados", async ({ browser }) => {
  const p = await entrar(browser, "SA");
  await p.getByRole("tab", { name: "Configuración" }).click();
  await p.getByRole("button", { name: "Editar", exact: true }).click();   // la configuración se abre en modo consulta
  const moneda = p.getByRole("combobox", { name: "Moneda de la tienda" });
  await expect(moneda).toBeDisabled();
  await expect(p.getByText(/No se puede cambiar ahora/)).toBeVisible();
  await p.getByLabel("Correo de contacto").fill("no-es-correo");
  await p.getByRole("button", { name: "Guardar parámetros" }).click();
  await expect(p.getByText("Introduce una dirección de correo electrónico válida.")).toBeVisible();
});

test("responsive: administración sin desbordamiento horizontal en móvil", async ({ browser }) => {
  const p = await entrar(browser, "TV", { width: 390, height: 844 });
  for (const tab of [/Aportes/, "Colaboradores", "Órdenes"]) {
    await p.getByRole("tab", { name: tab }).click(); await p.waitForTimeout(1500);
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  }
});
