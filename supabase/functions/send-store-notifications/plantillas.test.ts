// Pruebas sin red de las plantillas de correo de la tienda (RC6: agrupación por colaborador; el comprador nunca ve aportes).
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { adminEmail, buyerEmail, buyerPaymentEmail, grupos, type Orden, vendorEmail } from "./plantillas.ts";

const SITE = "https://ejemplo.test";
function orden(ops: boolean): Orden {
  return {
    id: "o1", numero: "MCP-2026-000123", token_publico: "t".repeat(64), created_at: "2026-12-03T10:00:00Z", nombre: "Ana", apellido: "Pérez",
    email: "ana@example.org", telefono: "+1 809 555 0100", whatsapp: true, observaciones: null, estado: "recibida", estado_pago: "pendiente",
    moneda: "DOP", subtotal: 3850, descuento_total: 200, itbis_total: 324, total: 3974, aporte_total: 615.0, reserva_vence_at: "2026-12-06T10:00:00Z",
    tienda_orden_lineas: [
      { nombre: "Camiseta", sku: "CAM", talla: "M", color: "Blanco", cantidad: 2, precio_unitario: 1000, descuento: 200, itbis: 324, total: 2124, orden_vendedor_id: ops ? "op-a" : null },
      { nombre: "Libro <script>", sku: "LIB", talla: "", color: "", cantidad: 2, precio_unitario: 850, descuento: 0, itbis: 0, total: 1700, orden_vendedor_id: ops ? "op-b" : null },
      { nombre: "Taza", sku: "TAZ", talla: "", color: "", cantidad: 1, precio_unitario: 150, descuento: 0, itbis: 0, total: 150, orden_vendedor_id: ops ? "op-b" : null },
    ],
    tienda_orden_vendedores: ops ? [
      { id: "op-b", referencia: "MCP-2026-000123-V0002", vendedor_nombre: "Taller B", vendedor_telefono: "+1 809 222 0000", vendedor_instrucciones: "Transferencia cuenta B",
        subtotal: 1850, descuento: 0, itbis: 0, total: 1850, aporte: 555.0 },
      { id: "op-a", referencia: "MCP-2026-000123-V0001", vendedor_nombre: "Taller A", vendedor_telefono: null, vendedor_instrucciones: null,
        subtotal: 2000, descuento: 200, itbis: 324, total: 2124, aporte: 360.0 },
    ] : [],
  };
}

Deno.test("grupos: una operación por colaborador, en orden de referencia, con sus líneas", () => {
  const g = grupos(orden(true));
  assertEquals(g.map((x) => x.op?.referencia), ["MCP-2026-000123-V0001", "MCP-2026-000123-V0002"]);
  assertEquals(g.map((x) => x.lineas.length), [1, 2]);
});

Deno.test("comprador: agrupado por colaborador, con importe e instrucciones; sin aporte y con HTML escapado", () => {
  const { html, subject } = buyerEmail(orden(true), SITE);
  assertStringIncludes(subject, "MCP-2026-000123");
  assertStringIncludes(html, "Taller A");
  assertStringIncludes(html, "Taller B");
  assertStringIncludes(html, "Transferencia cuenta B");
  assertStringIncludes(html, "2 colaboradores");
  assertStringIncludes(html, "RD$&nbsp;1,850.00");
  assert(!/aporte/i.test(html), "el comprador no debe ver el aporte");
  assert(!html.includes("555.00") && !html.includes("615.00"), "ningún importe de aporte");
  assert(!html.includes("<script>"), "el nombre del artículo se escapa");
  assert(html.includes(`${SITE}/orden.html?n=MCP-2026-000123&amp;t=${"t".repeat(64)}`) || html.includes(`${SITE}/orden.html?n=MCP-2026-000123&t=${"t".repeat(64)}`), "enlace a la orden");
});

Deno.test("administración: aporte estimado por operación y total", () => {
  const { html } = adminEmail(orden(true), SITE);
  assertStringIncludes(html, "Aporte estimado (se exige al entregar)");
  assertStringIncludes(html, "RD$&nbsp;555.00");
  assertStringIncludes(html, "RD$&nbsp;360.00");
  assertStringIncludes(html, "2 colaboradores");
});

Deno.test("pedido sin operaciones (compatibilidad): tabla única como en RC5", () => {
  const { html } = buyerEmail(orden(false), SITE);
  assertStringIncludes(html, "Camiseta");
  assert(!html.includes("Importe de este colaborador"));
  assert(!/aporte/i.test(html));
});

