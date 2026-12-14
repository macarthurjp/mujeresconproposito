// Presentación común de los avisos de la Tienda Solidaria (pantalla Notificaciones y portal de colaboradores).
import type { Ionicons } from '@expo/vector-icons';

type Kind = { icon: keyof typeof Ionicons.glyphMap; tint: string };
/** Icono y color por tipo de evento (pedido, pago, entrega, aporte, cancelación, perfil). */
const TIENDA_KIND: Record<string, Kind> = {
  nuevo_pedido: { icon: 'receipt-outline', tint: '#2f5f9e' },
  pago_confirmado: { icon: 'card-outline', tint: '#2f7a4f' },
  pedido_entregado: { icon: 'cube-outline', tint: '#2f7a4f' },
  aporte_pendiente: { icon: 'heart-outline', tint: '#9a6a00' },
  cancelacion: { icon: 'close-circle-outline', tint: '#b3261e' },
  perfil_actualizado: { icon: 'person-circle-outline', tint: '#57534e' },
};
export const tiendaKind = (a: { evento?: string | null; liquidacion_id?: string | null }): Kind =>
  (a.evento && TIENDA_KIND[a.evento]) || (a.liquidacion_id ? { icon: 'wallet-outline', tint: '#a44840' } : { icon: 'bag-handle-outline', tint: '#a44840' });

const two = (n: number) => String(n).padStart(2, '0');
/** «ahora», «hace 5 min», «14:05», «ayer 09:30», «3 dic». Hora siempre HH:MM (24 h). */
export function horaAviso(iso: string, now = Date.now()) {
  const t = new Date(iso).getTime(); const diff = now - t;
  if (diff < 60_000) return 'ahora';
  if (diff < 3_600_000) return `hace ${Math.floor(diff / 60_000)} min`;
  const d = new Date(t); const hm = `${two(d.getHours())}:${two(d.getMinutes())}`;
  const hoy = new Date(now); hoy.setHours(0, 0, 0, 0);
  if (t >= hoy.getTime()) return hm;
  if (t >= hoy.getTime() - 86_400_000) return `ayer ${hm}`;
  return d.toLocaleDateString('es', { day: 'numeric', month: 'short' }).replace('.', '');
}

/** Códigos (MCP-2026-000021-V0001, LIQ-V0001-000005…) con guiones no separables: nunca se parten entre líneas. */
export const sinCortes = (texto: string) => texto.replace(/\b(?:MCP|LIQ|V)\d*(?:-[A-Z]?\d+)+\b/g, (c) => c.replace(/-/g, '‑'));

/** «Nuevo pedido · MCP-2026-000021» → título «Nuevo pedido» y referencia «MCP‑2026‑000021» en su propia línea. */
export function partesTitulo(titulo: string) {
  // Solo si lo que sigue al último « · » es un código (MCP-…, LIQ-…); «Artículo aprobado · Bolso» queda entero.
  const i = titulo.lastIndexOf(' · ');
  const ref = i > 0 ? titulo.slice(i + 3) : '';
  return /^(?:MCP|LIQ)-[\w-]+$/.test(ref) ? { titulo: titulo.slice(0, i), ref: sinCortes(ref) } : { titulo: sinCortes(titulo), ref: null };
}

/** Cuerpo «A · B · C»: cada parte corta queda unida (solo se parte en los «·»); además, códigos no separables. */
export const cuerpoAviso = (texto: string) => sinCortes(texto.split(' · ')
  .map((p) => (p.length <= 32 ? p.replace(/ /g, ' ') : p)).join(' · '));

/** Separa el importe («total 2,017.80 DOP», «aporte solidario 312 DOP»…) para mostrarlo resaltado. */
export function partesCuerpo(texto: string): { t: string; fuerte: boolean }[] {
  const re = /((?:total|aporte solidario|importe|saldo)\s[\d.,]+\s[A-Z]{3})/gi;
  return cuerpoAviso(texto).split(re).filter(Boolean).map((t) => ({ t, fuerte: /^(?:total|aporte solidario|importe|saldo)\s/i.test(t) }));
}

