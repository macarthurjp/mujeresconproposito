// Plantillas de los correos de una orden (funciones puras: se prueban sin red en plantillas.test.ts).
// RC6 (DR-47): un pedido puede tener varias operaciones (una por vendedor). El comprador ve, por vendedor, sus artículos, el
// importe y las instrucciones de pago; NUNCA el aporte ni datos privados del vendedor. La administración ve además el aporte.
import { esc, formatDateEs, infoTable, messageBlock, paragraph, renderEmail } from "../_shared/email-layout.ts";

export type Linea = {
  nombre: string; sku: string; talla: string; color: string; cantidad: number;
  precio_unitario: number; descuento: number; itbis: number; total: number; orden_vendedor_id?: string | null;
};
export type Operacion = {
  id: string; referencia: string; vendedor_nombre: string | null; vendedor_telefono: string | null; vendedor_instrucciones: string | null;
  subtotal: number; descuento: number; itbis: number; total: number; aporte: number;
};
export type Orden = {
  id: string; numero: string; token_publico: string; created_at: string; nombre: string; apellido: string;
  email: string | null; telefono: string; whatsapp: boolean; observaciones: string | null; estado: string; estado_pago: string;
  moneda: string; subtotal: number; descuento_total: number; itbis_total: number; total: number; aporte_total: number; reserva_vence_at?: string | null;
  tienda_orden_lineas: Linea[];
  tienda_orden_vendedores?: Operacion[];
};

export function money(value: number, moneda: string) {
  const symbol = moneda === "DOP" ? "RD$" : moneda;
  return `${symbol} ${Number(value).toLocaleString("es-DO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function variante(l: Linea) {
  return [l.talla && `Talla ${l.talla}`, l.color && l.color].filter(Boolean).join(" · ");
}
function tablaLineas(lineas: Linea[], moneda: string) {
  const rows = lineas.map((l) => `<tr>
    <td style="padding:10px 12px;border-top:1px solid #efe3e0;font-size:14px;color:#3f2623;">${esc(l.nombre)}${variante(l) ? `<br><span style="color:#7a605d;font-size:12px;">${esc(variante(l))}</span>` : ""}</td>
    <td style="padding:10px 12px;border-top:1px solid #efe3e0;font-size:14px;text-align:center;">${l.cantidad}</td>
    <td style="padding:10px 12px;border-top:1px solid #efe3e0;font-size:14px;text-align:right;white-space:nowrap;">${esc(money(l.total, moneda))}</td></tr>`).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #efe3e0;border-radius:14px;margin:0 0 20px;border-collapse:separate;">
    <tr><td style="padding:10px 12px;font-size:12px;font-weight:700;color:#7a605d;">ARTÍCULO</td><td style="padding:10px 12px;font-size:12px;font-weight:700;color:#7a605d;text-align:center;">CANT.</td><td style="padding:10px 12px;font-size:12px;font-weight:700;color:#7a605d;text-align:right;">TOTAL</td></tr>${rows}</table>`;
}
function titulo(texto: string) {
  return `<p style="margin:8px 0 8px;font-size:15px;font-weight:700;color:#3f2623;">${esc(texto)}</p>`;
}

/** Operaciones con sus líneas, en orden de referencia. Pedidos sin operaciones (no debería ocurrir) → un único grupo. */
export function grupos(o: Orden): { op: Operacion | null; lineas: Linea[] }[] {
  const ops = [...(o.tienda_orden_vendedores ?? [])].sort((a, b) => a.referencia.localeCompare(b.referencia));
  if (ops.length === 0) return [{ op: null, lineas: o.tienda_orden_lineas }];
  return ops.map((op) => ({ op, lineas: o.tienda_orden_lineas.filter((l) => l.orden_vendedor_id === op.id) }));
}

function bloquesComprador(o: Orden) {
  const gs = grupos(o);
  if (gs.length === 1 && !gs[0].op?.vendedor_nombre) return tablaLineas(gs[0].lineas, o.moneda);
  return gs.map(({ op, lineas }) => titulo(`${op?.vendedor_nombre ?? "Artículos"}${op ? ` · ${op.referencia}` : ""}`)
    + tablaLineas(lineas, o.moneda)
    + (op ? infoTable([
      { label: "Importe de este vendedor", value: money(op.total, o.moneda), accent: true },
      { label: "Cómo pagar", value: op.vendedor_instrucciones ?? "Te contactaremos para coordinar el pago." },
      { label: "Contacto", value: op.vendedor_telefono ?? "" },
    ]) : "")).join("");
}