Deno.test("colaborador: liquidación con tabla de operaciones, total y aviso privado; comprador sin aviso privado", () => {
  const { html } = vendorEmail({ evento: "liquidacion_cerrada", moneda: "DOP", liquidacion: "LIQ-V0001-000011", aporte_bruto: 300, aporte_neto: 300,
    operaciones: [{ referencia: "MCP-2026-000001-V0001", aporte: 100 }, { referencia: "MCP-2026-000002-V0001", aporte: 200 }] });
  assertStringIncludes(html, "Operaciones incluidas");
  assertStringIncludes(html, "MCP-2026-000002-V0001");
  assertStringIncludes(html, "RD$ 300.00");
  assertStringIncludes(html, "Aporte entregado");
  assert(!html.includes("Operaciones incluidas: "), "ya no es una lista en una línea");
});

Deno.test("comprador: «Recibimos tu pago» sin aporte, con colaborador, teléfono y pagos pendientes", () => {
  const { subject, html } = buyerPaymentEmail({ para: "comprador", evento: "pago_registrado", pedido: "MCP-2026-000123", operacion: "MCP-2026-000123-V0001",
    nombre: "Ana", moneda: "DOP", colaborador: "Taller <A>", telefono: "809-555-0101", fecha_pago: "2026-12-13T15:00:00Z",
    lineas: [{ articulo: "Blusa", talla: "M", color: "Vino", cantidad: 1, total: 900 }], subtotal: 900, descuento: 0, itbis: 0, total: 900, pendientes: 1 });
  assertStringIncludes(subject, "Recibimos tu pago");
  assertStringIncludes(html, "RD$ 900.00");
  assertStringIncludes(html, "809-555-0101");
  assertStringIncludes(html, "1 pago pendiente");
  assertStringIncludes(html, "Taller &lt;A&gt;");
  assert(!/aporte/i.test(html), "el comprador no debe ver el aporte");
  assert(!html.includes("token"), "sin enlaces con token");
});

Deno.test("formato: los importes de resúmenes y tablas nunca se parten en el móvil", () => {
  const { html } = vendorEmail({ evento: "pedido_nuevo", moneda: "DOP", pedido: "MCP-2026-000123", operacion: "MCP-2026-000123-V0001", estado: "recibida", estado_pago: "pendiente",
    lineas: [{ articulo: "Tasas Prueba", sku: "T", talla: "", color: "Amarillo", cantidad: 1, precio_unitario: 450, descuento: 0, itbis: 81, subtotal: 450, total: 531, aporte: 67.5 }],
    subtotal: 900, descuento: 0, itbis: 162, total: 1062, aporte: 135 });
  // Cada importe: espacio no separable dentro de un span nowrap (Gmail en iPhone partía «RD$ 1,062.00» letra a letra).
  for (const v of ["531.00", "900.00", "162.00", "1,062.00", "135.00"]) {
    assertStringIncludes(html, `<span style="white-space:nowrap;">RD$&nbsp;${v}</span>`);
  }
  assertStringIncludes(html, "Recibida · pago por recibir");
  assert(!/word-break:break-word;">\s*<span style="white-space:nowrap;">RD/.test(html), "el resumen ya no usa la celda que parte palabras");
});

Deno.test("aviso genérico: referencia aparte (sin partirse) e importes «RD$ 135.00» en lugar de «135.00 DOP»", async () => {
  const { genericEmail, separarReferencia, importesLegibles } = await import("./plantillas.ts");
  assertEquals(separarReferencia("Aporte exigible · MCP-2026-000001-V0001"), { titulo: "Aporte exigible", referencia: "MCP-2026-000001-V0001" });
  assertEquals(separarReferencia("Artículo aprobado · Tasas Prueba"), { titulo: "Artículo aprobado · Tasas Prueba", referencia: null });
  assertEquals(importesLegibles("aporte solidario 135.00 DOP pendiente · total 1,062.00 DOP"), "aporte solidario RD$ 135.00 pendiente · total RD$ 1,062.00");
  const { html, subject } = genericEmail({ titulo: "Aporte exigible · MCP-2026-000001-V0001", cuerpo: "MatMax Consulting SARL-S · aporte solidario 135.00 DOP pendiente de liquidar." });
  assertStringIncludes(subject, "Aporte exigible · MCP-2026-000001-V0001");
  assertStringIncludes(html, ">Aporte exigible</h1>");
  assertStringIncludes(html, "white-space:nowrap;\">MCP-2026-000001-V0001</span>");
  assertStringIncludes(html, '<b style="white-space:nowrap;">RD$&nbsp;135.00</b>');
  assert(!html.includes("135.00 DOP"));
});
