// Mi Tienda Solidaria (portal del colaborador) en la app: lógica pura (probada con node:test) y llamadas a las funciones
// tienda_portal_* del servidor. El servidor resuelve el colaborador desde la sesión: la app nunca envía «de quién» son los datos.

import { money } from './tienda-pure.ts';
import type { OrdenPdf } from './tienda-pure.ts';

export type EstadoArticulo = 'borrador' | 'pendiente' | 'rechazado' | 'publicado' | 'publicado_cambios' | 'retirado' | 'agotado' | 'desactivado';
export type ArticuloPortal = {
  id: string; sku: string; nombre: string; descripcion: string; categoria_id: string; precio: number; descuento_pct: number; descuento_desde?: string | null; descuento_hasta?: string | null; descuento_vigente?: number; descuento_origen?: 'articulo' | 'categoria' | 'colaborador' | null;
  categoria_descuento?: { nombre: string; pct: number; desde: string | null; hasta: string | null; vigente: number } | null; itbis_pct: number; impuesto_nombre?: string | null; aporte_pct: number | null;
  usa_variantes: boolean; estado: string; estado_visible: EstadoArticulo; revision_estado: string; revision_motivo: string | null; contenido_pendiente: Record<string, unknown> | null;
  aprobado_at: string | null; variantes: { id: string; talla: string; color: string; cantidad: number; reservada: number }[]; imagenes: { id: string; url: string; orden: number; principal: boolean }[];
};
export type OperacionPortal = {
  id: string; referencia: string; pedido: string; fecha: string; estado: string; estado_pago: string; venta_neta: number; itbis: number; impuesto_nombre?: string | null; total: number; aporte: number;
  colab_pago_declarado_at: string | null; colab_entrega_declarada_at: string | null; colab_cancelacion_solicitada_at: string | null; colab_reembolso_solicitado_at: string | null; colab_nota: string | null;
  comprador: { nombre: string; apellido: string; telefono: string; whatsapp: boolean; email: string | null };
  liquidacion: { numero: string; estado: string } | null;
  lineas: { id?: string; cantidad_reembolsada?: number; reemb_total?: number; nombre: string; sku: string; talla: string; color: string; cantidad: number; precio_unitario?: number; descuento?: number; itbis?: number; impuesto_nombre?: string | null; total: number; aporte_pct: number; aporte: number }[] | null;
  reembolsado?: number;
  reembolsos?: { fecha: string; total: number; aporte: number; aporte_ya_liquidado: boolean; motivo: string; referencia: string | null }[] | null;
};
export type LiquidacionPortal = {
  id: string; numero: string; estado: string; aporte_neto: number; aporte_bruto?: number; ajustes_aplicados?: number; preparada_at: string; saldo: { pendiente?: number } | null; operaciones: string[] | null;
  periodo_desde?: string | null; periodo_hasta?: string | null; fecha_confirmacion?: string | null;
  declarados: { id: string; fecha: string; importe: number; referencia: string | null; estado: string; motivo: string | null }[] | null;
};

/** CSV del colaborador; neutraliza fórmulas y solo contiene las operaciones y liquidaciones que devuelve su portal. */
export function informePortalCsv(ops: OperacionPortal[], liquidaciones: LiquidacionPortal[]) {
  const celda = (v: unknown) => {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replaceAll('"', '""')}"`;
  };
  // Estados con su texto (no el código interno); reembolsos por línea y en su propia sección (REE-2/REE-3), igual que la web.
  const filas: unknown[][] = [['Referencia', 'Pedido', 'Fecha', 'Estado', 'Pago', 'Artículo', 'SKU', 'Talla', 'Color', 'Cantidad', 'Precio unitario', 'Descuento', 'Impuesto', 'Importe del impuesto', 'Total', 'Aporte %', 'Aporte', 'Uds. reembolsadas', 'Importe reembolsado']];
  for (const o of ops) for (const l of o.lineas ?? []) filas.push([
    o.referencia, o.pedido, o.fecha, ESTADO_OP[o.estado] ?? o.estado, ESTADO_PAGO[o.estado_pago] ?? o.estado_pago, l.nombre, l.sku, l.talla, l.color, l.cantidad,
    l.precio_unitario, l.descuento, l.impuesto_nombre || o.impuesto_nombre || 'ITBIS', l.itbis, l.total, l.aporte_pct, l.aporte, Number(l.cantidad_reembolsada ?? 0), Number(l.reemb_total ?? 0),
  ]);
  const reembolsos = ops.flatMap((o) => (o.reembolsos ?? []).map((r) => [o.referencia, o.pedido, r.fecha, r.total, r.aporte,
    r.aporte_ya_liquidado ? 'Crédito en tu próxima liquidación' : 'Reduce el aporte exigible', r.motivo, r.referencia ?? '']));
  if (reembolsos.length) filas.push([], ['Reembolsos'], ['Referencia', 'Pedido', 'Fecha', 'Importe', 'Aporte afectado', 'Efecto en el aporte', 'Motivo', 'Referencia del reembolso'], ...reembolsos);
  filas.push([], ['Liquidaciones'], ['Número', 'Estado', 'Aporte', 'Crédito descontado', 'Aporte neto', 'Pendiente', 'Pago informado', 'Fecha', 'Estado del pago']);
  for (const l of liquidaciones) {
    const pagos = l.declarados?.length ? l.declarados : [null];
    for (const d of pagos) filas.push([l.numero, ESTADO_LIQ[l.estado] ?? l.estado, l.aporte_bruto ?? l.aporte_neto, Number(l.ajustes_aplicados ?? 0), l.aporte_neto, l.saldo?.pendiente ?? '',
      d?.importe ?? '', d?.fecha ?? '', d ? (ESTADO_DECL[d.estado] ?? d.estado) : '']);
  }
  return `\uFEFF${filas.map((f) => f.map(celda).join(';')).join('\r\n')}`;
}