const IMPORTE = /^(total|aporte solidario|importe|saldo)\s+([\d.,]+\s[A-Z]{3})\.?$/i;
const CODIGO = /^(?:MCP|LIQ)-[\w-]+$/;
export type AvisoEstructurado = {
  titulo: string; ref: string | null;
  /** Líneas de detalle (colaborador, motivo…): cada una en su propia línea, sin «·». */
  detalle: string[];
  importe: { label: string; valor: string } | null;
  /** Código de la operación o liquidación citado en el cuerpo (MCP-…-V0001), para abrir su detalle. */
  codigo: string | null;
};
/** «Costura Esperanza · MCP-2026-000021-V0001 · total 2,017.80 DOP.» → detalle, importe y código por separado. */
export function estructurarAviso(titulo: string, cuerpo: string | null | undefined): AvisoEstructurado {
  const t = partesTitulo(titulo);
  const refPlano = t.ref ? t.ref.replace(/‑/g, '-') : null;
  const out: AvisoEstructurado = { titulo: t.titulo, ref: t.ref, detalle: [], importe: null, codigo: null };
  const texto = (cuerpo ?? '').trim();
  if (!texto) return out;
  const partes = texto.split(' · ');
  if (partes.length === 1 && !IMPORTE.test(texto)) { out.detalle = [sinCortes(texto)]; return out; }
  for (const raw of partes) {
    const p = raw.trim().replace(/\.$/, '');
    const imp = IMPORTE.exec(p);
    if (imp) { out.importe = { label: imp[1][0].toUpperCase() + imp[1].slice(1).toLowerCase(), valor: imp[2].replace(' ', ' ') }; continue; }
    if (CODIGO.test(p)) {
      out.codigo = p;
      // Si repite el pedido del título (MCP-…-V0001) no se muestra: solo sirve para abrir el detalle.
      if (!(refPlano && (p === refPlano || p.startsWith(`${refPlano}-`)))) out.detalle.push(sinCortes(p));
      continue;
    }
    if (p) out.detalle.push(sinCortes(p));
  }
  return out;
}

export type DestinoAviso = { label: string; href: string | { pathname: string; params: Record<string, string> } };
/** Caso exacto de un aviso, calculado por el servidor (tienda_mis_avisos → destino). */
export type DestinoCaso = { tipo: 'operacion' | 'liquidacion' | 'articulo' | 'vendedor'; id: string; orden_id?: string | null } | null;

/** A dónde lleva un aviso en la administración: la orden, la liquidación, el artículo o la ficha del colaborador. */
export function destinoAdmin(d: DestinoCaso | undefined, a: { orden_id?: string | null; liquidacion_id?: string | null; vendedor_id?: string | null }): DestinoAviso | null {
  if (d?.tipo === 'operacion' && d.orden_id) return { label: 'Ver la orden', href: { pathname: '/admin/tienda', params: { tab: 'ordenes', orden: d.orden_id } } };
  if (d?.tipo === 'liquidacion') return { label: 'Ver la liquidación', href: { pathname: '/admin/tienda', params: { tab: 'aportes', liquidacion: d.id } } };
  if (d?.tipo === 'articulo') return { label: 'Ver el artículo', href: { pathname: '/admin/tienda-articulo', params: { id: d.id } } };
  if (d?.tipo === 'vendedor') return { label: 'Ver el colaborador', href: { pathname: '/admin/tienda', params: { tab: 'vendedores', vendedor: d.id } } };
  if (a.orden_id) return { label: 'Ver la orden', href: { pathname: '/admin/tienda', params: { tab: 'ordenes', orden: a.orden_id } } };
  if (a.liquidacion_id) return { label: 'Ver la liquidación', href: { pathname: '/admin/tienda', params: { tab: 'aportes', liquidacion: a.liquidacion_id } } };
  if (a.vendedor_id) return { label: 'Ver el colaborador', href: { pathname: '/admin/tienda', params: { tab: 'vendedores', vendedor: a.vendedor_id } } };
  return null;
}
/** A dónde lleva un aviso en el portal del colaborador: el pedido concreto, los aportes, los artículos o el acuerdo. */
export function destinoAviso(a: { evento?: string | null; orden_id?: string | null; liquidacion_id?: string | null; destino?: DestinoCaso }, e: AvisoEstructurado): DestinoAviso | null {
  const ev = a.evento ?? '';
  const d = a.destino;
  if (d?.tipo === 'liquidacion') return { label: 'Ver aportes', href: { pathname: '/mi-tienda/aportes', params: { liquidacion: d.id } } };
  if (d?.tipo === 'articulo') return { label: 'Ver el artículo', href: { pathname: '/mi-tienda/articulos', params: { articulo: d.id } } };
  const pedido = e.ref?.replace(/\u2011/g, '-') ?? null;
  if (a.liquidacion_id || ev.startsWith('aporte') || ev.startsWith('liquidacion') || e.codigo?.startsWith('LIQ-')) return { label: 'Ver aportes', href: '/mi-tienda/aportes' };
  if (a.orden_id || pedido?.startsWith('MCP-') || /pedido|pago|entrega|cancelacion|reembolso/.test(ev))
    return { label: 'Ver pedido', href: { pathname: '/mi-tienda/pedidos', params: { op: e.codigo ?? '', pedido: pedido ?? '' } } };
  if (ev.startsWith('articulo')) return { label: 'Ver artículos', href: '/mi-tienda/articulos' };
  if (ev.startsWith('acuerdo') || ev.startsWith('perfil')) return { label: 'Ver acuerdo', href: '/mi-tienda/perfil' };
  return null;
}
