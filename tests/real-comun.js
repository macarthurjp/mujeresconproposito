// Utilidades comunes de las pruebas E2E contra Supabase LOCAL REAL (tienda-real.spec.js y tienda-real-rc6.spec.js).
// No es una prueba (Playwright solo ejecuta *.spec.js). Guarda anti-producción: aborta si SB_URL no es loopback.
const os = require("os");
const path = require("path");
const fs = require("fs");
const { expect } = require("@playwright/test");

const REAL = process.env.MCP_E2E_REAL === "1";
const API = process.env.SB_URL || "";
const ANON = process.env.SB_ANON || "";
const SVC = process.env.SB_SERVICE || "";
const DEPS = path.join(process.env.DEPS_WEB || path.join(os.homedir(), ".cache", "mcp930-test-deps"), "node_modules");
if (REAL && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(API)) throw new Error("ABORTADO: SB_URL no es local");

async function http(method, p, body, headers) {
  const r = await fetch(API + p, { method, headers: { "Content-Type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const txt = await r.text(); let data; try { data = JSON.parse(txt); } catch { data = txt; }
  return { ok: r.ok, status: r.status, data, txt };
}
/** Llamada con la clave de servicio (preparación y comprobaciones en la base; nunca desde el navegador). */
async function svc(method, p, body, extra = {}) {
  const r = await http(method, p, body, { apikey: SVC, Authorization: `Bearer ${SVC}`, Prefer: "return=representation", ...extra });
  if (!r.ok) throw new Error(`${method} ${p} → ${r.status} ${r.txt.slice(0, 300)}`);
  return r.data;
}
/** Sesión real de Auth (contraseña) → token de acceso del usuario. */
async function token(email, password) {
  const r = await http("POST", "/auth/v1/token?grant_type=password", { email, password }, { apikey: ANON });
  if (!r.ok) throw new Error(`login ${email} → ${r.status}`);
  return r.data.access_token;
}
/** RPC con el token del usuario (lo mismo que hace la web): devuelve { ok, status, data, txt } sin lanzar. */
function rpcComo(tok, fn, args) {
  return http("POST", `/rest/v1/rpc/${fn}`, args, { apikey: ANON, Authorization: `Bearer ${tok}` });
}
// RC7 (DEC-1): estas seis claves no se asignan por rol; se conceden por autorización financiera (solicitud aprobada por otra persona).
const FINANCIERAS = new Set(["store_orders.confirm_payment", "store_finance.refund", "store_finance.prepare", "store_finance.settle", "store_finance.receipts", "store_finance.export"]);
const SOLICITANTE_SINTETICO = "00000000-0000-0000-0000-00000000a5a1", APROBADOR_SINTETICO = "00000000-0000-0000-0000-00000000a5a2";
/** Concede claves financieras como el procedimiento real (solicitud APROBADA por otra persona + autorización). Solo pruebas locales. */
async function concederFinancieros(userId, claves) {
  for (const permission_key of claves.filter((k) => FINANCIERAS.has(k))) {
    const [s] = await svc("POST", "/rest/v1/admin_permiso_solicitudes", { beneficiario: userId, permission_key, motivo: "Autorización sintética de prueba E2E (DEC-1)",
      solicitante: SOLICITANTE_SINTETICO, estado: "aprobada", resuelta_por: APROBADOR_SINTETICO, resuelta_at: new Date().toISOString() });
    await svc("POST", "/rest/v1/admin_permisos_financieros", { user_id: userId, permission_key, solicitud_id: s.id });
  }
}
/** Usuario sintético real (Auth) con fila en user_roles y, opcionalmente, un rol (claves no financieras) + autorizaciones financieras. */
async function crearUsuario({ email, password, nombre, superadmin = false, permisos = null, rol = null }) {
  const u = await svc("POST", "/auth/v1/admin/users", { email, password, email_confirm: true });
  await svc("POST", "/rest/v1/user_roles", { user_id: u.id, email, nombre, is_super_admin: superadmin, permissions: ["read_only"], is_revoked: false });
  if (permisos) {
    const [r] = await svc("POST", "/rest/v1/admin_roles", { name: rol, description: "Rol sintético de prueba E2E", view_only: false });
    const normales = permisos.filter((k) => !FINANCIERAS.has(k));
    if (normales.length) await svc("POST", "/rest/v1/admin_role_permissions", normales.map((permission_key) => ({ role_id: r.id, permission_key })));
    await svc("POST", "/rest/v1/admin_role_assignments", { user_id: u.id, role_id: r.id });
    await concederFinancieros(u.id, permisos);
  }
  return u.id;
}

async function prepararPagina(page) {
  await page.addInitScript(([api, anon]) => {
    localStorage.setItem("mcp930.localSupabase", JSON.stringify({ url: api, anonKey: anon }));
    // Contador de avisos (F-RC4-2): cada llamada a toast() reescribe #toast, aunque el texto se repita. Las pruebas esperan el
    // aviso N+1 de la acción que acaban de lanzar, no un aviso cualquiera que siga visible de la acción anterior.
    window.__avisos = [];
    document.addEventListener("DOMContentLoaded", () => {
      const n = document.getElementById("toast"); if (!n) return;
      new MutationObserver(() => { if (!n.hidden || n.textContent) window.__avisos.push(n.textContent); }).observe(n, { childList: true, characterData: true, subtree: true });
    });
  }, [API, ANON]);
  await page.route("**/cdn.jsdelivr.net/npm/@supabase/supabase-js@2", (r) => r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(path.join(DEPS, "@supabase/supabase-js/dist/umd/supabase.js")) }));
  await page.route("**/cdnjs.cloudflare.com/**jspdf.umd.min.js", (r) => r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(path.join(DEPS, "jspdf/dist/jspdf.umd.min.js")) }));
  await page.route("**/cdnjs.cloudflare.com/**autotable.min.js", (r) => r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(path.join(DEPS, "jspdf-autotable/dist/jspdf.plugin.autotable.min.js")) }));
  await page.route("**/fonts.googleapis.com/**", (r) => r.fulfill({ contentType: "text/css", body: "" }));
  await page.route("**/challenges.cloudflare.com/**", (r) => r.fulfill({ contentType: "application/javascript",
    body: "window.turnstile={render(el,o){setTimeout(()=>o.callback('XXXX.DUMMY.TOKEN.XXXX'),20);return 'w1'},reset(){},remove(){}}" }));
  await page.route(/https:\/\/[a-z0-9]+\.supabase\.co\//, (r) => { throw new Error("Petición a Supabase remoto bloqueada: " + r.request().url()); });
}

