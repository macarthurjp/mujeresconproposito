// Protección de Staging para correos (DR-24): sin red.
import { assertEquals } from "jsr:@std/assert@1";
import { filtrarDestinatarios } from "./email.ts";

Deno.test("sin allowlist (producción): no filtra", () => assertEquals(filtrarDestinatarios(["a@x.org", "b@y.org"], ""), ["a@x.org", "b@y.org"]));
Deno.test("allowlist por dirección: solo pasan las autorizadas", () =>
  assertEquals(filtrarDestinatarios(["prueba@mcp.test", "miembra-real@gmail.com"], "prueba@mcp.test"), ["prueba@mcp.test"]));
Deno.test("allowlist por dominio @: mayúsculas y espacios", () =>
  assertEquals(filtrarDestinatarios([" Admin@Pruebas.Example ", "otra@gmail.com"], "@pruebas.example"), [" Admin@Pruebas.Example "]));
Deno.test("ningún autorizado → lista vacía (no se envía)", () => assertEquals(filtrarDestinatarios(["real@gmail.com"], "@pruebas.example"), []));
Deno.test("un dominio parecido no cuela (sufijo exacto con @)", () => assertEquals(filtrarDestinatarios(["x@evilpruebas.example"], "@pruebas.example"), []));

// Contrato con Brevo (DR-27): se captura la petición con fetch simulado. Sin red y sin clave real.
import { sendEmail } from "./email.ts";
type Captura = { url: string; init: RequestInit };
async function conFetchSimulado(env: Record<string, string>, respuesta: Response, fn: (c: Captura[]) => Promise<void>) {
  const prev = Object.fromEntries(Object.keys(env).map((k) => [k, Deno.env.get(k)]));
  for (const [k, v] of Object.entries(env)) Deno.env.set(k, v);
  const original = globalThis.fetch; const capturas: Captura[] = [];
  globalThis.fetch = ((url: string, init: RequestInit) => { capturas.push({ url: String(url), init }); return Promise.resolve(respuesta); }) as typeof fetch;
  try { await fn(capturas); } finally {
    globalThis.fetch = original;
    for (const [k, v] of Object.entries(prev)) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
  }
}
const ENV = { BREVO_API_KEY: "clave-ficticia", EMAIL_FROM: "Tienda <tienda@example.org>", EMAIL_ALLOWLIST: "@example.org" };

Deno.test("Brevo: payload v3/smtp/email con remitente, destinatarios filtrados, HTML, texto y cabecera api-key", async () => {
  await conFetchSimulado(ENV, new Response(JSON.stringify({ messageId: "<id@local>" }), { status: 201 }), async (c) => {
    const r = await sendEmail({ to: ["equipo@example.org", "real@gmail.com"], subject: "Orden MCP-2026-000001", html: "<p>Hola</p>",
      text: "Hola", replyTo: "equipo@example.org", headers: { "List-Unsubscribe": "<https://example.org/u>" } });
    assertEquals(r, { messageId: "<id@local>" });
    assertEquals(c.length, 1);
    assertEquals(c[0].url, "https://api.brevo.com/v3/smtp/email");
    assertEquals(c[0].init.method, "POST");
    const h = c[0].init.headers as Record<string, string>;
    assertEquals([h["api-key"], h["Content-Type"]], ["clave-ficticia", "application/json"]);
    const b = JSON.parse(String(c[0].init.body));
    assertEquals(b.sender, { name: "Tienda", email: "tienda@example.org" });
    assertEquals(b.to, [{ email: "equipo@example.org" }]);   // la dirección no autorizada se descarta
    assertEquals([b.subject, b.htmlContent, b.textContent], ["Orden MCP-2026-000001", "<p>Hola</p>", "Hola"]);
    assertEquals(b.replyTo, { email: "equipo@example.org" });
    assertEquals(b.headers, { "List-Unsubscribe": "<https://example.org/u>" });
  });
});

Deno.test("Brevo: ningún destinatario autorizado → no se llama a la API", async () => {
  await conFetchSimulado(ENV, new Response("{}", { status: 201 }), async (c) => {
    assertEquals(await sendEmail({ to: "real@gmail.com", subject: "x", html: "x" }), { skipped: true });
    assertEquals(c.length, 0);
  });
});

Deno.test("Brevo: error de la API (401) se propaga con el mensaje del proveedor", async () => {
  await conFetchSimulado(ENV, new Response(JSON.stringify({ message: "Key not found" }), { status: 401 }), async () => {
    let msg = "";
    try { await sendEmail({ to: "equipo@example.org", subject: "x", html: "x" }); } catch (e) { msg = (e as Error).message; }
    assertEquals(msg, "Key not found");
  });
});
