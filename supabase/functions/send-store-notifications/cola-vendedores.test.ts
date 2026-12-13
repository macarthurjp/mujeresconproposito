// RC7 (DEC-4) · Cola de avisos a colaboradores con servicios SIMULADOS (sin red, sin correos reales).
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { enviarAvisosVendedores } from "./cola-vendedores.ts";
import { type DatosVendedor, vendorEmail } from "./plantillas.ts";
import { CONSTANCIA } from "./constancia.test.ts";

Deno.env.set("SUPABASE_URL", "http://kong:8000");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "clave-de-servicio-ficticia");
Deno.env.set("BREVO_API_KEY", "clave-ficticia");
Deno.env.set("EMAIL_FROM", "Tienda <tienda@example.org>");

const PEDIDO_A: DatosVendedor = {
  evento: "pedido_nuevo", pedido: "MCP-2026-000777", operacion: "MCP-2026-000777-V0001", vendedor: "Taller A", estado: "recibida", estado_pago: "pendiente",
  reserva_vence_at: "2026-12-06T10:00:00Z", moneda: "DOP", comprador: { nombre: "Compradora UAT", telefono: "+1 809 555 0199" },
  lineas: [{ articulo: "Blusa <b>A1</b>", sku: "A1", talla: "M", color: "Azul", cantidad: 2, precio_unitario: 1000, subtotal: 2000, descuento: 200, itbis: 324, total: 2124, aporte: 270 }],
  subtotal: 2000, descuento: 200, itbis: 324, total: 2124, aporte: 270, aporte_exigible: 0, aporte_tipo: "estimado",
};
const PEDIDO_B: DatosVendedor = { ...PEDIDO_A, operacion: "MCP-2026-000777-V0002", vendedor: "Taller B",
  lineas: [{ articulo: "Libro B1", sku: "B1", talla: "", color: "", cantidad: 2, precio_unitario: 850, subtotal: 1700, descuento: 0, itbis: 0, total: 1700, aporte: 510 }],
  subtotal: 1700, descuento: 0, itbis: 0, total: 1700, aporte: 510 };

type Llamada = { url: string; body: Record<string, unknown> };
function simular(cola: unknown[], brevo: (to: string) => Response) {
  const llamadas: Llamada[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    llamadas.push({ url, body });
    if (url.endsWith("/rpc/tienda_notificaciones_vendedor_por_enviar")) return new Response(JSON.stringify(cola), { status: 200 });
    if (url.endsWith("/rpc/tienda_notificacion_resultado")) return new Response("null", { status: 200 });
    if (url.startsWith("https://api.brevo.com/")) return brevo(String((body.to as { email: string }[])[0].email));
    if (url.startsWith("http://kong:8000/storage/v1/object/tienda-justificantes/")) {
      return url.includes("/aportes/") ? new Response(new TextEncoder().encode("%PDF-1.4 justificante"), { status: 200 }) : new Response("no", { status: 404 });
    }
    throw new Error("Petición no simulada: " + url);
  }) as typeof fetch;
  return { llamadas, restaurar: () => { globalThis.fetch = original; } };
}