export const ESTADO_ARTICULO: Record<EstadoArticulo, { label: string; tono: 'ok' | 'warn' | 'bad' | 'info' | '' }> = {
  borrador: { label: 'Borrador', tono: 'warn' }, pendiente: { label: 'Pendiente de aprobación', tono: 'info' }, rechazado: { label: 'Rechazado', tono: 'bad' },
  publicado: { label: 'Publicado', tono: 'ok' }, publicado_cambios: { label: 'Publicado · cambios en revisión', tono: 'info' }, retirado: { label: 'Retirado temporalmente', tono: '' },
  agotado: { label: 'Agotado', tono: 'bad' }, desactivado: { label: 'Desactivado por MCP930', tono: '' },
};
export const ESTADO_OP: Record<string, string> = { recibida: 'Recibido', en_proceso: 'En proceso', completada: 'Completado', entregada: 'Entregado', cancelada: 'Cancelado', expirada: 'Reserva vencida' };
export const ESTADO_PAGO: Record<string, string> = { pendiente: 'Pago por recibir', parcial: 'Pago parcial', pagado: 'Pagado', reembolsado_parcial: 'Reembolso parcial', reembolsado: 'Reembolsado' };
export const ESTADO_LIQ: Record<string, string> = { preparada: 'En preparación', devuelta: 'En corrección', validada: 'Validada · pendiente de pago', conciliada_parcial: 'Pago parcial recibido', confirmada: 'Liquidada' };
export const ESTADO_DECL: Record<string, string> = { presentado: 'Informado · en revisión', procesado: 'Registrado por MCP930', rechazado: 'No aceptado' };

/** Acciones de lista sobre un artículo según su estado visible (el servidor vuelve a validarlas). */
export function accionesArticulo(a: Pick<ArticuloPortal, 'estado_visible'>): ('enviar' | 'retirar' | 'publicar')[] {
  if (a.estado_visible === 'borrador' || a.estado_visible === 'rechazado') return ['enviar'];
  if (a.estado_visible === 'publicado' || a.estado_visible === 'agotado' || a.estado_visible === 'publicado_cambios') return ['retirar'];
  if (a.estado_visible === 'retirado') return ['publicar'];
  return [];
}

export type FiltroPedido = '' | 'pago' | 'entrega' | 'completados' | 'cancelados';
export function enFiltro(o: Pick<OperacionPortal, 'estado' | 'estado_pago'>, f: FiltroPedido) {
  const cerrada = o.estado === 'cancelada' || o.estado === 'expirada';
  if (!f) return true;
  if (f === 'pago') return o.estado_pago === 'pendiente' && !cerrada;
  if (f === 'entrega') return o.estado_pago !== 'pendiente' && o.estado !== 'entregada' && !cerrada;
  if (f === 'completados') return o.estado === 'entregada';
  return cerrada;
}

/** Acciones del colaborador sobre su parte del pedido (2026-12-13: el comprador le paga a él, así que las confirma él y
 *  tienen efecto inmediato). Pago y cancelación mientras el pago esté por recibir; la entrega, con el pago recibido. */
