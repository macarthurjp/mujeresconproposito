// Envía los correos de una orden de la Tienda Solidaria (administración y comprador).
//  - Lo invoca submit-store-order (llamada interna con la service role) o una persona de
//    administración con permiso «store_orders.status» para reintentar los envíos fallidos.
//  - Cada envío queda registrado; si uno falla, la orden sigue intacta y se puede reintentar.
//  - El comprador nunca recibe aportes ni datos internos; el PDF se descarga con un enlace seguro.
import { corsHeaders, jsonResponse, requiredEnv } from "../_shared/http.ts";
import { sendEmail } from "../_shared/email.ts";
import { esc, formatDateEs, infoTable, messageBlock, paragraph, renderEmail } from "../_shared/email-layout.ts";
import { serviceRest } from "../_shared/turnstile.ts";
import { sitioPublico } from "../_shared/site.ts";

// Producción: siempre https://mcp930.org. Staging Docker: web local (SITE_URL), ver _shared/site.ts.
const SITE = sitioPublico();

type Linea = {
  nombre: string; sku: string; talla: string; color: string; cantidad: number;
  precio_unitario: number; descuento: number; itbis: number; total: number;
};
type Orden = {
  id: string; numero: string; token_publico: string; created_at: string; nombre: string; apellido: string;
  email: string | null; telefono: string; whatsapp: boolean; observaciones: string | null; estado: string; estado_pago: string;
  moneda: string; subtotal: number; descuento_total: number; itbis_total: number; total: number; aporte_total: number; reserva_vence_at?: string | null;
  tienda_orden_lineas: Linea[];
};

function money(value: number, moneda: string) {
  const symbol = moneda === "DOP" ? "RD$" : moneda;
  return `${symbol} ${Number(value).toLocaleString("es-DO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function variante(l: Linea) {
  return [l.talla && `Talla ${l.talla}`, l.color && l.color].filter(Boolean).join(" · ");
}
function lineasHtml(o: Orden) {
  const rows = o.tienda_orden_lineas.map((l) => `<tr>
    <td style="padding:10px 12px;border-top:1px solid #efe3e0;font-size:14px;color:#3f2623;">${esc(l.nombre)}${variante(l) ? `<br><span style="color:#7a605d;font-size:12px;">${esc(variante(l))}</span>` : ""}</td>
    <td style="padding:10px 12px;border-top:1px solid #efe3e0;font-size:14px;text-align:center;">${l.cantidad}</td>
    <td style="padding:10px 12px;border-top:1px solid #efe3e0;font-size:14px;text-align:right;white-space:nowrap;">${esc(money(l.total, o.moneda))}</td></tr>`).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #efe3e0;border-radius:14px;margin:0 0 20px;border-collapse:separate;">
    <tr><td style="padding:10px 12px;font-size:12px;font-weight:700;color:#7a605d;">ARTÍCULO</td><td style="padding:10px 12px;font-size:12px;font-weight:700;color:#7a605d;text-align:center;">CANT.</td><td style="padding:10px 12px;font-size:12px;font-weight:700;color:#7a605d;text-align:right;">TOTAL</td></tr>${rows}</table>`;
}

function adminEmail(o: Orden) {
  const html = renderEmail({
    preheader: `Nueva orden ${o.numero} en la Tienda Solidaria`,
    eyebrow: "Tienda Solidaria",
    title: `Nueva orden ${o.numero}`,
    intro: "Se registró una nueva orden. Contacta a la persona para coordinar el pago y la entrega.",
    body: infoTable([
      { label: "Número de orden", value: o.numero },
      { label: "Fecha", value: formatDateEs(o.created_at) },
      { label: "Comprador", value: `${o.nombre} ${o.apellido}` },
      { label: "Teléfono", value: `${o.telefono}${o.whatsapp ? " (tiene WhatsApp)" : ""}` },
      { label: "Correo", value: o.email ?? "No indicó correo" },
      { label: "Total de venta", value: money(o.total, o.moneda), accent: true },
      { label: "Aporte a la comunidad", value: money(o.aporte_total, o.moneda) },
      { label: "Estado inicial", value: "Recibida · pago pendiente" },
      { label: "La reserva vence", value: o.reserva_vence_at ? formatDateEs(o.reserva_vence_at) : "" },
    ]) + lineasHtml(o) + (o.observaciones ? messageBlock("Observaciones", o.observaciones) : ""),
    actions: [{ label: "Abrir en administración", url: `${SITE}/tienda-admin.html` }],
    footnote: "Esta orden no es un comprobante de pago. El pago se confirma manualmente desde administración.",
  });
  return { subject: `Nueva orden ${o.numero} · Tienda Solidaria`, html };
}