Deno.test("vendorEmail: solo los datos de SU operación, sin enlaces ni tokens, HTML escapado y aporte identificado", () => {
  const a = vendorEmail(PEDIDO_A).html, b = vendorEmail(PEDIDO_B).html;
  assertStringIncludes(a, "MCP-2026-000777-V0001"); assert(!a.includes("V0002") && !a.includes("Libro B1"));
  assertStringIncludes(b, "Libro B1"); assert(!b.includes("Blusa") && !b.includes("V0001"));
  // Solo enlaces a la portada pública de la maqueta común: ninguno con parámetros, rutas de administración ni tokens.
  const enlaces = [...a.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
  assert(enlaces.every((u) => u === "https://mcp930.org"), "enlaces inesperados: " + enlaces.join(", "));
  assert(!a.includes("token") && !a.includes("<b>A1</b>"), "sin tokens y con HTML escapado");
  assertStringIncludes(a, "Aporte solidario estimado"); assertStringIncludes(a, "NO está pagado");
  assertStringIncludes(a, "No es una factura");
});

Deno.test("vendorEmail: eventos financieros con saldo pendiente y exceso; reenvío señalado", () => {
  const liq: DatosVendedor = { evento: "aporte_recibido", liquidacion: "LIQ-V0001-000009", aporte_bruto: 10000, ajustes_aplicados: 0, aporte_neto: 10000,
    saldo: { esperado: 10000, validado: 9500, pendiente: 500, exceso: 0, regularizado: 0 }, cobro: { fecha: "2026-12-01", moneda: "DOP", importe: 9500, equivalente_dop: 9500 },
    operaciones: [{ referencia: "MCP-2026-000777-V0001", aporte: 10000 }], reenvio: true };
  const { subject, html } = vendorEmail(liq);
  assertStringIncludes(subject, "Aporte recibido"); assertStringIncludes(html, "(Reenvío)");
  assertStringIncludes(html, "RD$ 500.00"); assertStringIncludes(html, "LIQ-V0001-000009");
});

Deno.test("vendorEmail: liquidación descartada tras pedir el aporte → correo que lo anula (20261223)", () => {
  const d: DatosVendedor = { evento: "liquidacion_descartada", liquidacion: "LIQ-V0001-000010", aporte_bruto: 392, ajustes_aplicados: 0, aporte_neto: 392,
    saldo: { esperado: 392, validado: 0, pendiente: 392, exceso: 0, regularizado: 0 }, operaciones: [{ referencia: "MCP-2026-000010-V0001", aporte: 392 }] };
  const { subject, html } = vendorEmail(d);
  assertStringIncludes(subject, "Liquidación anulada");
  assertStringIncludes(html, "no entregues ese importe"); assertStringIncludes(html, "LIQ-V0001-000010");
});

Deno.test("cola: envía cada aviso una vez, registra el identificador de Brevo y no se detiene por un fallo", async () => {
  const cola = [
    { id: "n1", destinatario: "taller-a@example.org", evento: "pedido_nuevo", datos: PEDIDO_A },
    { id: "n2", destinatario: "rechazo@example.org", evento: "pedido_nuevo", datos: PEDIDO_B },
    { id: "n3", destinatario: "no-es-un-correo", evento: "pedido_nuevo", datos: PEDIDO_B },
  ];
  const s = simular(cola, (to) => to.startsWith("rechazo") ? new Response(JSON.stringify({ message: "Key not found" }), { status: 401 })
                                                         : new Response(JSON.stringify({ messageId: "<msg-1@brevo>" }), { status: 201 }));
  try {
    const r = await enviarAvisosVendedores();
    assertEquals(r, { sent: 1, failed: 2 });
    const res = s.llamadas.filter((l) => l.url.endsWith("/rpc/tienda_notificacion_resultado")).map((l) => l.body);
    assertEquals(res.map((b) => [b.p_id, b.p_ok]), [["n1", true], ["n2", false], ["n3", false]]);
    assertEquals(res[0].p_proveedor_id, "<msg-1@brevo>");
    assertStringIncludes(String(res[1].p_error), "Key not found");
    assertStringIncludes(String(res[2].p_error), "Destinatario no válido");
    assertEquals(s.llamadas.filter((l) => l.url.startsWith("https://api.brevo.com/")).length, 2);   // el no válido ni se intenta
    const brevo = s.llamadas.find((l) => l.url.startsWith("https://api.brevo.com/"))!.body;
    assertEquals((brevo.to as { email: string }[]).map((x) => x.email), ["taller-a@example.org"]);   // un destinatario: el colaborador
  } finally { s.restaurar(); }
});

Deno.test("cola: con EMAIL_ALLOWLIST (Staging) un destinatario fuera de la lista NO se envía ni se marca como enviado", async () => {
  Deno.env.set("EMAIL_ALLOWLIST", "@test.local");
  const s = simular([{ id: "n9", destinatario: "real@example.org", evento: "pedido_nuevo", datos: PEDIDO_A }], () => new Response("{}", { status: 201 }));
  try {
    const r = await enviarAvisosVendedores();
    assertEquals(r, { sent: 0, failed: 1 });
    assertEquals(s.llamadas.filter((l) => l.url.startsWith("https://api.brevo.com/")).length, 0);
  } finally { s.restaurar(); Deno.env.delete("EMAIL_ALLOWLIST"); }
});

Deno.test("RC8-01: aviso de liquidación en la moneda única de la tienda (EUR), con ajustes autorizados y sin «DOP»", () => {
  const { html } = vendorEmail({ evento: "liquidacion_validada", liquidacion: "LIQ-V0001-000020", moneda: "EUR", aporte_bruto: 120, ajustes_aplicados: 0, aporte_neto: 120,
    saldo: { esperado: 120, validado: 100, pendiente: 0, exceso: 0, regularizado: 20 }, operaciones: [{ referencia: "MCP-2026-000900-V0001", aporte: 120 }] });
  assertStringIncludes(html, "€ 120.00"); assertStringIncludes(html, "Ajustes autorizados"); assert(!html.includes("RD$") && !html.includes("DOP"));
});

Deno.test("liquidación cerrada: el correo adjunta la constancia en PDF; los demás avisos no llevan adjunto", async () => {
  const cerrada: DatosVendedor = { evento: "liquidacion_cerrada", liquidacion: CONSTANCIA.numero, vendedor: "Librería Fe y Vida", moneda: "DOP",
    aporte_bruto: 600, ajustes_aplicados: 100, aporte_neto: 500, constancia: CONSTANCIA };
  const sim = simular([
    { id: "n1", destinatario: "libreria@example.org", evento: "liquidacion_cerrada", datos: cerrada },
    { id: "n2", destinatario: "taller@example.org", evento: "pedido_nuevo", datos: PEDIDO_A },
  ], () => new Response(JSON.stringify({ messageId: "m" }), { status: 201 }));
  try {
    const r = await enviarAvisosVendedores();
    assertEquals(r, { sent: 2, failed: 0 });
    const brevo = sim.llamadas.filter((l) => l.url.startsWith("https://api.brevo.com/"));
    const adj = brevo[0].body.attachment as { name: string; content: string }[];
    assertEquals(adj.length, 1);
    assertEquals(adj[0].name, "Constancia-aportes-LIQ-V0003-000020.pdf");
    assertEquals(atob(adj[0].content).slice(0, 5), "%PDF-");
    assertStringIncludes(String(brevo[0].body.htmlContent), "constancia");
    assertEquals(brevo[1].body.attachment, undefined);
  } finally { sim.restaurar(); }
});

Deno.test("cola: el correo «Recibimos tu pago» al comprador usa su plantilla (sin aporte)", async () => {
  const datos = { para: "comprador", evento: "pago_registrado", pedido: "MCP-2026-000777", operacion: "MCP-2026-000777-V0001", nombre: "Ana",
    moneda: "DOP", colaborador: "Taller A", telefono: "809-555-0101", lineas: [], subtotal: 500, descuento: 0, itbis: 0, total: 500, pendientes: 0 };
  const s = simular([{ id: "c1", destinatario: "ana@example.org", evento: "pago_registrado", datos: datos as unknown as DatosVendedor }],
    () => new Response(JSON.stringify({ messageId: "<msg-c1@brevo>" }), { status: 201 }));
  try {
    assertEquals(await enviarAvisosVendedores(), { sent: 1, failed: 0 });
    const brevo = s.llamadas.find((l) => l.url.startsWith("https://api.brevo.com/"))!.body;
    assertStringIncludes(String(brevo.subject), "Recibimos tu pago");
    assert(!/aporte/i.test(String(brevo.htmlContent)), "el comprador no debe ver el aporte");
  } finally { s.restaurar(); }
});

Deno.test("aporte informado: el correo a MCP930 adjunta el justificante subido; una ruta ajena nunca se descarga", async () => {
  const V = "3680ff87-6092-4cd8-aa5a-ea071e91a636", F = "aead7def-607a-40df-9621-07bb712dad4e";
  const generico = (ruta: string) => ({ generico: true, titulo: "Aporte informado · LIQ-1", cuerpo: "Taller informa un pago.", adjunto: { ruta, nombre: "Transferencia BHD.pdf" } });
  const sim = simular([
    { id: "e1", destinatario: "equipo@example.org", evento: "aporte_pendiente", datos: generico(`aportes/${V}/${F}.pdf`) },
    { id: "e2", destinatario: "equipo@example.org", evento: "aporte_pendiente", datos: generico(`liquidaciones/${V}/${F}.pdf`) },
  ], () => new Response(JSON.stringify({ messageId: "m" }), { status: 201 }));
  try {
    assertEquals(await enviarAvisosVendedores(), { sent: 2, failed: 0 });   // sin adjunto válido, el aviso sale igual
    const brevo = sim.llamadas.filter((l) => l.url.startsWith("https://api.brevo.com/"));
    const adj = brevo[0].body.attachment as { name: string; content: string }[];
    assertEquals(adj[0].name, "Transferencia BHD.pdf");
    assertEquals(atob(adj[0].content).slice(0, 5), "%PDF-");
    assertEquals(brevo[1].body.attachment, undefined);
    assertEquals(sim.llamadas.filter((l) => l.url.includes("/storage/")).length, 1);
  } finally { sim.restaurar(); }
});
