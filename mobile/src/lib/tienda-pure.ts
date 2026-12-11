import type { TiendaArticulo, TiendaConfigPublica, TiendaOperacionPublica, TiendaOrdenPublica } from './api';

// Funciones puras de la tienda (sin React Native): se prueban con `node --test` y se reutilizan en la app.
// ---------- Importes (misma fórmula que el servidor: redondeo por línea, en centavos) ----------
const cents = (value: number) => Math.round(Number(value) * 100);

/** Texto de búsqueda: números de pedido, liquidación y SKU copiados con guiones Unicode (la app los muestra con guion no
 *  separable U+2011 para que no se corten), espacios especiales o caracteres invisibles (WhatsApp, PDF). */
export const textoBusqueda = (s: string | null | undefined) => String(s ?? '').normalize('NFKC')
  .replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, '-').replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
  .replace(/[\u00A0\u2007\u2009\u200A\u202F]/g, ' ').replace(/\s+/g, ' ').trim();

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

// ---------- Varios colaboradores (RC6, DR-47): un carrito, una operación por colaborador ----------
/** Agrupa líneas del carrito por colaborador, ordenadas por nombre; cada grupo con su total. */
export function agruparPorVendedor<L extends { a: Pick<TiendaArticulo, 'vendedor'>; calc: { total: number } }>(lineas: L[]) {
  const map = new Map<string, { id: string; nombre: string; lineas: L[]; total: number }>();
  for (const l of lineas) {
    const id = l.a.vendedor?.id ?? '';
    if (!map.has(id)) map.set(id, { id, nombre: l.a.vendedor?.nombre || 'Tienda Solidaria', lineas: [], total: 0 });
    const g = map.get(id)!; g.lineas.push(l); g.total = Math.round((g.total + l.calc.total) * 100) / 100;
  }
  return [...map.values()].sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'));
}

export type OpAdmin = Omit<TiendaOperacionPublica, 'vendedor'> & { vendedor?: string | null; id?: string; vendedor_nombre?: string | null; vendedor_telefono?: string | null; vendedor_instrucciones?: string | null; aporte?: number };
type LineaOrden = TiendaOrdenPublica['lineas'][number] & { orden_vendedor_id?: string };
/** Operaciones con sus líneas. Admite la forma pública (línea.operacion = referencia) y la administrativa (línea.orden_vendedor_id = op.id). */
export function gruposOrden(o: { lineas: LineaOrden[]; operaciones?: OpAdmin[] }) {
  const ops = [...(o.operaciones ?? [])].sort((a, b) => a.referencia.localeCompare(b.referencia));
  if (!ops.length) return [{ op: null as null | (OpAdmin & { nombre: string | null }), lineas: o.lineas }];
  return ops.map((op) => ({
    op: { ...op, nombre: op.vendedor ?? op.vendedor_nombre ?? null, telefono: op.telefono ?? op.vendedor_telefono ?? null, instrucciones_pago: op.instrucciones_pago ?? op.vendedor_instrucciones ?? null },
    lineas: o.lineas.filter((l) => (l.operacion !== undefined ? l.operacion === op.referencia : l.orden_vendedor_id === op.id)),
  }));
}

// ---------- PDF de la orden ----------
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

export type ReembolsoPdf = { fecha: string; total: number; aporte?: number };
export type OrdenPdf = Omit<TiendaOrdenPublica, 'operaciones' | 'lineas'> & { aporte_total?: number; lineas: LineaOrden[]; operaciones?: (OpAdmin & { reembolsos?: ReembolsoPdf[] | null })[]; reembolsos?: ReembolsoPdf[] | null };

