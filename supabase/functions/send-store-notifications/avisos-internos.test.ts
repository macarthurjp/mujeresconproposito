import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { enlaceCaso, internalEmail, precioFinal } from "./plantillas.ts";
import { rutaApp } from "./push-tienda.ts";

const tienda = { nombre: "Costura Esperanza", codigo: "V0001", contacto: "Ana", email: "ana@example.com", telefono: "+1 809 555 0101", pais: "República Dominicana", acceso: "activo", aporte: 15 };

Deno.test("precio final: primero el descuento y después el ITBIS (regla de la tienda)", () => {
  assertEquals(precioFinal(1500, 10, 18), { neto: 1350, itbis: 243, total: 1593 });
  assertEquals(precioFinal(450, 0, 18), { neto: 450, itbis: 81, total: 531 });
});

Deno.test("artículo publicado o modificado: el correo muestra el producto, el precio publicado y la tienda", () => {
  const { subject, html } = internalEmail({
    generico: true, evento: "articulo_modificado", titulo: "Artículo modificado · Vela aromática",
    cuerpo: "Costura Esperanza cambió: precio RD$ 450.00 → RD$ 550.00.",
    detalle: {
      moneda: "DOP", destino: { tipo: "articulo", id: "11111111-1111-1111-1111-111111111111" }, tienda,
      articulo: { nombre: "Vela aromática", sku: "C0001-1", categoria: "Hogar", precio: 550, descuento_pct: 0, itbis_pct: 18, aporte_pct: 15, estado: "publicado", disponibles: 7, imagen: "https://example.com/v.jpg" },
    },
  }, "https://mcp930.org");
  assertEquals(subject, "Artículo modificado · Vela aromática · Tienda Solidaria");
  for (const t of ["Vela aromática", "C0001-1", "RD$&nbsp;550.00", "RD$&nbsp;649.00", "ITBIS 18 %", "Costura Esperanza", "V0001", "15 %", "Publicado"]) assertStringIncludes(html, t);
  assertStringIncludes(html, "tienda-admin.html?caso=articulo&amp;id=11111111-1111-1111-1111-111111111111");
  assert(!html.includes("Georgia"), "el título ya no usa serif");
});

Deno.test("pago de aporte informado: importe, referencia y liquidación", () => {
  const { html } = internalEmail({
    generico: true, evento: "aporte_pendiente", titulo: "Aporte informado · LIQ-V0001-000002", cuerpo: "Costura Esperanza informa un pago de aporte con justificante.",
    detalle: { moneda: "DOP", tienda, liquidacion: { numero: "LIQ-V0001-000002", aporte_bruto: 405, ajustes: 0, aporte_neto: 405, operaciones: 2 },
      pago: { tipo: "informado", importe: 405, fecha: "2026-12-16", referencia: "TRF-889", archivo: "recibo.pdf" } },
  }, "https://mcp930.org");
  for (const t of ["Pago informado por el colaborador", "RD$ 405.00", "TRF-889", "recibo.pdf (adjunto)", "LIQ-V0001-000002"]) assertStringIncludes(html, t);
});

Deno.test("compra: líneas, ITBIS, total y aporte de la operación", () => {
  const { html } = internalEmail({
    generico: true, evento: "pago_confirmado", titulo: "Pago confirmado · MCP-2026-000010-V0001", cuerpo: "Costura Esperanza · pedido MCP-2026-000010.",
    detalle: { moneda: "DOP", destino: { tipo: "operacion", id: "a", orden_id: "b" }, tienda, operacion: { pedido: "MCP-2026-000010", referencia: "MCP-2026-000010-V0001",
      comprador: "María Pérez", telefono: "+1 809 555 0102", estado: "confirmada", estado_pago: "pagado", subtotal: 1100, descuento: 0, itbis: 198, total: 1298, aporte: 165,
      lineas: [{ articulo: "Vela aromática", talla: "", color: "Rojo", cantidad: 2, precio: 550, itbis_pct: 18, total: 1298 }] } },
  }, "https://mcp930.org");
  for (const t of ["María Pérez", "Pagado", "Vela aromática", "RD$ 1,298.00", "Aporte solidario", "RD$&nbsp;165.00"]) assertStringIncludes(html, t);
  assertStringIncludes(html, "caso=operacion&amp;id=a&amp;orden=b");
});

Deno.test("enlace y ruta de la app según el destino del aviso", () => {
  assertEquals(enlaceCaso("https://mcp930.org", null), "https://mcp930.org/tienda-admin.html");
  assertEquals(rutaApp({ tipo: "operacion", id: "x", orden_id: "o1" }), "/admin/tienda?tab=ordenes&orden=o1");
  assertEquals(rutaApp({ tipo: "liquidacion", id: "l1" }), "/admin/tienda?tab=aportes&liquidacion=l1");
  assertEquals(rutaApp({ tipo: "articulo", id: "a1" }), "/admin/tienda-articulo?id=a1");
  assertEquals(rutaApp({ tipo: "vendedor", id: "v1" }), "/admin/tienda?tab=vendedores&vendedor=v1");
  assertEquals(rutaApp(null), "/notificaciones");
});
