// Lógica PURA de la administración de artículos (sin React Native ni Supabase): validaciones de formulario,
// variantes e imágenes. Las reglas de negocio y de dinero siguen viviendo en la base de datos; aquí solo se
// da retroalimentación temprana al usuario (la base vuelve a validar todo).

import { esErrorDeRed } from './errores-red.ts';
import { textoBusqueda } from './tienda-pure.ts';

export const MAX_IMAGENES = 10;
export const MAX_BYTES = 15 * 1024 * 1024;
export const FORMATOS_IMAGEN = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

export type VarianteForm = { key: string; id: string | null; talla: string; color: string; cantidad: string; reservada: number };
export type ImagenForm = { key: string; id: string | null; url: string | null; localUri: string | null; width: number; height: number; principal: boolean };
export type ArticuloForm = { nombre: string; sku: string; descripcion: string; categoria_id: string; precio: string; descuento_pct: string; descuento_desde?: string; descuento_hasta?: string; itbis_pct: string; aporte_pct: string; usa_variantes: boolean; vendedor_id: string };

/** Acepta coma o punto decimal. Devuelve NaN si no es un número. */
export function num(value: string): number {
  const t = String(value ?? '').trim().replace(',', '.');
  return t === '' ? NaN : Number(t);
}

/** `aporteOpcional`: quien no tiene el permiso de acuerdos guarda sin aporte (lo fija después quien sí lo tiene). */
export function validarArticulo(f: ArticuloForm, variantes: VarianteForm[], imagenes: ImagenForm[], o: { aporteOpcional?: boolean } = {}): string[] {
  const p: string[] = [];
  if (!f.nombre.trim()) p.push('Escribe el nombre del artículo.');
  if (!f.sku.trim()) p.push('Escribe el SKU.');
  if (!f.descripcion.trim()) p.push('Escribe una descripción.');
  if (!f.categoria_id) p.push('Elige una categoría.');
  if (!f.vendedor_id) p.push('Elige el colaborador del artículo.');   // RC6 §8: sin colaborador activo no se publica
  if (!(num(f.precio) >= 0)) p.push('El precio debe ser un número igual o mayor que 0.');
  const d = num(f.descuento_pct), i = num(f.itbis_pct), a = num(f.aporte_pct);
  if (!(d >= 0 && d <= 100)) p.push('El descuento debe estar entre 0 % y 100 %.');
  if (d > 0 && f.descuento_desde && f.descuento_hasta && f.descuento_hasta < f.descuento_desde) p.push('La fecha de fin del descuento no puede ser anterior a la de inicio.');
  if (!(i >= 0 && i <= 100)) p.push('El impuesto debe estar entre 0 % y 100 %.');
  if (!(o.aporteOpcional && !String(f.aporte_pct).trim()) && !(a > 0 && a <= 100)) p.push('El aporte solidario debe ser mayor que 0 % y no superar el 100 %.');
  const vistos = new Set<string>();
  if (!variantes.length) p.push('Agrega al menos una cantidad en inventario.');
  for (const v of variantes) {
    const q = num(v.cantidad);
    if (!Number.isInteger(q) || q < 0) p.push('Las cantidades deben ser enteros de 0 o más.');
    if (f.usa_variantes && !v.talla.trim() && !v.color.trim()) p.push('Cada variante necesita talla o color.');
    const k = f.usa_variantes ? `${v.talla.trim().toLowerCase()}|${v.color.trim().toLowerCase()}` : 'unica';
    if (vistos.has(k)) p.push('Hay variantes repetidas (misma talla y color).');
    vistos.add(k);
    if (Number.isInteger(q) && q < v.reservada) p.push(`No puedes bajar la cantidad por debajo de lo reservado (${v.reservada}).`);
    if (v.talla.length > 30) p.push('La talla admite hasta 30 caracteres.');
    if (v.color.length > 40) p.push('El color admite hasta 40 caracteres.');
  }
  if (!f.usa_variantes && variantes.length > 1) p.push('Sin variantes solo puede haber una cantidad.');
  if (imagenes.length > MAX_IMAGENES) p.push(`Máximo ${MAX_IMAGENES} imágenes.`);
  return [...new Set(p)];
}

/** Valida un archivo elegido de la galería/cámara antes de procesarlo. Devuelve el motivo del rechazo o null. */
export function validarImagen(asset: { mimeType?: string | null; fileSize?: number | null; width?: number; height?: number; uri?: string }): string | null {
  const tipo = (asset.mimeType ?? '').toLowerCase();
  if (tipo && !FORMATOS_IMAGEN.includes(tipo)) return 'Formato no permitido. Usa JPG, PNG, WebP o HEIC.';
  if (!tipo && asset.uri && !/\.(jpe?g|png|webp|heic|heif)(\?|$)/i.test(asset.uri)) return 'No se reconoce el formato de la imagen.';
  if (asset.fileSize != null && asset.fileSize > MAX_BYTES) return 'La imagen supera 15 MB.';
  if (!asset.width || !asset.height) return 'No se pudo leer la imagen.';
  return null;
}

