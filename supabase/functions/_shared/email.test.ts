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
