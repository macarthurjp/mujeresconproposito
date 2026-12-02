import type { TiendaArticulo, TiendaConfigPublica, TiendaOrdenPublica } from './api';

// Funciones puras de la tienda (sin React Native): se prueban con `node --test` y se reutilizan en la app.
// ---------- Importes (misma fórmula que el servidor: redondeo por línea, en centavos) ----------
const cents = (value: number) => Math.round(Number(value) * 100);

export function money(value: number, config?: Pick<TiendaConfigPublica, 'simbolo'> | null) {
  const symbol = config?.simbolo || 'RD$';
  const fixed = Math.abs(Number(value)).toFixed(2);
  const [int, dec] = fixed.split('.');
  return `${Number(value) < 0 ? '-' : ''}${symbol} ${int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${dec}`;
}

export function calcLine(a: Pick<TiendaArticulo, 'precio' | 'descuento_pct' | 'itbis_pct'>, cantidad: number) {
  const sub = cents(a.precio) * cantidad;
  const des = Math.round((sub * Number(a.descuento_pct)) / 100);
  const net = sub - des;
  const itb = Math.round((net * Number(a.itbis_pct)) / 100);
  return { subtotal: sub / 100, descuento: des / 100, neta: net / 100, itbis: itb / 100, total: (net + itb) / 100 };
}

/** Precio unitario con descuento (sin ITBIS), solo para mostrar. */
export const precioConDescuento = (a: Pick<TiendaArticulo, 'precio' | 'descuento_pct'>) => Math.round(cents(a.precio) * (1 - Number(a.descuento_pct) / 100)) / 100;

// ---------- PDF de la orden ----------
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

export function orderHtml(o: TiendaOrdenPublica & { aporte_total?: number }, config: Pick<TiendaConfigPublica, 'simbolo' | 'contacto_email' | 'contacto_telefono'> | null, interno = false) {
  const m = (n: number) => esc(money(n, config));
  const c = o.comprador;
  const rows = o.lineas.map((l) => `<tr><td>${esc(l.nombre)}${l.sku ? `<br><small>${esc(l.sku)}</small>` : ''}</td><td>${esc([l.talla, l.color].filter(Boolean).join(' / ') || '—')}</td><td class="c">${l.cantidad}</td><td class="r">${m(l.precio_unitario)}</td><td class="r">${Number(l.descuento) > 0 ? `- ${m(l.descuento)}` : '—'}</td><td class="r">${m(l.itbis)}</td><td class="r">${m(l.total)}</td></tr>`).join('');
  const contacto = [config?.contacto_email, config?.contacto_telefono].filter(Boolean).map(esc).join(' · ') || 'mcp930.org';
  const fecha = new Date(o.fecha).toLocaleString('es-DO', { dateStyle: 'medium', timeStyle: 'short' });
  return `<html><head><meta charset="utf-8"><style>
body{font-family:-apple-system,Helvetica,Arial,sans-serif;color:#3f2623;padding:28px;font-size:12px}
h1{font-family:Georgia,serif;color:#a64b43;margin:0;font-size:22px} .sub{color:#7a605d;margin:2px 0 22px}
h2{font-family:Georgia,serif;font-size:24px;margin:0 0 6px} .grid{display:flex;justify-content:space-between;gap:20px}
table{width:100%;border-collapse:collapse;margin-top:18px} th{background:#a64b43;color:#fff;text-align:left;padding:6px;font-size:11px}
td{padding:6px;border-bottom:1px solid #efe3e0;vertical-align:top} .r{text-align:right} .c{text-align:center} small{color:#7a605d}
.tot{margin-left:auto;width:55%;margin-top:14px} .tot div{display:flex;justify-content:space-between;padding:3px 0}
.big{font-size:15px;font-weight:700;color:#a64b43} .foot{margin-top:34px;border-top:1px solid #efe3e0;padding-top:10px;color:#7a605d;font-size:10px}
</style></head><body>
<h1>Mujeres con Propósito</h1><div class="sub">Tienda Solidaria</div>
<div class="grid"><div><h2>Orden de compra</h2><div>Número: ${esc(o.numero)}</div><div>Fecha: ${esc(fecha)}</div></div>
<div><b>Comprador</b><div>${esc(`${c.nombre} ${c.apellido}`.trim())}</div><div>Tel.: ${esc(c.telefono)}${c.whatsapp ? ' (WhatsApp)' : ''}</div>${c.email ? `<div>${esc(c.email)}</div>` : ''}</div></div>
<table><thead><tr><th>Artículo</th><th>Talla / Color</th><th class="c">Cant.</th><th class="r">Precio unit.</th><th class="r">Desc.</th><th class="r">ITBIS</th><th class="r">Total</th></tr></thead><tbody>${rows}</tbody></table>
<div class="tot"><div><span>Subtotal</span><span>${m(o.subtotal)}</span></div>${Number(o.descuento_total) > 0 ? `<div><span>Descuentos</span><span>- ${m(o.descuento_total)}</span></div>` : ''}<div><span>ITBIS</span><span>${m(o.itbis_total)}</span></div><div class="big"><span>Total a pagar</span><span>${m(o.total)}</span></div>${interno && o.aporte_total !== undefined ? `<div><span>Aporte a la comunidad</span><span>${m(o.aporte_total)}</span></div>` : ''}</div>
${o.observaciones ? `<p><b>Observaciones</b><br>${esc(o.observaciones)}</p>` : ''}
<div class="foot"><b style="color:#a64b43">Este documento no constituye una factura fiscal ni un comprobante de pago.</b><br>Nuestro equipo se pondrá en contacto contigo para coordinar el pago y la entrega.<br>Contacto: ${contacto} · mcp930.org</div>
</body></html>`;
}