export function asegurarPrincipal<T extends { principal: boolean }>(list: T[]): T[] {
  if (!list.length) return list;
  const first = list.findIndex((i) => i.principal);
  return list.map((i, idx) => ({ ...i, principal: idx === (first === -1 ? 0 : first) }));
}
export function marcarPrincipal(list: ImagenForm[], key: string): ImagenForm[] { return list.map((i) => ({ ...i, principal: i.key === key })); }
export function quitarImagen(list: ImagenForm[], key: string): ImagenForm[] { return asegurarPrincipal(list.filter((i) => i.key !== key)); }
export function mover<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const copy = list.slice(); const [x] = copy.splice(from, 1); copy.splice(to, 0, x); return copy;
}
export function sustituirImagen(list: ImagenForm[], key: string, nueva: { localUri: string; width: number; height: number }): ImagenForm[] {
  // La imagen sustituida conserva su posición y su condición de principal; la fila antigua se reemplaza (id=null) y se borra al guardar.
  return list.map((i) => (i.key === key ? { ...i, id: null, url: null, localUri: nueva.localUri, width: nueva.width, height: nueva.height } : i));
}

export type FilaArticulo = { nombre: string; sku: string; estado: string; categoria_id: string | null; tienda_variantes: { cantidad: number; reservada: number }[] };
export const disponible = (a: FilaArticulo) => a.tienda_variantes.reduce((n, v) => n + Math.max(v.cantidad - v.reservada, 0), 0);
export const esAgotado = (a: FilaArticulo) => disponible(a) <= 0;
export function filtrarArticulos<T extends FilaArticulo>(rows: T[], o: { texto?: string; categoria?: string; estado?: string; soloAgotados?: boolean }): T[] {
  const t = textoBusqueda(o.texto).toLowerCase();
  return rows.filter((a) => (!t || a.nombre.toLowerCase().includes(t) || a.sku.toLowerCase().includes(t))
    && (!o.categoria || a.categoria_id === o.categoria) && (!o.estado || a.estado === o.estado) && (!o.soloAgotados || esAgotado(a)));
}

/** ¿Hay cambios sin guardar? Compara una instantánea serializada. */
export const snapshot = (f: ArticuloForm, v: VarianteForm[], i: ImagenForm[]) => JSON.stringify([f, v.map(({ key: _k, ...r }) => r), i.map(({ key: _k, ...r }) => r)]);

/** Fila que se envía a la tabla: el dinero se manda como número y la base de datos redondea/valida. */
// DR-UX04: el aporte NO viaja en la fila salvo que lo imponga el acuerdo general del colaborador (`conAporte`);
// en los demás casos lo fija la función protegida tienda_articulo_aporte_fijar (permiso de acuerdos + justificación).
export function filaArticulo(f: ArticuloForm, o: { conAporte?: boolean } = {}) {
  const fila: Record<string, unknown> = { sku: f.sku.trim(), nombre: f.nombre.trim(), descripcion: f.descripcion.trim(), categoria_id: f.categoria_id, precio: num(f.precio), descuento_pct: num(f.descuento_pct), descuento_desde: num(f.descuento_pct) > 0 ? f.descuento_desde || null : null, descuento_hasta: num(f.descuento_pct) > 0 ? f.descuento_hasta || null : null, itbis_pct: num(f.itbis_pct), usa_variantes: f.usa_variantes, vendedor_id: f.vendedor_id || null };
  if (o.conAporte) fila.aporte_pct = num(f.aporte_pct);
  return fila;
}
export function filaVariante(v: VarianteForm, usa: boolean) { return { talla: usa ? v.talla.trim() : '', color: usa ? v.color.trim() : '', cantidad: num(v.cantidad) }; }

/** Traduce errores de la base de datos a mensajes comprensibles. */
export function mensajeError(e: unknown): string {
  const m = (e instanceof Error ? e.message : (e as { message?: string })?.message) || '';
  if (/violates foreign key|tienda_orden_lineas/i.test(m)) return 'Esta variante tiene órdenes asociadas y no se puede eliminar. Déjala en cantidad 0 o desactiva el artículo.';
  if (/tienda_articulos_sku_idx|duplicate key.*sku/i.test(m)) return 'Ya existe un artículo con ese SKU.';
  if (/tienda_variantes_articulo_id_talla_color_key|duplicate key/i.test(m)) return 'Hay variantes repetidas (misma talla y color).';
  if (/reserva/i.test(m)) return 'No puedes bajar la cantidad por debajo de lo reservado.';
  if (esErrorDeRed(m)) return 'Sin conexión. Revisa tu internet e inténtalo de nuevo; tus cambios siguen en pantalla.';
  return m || 'No se pudo guardar. Inténtalo de nuevo.';
}
