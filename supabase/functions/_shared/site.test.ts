import { assertEquals } from "jsr:@std/assert@1";
import { SITIO_PRODUCCION, sitioPublico } from "./site.ts";

Deno.test("producción: siempre mcp930.org, aunque alguien configure SITE_URL", () => {
  const prod = "https://jkunywiyiyidhyodsbfh.supabase.co";
  assertEquals(sitioPublico(prod, ""), SITIO_PRODUCCION);
  assertEquals(sitioPublico(prod, "http://localhost:8090"), SITIO_PRODUCCION);
  assertEquals(sitioPublico(prod, "https://evil.example"), SITIO_PRODUCCION);
});

Deno.test("Supabase local: acepta solo una web local http://localhost|127.0.0.1", () => {
  assertEquals(sitioPublico("http://kong:8000", "http://localhost:8090"), "http://localhost:8090");
  assertEquals(sitioPublico("http://127.0.0.1:55321", "http://127.0.0.1:8090/"), "http://127.0.0.1:8090");
  assertEquals(sitioPublico("http://kong:8000", ""), SITIO_PRODUCCION);
  assertEquals(sitioPublico("http://kong:8000", "https://evil.example"), SITIO_PRODUCCION);
  assertEquals(sitioPublico("http://kong:8000", "http://localhost.evil.example"), SITIO_PRODUCCION);
  assertEquals(sitioPublico("http://kong:8000", "http://localhost:8090/x?y"), SITIO_PRODUCCION);
});