/** Ejecuta una acción de la interfaz y espera el aviso NUEVO que produce (no uno anterior todavía visible). */
async function conAviso(page, accion, esperado, timeout = 20000) {
  const antes = await page.evaluate(() => window.__avisos.length);
  await accion();
  await expect.poll(async () => page.evaluate((n) => window.__avisos.slice(n).join(" | "), antes), { timeout }).toContain(esperado);
}

function tarjeta(page, texto, boton, exact = false) {
  return page.getByText(texto, { exact }).first().locator(`xpath=ancestor::*[.//button[normalize-space()="${boton}"]][1]`);
}

/** Lector mínimo de .xlsx (ZIP): concatena el XML de todas las entradas. */
function xlsxText(buf) {
  const zlib = require("zlib");
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const n = buf.readUInt16LE(eocd + 10); let off = buf.readUInt32LE(eocd + 16); let out = "";
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(off + 10), csize = buf.readUInt32LE(off + 20), nlen = buf.readUInt16LE(off + 28), xlen = buf.readUInt16LE(off + 30), clen = buf.readUInt16LE(off + 32), local = buf.readUInt32LE(off + 42);
    const lnlen = buf.readUInt16LE(local + 26), lxlen = buf.readUInt16LE(local + 28);
    const data = buf.slice(local + 30 + lnlen + lxlen, local + 30 + lnlen + lxlen + csize);
    out += (method === 8 ? zlib.inflateRawSync(data) : data).toString("utf8");
    off += 46 + nlen + xlen + clen;
  }
  return out;
}

/** PNG 1×1 sintético (justificantes e imágenes). */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

module.exports = { REAL, API, ANON, SVC, http, svc, token, rpcComo, crearUsuario, concederFinancieros, FINANCIERAS, prepararPagina, conAviso, tarjeta, xlsxText, PNG };