export function declaracionesPosibles(o: OperacionPortal): ('pago' | 'entrega' | 'cancelacion' | 'reembolso')[] {
  if (o.estado === 'cancelada' || o.estado === 'expirada') return [];
  const r: ('pago' | 'entrega' | 'cancelacion' | 'reembolso')[] = [];
  if (o.estado_pago === 'pendiente') r.push('pago', 'cancelacion');
  if ((o.estado_pago === 'pagado' || o.estado_pago === 'reembolsado_parcial') && o.estado !== 'entregada') r.push('entrega');
  return r;   // El reembolso no se «solicita»: la colaboradora lo registra (ver lineasReembolsables).
}

/** Regla 2026-12-06: la colaboradora devuelve el dinero y registra el reembolso. Líneas con unidades aún sin reembolsar
 *  (disponibles) y el importe que aún se puede devolver de cada una (pendiente). */
export function lineasReembolsables(o: OperacionPortal) {
  if (o.estado_pago !== 'pagado' && o.estado_pago !== 'reembolsado_parcial') return [];
  return (o.lineas ?? []).filter((l) => !!l.id && Number(l.cantidad) - Number(l.cantidad_reembolsada ?? 0) > 0)
    .map((l) => ({ id: l.id as string, nombre: l.nombre, disponibles: Number(l.cantidad) - Number(l.cantidad_reembolsada ?? 0),
      pendiente: Math.max(0, Math.round((Number(l.total) - Number(l.reemb_total ?? 0)) * 100) / 100) }));
}

export type ModoReembolso = 'unidades' | 'importe';
type LineaReembolso = { linea_id: string; cantidad: number; tratamiento: 'devolucion_reponer' | 'sin_devolucion' } | { linea_id: string; importe: number; tratamiento: 'sin_devolucion' };
/** Importe escrito por la persona («12,50» o «12.50»); NaN si no es un número con hasta 2 decimales. */
export function importeEscrito(v: string) {
  const t = String(v ?? '').trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return t === '' ? 0 : NaN;
  return Number(t);
}

/** Valida el formulario de reembolso y devuelve las líneas para tienda_portal_reembolsar, o un mensaje de error.
 *  2026-12-13: además de unidades completas, el colaborador puede devolver una parte del precio (modo «importe»). */
export function prepararReembolso(o: OperacionPortal, valores: Record<string, string>, reponer: boolean, motivo: string, referencia: string, modo: ModoReembolso = 'unidades')
  : { error: string } | { lineas: LineaReembolso[] } {
  const ls = lineasReembolsables(o);
  let lineas: LineaReembolso[];
  if (modo === 'importe') {
    const sel = ls.map((l) => ({ l, n: importeEscrito(valores[l.id] ?? '') }));
    if (sel.some(({ n }) => Number.isNaN(n))) return { error: 'Escribe los importes con números y hasta 2 decimales (por ejemplo 250 o 250,50).' };
    const pasa = sel.find(({ l, n }) => n > l.pendiente);
    if (pasa) return { error: `«${pasa.l.nombre}»: como máximo puedes devolver ${money(pasa.l.pendiente)}.` };
    if (!sel.some(({ n }) => n > 0)) return { error: 'Indica el importe que devolviste de al menos un artículo.' };
    lineas = sel.filter(({ n }) => n > 0).map(({ l, n }) => ({ linea_id: l.id, importe: n, tratamiento: 'sin_devolucion' as const }));
  } else {
    const sel = ls.map((l) => ({ l, n: Number((valores[l.id] ?? '0').trim() || '0') }));
    if (sel.some(({ l, n }) => !Number.isInteger(n) || n < 0 || n > l.disponibles)) return { error: 'Revisa las unidades: enteros entre 0 y el máximo indicado.' };
    if (!sel.some(({ n }) => n > 0)) return { error: 'Indica al menos una unidad reembolsada.' };
    lineas = sel.filter(({ n }) => n > 0).map(({ l, n }) => ({ linea_id: l.id, cantidad: n, tratamiento: reponer ? 'devolucion_reponer' as const : 'sin_devolucion' as const }));
  }
  if (motivo.trim().length < 10) return { error: 'Explica el motivo (mínimo 10 caracteres).' };
  if (referencia.trim().length < 3) return { error: 'Indica cómo devolviste el dinero (transferencia, efectivo, referencia…).' };
  return { lineas };
}

