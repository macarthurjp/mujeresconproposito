// Plantillas de los correos de una orden (funciones puras: se prueban sin red en plantillas.test.ts).
// RC6 (DR-47): un pedido puede tener varias operaciones (una por colaborador). El comprador ve, por colaborador, sus artículos, el
// importe y las instrucciones de pago; NUNCA el aporte ni datos privados del colaborador. La administración ve además el aporte.
import {
  amountHero, amountTable, amountText, dataTable, esc, formatDateEs, infoTable, messageBlock, noticeBand, paragraph, renderEmail, sectionTitle,
} from "../_shared/email-layout.ts";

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
const mayus = (t: string) => t.charAt(0).toUpperCase() + t.slice(1).replaceAll("_", " ");
/** Texto importante en negrita (escapado). */
const B = (t: unknown) => `<b style="color:#3f2623;font-weight:700;">${esc(t)}</b>`;

function variante(l: Linea) {
  return [l.talla && `Talla ${l.talla}`, l.color && l.color].filter(Boolean).join(" · ");
}
function tablaLineas(lineas: Linea[], moneda: string) {
  return dataTable(
    [{ label: "Artículo" }, { label: "Cant.", align: "center" }, { label: "Total", align: "right" }],
    lineas.map((l) => [
      `<span style="font-weight:600;">${esc(l.nombre)}</span>${variante(l) ? `<br><span style="color:#7a605d;font-size:12px;">${esc(variante(l))}</span>` : ""}`,
      String(l.cantidad),
      `<b>${amountText(money(l.total, moneda))}</b>`,
    ]),
  );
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
  return gs.map(({ op, lineas }) => sectionTitle(op?.vendedor_nombre ?? "Artículos", op ? `Referencia ${op.referencia}` : "")
    + tablaLineas(lineas, o.moneda)
    + (op ? amountTable([{ label: "Importe de este colaborador", value: money(op.total, o.moneda), accent: true }]) + infoTable([
      { label: "Cómo pagar", value: op.vendedor_instrucciones ?? "Te contactaremos para coordinar el pago.", strong: true },
      { label: "Contacto", value: op.vendedor_telefono ?? "", strong: true },
    ]) : "")).join("");
}

function bloquesAdmin(o: Orden) {
  return grupos(o).map(({ op, lineas }) => (op ? sectionTitle(op.vendedor_nombre ?? "Sin colaborador (anterior a RC6)", `Referencia ${op.referencia}`) : "")
    + tablaLineas(lineas, o.moneda)
    + (op ? amountTable([
      { label: "Total de la operación", value: money(op.total, o.moneda), strong: true },
      { label: "Aporte estimado (se exige al entregar)", value: money(op.aporte, o.moneda), accent: true },
    ]) : "")).join("");
}

export function adminEmail(o: Orden, site: string) {
  const n = grupos(o).filter((g) => g.op).length;
  const html = renderEmail({
    preheader: `Nueva orden ${o.numero} en la Tienda Solidaria`,
    eyebrow: "Uso interno · Administración MCP930",
    title: `Nueva orden ${o.numero}`,
    introHtml: n > 1
      ? `Se registró una nueva orden con ${B(`${n} colaboradores`)}. Cada operación se paga, entrega y liquida por separado.`
      : `Se registró una nueva orden. ${B("Contacta a la persona")} para coordinar el pago y la entrega.`,
    body: amountHero("Total de venta", money(o.total, o.moneda), `Aporte estimado a la comunidad: <b style="white-space:nowrap;">${esc(money(o.aporte_total, o.moneda))}</b>`, true)
      + infoTable([
        { label: "Número de orden", value: o.numero, strong: true },
        { label: "Fecha", value: formatDateEs(o.created_at) },
        { label: "Comprador", value: `${o.nombre} ${o.apellido}`, strong: true },
        { label: "Teléfono", value: `${o.telefono}${o.whatsapp ? " (tiene WhatsApp)" : ""}`, strong: true },
        { label: "Correo", value: o.email ?? "No indicó correo" },
        { label: "Estado inicial", value: "Recibida · pago pendiente" },
        { label: "La reserva vence", value: o.reserva_vence_at ? formatDateEs(o.reserva_vence_at) : "", strong: true },
      ]) + bloquesAdmin(o) + (o.observaciones ? messageBlock("Observaciones", o.observaciones) : ""),
    actions: [{ label: "Abrir en administración", url: `${site}/tienda-admin.html` }],
    footnote: "Correo interno: incluye el aporte a MCP930, no lo reenvíes al comprador. Esta orden no es un comprobante de pago.",
  });
  return { subject: `Nueva orden ${o.numero} · Tienda Solidaria`, html };
}