function bloquesAdmin(o: Orden) {
  return grupos(o).map(({ op, lineas }) => (op ? titulo(`${op.vendedor_nombre ?? "Sin vendedor (anterior a RC6)"} · ${op.referencia}`) : "")
    + tablaLineas(lineas, o.moneda)
    + (op ? infoTable([
      { label: "Total de la operación", value: money(op.total, o.moneda) },
      { label: "Aporte estimado (se exige al entregar)", value: money(op.aporte, o.moneda) },
    ]) : "")).join("");
}

export function adminEmail(o: Orden, site: string) {
  const n = grupos(o).filter((g) => g.op).length;
  const html = renderEmail({
    preheader: `Nueva orden ${o.numero} en la Tienda Solidaria`,
    eyebrow: "Tienda Solidaria",
    title: `Nueva orden ${o.numero}`,
    intro: n > 1
      ? `Se registró una nueva orden con ${n} vendedores. Cada operación se paga, entrega y liquida por separado.`
      : "Se registró una nueva orden. Contacta a la persona para coordinar el pago y la entrega.",
    body: infoTable([
      { label: "Número de orden", value: o.numero },
      { label: "Fecha", value: formatDateEs(o.created_at) },
      { label: "Comprador", value: `${o.nombre} ${o.apellido}` },
      { label: "Teléfono", value: `${o.telefono}${o.whatsapp ? " (tiene WhatsApp)" : ""}` },
      { label: "Correo", value: o.email ?? "No indicó correo" },
      { label: "Total de venta", value: money(o.total, o.moneda), accent: true },
      { label: "Aporte estimado a la comunidad", value: money(o.aporte_total, o.moneda) },
      { label: "Estado inicial", value: "Recibida · pago pendiente" },
      { label: "La reserva vence", value: o.reserva_vence_at ? formatDateEs(o.reserva_vence_at) : "" },
    ]) + bloquesAdmin(o) + (o.observaciones ? messageBlock("Observaciones", o.observaciones) : ""),
    actions: [{ label: "Abrir en administración", url: `${site}/tienda-admin.html` }],
    footnote: "Esta orden no es un comprobante de pago. El pago se confirma manualmente desde administración.",
  });
  return { subject: `Nueva orden ${o.numero} · Tienda Solidaria`, html };
}

export function buyerEmail(o: Orden, site: string) {
  const url = `${site}/orden.html?n=${encodeURIComponent(o.numero)}&t=${encodeURIComponent(o.token_publico)}`;
  const n = grupos(o).filter((g) => g.op?.vendedor_nombre).length;
  const html = renderEmail({
    preheader: `Recibimos tu orden ${o.numero}`,
    eyebrow: "Tienda Solidaria",
    title: "¡Gracias por comprar con propósito!",
    intro: `Hemos recibido tu orden ${o.numero}. ` + (n > 1
      ? `Incluye artículos de ${n} vendedores: cada uno coordina contigo su pago y su entrega por separado.`
      : "Nuestro equipo se pondrá en contacto contigo para coordinar la forma de pago y la entrega."),
    body: bloquesComprador(o) + infoTable([
      { label: "Subtotal", value: money(o.subtotal, o.moneda) },
      { label: "Descuentos", value: o.descuento_total > 0 ? `- ${money(o.descuento_total, o.moneda)}` : "" },
      { label: "ITBIS", value: money(o.itbis_total, o.moneda) },
      { label: "Total a pagar", value: money(o.total, o.moneda), accent: true },
    ])
      + (o.reserva_vence_at ? paragraph(`Tus artículos quedan reservados hasta el ${formatDateEs(o.reserva_vence_at)}. Si el pago no se coordina antes de esa fecha, la reserva se libera y tendrás que hacer una nueva orden.`) : "")
      + paragraph("Cada compra contribuye al crecimiento de nuestra comunidad."),
    actions: [{ label: "Descargar mi orden", url }],
    footnote: "Este documento no es una factura fiscal ni un comprobante de pago.",
  });
  return { subject: `Recibimos tu orden ${o.numero} · Mujeres con Propósito`, html };
}