export type FormArticuloPortal = { nombre: string; descripcion: string; categoria_id: string; precio: string; descuento_pct: string; descuento_desde?: string; descuento_hasta?: string };
const num = (v: string) => (String(v).trim() === '' ? NaN : Number(String(v).replace(',', '.')));
export function validarArticuloPortal(f: FormArticuloPortal, variantes: { talla: string; color: string; cantidad: string; reservada: number }[], usa: boolean): Record<string, string> & { otros?: string } {
  const e: Record<string, string> = {};
  if (!f.nombre.trim()) e.nombre = 'El nombre es obligatorio.';
  if (!f.descripcion.trim()) e.descripcion = 'La descripción es obligatoria.';
  if (!f.categoria_id) e.categoria_id = 'Elige una categoría.';
  const p = num(f.precio); if (!(p >= 0) || Math.round(p * 100) !== Math.round(p * 100 * 1e6) / 1e6) e.precio = 'Indica un precio de 0 o más, con hasta 2 decimales.';
  const d = num(f.descuento_pct || '0'); if (!(d >= 0 && d <= 100)) e.descuento_pct = 'El descuento debe estar entre 0 % y 100 %.';
  if (d > 0 && f.descuento_hasta && f.descuento_desde && f.descuento_hasta < f.descuento_desde) e.descuento_hasta = 'La fecha de fin no puede ser anterior a la de inicio.';
  const otros: string[] = [];
  if (usa && !variantes.some((v) => v.talla || v.color)) otros.push('Elige al menos una talla o un color.');
  for (const v of variantes) { const q = Number(v.cantidad); if (!Number.isInteger(q) || q < 0) otros.push('Las existencias deben ser números enteros de 0 o más.'); else if (q < v.reservada) otros.push('Las existencias no pueden ser menores que lo reservado.'); }
  return otros.length ? { ...e, otros: [...new Set(otros)].join(' ') } : e;
}
/** Datos que acepta el servidor: nunca el impuesto ni el aporte (los fija MCP930). */
export function datosArticulo(f: FormArticuloPortal) {
  return { nombre: f.nombre.trim(), descripcion: f.descripcion.trim(), categoria_id: f.categoria_id, precio: num(f.precio), descuento_pct: num(f.descuento_pct || '0') || 0,
    // Sin descuento no se guardan fechas; con descuento, vacío = sin límite.
    descuento_desde: (num(f.descuento_pct || '0') || 0) > 0 ? f.descuento_desde || null : null,
    descuento_hasta: (num(f.descuento_pct || '0') || 0) > 0 ? f.descuento_hasta || null : null };
}

export const CAMPOS_DIRECTOS = ['logo_url', 'nombre_comercial', 'descripcion_comercial', 'direccion', 'telefono_publico', 'contacto_telefono', 'contacto_email', 'contacto_nombre', 'redes'] as const;
export const CAMPOS_REVISION = ['nombre_legal', 'pais', 'instrucciones_pago', 'datos_bancarios'] as const;
export const ETIQUETA_REVISION: Record<string, string> = { nombre_legal: 'Nombre legal', pais: 'País', instrucciones_pago: 'Instrucciones de pago', datos_bancarios: 'Datos bancarios' };
/** Solo lo que cambió; los sensibles se comparan con lo propuesto pendiente (si lo hay) para no reenviar lo mismo. */
export function cambiosPerfil(actual: Record<string, unknown>, nuevo: Record<string, unknown>) {
  const pend = (actual.perfil_pendiente as Record<string, unknown> | null) ?? {};
  const out: Record<string, unknown> = {};
  const key = (v: unknown) => v && typeof v === 'object' ? JSON.stringify(v) : String(v ?? '');
  for (const k of CAMPOS_DIRECTOS) if (k in nuevo && key(nuevo[k]) !== key(actual[k])) out[k] = nuevo[k];
  for (const k of CAMPOS_REVISION) if (k in nuevo && key(nuevo[k]) !== key(pend[k] ?? actual[k])) out[k] = nuevo[k];
  return out;
}

export const cents = (n: number) => Math.round(Number(n) * 100);