function buyerEmail(o: Orden) {
  const url = `${SITE}/orden.html?n=${encodeURIComponent(o.numero)}&t=${encodeURIComponent(o.token_publico)}`;
  const html = renderEmail({
    preheader: `Recibimos tu orden ${o.numero}`,
    eyebrow: "Tienda Solidaria",
    title: "¡Gracias por comprar con propósito!",
    intro: `Hemos recibido tu orden ${o.numero}. Nuestro equipo se pondrá en contacto contigo para coordinar la forma de pago y la entrega.`,
    body: lineasHtml(o) + infoTable([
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

async function isAuthorized(req: Request) {
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!bearer) return false;
  if (bearer === requiredEnv("SUPABASE_SERVICE_ROLE_KEY")) return true;   // llamada interna
  // Persona de administración: se valida su sesión y su permiso en la base de datos.
  const url = requiredEnv("SUPABASE_URL");
  const userResponse = await fetch(`${url}/auth/v1/user`, { headers: { apikey: requiredEnv("SUPABASE_SERVICE_ROLE_KEY"), Authorization: `Bearer ${bearer}` } });
  if (!userResponse.ok) return false;
  const user = await userResponse.json();
  if (!user?.id) return false;
  const check = await serviceRest("rpc/admin_user_has_permission", {
    method: "POST", body: JSON.stringify({ p_user_id: user.id, p_module: "store_orders", p_action: "status" }),
  });
  return check.ok && (await check.json()) === true;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ ok: false, error: "Method not allowed" }, 405);

  try {
    if (!(await isAuthorized(req))) return jsonResponse({ ok: false, error: "No autorizado." }, 401);
    const { orden_id: ordenId } = await req.json();
    if (!/^[0-9a-f-]{36}$/i.test(String(ordenId))) return jsonResponse({ ok: false, error: "Orden inválida." }, 400);

    const orderResponse = await serviceRest(`tienda_ordenes?id=eq.${ordenId}&select=*,tienda_orden_lineas(*)`, { method: "GET" });
    const orders = (await orderResponse.json()) as Orden[];
    if (!orderResponse.ok || orders.length !== 1) return jsonResponse({ ok: false, error: "La orden no existe." }, 404);
    const orden = orders[0];

    // Si nadie está configurado para recibir las órdenes, se usa el correo principal para no perder ninguna.
    const existing = await serviceRest(`tienda_notificaciones?orden_id=eq.${ordenId}&tipo=eq.administracion&select=id`, { method: "GET" });
    if (existing.ok && ((await existing.json()) as unknown[]).length === 0) {
      // El índice único es (orden_id, tipo, lower(destinatario)): al ser una expresión, PostgREST no puede usarlo en
      // on_conflict (error 42P10, la fila no se creaba). Se insertan una a una sin on_conflict; un 409 (otra invocación la
      // creó a la vez) equivale a «ya existe»; cualquier otro error se registra.
      const correos = [...new Set(requiredEnv("CONTACT_EMAIL").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean))];
      for (const email of correos) {
        const alta = await serviceRest("tienda_notificaciones", {
          method: "POST", headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ orden_id: ordenId, tipo: "administracion", destinatario: email }),
        });
        if (!alta.ok) {
          const detalle = await alta.text();
          // Solo la violación de unicidad (23505) significa «ya existe»; otro 409 (p. ej. 23503, clave foránea) es un error real.
          const duplicado = alta.status === 409 && /"code"\s*:\s*"23505"/.test(detalle);
          if (!duplicado) console.error("No se pudo registrar la notificación de administración", alta.status, detalle);
        }
      }
    }

    const pendingResponse = await serviceRest("rpc/tienda_notificaciones_por_enviar", { method: "POST", body: JSON.stringify({ p_orden: ordenId }) });
    const pending = (await pendingResponse.json()) as { id: string; tipo: string; destinatario: string }[];
    if (!pendingResponse.ok) throw new Error("No se pudo leer las notificaciones pendientes.");

    let sent = 0;
    let failed = 0;
    for (const item of pending) {
      const message = item.tipo === "comprador" ? buyerEmail(orden) : adminEmail(orden);
      let ok = false;
      let error = "";
      try {
        const res = await sendEmail({ to: item.destinatario, subject: message.subject, html: message.html, replyTo: item.tipo === "administracion" ? orden.email ?? undefined : undefined });
        // Bloqueado por EMAIL_ALLOWLIST (solo Staging): no se envió, así que no se registra como «enviada».
        if ((res as { skipped?: boolean })?.skipped) error = "No enviado: destinatario fuera de EMAIL_ALLOWLIST (protección de Staging)";
        else ok = true;
      } catch (e) {
        error = e instanceof Error ? e.message : "Error de envío";
        console.error("Fallo al enviar notificación de tienda", item.tipo, error);
      }
      await serviceRest("rpc/tienda_notificacion_resultado", { method: "POST", body: JSON.stringify({ p_id: item.id, p_ok: ok, p_error: ok ? null : error }) });
      ok ? sent++ : failed++;
    }
    return jsonResponse({ ok: failed === 0, sent, failed });
  } catch (error) {
    console.error(error);
    return jsonResponse({ ok: false, error: "No se pudieron enviar las notificaciones." }, 500);
  }
});
