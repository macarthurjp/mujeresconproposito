// Plantillas de los correos de una orden (funciones puras: se prueban sin red en plantillas.test.ts).
// RC6 (DR-47): un pedido puede tener varias operaciones (una por colaborador). El comprador ve, por colaborador, sus artículos, el
// importe y las instrucciones de pago; NUNCA el aporte ni datos privados del colaborador. La administración ve además el aporte.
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
  const symbol = moneda === "DOP" ? "RD$" : moneda === "EUR" ? "€" : moneda;   // RC8-01: DOP o EUR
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
      { label: "Importe de este colaborador", value: money(op.total, o.moneda), accent: true },
      { label: "Cómo pagar", value: op.vendedor_instrucciones ?? "Te contactaremos para coordinar el pago." },
      { label: "Contacto", value: op.vendedor_telefono ?? "" },
    ]) : "")).join("");
}

function bloquesAdmin(o: Orden) {
  return grupos(o).map(({ op, lineas }) => (op ? titulo(`${op.vendedor_nombre ?? "Sin colaborador (anterior a RC6)"} · ${op.referencia}`) : "")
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
      ? `Se registró una nueva orden con ${n} colaboradores. Cada operación se paga, entrega y liquida por separado.`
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
      ? `Incluye artículos de ${n} colaboradores: cada uno coordina contigo su pago y su entrega por separado.`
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

// ---------------------------------------------------------------------------------------------------------------------------
// RC7 (DEC-4): avisos a COLABORADORES. Se generan con la instantánea guardada en la base («datos»), que solo contiene la operación o
// la liquidación de ESE colaborador. Sin enlaces ni tokens (nada que dé acceso), sin justificantes adjuntos y sin correo del
// comprador: solo su nombre y teléfono, lo mínimo para coordinar el cobro y la entrega.
export type LineaVendedor = { articulo: string; sku: string; talla: string; color: string; cantidad: number; precio_unitario: number;
  subtotal: number; descuento: number; itbis: number; total: number; aporte: number };
export type DatosVendedor = {
  evento: string; pedido?: string; operacion?: string; vendedor?: string; estado?: string; estado_pago?: string; reserva_vence_at?: string | null;
  moneda?: string; comprador?: { nombre: string; telefono: string | null }; lineas?: LineaVendedor[];
  subtotal?: number; descuento?: number; itbis?: number; total?: number; aporte?: number; aporte_exigible?: number; aporte_tipo?: string;
  prorroga?: { anterior: string; nueva: string };
  reembolso?: { total: number; aporte: number; efecto_aporte: string; fecha: string };
  liquidacion?: string; aporte_neto?: number; aporte_bruto?: number; ajustes_aplicados?: number; operaciones?: { referencia: string; aporte: number }[];
  saldo?: { esperado: number; validado: number; pendiente: number; exceso: number; regularizado: number };
  cobro?: { fecha: string; moneda: string; importe: number; equivalente_dop: number };
  ajuste?: { tipo: string; importe: number; motivo: string };
  reenvio?: boolean;
};

const TITULOS: Record<string, string> = {
  pedido_nuevo: "Nuevo pedido (pendiente de pago)", pago_registrado: "Pago registrado", cancelacion: "Pedido cancelado",
  expiracion: "Reserva vencida", prorroga: "Reserva prorrogada", reembolso: "Reembolso registrado",
  liquidacion_validada: "Liquidación de aportes", aporte_recibido: "Aporte recibido", liquidacion_cerrada: "Liquidación cerrada",
  liquidacion_descartada: "Liquidación anulada", ajuste: "Ajuste en tu liquidación",
};

function tablaVendedor(lineas: LineaVendedor[], moneda: string) {
  return tablaLineas(lineas.map((l) => ({ nombre: l.articulo, sku: l.sku, talla: l.talla, color: l.color, cantidad: l.cantidad,
    precio_unitario: l.precio_unitario, descuento: l.descuento, itbis: l.itbis, total: l.total })), moneda);
}

/** Avisos genéricos (Mi Tienda Solidaria y avisos internos por evento): título y texto redactados en la base (renderEmail escapa). */
export function genericEmail(d: { titulo?: string; cuerpo?: string }) {
  const titulo = d.titulo || "Aviso de la Tienda Solidaria";
  const html = renderEmail({ preheader: titulo, eyebrow: "Tienda Solidaria · Mujeres con Propósito", title: titulo, intro: d.cuerpo || "", body: "", actions: [],
    footnote: "Aviso informativo de la Tienda Solidaria. No es una factura ni un comprobante fiscal." });
  return { subject: `${titulo} · Tienda Solidaria`, html };
}

export function vendorEmail(d: DatosVendedor) {
  if ((d as unknown as { generico?: boolean }).generico) return genericEmail(d as unknown as { titulo?: string; cuerpo?: string });
  const m = d.moneda ?? "DOP";
  const titulo = TITULOS[d.evento] ?? "Aviso de la Tienda Solidaria";
  const esPedido = Boolean(d.operacion);
  const ref = esPedido ? d.operacion! : d.liquidacion ?? "";
  let intro = "";
  let cuerpo = "";
  if (esPedido) {
    const aporteEtiqueta = d.aporte_tipo === "exigible" ? "Aporte solidario exigible" : "Aporte solidario estimado (exigible cuando esté pagado y entregado)";
    intro = ({
      pedido_nuevo: `Tienes un pedido nuevo en la Tienda Solidaria. Todavía NO está pagado: coordina el pago con la persona compradora según tus instrucciones${d.reserva_vence_at ? ` antes del ${formatDateEs(d.reserva_vence_at)}` : ""}.`,
      pago_registrado: "Se registró el pago de tu operación. Ya puedes coordinar la entrega.",
      cancelacion: "Tu operación fue cancelada. Los artículos vuelven a estar disponibles.",
      expiracion: "La reserva venció sin pago. Los artículos vuelven a estar disponibles.",
      prorroga: `La reserva de tu operación se prorrogó hasta el ${d.prorroga ? formatDateEs(d.prorroga.nueva) : ""}.`,
      reembolso: `Se registró un reembolso de ${money(d.reembolso?.total ?? 0, m)} en tu operación.`,
    } as Record<string, string>)[d.evento] ?? "";
    cuerpo = infoTable([
      { label: "Pedido", value: d.pedido ?? "" }, { label: "Tu operación", value: d.operacion ?? "" },
      { label: "Estado", value: `${d.estado ?? ""} · pago ${d.estado_pago ?? ""}` },
      { label: "Compradora / comprador", value: d.comprador?.nombre ?? "" }, { label: "Teléfono", value: d.comprador?.telefono ?? "" },
    ]) + tablaVendedor(d.lineas ?? [], m) + infoTable([
      { label: "Subtotal", value: money(d.subtotal ?? 0, m) },
      { label: "Descuentos", value: (d.descuento ?? 0) > 0 ? `- ${money(d.descuento ?? 0, m)}` : "" },
      { label: "ITBIS", value: money(d.itbis ?? 0, m) },
      { label: "Total de tu operación", value: money(d.total ?? 0, m), accent: true },
      { label: aporteEtiqueta, value: money(d.aporte_tipo === "exigible" ? d.aporte_exigible ?? 0 : d.aporte ?? 0, m) },
      ...(d.reembolso ? [{ label: "Efecto en el aporte", value: d.reembolso.efecto_aporte === "credito_a_favor"
        ? `Crédito a tu favor de ${money(d.reembolso.aporte, m)} en tu próxima liquidación` : `El aporte se reduce en ${money(d.reembolso.aporte, m)}` }] : []),
    ]);
  } else {
    const s = d.saldo;
    const ml = d.moneda ?? "DOP";                                    // RC8-01: moneda de la liquidación
    intro = ({
      liquidacion_validada: `Tu liquidación ${d.liquidacion} está lista. Entrega el aporte solidario según lo acordado con Mujeres con Propósito.`,
      aporte_recibido: `Recibimos tu entrega de ${d.cobro ? money(d.cobro.importe, d.cobro.moneda) : ""}. ¡Gracias!`,
      liquidacion_cerrada: `Tu liquidación ${d.liquidacion} quedó cerrada. ¡Gracias por tu aporte!`,
      liquidacion_descartada: `Tu liquidación ${d.liquidacion} se ha anulado: no entregues ese importe. Sus operaciones se incluirán en una nueva liquidación.`,
      ajuste: `Se aprobó un ajuste de ${money(d.ajuste?.importe ?? 0, ml)} en tu liquidación ${d.liquidacion}.`,
    } as Record<string, string>)[d.evento] ?? "";
    cuerpo = infoTable([
      { label: "Liquidación", value: d.liquidacion ?? "" },
      { label: "Aporte bruto", value: money(d.aporte_bruto ?? 0, ml) },
      { label: "Créditos a tu favor aplicados", value: (d.ajustes_aplicados ?? 0) > 0 ? `- ${money(d.ajustes_aplicados ?? 0, ml)}` : "" },
      { label: "Aporte a entregar", value: money(d.aporte_neto ?? 0, ml), accent: true },
      { label: "Recibido (validado)", value: s ? money(s.validado, ml) : "" },
      { label: "Ajustes autorizados", value: s && Number(s.regularizado) > 0 ? money(s.regularizado, ml) : "" },
      { label: "Pendiente", value: s ? money(s.pendiente, ml) : "" },
      { label: "Exceso recibido (se te devolverá o quedará a tu favor)", value: s && s.exceso > 0 ? money(s.exceso, ml) : "" },
    ]) + ((d.operaciones ?? []).length ? paragraph("Operaciones incluidas: " + (d.operaciones ?? []).map((o) => `${o.referencia} (${money(o.aporte, ml)})`).join(", ") + ".") : "");
  }
  const html = renderEmail({
    preheader: `${titulo} · ${ref}`,
    eyebrow: "Tienda Solidaria · Mujeres con Propósito",
    title: titulo,
    intro: (d.reenvio ? "(Reenvío) " : "") + intro,
    body: cuerpo,
    actions: [],
    footnote: "Aviso informativo para el colaborador. No es una factura ni un comprobante fiscal. Si tienes dudas, responde a la persona de la tienda que te contactó.",
  });
  return { subject: `${titulo} · ${ref} · Tienda Solidaria`, html };
}
