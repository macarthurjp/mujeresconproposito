// Humo de los componentes CENTRALES de MCP930 que la Tienda Solidaria reutiliza (autenticación, usuarios, invitaciones, roles,
// permisos y centro de notificaciones) contra Supabase LOCAL REAL. No audita módulos ajenos: solo comprueba que siguen funcionando
// tras las migraciones de la tienda (20261209–20261216). Datos sintéticos; correo solo a Mailpit local.
//   MCP_E2E_REAL=1 SB_URL=… SB_ANON=… SB_SERVICE=… npx playwright test tests/mcp930-humo-central.spec.js --workers=1
const { test, expect } = require("@playwright/test");
const { REAL, API, ANON, svc, http, token, crearUsuario } = require("./real-comun");

test.describe.configure({ mode: "serial", timeout: 120000 });
test.skip(!REAL, "Solo con MCP_E2E_REAL=1 contra Supabase local real");

const RUN = Date.now().toString(36);
const PASS = `Hc-${RUN}-k7!`;
const MAILPIT = process.env.MAILPIT_URL || "http://127.0.0.1:58324";
const U = Object.fromEntries(["SA", "NOT", "REC", "Y"].map((k) => [k, { email: `hc-${k.toLowerCase()}-${RUN}@test.local`, password: PASS }]));
const ctx = { tok: {}, uid: {} };
const tk = async (k) => (ctx.tok[k] = ctx.tok[k] || await token(U[k].email, U[k].password));
const rpc = async (k, fn, args) => http("POST", `/rest/v1/rpc/${fn}`, args || {}, { apikey: ANON, Authorization: `Bearer ${k === "anon" ? ANON : await tk(k)}` });
const rest = async (k, method, p, body) => http(method, p, body, { apikey: ANON, Authorization: `Bearer ${await tk(k)}`, Prefer: "return=representation" });
const users = async (k, body) => {
  const r = await fetch(`${API}/functions/v1/manage-users`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${await tk(k)}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};

test("HC-1 autenticación: inicio de sesión real; contraseña errónea rechazada; sesión anónima sin permisos de administración", async () => {
  ctx.uid.SA = await crearUsuario({ ...U.SA, nombre: "HC Superadmin", superadmin: true });
  ctx.uid.NOT = await crearUsuario({ ...U.NOT, nombre: "HC Avisos", rol: `HC Avisos ${RUN}`, permisos: ["notices.view", "notices.send"] });
  ctx.uid.REC = await crearUsuario({ ...U.REC, nombre: "HC Destinatarios tienda", rol: `HC Rec ${RUN}`, permisos: ["store_settings.recipients"] });
  ctx.uid.Y = await crearUsuario({ ...U.Y, nombre: "HC Sin rol" });
  expect(await tk("SA")).toBeTruthy();
  const mal = await http("POST", "/auth/v1/token?grant_type=password", { email: U.SA.email, password: "incorrecta" }, { apikey: ANON });
  expect(mal.ok).toBe(false);
  const anon = await rpc("anon", "admin_current_module_permissions");
  expect(anon.ok && Array.isArray(anon.data) && anon.data.length > 0).toBe(false);
});

test("HC-2 usuarios e invitaciones (manage-users): solo superadministración; invitación real a Mailpit local", async () => {
  const lista = await users("SA", { action: "list" });
  expect(lista.status).toBe(200); expect(JSON.stringify(lista)).toContain(U.NOT.email);
  expect((await users("NOT", { action: "list" })).status).toBe(403);
  const nuevo = `hc-invitada-${RUN}@test.local`;
  expect((await users("NOT", { action: "invite", email: nuevo, permissions: [] })).status).toBe(403);
  const inv = await users("SA", { action: "invite", email: nuevo, nombre: "HC Invitada", permissions: [] });
  expect(inv).toMatchObject({ ok: true });
  await expect.poll(async () => (await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${nuevo}"`)}`)).json()).messages_count ?? 0, { timeout: 15000 }).toBeGreaterThan(0);
  const [ur] = await svc("GET", `/rest/v1/user_roles?email=eq.${encodeURIComponent(nuevo)}&select=is_super_admin,is_revoked`);
  expect(ur).toEqual({ is_super_admin: false, is_revoked: false });
});

test("HC-3 roles y permisos centrales: crear rol, asignar, permisos efectivos de otro módulo, retirar; sin escalada", async () => {
  expect((await rpc("NOT", "has_admin_module_permission", { p_module: "notices", p_action: "view" })).data).toBe(true);
  expect((await rpc("NOT", "has_admin_module_permission", { p_module: "store_orders", p_action: "view" })).data).toBe(false);
  expect((await rest("NOT", "GET", "/rest/v1/push_broadcasts?select=id&limit=1")).ok).toBe(true);           // módulo de avisos intacto
  // Sin escalada: una cuenta sin superadministración no crea roles ni se asigna uno.
  expect((await rpc("NOT", "admin_save_role", { p_name: `HC escalada ${RUN}`, p_description: "" })).ok).toBe(false);
  const rid = (await rpc("SA", "admin_save_role", { p_name: `HC Galería ${RUN}`, p_description: "Humo central" })).data;
  expect(rid).toBeTruthy();
  expect((await rpc("SA", "admin_save_role_permissions", { p_role_id: rid, p_permissions: ["gallery.view", "gallery.add"] })).ok).toBe(true);
  expect((await rpc("NOT", "admin_assign_role", { p_email: U.Y.email, p_role_id: rid })).ok).toBe(false);
  expect((await rpc("SA", "admin_assign_role", { p_email: U.Y.email, p_role_id: rid })).ok).toBe(true);
  const efectivos = JSON.stringify((await rpc("Y", "admin_current_module_permissions")).data);
  expect(efectivos).toContain("gallery");
  expect((await rpc("Y", "has_admin_module_permission", { p_module: "gallery", p_action: "add" })).data).toBe(true);
  expect((await rpc("Y", "has_admin_module_permission", { p_module: "store_vendors", p_action: "view" })).data).toBe(false);
  expect((await rpc("SA", "admin_remove_role_assignment", { p_user_id: ctx.uid.Y })).ok).toBe(true);
  expect((await rpc("Y", "has_admin_module_permission", { p_module: "gallery", p_action: "add" })).data).toBe(false);
});

test("HC-4 centro de notificaciones: destinatarios por formulario según permiso (tienda solo con su clave; resto solo superadmin)", async () => {
  const filas = await rest("SA", "GET", "/rest/v1/notification_recipients?select=form&limit=50");
  expect(filas.ok).toBe(true);
  const tienda = await rest("REC", "GET", "/rest/v1/notification_recipients?select=form&limit=200");
  expect(tienda.ok).toBe(true); expect(tienda.data.every((f) => f.form === "store")).toBe(true);           // no ve otros formularios
  const otro = await rest("REC", "POST", "/rest/v1/notification_recipients", { form: "contact", email: `hc-${RUN}@test.local` });
  expect(otro.ok).toBe(false);                                                                             // no gestiona otros formularios
  expect((await rest("NOT", "GET", "/rest/v1/notification_recipients?select=form&form=eq.store")).data).toEqual([]);
  expect((await rpc("REC", "tienda_destinatarios_eventos")).ok).toBe(true);
  expect((await rpc("NOT", "tienda_destinatarios_eventos")).status).toBe(403);
});
