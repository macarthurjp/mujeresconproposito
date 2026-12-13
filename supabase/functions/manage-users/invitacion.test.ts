import { assert, assertStringIncludes } from "jsr:@std/assert@1";
import { invitacionColaboradorEmail } from "./invitacion.ts";

Deno.test("invitación cuenta nueva: botón con el enlace seguro, nombre de la tienda escapado", () => {
  const { subject, html } = invitacionColaboradorEmail({ nombre: "Ana", tienda: "Costura <Amor>", enlace: "https://x.supabase.co/auth/v1/verify?token=abc&type=invite", site: "https://mcp930.org" });
  assertStringIncludes(subject, "Mi Tienda Solidaria");
  assertStringIncludes(html, "Crear mi contraseña");
  assertStringIncludes(html, "https://x.supabase.co/auth/v1/verify?token=abc&amp;type=invite");
  assertStringIncludes(html, "Costura &lt;Amor&gt;");
  assert(!html.includes("<Amor>"), "HTML escapado");
});

Deno.test("invitación cuenta existente: entra al portal, sin enlace de contraseña", () => {
  const { html } = invitacionColaboradorEmail({ tienda: "Librería Fe y Vida", site: "https://mcp930.org/" });
  assertStringIncludes(html, "Entrar en Mi Tienda");
  assertStringIncludes(html, "https://mcp930.org/mi-tienda.html");
  assert(!html.includes("Crear mi contraseña"));
});

Deno.test("invitación cuenta nueva: explica qué hacer si el enlace caducó y que entra directo a aceptar", () => {
  const { html } = invitacionColaboradorEmail({ tienda: "Taller Ana", enlace: "https://x.supabase.co/auth/v1/verify?token=abc&type=invite", site: "https://mcp930.org" });
  assertStringIncludes(html, "¿Olvidaste tu contraseña o caducó el enlace?");
  assertStringIncludes(html, "mcp930.org/mi-tienda.html");
  assertStringIncludes(html, "Aceptar y entrar");
});
