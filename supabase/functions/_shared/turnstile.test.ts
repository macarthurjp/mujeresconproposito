// Pruebas de humanoValido (sin red). Garantizan que los hostnames de prueba NUNCA se aceptan en Supabase alojado.
import { assertEquals } from "jsr:@std/assert@1";
import { humanoValido } from "./turnstile.ts";

const REALES = new Set(["mcp930.org", "www.mcp930.org", "macarthurjp.github.io"]);
const PROD = "https://jkunywiyiyidhyodsbfh.supabase.co";
const LOCAL = "http://kong:8000";
const ok = (h: string, a?: string) => ({ success: true, hostname: h, action: a });

Deno.test("producción: hostname real y acción exacta → válido", () => assertEquals(humanoValido(ok("mcp930.org", "store-order"), "store-order", REALES, PROD, ""), true));
Deno.test("producción: acción distinta → rechazado", () => assertEquals(humanoValido(ok("mcp930.org", "join"), "store-order", REALES, PROD, ""), false));
Deno.test("producción: hostname de prueba aunque se configure la variable → rechazado", () =>
  assertEquals(humanoValido(ok("example.com"), "store-order", REALES, PROD, "example.com"), false));
Deno.test("Staging alojado (*.supabase.co): hostname de prueba → rechazado", () =>
  assertEquals(humanoValido(ok("example.com"), "store-order", REALES, "https://abcdefghijklmnopqrst.supabase.co", "example.com"), false));
Deno.test("local sin variable: hostname de prueba → rechazado", () => assertEquals(humanoValido(ok("example.com"), "store-order", REALES, LOCAL, ""), false));
Deno.test("local con variable: hostname de prueba sin acción → válido", () => assertEquals(humanoValido(ok("example.com"), "store-order", REALES, LOCAL, "example.com"), true));
Deno.test("local con variable: acción incorrecta explícita → rechazado", () => assertEquals(humanoValido(ok("example.com", "join"), "store-order", REALES, LOCAL, "example.com"), false));
Deno.test("fallo del proveedor (success=false) → rechazado siempre", () => assertEquals(humanoValido({ success: false, hostname: "mcp930.org", action: "store-order" }, "store-order", REALES, LOCAL, "mcp930.org"), false));
Deno.test("URL engañosa (kong en otro dominio) no cuenta como local", () =>
  assertEquals(humanoValido(ok("example.com"), "store-order", REALES, "https://kong.evil.supabase.co", "example.com"), false));
