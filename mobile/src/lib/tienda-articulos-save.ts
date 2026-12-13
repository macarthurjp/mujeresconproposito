// Guardado de un artículo (artículo + variantes + imágenes) con dependencias inyectadas para poder probarlo sin red.
// Garantías: (1) nada se escribe en la base si falla una subida; (2) una subida ya hecha no se repite en el reintento;
// (3) los archivos de imágenes quitadas se borran SOLO después de que la base confirmó el cambio (sin huérfanos ni imágenes rotas).
import { filaArticulo, filaVariante, num, type ArticuloForm, type ImagenForm, type VarianteForm } from './tienda-articulos.ts';

export type Fila = Record<string, unknown>;
export type Db = {
  insert(table: string, row: Fila): Promise<void>;
  update(table: string, row: Fila, match: { col: string; val: string }): Promise<void>;
  remove(table: string, match: { col: string; val: string }): Promise<void>;
  rpc?(fn: string, args: Fila): Promise<void>;
};
export type Deps = { db: Db; upload(uri: string, width: number, height: number): Promise<string>; removeFile(url: string): Promise<void> };
export type Original = { variantes: { id: string }[]; imagenes: { id: string; url: string }[] };
export type Entrada = {
  id: string; esNuevo: boolean; form: ArticuloForm; variantes: VarianteForm[]; imagenes: ImagenForm[]; original: Original;
  onProgreso?: (hecho: number, total: number) => void; onSubida?: (key: string, url: string) => void;
  /** Aporte: 'acuerdo' (lo impone el acuerdo general, va en la fila), 'fijar' (permiso de acuerdos: función protegida con motivo) o 'ninguno'. */
  aporte?: { modo: 'acuerdo' | 'fijar' | 'ninguno'; motivo?: string };
};

export async function guardarArticulo(d: Deps, e: Entrada): Promise<void> {
  const pendientes = e.imagenes.filter((i) => !i.url && i.localUri);
  let hecho = 0;
  e.onProgreso?.(0, pendientes.length);
  for (const im of pendientes) {                       // 1) subir primero: si falla, la base no se ha tocado
    const url = await d.upload(im.localUri as string, im.width, im.height);
    im.url = url; im.localUri = null; hecho += 1;
    e.onSubida?.(im.key, url); e.onProgreso?.(hecho, pendientes.length);
  }
  const modo = e.aporte?.modo ?? 'ninguno';
  const fila = filaArticulo(e.form, { conAporte: modo === 'acuerdo' });
  if (e.esNuevo) await d.db.insert('tienda_articulos', { id: e.id, ...fila, estado: 'borrador' });
  else await d.db.update('tienda_articulos', fila, { col: 'id', val: e.id });
  if (modo === 'fijar') {
    if (!d.db.rpc) throw new Error('No se pudo fijar el aporte solidario.');
    await d.db.rpc('tienda_articulo_aporte_fijar', { p_articulo: e.id, p_pct: num(e.form.aporte_pct), p_motivo: e.esNuevo ? 'Aporte inicial al dar de alta el artículo' : (e.aporte?.motivo ?? '').trim() });
  }

  const mantener = new Set(e.variantes.filter((v) => v.id).map((v) => v.id as string));   // 2) variantes
  for (const old of e.original.variantes) if (!mantener.has(old.id)) await d.db.remove('tienda_variantes', { col: 'id', val: old.id });
  for (const v of e.variantes) {
    const row = filaVariante(v, e.form.usa_variantes);
    if (v.id) await d.db.update('tienda_variantes', row, { col: 'id', val: v.id });
    else await d.db.insert('tienda_variantes', { articulo_id: e.id, ...row });
  }
  const mantenerImg = new Set(e.imagenes.filter((i) => i.id).map((i) => i.id as string));  // 3) imágenes
  const quitadas = e.original.imagenes.filter((o) => !mantenerImg.has(o.id));
  for (const old of quitadas) await d.db.remove('tienda_imagenes', { col: 'id', val: old.id });
  if (e.imagenes.length) await d.db.update('tienda_imagenes', { principal: false }, { col: 'articulo_id', val: e.id });
  for (let i = 0; i < e.imagenes.length; i++) {
    const im = e.imagenes[i]; const row = { orden: i, principal: im.principal };
    if (im.id) await d.db.update('tienda_imagenes', row, { col: 'id', val: im.id });
    else { await d.db.insert('tienda_imagenes', { articulo_id: e.id, url: im.url, ...row }); }
  }
  for (const old of quitadas) { try { await d.removeFile(old.url); } catch { /* el archivo huérfano no debe romper un guardado correcto */ } }
}

/** Al descartar el formulario: borra las imágenes subidas que nunca llegaron a la base de datos. */
export async function descartarSubidas(d: Pick<Deps, 'removeFile'>, imagenes: ImagenForm[]): Promise<number> {
  let n = 0;
  for (const im of imagenes) if (im.url && !im.id) { try { await d.removeFile(im.url); n += 1; } catch { /* mejor esfuerzo */ } }
  return n;
}

export { num };