function pasos(items: string[]) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;">${items.map((t, i) => `<tr>
    <td width="34" style="padding:0 0 12px;vertical-align:top;"><div style="width:26px;height:26px;line-height:26px;border-radius:13px;background:#a64b43;color:#ffffff;text-align:center;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;font-weight:700;">${i + 1}</div></td>
    <td style="padding:3px 0 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#4a3330;">${t}</td></tr>`).join("")}</table>`;
}

export function buyerEmail(o: Orden, site: string) {
  const url = `${site}/orden.html?n=${encodeURIComponent(o.numero)}&t=${encodeURIComponent(o.token_publico)}`;
  const n = grupos(o).filter((g) => g.op?.vendedor_nombre).length;
  const html = renderEmail({
    preheader: `Recibimos tu orden ${o.numero}`,
    eyebrow: "Tienda Solidaria",
    title: "¡Gracias por comprar con propósito!",
    introHtml: `Hemos recibido tu orden ${B(o.numero)}. ` + (n > 1
      ? `Incluye artículos de ${B(`${n} colaboradores`)}: cada uno coordina contigo su pago y su entrega por separado.`
      : "Nuestro equipo se pondrá en contacto contigo para coordinar la forma de pago y la entrega."),
    body: amountHero("Total de tu orden", money(o.total, o.moneda),
      o.reserva_vence_at ? `Reservado hasta el <b>${esc(formatDateEs(o.reserva_vence_at))}</b>` : "", true)
      + sectionTitle("Qué sigue")
      + pasos([
        n > 1 ? `Cada colaborador ${B("te contactará")} para coordinar el pago.` : `${B("Te contactaremos")} para coordinar el pago.`,
        `Paga según las ${B("instrucciones")} que ves abajo.`,
        `Coordinen juntos la ${B("entrega")} de tus artículos.`,
      ])
      + bloquesComprador(o)
      + sectionTitle("Resumen")
      + amountTable([
        { label: "Subtotal", value: money(o.subtotal, o.moneda) },
        { label: "Descuentos", value: o.descuento_total > 0 ? `- ${money(o.descuento_total, o.moneda)}` : "" },
        { label: "ITBIS", value: money(o.itbis_total, o.moneda) },
        { label: "Total a pagar", value: money(o.total, o.moneda), accent: true },
      ])
      + (o.reserva_vence_at ? paragraph(`Tus artículos quedan reservados hasta el ${B(formatDateEs(o.reserva_vence_at))}. Si el pago no se coordina antes de esa fecha, la reserva se libera y tendrás que hacer una nueva orden.`) : "")
      + paragraph("<b>¡Muchas gracias por tu compra!</b> Recuerda que cada compra es también un apoyo a la comunidad."),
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
  constancia?: import("./constancia.ts").Constancia | null;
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
/** «Aporte exigible · MCP-2026-000001-V0001» → título «Aporte exigible» y referencia aparte (sin partirse por los guiones). */
export function separarReferencia(titulo: string): { titulo: string; referencia: string | null } {
  const m = titulo.match(/^(.*\S)\s+·\s+((?:MCP|LIQ)-[A-Z0-9-]+)$/);
  return m ? { titulo: m[1], referencia: m[2] } : { titulo, referencia: null };
}
/** Importes antiguos «1062.00 DOP» / «1,062.00 EUR» → «RD$ 1,062.00» / «€ 1,062.00» (los avisos nuevos ya llegan así). */
export function importesLegibles(texto: string) {
  return texto.replace(/(\d[\d,]*(?:\.\d{1,2})?) (DOP|EUR)\b/g, (_m, n: string, mon: string) => {
    const v = Number(n.replace(/,/g, ""));
    return Number.isFinite(v) ? money(v, mon) : _m;
  });
}
export function genericEmail(d: { titulo?: string; cuerpo?: string }) {
  const original = d.titulo || "Aviso de la Tienda Solidaria";
  const { titulo, referencia } = separarReferencia(original);
  const cuerpo = importesLegibles(d.cuerpo || "");
  const html = renderEmail({ preheader: original, eyebrow: "Tienda Solidaria · Mujeres con Propósito", title: titulo,
    introHtml: (referencia ? `<span style="display:inline-block;margin:0 0 10px;padding:4px 10px;border-radius:999px;background:#f6ece9;color:#7a2e28;font-weight:700;font-size:14px;white-space:nowrap;">${esc(referencia)}</span><br>` : "")
      + esc(cuerpo).replace(/(RD\$|€) ([\d,.]+)/g, '<b style="white-space:nowrap;">$1&nbsp;$2</b>'),
    body: "", actions: [], footnote: "Aviso informativo de la Tienda Solidaria. No es una factura ni un comprobante fiscal." });
  return { subject: `${original} · Tienda Solidaria`, html };
}

const AVISO_PRIVADO = noticeBand("<b>Aviso solo para ti, colaborador.</b> Incluye tu aporte a MCP930: no lo reenvíes a la persona compradora.");

export function vendorEmail(d: DatosVendedor) {
  if ((d as unknown as { generico?: boolean }).generico) return genericEmail(d as unknown as { titulo?: string; cuerpo?: string });
  const m = d.moneda ?? "DOP";
  const titulo = TITULOS[d.evento] ?? "Aviso de la Tienda Solidaria";
  const esPedido = Boolean(d.operacion);
  const ref = esPedido ? d.operacion! : d.liquidacion ?? "";
  let intro = "";
  let cuerpo = "";
  if (esPedido) {
    const exigible = d.aporte_tipo === "exigible";
    const aporteEtiqueta = exigible ? "Aporte solidario exigible" : "Aporte solidario estimado (exigible cuando esté pagado y entregado)";
    const aporte = exigible ? d.aporte_exigible ?? 0 : d.aporte ?? 0;
    intro = ({
      pedido_nuevo: `Tienes un pedido nuevo en la Tienda Solidaria. Todavía ${B("NO está pagado")}: coordina el pago con la persona compradora según tus instrucciones${d.reserva_vence_at ? ` antes del ${B(formatDateEs(d.reserva_vence_at))}` : ""}.`,
      pago_registrado: `Se registró el ${B("pago")} de tu operación. Ya puedes ${B("coordinar la entrega")}.`,
      cancelacion: `Tu operación fue ${B("cancelada")}. Los artículos vuelven a estar disponibles.`,
      expiracion: `La reserva ${B("venció sin pago")}. Los artículos vuelven a estar disponibles.`,
      prorroga: `La reserva de tu operación se prorrogó hasta el ${B(d.prorroga ? formatDateEs(d.prorroga.nueva) : "")}.`,
      reembolso: `Se registró un reembolso de ${B(money(d.reembolso?.total ?? 0, m))} en tu operación. No tienes que hacer nada más.`,
    } as Record<string, string>)[d.evento] ?? "";
    cuerpo = AVISO_PRIVADO
      + amountHero("Total de tu operación", money(d.total ?? 0, m), `${exigible ? "Aporte solidario exigible" : "Aporte solidario estimado"}: <b style="white-space:nowrap;">${esc(money(aporte, m))}</b>`, true)
      + infoTable([
        { label: "Pedido", value: d.pedido ?? "", strong: true }, { label: "Tu operación", value: d.operacion ?? "", strong: true },
        { label: "Estado", value: `${mayus(d.estado ?? "")} · pago ${d.estado_pago === "pendiente" ? "por recibir" : (d.estado_pago ?? "").replaceAll("_", " ")}` },
        { label: "Compradora / comprador", value: d.comprador?.nombre ?? "", strong: true }, { label: "Teléfono", value: d.comprador?.telefono ?? "", strong: true },
      ])
      + sectionTitle("Artículos") + tablaVendedor(d.lineas ?? [], m)
      + amountTable([
        { label: "Subtotal", value: money(d.subtotal ?? 0, m) },
        { label: "Descuentos", value: (d.descuento ?? 0) > 0 ? `- ${money(d.descuento ?? 0, m)}` : "" },
        { label: "ITBIS", value: money(d.itbis ?? 0, m) },
        { label: "Total de tu operación", value: money(d.total ?? 0, m), accent: true },
        { label: aporteEtiqueta, value: money(aporte, m), strong: true },
        ...(d.reembolso ? [{ label: "Efecto en el aporte", strong: true, text: true, value: d.reembolso.efecto_aporte === "credito_a_favor"
          ? `Crédito a tu favor de ${money(d.reembolso.aporte, m)} en tu próxima liquidación` : `El aporte se reduce en ${money(d.reembolso.aporte, m)}` }] : []),
      ]);
  } else {
    const s = d.saldo;
    const ml = d.moneda ?? "DOP";                                    // RC8-01: moneda de la liquidación
    const liq = B(d.liquidacion ?? "");
    intro = ({
      liquidacion_validada: `Tu liquidación ${liq} está lista. Entrega el aporte solidario según lo acordado con Mujeres con Propósito.`,
      aporte_recibido: `Recibimos tu entrega de ${B(d.cobro ? money(d.cobro.importe, d.cobro.moneda) : "")}. ¡Gracias!`,
      liquidacion_cerrada: `Tu liquidación ${liq} quedó ${B("cerrada")}. ¡Gracias por tu aporte! Te adjuntamos la ${B("constancia en PDF")}; también la puedes descargar en Mi Tienda → Aportes y liquidaciones.`,
      liquidacion_descartada: `Tu liquidación ${liq} se ha anulado: ${B("no entregues ese importe")}. Sus operaciones se incluirán en una nueva liquidación.`,
      ajuste: `Se aprobó un ajuste de ${B(money(d.ajuste?.importe ?? 0, ml))} en tu liquidación ${liq}.`,
    } as Record<string, string>)[d.evento] ?? "";
    const hero = ({
      liquidacion_validada: ["Aporte a entregar", money(d.aporte_neto ?? 0, ml)],
      aporte_recibido: ["Recibido", d.cobro ? money(d.cobro.importe, d.cobro.moneda) : money(s?.validado ?? 0, ml)],
      liquidacion_cerrada: ["Aporte entregado", money(d.aporte_neto ?? 0, ml)],
      liquidacion_descartada: ["Importe anulado", money(d.aporte_neto ?? 0, ml)],
      ajuste: ["Ajuste aprobado", money(d.ajuste?.importe ?? 0, ml)],
    } as Record<string, [string, string]>)[d.evento];
    const pendiente = s && d.evento !== "liquidacion_descartada" ? `Pendiente: <b style="white-space:nowrap;">${esc(money(s.pendiente, ml))}</b>` : "";
    const ops = d.operaciones ?? [];
    cuerpo = (hero ? amountHero(hero[0], hero[1], pendiente, true) : "")
      + amountTable([
        { label: "Liquidación", value: d.liquidacion ?? "", strong: true },
        { label: "Aporte bruto", value: money(d.aporte_bruto ?? 0, ml) },
        { label: "Créditos a tu favor aplicados", value: (d.ajustes_aplicados ?? 0) > 0 ? `- ${money(d.ajustes_aplicados ?? 0, ml)}` : "" },
        { label: "Aporte a entregar", value: money(d.aporte_neto ?? 0, ml), accent: true },
        { label: "Recibido (validado)", value: s ? money(s.validado, ml) : "", strong: true },
        { label: "Ajustes autorizados", value: s && Number(s.regularizado) > 0 ? money(s.regularizado, ml) : "" },
        { label: "Pendiente", value: s ? money(s.pendiente, ml) : "", strong: true },
        { label: "Exceso recibido (se te devolverá o quedará a tu favor)", value: s && s.exceso > 0 ? money(s.exceso, ml) : "" },
      ])
      + (ops.length
        ? sectionTitle("Operaciones incluidas", `${ops.length} ${ops.length === 1 ? "venta" : "ventas"}`)
          + dataTable([{ label: "Operación" }, { label: "Aporte", align: "right" }],
            ops.map((o) => [esc(o.referencia), amountText(money(o.aporte, ml))]),
            ["Total", amountText(money(ops.reduce((t, o) => t + Number(o.aporte), 0), ml))])
        : "");
  }
  const html = renderEmail({
    preheader: `${titulo} · ${ref}`,
    eyebrow: "Tienda Solidaria · Aviso para el colaborador",
    title: titulo,
    introHtml: (d.reenvio ? "(Reenvío) " : "") + intro,
    body: cuerpo,
    actions: [],
    footnote: "Aviso informativo para el colaborador. No es una factura ni un comprobante fiscal. Si tienes dudas, responde a la persona de la tienda que te contactó.",
  });
  return { subject: `${titulo} · ${ref} · Tienda Solidaria`, html };
}

// ---------------------------------------------------------------------------------------------------------------------------
// 2026-12-13 · Correo «Recibimos tu pago» al COMPRADOR (cuando el equipo confirma el pago de una operación).
// Instantánea de tienda_notif_pago_comprador: sin aporte, sin enlaces ni tokens.
export type DatosPagoComprador = {
  para: "comprador"; evento: "pago_registrado"; pedido: string; operacion: string; nombre?: string | null; moneda?: string;
  colaborador?: string | null; telefono?: string | null; fecha_pago?: string;
  lineas?: { articulo: string; talla: string; color: string; cantidad: number; total: number }[];
  subtotal?: number; descuento?: number; itbis?: number; total?: number; pendientes?: number;
};

export function buyerPaymentEmail(d: DatosPagoComprador) {
  const m = d.moneda ?? "DOP";
  const quien = d.colaborador || "el colaborador";
  const pend = Number(d.pendientes ?? 0);
  const html = renderEmail({
    preheader: `Confirmamos el pago de tu orden ${d.pedido}`,
    eyebrow: "Tienda Solidaria",
    title: "¡Recibimos tu pago!",
    introHtml: `${d.nombre ? `Hola ${B(d.nombre)}, ` : ""}confirmamos el pago de tu compra a ${B(quien)} de la orden ${B(d.pedido)}.`,
    body: amountHero("Pago confirmado", money(d.total ?? 0, m), d.fecha_pago ? `el <b>${esc(formatDateEs(d.fecha_pago))}</b>` : "", true)
      + (pend > 0 ? noticeBand(`Tu orden tiene <b>${pend} ${pend === 1 ? "pago pendiente" : "pagos pendientes"}</b> con ${pend === 1 ? "otro colaborador" : "otros colaboradores"}: te avisaremos cuando se confirme${pend === 1 ? "" : "n"}.`) : "")
      + sectionTitle("Qué sigue")
      + pasos([
        `${B(quien)} te contactará para coordinar la ${B("entrega")} de tus artículos.`,
        d.telefono ? `Si tienes dudas, escríbele o llámale al ${B(d.telefono)}.` : `Si tienes dudas, responde a la persona que te atendió.`,
      ])
      + sectionTitle(quien, `Referencia ${d.operacion}`)
      + tablaLineas((d.lineas ?? []).map((l) => ({ nombre: l.articulo, sku: "", talla: l.talla, color: l.color, cantidad: l.cantidad,
        precio_unitario: 0, descuento: 0, itbis: 0, total: l.total })), m)
      + amountTable([
        { label: "Subtotal", value: money(d.subtotal ?? 0, m) },
        { label: "Descuentos", value: (d.descuento ?? 0) > 0 ? `- ${money(d.descuento ?? 0, m)}` : "" },
        { label: "ITBIS", value: money(d.itbis ?? 0, m) },
        { label: "Total pagado", value: money(d.total ?? 0, m), accent: true },
      ])
      + paragraph("<b>¡Muchas gracias por tu compra!</b> Recuerda que cada compra es también un apoyo a la comunidad."),
    actions: [],
    footnote: "Este correo confirma tu pago. No es una factura fiscal.",
  });
  return { subject: `Recibimos tu pago · ${d.pedido} · Mujeres con Propósito`, html };
}