/** Operación del colaborador → forma del PDF de orden (solo su parte). */
export function ordenPdfDeOperacion(o: OperacionPortal): OrdenPdf {
  const lineas = (o.lineas ?? []).map((l) => ({ nombre: l.nombre, sku: l.sku, talla: l.talla, color: l.color, cantidad: l.cantidad,
    precio_unitario: Number(l.precio_unitario ?? 0), descuento: Number(l.descuento ?? 0), itbis: Number(l.itbis ?? 0), impuesto_nombre: l.impuesto_nombre ?? o.impuesto_nombre, total: Number(l.total) }));
  return {
    numero: o.pedido, impuesto_nombre: o.impuesto_nombre, fecha: o.fecha, estado: o.estado, estado_pago: o.estado_pago, moneda: 'DOP',
    comprador: { nombre: o.comprador.nombre, apellido: o.comprador.apellido, email: o.comprador.email, telefono: o.comprador.telefono, whatsapp: o.comprador.whatsapp },
    observaciones: null,
    subtotal: lineas.reduce((t, l) => t + l.precio_unitario * l.cantidad, 0), descuento_total: lineas.reduce((t, l) => t + l.descuento, 0),
    itbis_total: Number(o.itbis), total: Number(o.total), lineas, reembolsos: (o.reembolsos ?? []).map((r) => ({ fecha: r.fecha, total: Number(r.total) })),
  };
}

/** Operación a la que se refiere un aviso. El código puede venir en el título (`ref`) o en el cuerpo (`op`), y ser la referencia
 *  de la operación (MCP-…-V0001) o el número del pedido (MCP-…): se acepta cualquiera de las dos en cualquier posición. Antes, un
 *  aviso con la referencia de la operación en el título no encontraba su pedido. */
export function operacionDeAviso<T extends { referencia: string; pedido: string }>(ops: T[], op?: string | null, ref?: string | null): T | null {
  const codigos = [op, ref].map((c) => (c ?? '').replace(/‑/g, '-').trim()).filter(Boolean);
  for (const c of codigos) { const x = ops.find((o) => o.referencia === c); if (x) return x; }
  for (const c of codigos) { const x = ops.find((o) => o.pedido === c); if (x) return x; }
  return null;
}

// ---------- Promociones del colaborador (todas sus artículos o los de una categoría; se aplica el mayor) ----------
export type PromocionPortal = { id: string; categoria_id: string | null; categoria: string | null; descuento_pct: number; descuento_desde: string | null; descuento_hasta: string | null; vigente: number; articulos: number };
/** Promociones propias que alcanzan a un artículo de esa categoría. */
export const promosDelArticulo = (promos: PromocionPortal[], categoriaId: string) => promos.filter((p) => !p.categoria_id || p.categoria_id === categoriaId);
export const tituloPromo = (p: Pick<PromocionPortal, 'categoria'>, de: 'tu' | 'colaborador' = 'tu') =>
  p.categoria ? `${de === 'tu' ? 'Tu promoción' : 'La promoción del colaborador'} en «${p.categoria}»` : `${de === 'tu' ? 'Tu promoción' : 'La promoción del colaborador'} para todos ${de === 'tu' ? 'tus' : 'sus'} artículos`;
/** Errores del formulario de promoción, o {} si es válido. `usados`: alcances que ya tienen promoción (null = todos). */
export function validarPromocion(f: { categoria_id: string | null; pct: string; desde: string; hasta: string }, usados: (string | null)[]) {
  const e: { pct?: string; hasta?: string; alcance?: string } = {};
  const p = num(f.pct);
  if (!(p > 0 && p <= 100) || Math.round(p * 100) !== p * 100) e.pct = 'Escribe un descuento mayor que 0 % y hasta 100 %, con hasta 2 decimales.';
  if (f.desde && f.hasta && f.hasta < f.desde) e.hasta = 'La fecha de fin no puede ser anterior a la de inicio.';
  if (usados.includes(f.categoria_id)) e.alcance = f.categoria_id ? 'Ya tienes una promoción en esa categoría: cámbiala en lugar de crear otra.' : 'Ya tienes una promoción para todos tus artículos: cámbiala en lugar de crear otra.';
  return e;
}

/** Contraseña nueva de la cuenta de acceso: mismas reglas que Mi Tienda web (8–72 caracteres, repetida igual). */
export function errorClaveNueva(a: string, b: string) {
  if (a.length < 8) return 'Usa al menos 8 caracteres.';
  if (a.length > 72) return 'Usa como máximo 72 caracteres.';
  if (a !== b) return 'Las contraseñas no coinciden.';
  return '';
}
/** Correo de acceso nuevo: válido y distinto del actual (comparado sin mayúsculas ni espacios). */
export function errorCorreoNuevo(nuevo: string, actual: string | null | undefined, errorEmail: (v: string, required?: boolean) => string) {
  const e = errorEmail(nuevo, true);
  if (e) return e;
  if (nuevo.replace(/\s+/g, '').toLowerCase() === String(actual ?? '').trim().toLowerCase()) return 'Ese ya es tu correo de acceso.';
  return '';
}