/** Reembolsos que muestra el PDF (los de la orden o los de sus operaciones) y el total final tras descontarlos. */
export function reembolsosPdf(o: Pick<OrdenPdf, 'total' | 'reembolsos' | 'operaciones'>) {
  const lista = (o.reembolsos ?? (o.operaciones ?? []).flatMap((op) => op.reembolsos ?? [])).filter((r) => Number(r.total) > 0)
    .map((r) => ({ fecha: r.fecha, total: Number(r.total), aporte: Number(r.aporte ?? 0) })).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  const reembolsado = Math.round(lista.reduce((t, r) => t + r.total, 0) * 100) / 100;
  const aporteReembolsado = Math.round(lista.reduce((t, r) => t + r.aporte, 0) * 100) / 100;   // solo uso interno
  return { lista, reembolsado, aporteReembolsado, final: Math.round((Number(o.total) - reembolsado) * 100) / 100 };
}
const fechaCorta = (iso: string) => { const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00` : iso); return isNaN(d.getTime()) ? iso : d.toLocaleDateString('es-DO', { dateStyle: 'medium' }); };
export function orderHtml(o: OrdenPdf, config: Pick<TiendaConfigPublica, 'simbolo' | 'contacto_email' | 'contacto_telefono'> | null, interno = false) {
  const m = (n: number) => esc(money(n, config));
  const c = o.comprador;
  const fila = (l: TiendaOrdenPublica['lineas'][number]) => `<tr><td>${esc(l.nombre)}${l.sku ? `<br><small>${esc(l.sku)}</small>` : ''}</td><td>${esc([l.talla, l.color].filter(Boolean).join(' / ') || '—')}</td><td class="c">${l.cantidad}</td><td class="r">${m(l.precio_unitario)}</td><td class="r">${Number(l.descuento) > 0 ? `- ${m(l.descuento)}` : '—'}</td><td class="r">${m(l.itbis)}</td><td class="r">${m(l.total)}</td></tr>`;
  const tabla = (ls: TiendaOrdenPublica['lineas']) => `<table><thead><tr><th>Artículo</th><th>Talla / Color</th><th class="c">Cant.</th><th class="r">Precio unit.</th><th class="r">Desc.</th><th class="r">ITBIS</th><th class="r">Total</th></tr></thead><tbody>${ls.map(fila).join('')}</tbody></table>`;
  const grupos = gruposOrden(o);
  const porVendedor = grupos.length > 1 || !!grupos[0]?.op?.nombre;
  const cuerpo = !porVendedor ? tabla(o.lineas) : grupos.map(({ op, lineas }) => `<h3>${esc(op?.nombre || 'Artículos')}${op ? ` · ${esc(op.referencia)}` : ''}</h3>${tabla(lineas)}${op ? `<div class="op"><b>Importe de este colaborador: ${m(op.total)}</b>${
    !interno && op.instrucciones_pago ? `<br>Cómo pagar: ${esc(op.instrucciones_pago)}` : ''}${!interno && op.telefono ? `<br>Contacto del colaborador: ${esc(op.telefono)}` : ''}${interno && op.aporte !== undefined ? `<br>Aporte de la operación: ${m(op.aporte)}` : ''}</div>` : ''}`).join('');
  const contacto = [config?.contacto_email, config?.contacto_telefono].filter(Boolean).map(esc).concat('mcp930.org').join(' · ');   // el sitio una sola vez
  const fecha = new Date(o.fecha).toLocaleString('es-DO', { dateStyle: 'medium', timeStyle: 'short' });
  const reemb = reembolsosPdf(o);
  return `<html><head><meta charset="utf-8"><style>
body{font-family:-apple-system,Helvetica,Arial,sans-serif;color:#3f2623;padding:28px;font-size:12px}
h1{font-family:Georgia,serif;color:#a64b43;margin:0;font-size:22px} .sub{color:#7a605d;margin:2px 0 22px}
h2{font-family:Georgia,serif;font-size:24px;margin:0 0 6px} .grid{display:flex;justify-content:space-between;gap:20px}
table{width:100%;border-collapse:collapse;margin-top:18px} th{background:#a64b43;color:#fff;text-align:left;padding:6px;font-size:11px}
td{padding:6px;border-bottom:1px solid #efe3e0;vertical-align:top} .r{text-align:right} .c{text-align:center} small{color:#7a605d}
.tot{margin-left:auto;width:55%;margin-top:14px} .tot div{display:flex;justify-content:space-between;padding:3px 0}
.big{font-size:15px;font-weight:700;color:#a64b43} h3{font-size:14px;color:#a64b43;margin:20px 0 0} .op{margin-top:6px} .foot{margin-top:34px;border-top:1px solid #efe3e0;padding-top:10px;color:#7a605d;font-size:10px}
</style></head><body>
<h1>Mujeres con Propósito</h1><div class="sub">Tienda Solidaria</div>
<div class="grid"><div><h2>Orden de compra</h2><div>Número: ${esc(o.numero)}</div><div>Fecha: ${esc(fecha)}</div></div>
<div><b>Comprador</b><div>${esc(`${c.nombre} ${c.apellido}`.trim())}</div><div>Tel.: ${esc(c.telefono)}${c.whatsapp ? ' (WhatsApp)' : ''}</div>${c.email ? `<div>${esc(c.email)}</div>` : ''}</div></div>
${cuerpo}
<div class="tot"><div><span>Subtotal</span><span>${m(o.subtotal)}</span></div>${Number(o.descuento_total) > 0 ? `<div><span>Descuentos</span><span>- ${m(o.descuento_total)}</span></div>` : ''}<div><span>ITBIS</span><span>${m(o.itbis_total)}</span></div>${reemb.lista.length ? `<div><span>Total del pedido</span><span>${m(o.total)}</span></div>${reemb.lista.map((r) => `<div><span>Reembolsado · ${esc(fechaCorta(r.fecha))}</span><span>- ${m(r.total)}</span></div>`).join('')}<div class="big"><span>Total final</span><span>${m(reemb.final)}</span></div>` : `<div class="big"><span>Total a pagar</span><span>${m(o.total)}</span></div>`}${interno && o.aporte_total !== undefined ? `<div><span>Aporte a la comunidad${reemb.aporteReembolsado > 0 ? ' (tras reembolsos)' : ''}</span><span>${m(Number(o.aporte_total) - reemb.aporteReembolsado)}</span></div>` : ''}</div>
${o.observaciones ? `<p><b>Observaciones</b><br>${esc(o.observaciones)}</p>` : ''}
<div class="foot"><b style="color:#a64b43">Este documento no constituye una factura fiscal ni un comprobante de pago.</b><br>${grupos.length > 1 ? 'Cada colaborador coordinará contigo el pago y la entrega de su parte por separado.' : 'Nuestro equipo se pondrá en contacto contigo para coordinar el pago y la entrega.'}<br>Contacto: ${contacto}</div>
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
    // Reembolsos (parciales, con permiso financiero explícito), liquidaciones y conciliaciones: solo desde la web (RC6, §27).
    prorrogar: can('status') && viva && !!o.reserva_vence_at && new Date(o.reserva_vence_at).getTime() > ahora,
  };
}

type OpAcc = { estado: string; estado_pago: string };
/** RC6: acciones de una operación (un colaborador del pedido). Mismas reglas que la base de datos; el servidor las vuelve a validar. */
export function accionesOperacion(op: OpAcc, can: (accion: string) => boolean) {
  const viva = op.estado !== 'cancelada' && op.estado !== 'expirada';
  const pagada = op.estado_pago === 'pagado' || op.estado_pago === 'reembolsado_parcial';
  return {
    enProceso: can('status') && op.estado === 'recibida' && viva && op.estado_pago !== 'reembolsado',
    confirmarPago: can('confirm_payment') && op.estado_pago === 'pendiente' && viva,
    completar: can('status') && ['recibida', 'en_proceso'].includes(op.estado) && pagada,
    entregar: can('deliver') && pagada && ['recibida', 'en_proceso', 'completada'].includes(op.estado),
    cancelar: can('cancel') && viva && op.estado_pago === 'pendiente',
  };
}
