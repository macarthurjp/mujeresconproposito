// 2026-12-18 · Impuesto por país: los correos muestran el nombre del impuesto de cada colaborador (ITBIS, MwSt…).
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { buyerEmail, filasImpuesto, internalEmail, type Orden, vendorEmail } from "./plantillas.ts";

const orden = (lineas: Orden["tienda_orden_lineas"], itbis: number): Orden => ({
  id: "o1", numero: "MCP-2026-000200", token_publico: "t".repeat(64), created_at: "2026-12-18T10:00:00Z", nombre: "Ana", apellido: "Pérez",
  email: null, telefono: "+1 809 555 0100", whatsapp: false, observaciones: null, estado: "recibida", estado_pago: "pendiente",
  moneda: "DOP", subtotal: 1750, descuento_total: 0, itbis_total: itbis, total: 1750 + itbis, aporte_total: 100, tienda_orden_lineas: lineas, tienda_orden_vendedores: [],
});

Deno.test("filasImpuesto: una fila por impuesto y sin las que suman 0 cuando hay otro", () => {
  const f = filasImpuesto([{ itbis: 142.5, impuesto_nombre: "MwSt" }, { itbis: 0, impuesto_nombre: "ITBIS" }, { itbis: 10, impuesto_nombre: "MwSt" }], 152.5, "DOP");
  assertEquals(f.map((x) => x.label), ["MwSt"]);
  assertStringIncludes(f[0].value, "152.50");
  const dos = filasImpuesto([{ itbis: 18, impuesto_nombre: "ITBIS" }, { itbis: 19, impuesto_nombre: "MwSt" }], 37, "DOP");
  assertEquals(dos.map((x) => x.label), ["ITBIS", "MwSt"]);
});

Deno.test("filasImpuesto: pedidos anteriores (sin nombre) siguen como ITBIS; todo exento muestra una fila en 0", () => {
  assertEquals(filasImpuesto([{ itbis: 18 }], 18, "DOP").map((x) => x.label), ["ITBIS"]);
  const exento = filasImpuesto([{ itbis: 0, impuesto_nombre: "Sales tax" }], 0, "DOP");
  assertEquals(exento.map((x) => x.label), ["Sales tax"]);
});

Deno.test("comprador: el resumen muestra MwSt e ITBIS por separado en un pedido mixto", () => {
  const { html } = buyerEmail(orden([
    { nombre: "Bolso", sku: "B", talla: "", color: "", cantidad: 1, precio_unitario: 750, descuento: 0, itbis: 142.5, total: 892.5, impuesto_nombre: "MwSt" },
    { nombre: "Agenda", sku: "A", talla: "", color: "", cantidad: 1, precio_unitario: 1000, descuento: 0, itbis: 180, total: 1180, impuesto_nombre: "ITBIS" },
  ], 322.5), "https://ejemplo.test");
  assertStringIncludes(html, ">MwSt<");
  assertStringIncludes(html, ">ITBIS<");
});

Deno.test("colaborador y aviso interno: usan el nombre del impuesto de la operación y del artículo", () => {
  const v = vendorEmail({ evento: "pedido_nuevo", pedido: "MCP-2026-000200", operacion: "MCP-2026-000200-V0002", moneda: "DOP", impuesto_nombre: "MwSt",
    lineas: [], subtotal: 750, descuento: 0, itbis: 142.5, total: 892.5, aporte: 75 });
  assertStringIncludes(v.html, ">MwSt<");
  assert(!v.html.includes(">ITBIS<"));
  const i = internalEmail({ generico: true, titulo: "Artículo nuevo · Bolso", cuerpo: "x", evento: "articulo_modificado",
    detalle: { moneda: "DOP", articulo: { nombre: "Bolso", precio: 750, descuento_pct: 0, itbis_pct: 19, impuesto_nombre: "MwSt", aporte_pct: 10 } } }, "https://ejemplo.test");
  assertStringIncludes(i.html, "Precio sin MwSt");
  assertStringIncludes(i.html, "MwSt 19");
});