// ---------- WhatsApp (contacto manual desde el detalle de una orden) ----------
/** Solo dígitos; «00» inicial se quita; un número dominicano de 10 dígitos (809/829/849) recibe el prefijo 1. */
export function whatsappNumber(telefono: string) {
  let d = String(telefono || '').replace(/\D/g, '').replace(/^00/, '');
  if (/^(809|829|849)\d{7}$/.test(d)) d = `1${d}`;
  return d.length >= 8 && d.length <= 15 ? d : '';
}

/** Enlace wa.me con el mensaje predefinido; se abre para revisarlo y enviarlo a mano (sin API ni automatizaciones). */
export function whatsappUrl(nombre: string, numeroOrden: string, telefono: string) {
  const n = whatsappNumber(telefono);
  if (!n) return null;
  const text = `Hola, ${nombre}. Te contactamos de Mujeres con Propósito en relación con tu orden ${numeroOrden} de nuestra Tienda Solidaria. Nos gustaría coordinar contigo la forma de pago y entrega. Muchas gracias por apoyar nuestra comunidad.`;
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}

/** Tiempo restante de una reserva (la fecha de vencimiento la calcula el servidor). */
export function restante(iso: string, ahora: number = Date.now()): string {
  const ms = new Date(iso).getTime() - ahora;
  if (!(ms > 0)) return 'vencida';
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
  return h >= 48 ? `${Math.floor(h / 24)} d ${h % 24} h` : `${h} h ${m} min`;
}

type OrdenAcc = { estado: string; estado_pago: string; reserva_vence_at?: string | null };
/** Qué acciones se ofrecen según estado y permisos. El servidor vuelve a validar todo; esto solo evita botones imposibles. */
export function accionesOrden(o: OrdenAcc, can: (accion: string) => boolean, ahora: number = Date.now()) {
  const viva = o.estado_pago === 'pendiente' && (o.estado === 'recibida' || o.estado === 'en_proceso');
  const abierta = o.estado !== 'cancelada' && o.estado !== 'expirada' && o.estado_pago !== 'reembolsado';
  return {
    enProceso: can('status') && o.estado === 'recibida' && abierta,
    confirmarPago: can('confirm_payment') && o.estado_pago === 'pendiente' && abierta,
    completar: can('status') && ['recibida', 'en_proceso'].includes(o.estado) && o.estado_pago === 'pagado',
    entregar: can('deliver') && o.estado_pago === 'pagado' && ['recibida', 'en_proceso', 'completada'].includes(o.estado),
    cancelar: can('cancel') && abierta && o.estado_pago === 'pendiente',
    reembolsar: can('cancel') && can('confirm_payment') && o.estado_pago === 'pagado',
    prorrogar: can('status') && viva && !!o.reserva_vence_at && new Date(o.reserva_vence_at).getTime() > ahora,
  };
}
