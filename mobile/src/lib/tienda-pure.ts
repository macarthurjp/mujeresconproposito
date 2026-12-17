import { pieLogoHtml } from './logo-pdf.ts';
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

// ---------- Vigencia del descuento (fechas opcionales; mismo criterio que public.tienda_descuento_vigente) ----------
/** «Hoy» de la tienda (República Dominicana) como AAAA-MM-DD. */
export function hoyTienda(ahora: Date = new Date()) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santo_Domingo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora); }
  catch { const d = new Date(ahora.getTime() - 4 * 3600_000); return d.toISOString().slice(0, 10); }   // RD = UTC−4, sin horario de verano
}
export type EstadoDescuento = 'sin' | 'vigente' | 'programado' | 'vencido';
export function estadoDescuento(pct: number | string | null | undefined, desde?: string | null, hasta?: string | null, hoy: string = hoyTienda()): EstadoDescuento {
  if (!(Number(pct) > 0)) return 'sin';
  if (desde && desde > hoy) return 'programado';
  if (hasta && hasta < hoy) return 'vencido';
  return 'vigente';
}
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
/** "2026-12-20" → "20 dic" (o "20 dic 2027" si no es del año de `hoy`). */
export function fechaDescuento(iso: string, hoy: string = hoyTienda()) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MESES[m - 1]}${String(y) !== hoy.slice(0, 4) ? ` ${y}` : ''}`;
}
/** Texto de vigencia: "Del 15 dic al 31 dic", "Desde el 15 dic", "Hasta el 31 dic" o "" (sin fechas). */
export function textoVigencia(desde?: string | null, hasta?: string | null, hoy: string = hoyTienda()) {
  if (desde && hasta) return `Del ${fechaDescuento(desde, hoy)} al ${fechaDescuento(hasta, hoy)}`;
  if (desde) return `Desde el ${fechaDescuento(desde, hoy)}`;
  if (hasta) return `Hasta el ${fechaDescuento(hasta, hoy)}`;
  return '';
}
/** Error de fechas del descuento, o null si son válidas. */
export function errorFechasDescuento(desde?: string | null, hasta?: string | null) {
  return desde && hasta && hasta < desde ? 'La fecha de fin del descuento no puede ser anterior a la de inicio.' : null;
}

/** 2026-12-18 · Impuesto por país: nombre del impuesto de un artículo, línea u operación (antes todo era «ITBIS»). */
export const impuestoNombre = (x?: { impuesto_nombre?: string | null } | null) => (x && x.impuesto_nombre) || 'ITBIS';
/** Desglose de impuestos de una orden ([{nombre, importe}]); con varios se omiten los que suman 0. Sin desglose (orden anterior), una fila. */
export function desgloseImpuestos(o: { impuestos?: { nombre: string; importe: number }[] | null; impuesto_nombre?: string | null; itbis_total?: number; itbis?: number }) {
  const l = (o.impuestos ?? []).map((i) => ({ nombre: i.nombre || 'ITBIS', importe: Number(i.importe || 0) }));
  const con = l.filter((i) => i.importe !== 0);
  if (con.length) return con;
  if (l.length) return [l[0]];
  return [{ nombre: o.impuesto_nombre || 'ITBIS', importe: Number(o.itbis_total ?? o.itbis ?? 0) }];
}
/** Desglose a partir de líneas con nombre (carrito, recibo del colaborador). */
export function impuestosDeLineas(lineas: { itbis: number; impuesto_nombre?: string | null }[], total: number) {
  const g = new Map<string, number>();
  lineas.forEach((l) => { const n = impuestoNombre(l); g.set(n, Math.round(((g.get(n) ?? 0) + Number(l.itbis || 0)) * 100) / 100); });
  return desgloseImpuestos({ impuestos: [...g].map(([nombre, importe]) => ({ nombre, importe })), itbis_total: total });
}
/** Etiqueta de una columna de impuesto: el nombre si es uno solo, «Impuesto» si hay varios. */
export const etiquetaImpuesto = (lineas: { impuesto_nombre?: string | null }[]) => { const n = [...new Set(lineas.map(impuestoNombre))]; return n.length === 1 ? n[0] : n.length ? 'Impuesto' : 'ITBIS'; };

/** Precio unitario con descuento (sin impuestos), solo para mostrar. */
/** Agotado también cuando ninguna variante tiene existencias, aunque el artículo siga «Publicado» (el servidor solo marca el estado manual). */
export const conAgotado = <A extends Pick<TiendaArticulo, 'agotado' | 'variantes'>>(a: A): A => ({ ...a, agotado: !!a.agotado || ((a.variantes ?? []).length > 0 && a.variantes.every((v) => !(Number(v.disponible) > 0))) });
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
  const simbolo = esc(config?.simbolo || 'RD$');
  const m = (n: number) => esc(money(n, config));
  const n = (v: number) => esc(money(v, config).replace(`${config?.simbolo || 'RD$'} `, ''));   // cifra sin símbolo (el símbolo va en la cabecera de la tabla)
  const c = o.comprador;
  const fila = (l: TiendaOrdenPublica['lineas'][number]) => `<tr><td class="art"><b>${esc(l.nombre)}</b>${l.sku ? `<small>${esc(l.sku)}</small>` : ''}</td><td class="var">${esc([l.talla, l.color].filter(Boolean).join(' / ') || '—')}</td><td class="num c">${l.cantidad}</td><td class="num">${n(l.precio_unitario)}</td><td class="num">${Number(l.descuento) > 0 ? `−${n(l.descuento)}` : '—'}</td><td class="num">${n(l.itbis)}</td><td class="num tot-l">${n(l.total)}</td></tr>`;
  const tabla = (ls: TiendaOrdenPublica['lineas']) => `<table class="lin"><colgroup><col style="width:31%"><col style="width:15%"><col style="width:7%"><col style="width:13%"><col style="width:10%"><col style="width:11%"><col style="width:13%"></colgroup><thead><tr><th>Artículo</th><th>Talla / Color</th><th class="c">Cant.</th><th class="r">Precio unit.</th><th class="r">Desc.</th><th class="r">${esc(etiquetaImpuesto(ls))}</th><th class="r">Total</th></tr></thead><tbody>${ls.map(fila).join('')}</tbody></table>`;
  const grupos = gruposOrden(o);
  const porVendedor = grupos.length > 1 || !!grupos[0]?.op?.nombre;
  const varios = grupos.length > 1;
  const cuerpo = !porVendedor ? `<div class="bloque">${tabla(o.lineas)}</div>` : grupos.map(({ op, lineas }, i) => `<div class="bloque"><div class="bcab"><div>${varios ? `<div class="eti">Colaborador ${i + 1} de ${grupos.length}</div>` : '<div class="eti">Colaborador</div>'}<div class="bnom">${esc(op?.nombre || 'Artículos')}</div></div>${op ? `<div class="bref">Ref. ${esc(op.referencia)}</div>` : ''}</div>${tabla(lineas)}${op ? `<div class="bpie"><div class="binfo">${
    !interno && op.instrucciones_pago ? `<div>Cómo pagar: ${esc(op.instrucciones_pago)}</div>` : ''}${!interno && op.telefono ? `<div>Contacto del colaborador: ${esc(op.telefono)}</div>` : ''}${interno && op.aporte !== undefined ? `<div>Aporte de la operación: ${m(op.aporte)}</div>` : ''}</div><div class="bimp"><span>Importe de este colaborador</span><b>${m(op.total)}</b></div></div>` : ''}</div>`).join('');
  const resumen = varios ? `<div class="res"><div class="eti">Resumen por colaborador</div>${grupos.map(({ op }) => `<div class="fila"><span>${esc(op?.nombre || '—')} <small>${esc(op?.referencia ?? '')}</small></span><span>${m(op?.total ?? 0)}</span></div>`).join('')}</div>` : '';
  const contacto = [config?.contacto_email, config?.contacto_telefono].filter(Boolean).map(esc).concat('mcp930.org').join(' · ');   // el sitio una sola vez
  const fecha = new Date(o.fecha).toLocaleString('es-DO', { dateStyle: 'medium', timeStyle: 'short' });
  const reemb = reembolsosPdf(o);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@page{margin:0}
*{box-sizing:border-box}
body{font-family:-apple-system,Helvetica,Arial,sans-serif;color:#3f2623;margin:0;padding:30px 32px;font-size:10px;line-height:1.4}
.top{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #a64b43;padding-bottom:10px}
h1{font-family:Georgia,serif;color:#a64b43;margin:0;font-size:18px} .sub{color:#7a605d;font-size:10px;margin-top:1px}
.doc{text-align:right} .doc h2{font-family:Georgia,serif;font-size:16px;margin:0} .doc .numero{font-size:11px;font-weight:700;color:#a64b43;margin-top:2px} .doc .fecha{color:#7a605d}
.info{display:flex;gap:12px;margin:14px 0 4px} .caja{flex:1;background:#f8f5f2;border-radius:8px;padding:9px 11px}
.eti{font-size:8px;letter-spacing:.08em;text-transform:uppercase;color:#7a605d;font-weight:700;margin-bottom:3px}
.bloque{margin-top:14px;border:1px solid #efe3e0;border-radius:8px;overflow:hidden;page-break-inside:avoid}
.bcab{display:flex;justify-content:space-between;align-items:flex-end;background:#f8f5f2;padding:8px 11px;border-bottom:1px solid #efe3e0}
.bnom{font-size:12px;font-weight:700;color:#a64b43} .bref{color:#7a605d;font-size:9px;white-space:nowrap}
table.lin{width:100%;border-collapse:collapse;table-layout:fixed;font-size:9.5px}
table.lin th{background:#a64b43;color:#fff;text-align:left;padding:5px 6px;font-size:8.5px;font-weight:700;white-space:nowrap;overflow:hidden}
table.lin td{padding:6px;border-bottom:1px solid #f3ebe9;vertical-align:top;overflow:hidden;word-wrap:break-word}
table.lin tr:last-child td{border-bottom:0} tr{page-break-inside:avoid}
.art b{font-weight:600;font-size:10px} .art small{display:block;color:#7a605d;font-size:8px;margin-top:1px} .var{color:#5d4542}
.num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;font-size:9.5px} .tot-l{font-weight:700}
table.lin .r,.r{text-align:right} table.lin .c,.c{text-align:center}
.mon{font-size:8px;color:#7a605d;text-align:right;margin-top:4px}
.bpie{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;padding:8px 11px;border-top:1px solid #efe3e0;background:#fffdfc}
.binfo{flex:1;color:#5d4542} .bimp{text-align:right;white-space:nowrap} .bimp span{display:block;font-size:8.5px;color:#7a605d} .bimp b{font-size:12px;color:#a64b43}
.pie{display:flex;justify-content:space-between;gap:16px;margin-top:16px;page-break-inside:avoid}
.res{flex:1;align-self:flex-start} .fila{display:flex;justify-content:space-between;gap:10px;padding:4px 0;border-bottom:1px dashed #efe3e0} .fila>span:last-child{white-space:nowrap;font-weight:600} .fila small{display:block;color:#7a605d;font-size:8px}
.tot{width:52%;margin-left:auto;background:#f8f5f2;border-radius:8px;padding:9px 12px} .tot div{display:flex;justify-content:space-between;padding:2px 0;font-variant-numeric:tabular-nums}
.tot .rem{color:#a64b43}
.big{font-size:13px;font-weight:700;color:#a64b43;border-top:1px solid #e6d6d2;margin-top:4px;padding-top:6px!important}
.gracias{margin-top:18px;text-align:center;color:#3f2623;font-size:11px;line-height:1.5;page-break-inside:avoid} .gracias b{display:block;font-family:Georgia,serif;font-size:15px;color:#a64b43;margin-bottom:2px}
.obs{margin-top:14px} .foot{margin-top:22px;border-top:1px solid #efe3e0;padding-top:8px;color:#7a605d;font-size:8.5px}
</style></head><body>
<div class="top"><div><h1>Mujeres con Propósito</h1><div class="sub">Tienda Solidaria</div></div><div class="doc"><h2>Orden de compra</h2><div class="numero">Número: ${esc(o.numero)}</div><div class="fecha">Fecha: ${esc(fecha)}</div></div></div>
<div class="info"><div class="caja"><div class="eti">Comprador</div><div><b>${esc(`${c.nombre} ${c.apellido}`.trim())}</b></div><div>Tel.: ${esc(c.telefono)}${c.whatsapp ? ' (WhatsApp)' : ''}</div>${c.email ? `<div>${esc(c.email)}</div>` : ''}</div>${varios ? `<div class="caja"><div class="eti">Compra con ${grupos.length} colaboradores</div><div>Cada colaborador tiene su propia sección, su importe y sus datos de pago.</div></div>` : ''}</div>
${cuerpo}
<div class="mon">Importes en ${simbolo}</div>
<div class="pie">${resumen}<div class="tot"><div><span>Subtotal</span><span>${m(o.subtotal)}</span></div>${Number(o.descuento_total) > 0 ? `<div><span>Descuentos</span><span>- ${m(o.descuento_total)}</span></div>` : ''}${desgloseImpuestos(o).map((i) => `<div><span>${esc(i.nombre)}</span><span>${m(i.importe)}</span></div>`).join('')}${reemb.lista.length ? `<div><span>Total del pedido</span><span>${m(o.total)}</span></div>${reemb.lista.map((r) => `<div class="rem"><span>Reembolsado · ${esc(fechaCorta(r.fecha))}</span><span>- ${m(r.total)}</span></div>`).join('')}<div class="big"><span>Total final</span><span>${m(reemb.final)}</span></div>` : `<div class="big"><span>Total a pagar</span><span>${m(o.total)}</span></div>`}${interno && o.aporte_total !== undefined ? `<div><span>Aporte a la comunidad${reemb.aporteReembolsado > 0 ? ' (tras reembolsos)' : ''}</span><span>${m(Number(o.aporte_total) - reemb.aporteReembolsado)}</span></div>` : ''}</div></div>
${o.observaciones ? `<div class="obs caja"><div class="eti">Observaciones</div>${esc(o.observaciones)}</div>` : ''}
<div class="foot"><b style="color:#a64b43">Este documento no constituye una factura fiscal ni un comprobante de pago.</b><br>${varios ? 'Cada colaborador coordinará contigo el pago y la entrega de su parte por separado.' : 'Nuestro equipo se pondrá en contacto contigo para coordinar el pago y la entrega.'}<br>Contacto: ${contacto}</div>
<div class="gracias"><b>¡Muchas gracias por tu compra!</b>Recuerda que cada compra es también un apoyo a la comunidad.</div>
${pieLogoHtml(46)}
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
    // Reembolsos (con permiso financiero explícito), liquidaciones y conciliaciones: pantallas de gestión propias (RC6, §27).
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

// ---------- Existencias de una variante frente al carrito (textos claros para el comprador) ----------
const uds = (n: number) => `${n} ${n === 1 ? 'unidad' : 'unidades'}`;
/** Qué decir cuando no se puede añadir la cantidad elegida; null si sí se puede. */
export function avisoExistencias(disponible: number, enCarrito: number, cantidad: number): { titulo: string; texto: string; enCarrito: boolean } | null {
  const libres = Math.max(0, disponible - enCarrito);
  if (cantidad <= libres) return null;
  if (disponible <= 0) return { titulo: 'Agotado', texto: 'No quedan unidades de esta opción. Prueba con otra talla o color.', enCarrito: false };
  if (libres === 0) return { titulo: 'Ya está todo en tu carrito', texto: `Solo hay ${uds(disponible)} de esta opción y ya ${disponible === 1 ? 'está' : 'están'} en tu carrito.`, enCarrito: true };
  return { titulo: `Solo puedes añadir ${uds(libres)} más`, texto: `Hay ${uds(disponible)} de esta opción y ${enCarrito === 1 ? 'una ya está' : `${enCarrito} ya están`} en tu carrito.`, enCarrito: enCarrito > 0 };
}
/** Texto bajo el selector de cantidad. */
export function pistaExistencias(disponible: number, enCarrito: number) {
  const libres = Math.max(0, disponible - enCarrito);
  if (libres > 0) return libres <= 3 ? `¡Solo quedan ${libres}!` : `${libres} disponibles`;
  return disponible > 0 ? 'Todas las disponibles ya están en tu carrito' : 'Agotado en esta opción';
}
