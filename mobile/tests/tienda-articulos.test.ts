import test from 'node:test';
import assert from 'node:assert/strict';
import { asegurarPrincipal, filtrarArticulos, marcarPrincipal, mensajeError, mover, num, quitarImagen, snapshot, sustituirImagen, validarArticulo, validarImagen, type ArticuloForm, type ImagenForm, type VarianteForm } from '../src/lib/tienda-articulos.ts';
import { descartarSubidas, guardarArticulo, type Deps } from '../src/lib/tienda-articulos-save.ts';

const F: ArticuloForm = { nombre: 'Camiseta', sku: 'CAM-1', descripcion: 'Algodón', categoria_id: 'c1', precio: '1000', descuento_pct: '10', itbis_pct: '18', aporte_pct: '20', usa_variantes: true, vendedor_id: 'vd1' };
const V = (talla: string, color: string, cantidad: string, reservada = 0, id: string | null = null): VarianteForm => ({ key: `${talla}${color}`, id, talla, color, cantidad, reservada });
const I = (key: string, extra: Partial<ImagenForm> = {}): ImagenForm => ({ key, id: null, url: null, localUri: `file:///${key}.jpg`, width: 1200, height: 900, principal: false, ...extra });

test('validación: artículo correcto no produce errores', () => {
  assert.deepEqual(validarArticulo(F, [V('M', 'Blanco', '10'), V('M', 'Salmón', '5')], [I('a', { principal: true })]), []);
});
test('validación: campos obligatorios y rangos', () => {
  const e = validarArticulo({ ...F, nombre: ' ', sku: '', descripcion: '', categoria_id: '', precio: '-1', descuento_pct: '101', itbis_pct: 'x', aporte_pct: '0' }, [V('M', '', '1')], []);
  assert.ok(validarArticulo({ ...F, vendedor_id: '' }, [V('M', '', '1')], []).some((m) => m.includes('colaborador')), 'RC6: colaborador obligatorio');
  for (const frag of ['nombre', 'SKU', 'descripción', 'categoría', 'precio', 'descuento', 'ITBIS', 'aporte']) assert.ok(e.some((m) => m.toLowerCase().includes(frag.toLowerCase())), frag);
});
test('validación: precio con coma decimal y aporte obligatorio mayor que 0', () => {
  assert.equal(num('1.234,5'), NaN); assert.equal(num('12,5'), 12.5); assert.equal(num(''), NaN);
  assert.ok(validarArticulo({ ...F, aporte_pct: '' }, [V('M', 'B', '1')], []).some((m) => m.includes('aporte')));
});
test('variantes: duplicadas, negativas, vacías y por debajo de lo reservado', () => {
  assert.ok(validarArticulo(F, [V('M', 'Blanco', '1'), V(' m ', 'BLANCO', '2')], []).some((m) => m.includes('repetidas')));
  assert.ok(validarArticulo(F, [V('M', 'B', '-1')], []).some((m) => m.includes('enteros')));
  assert.ok(validarArticulo(F, [V('M', 'B', '1.5')], []).some((m) => m.includes('enteros')));
  assert.ok(validarArticulo(F, [V('', '', '3')], []).some((m) => m.includes('talla o color')));
  assert.ok(validarArticulo(F, [V('M', 'B', '2', 5, 'v1')], []).some((m) => m.includes('reservado')));
  assert.deepEqual(validarArticulo(F, [V('M', 'B', '5', 5, 'v1')], []), []);   // igual a lo reservado: permitido
  assert.ok(validarArticulo({ ...F, usa_variantes: false }, [V('', '', '1'), V('', '', '2')], []).length > 0);
  assert.deepEqual(validarArticulo({ ...F, usa_variantes: false }, [V('', '', '4')], []), []);
});
test('imágenes: máximo 10', () => {
  const diez = Array.from({ length: 10 }, (_, n) => I(`i${n}`));
  assert.deepEqual(validarArticulo(F, [V('M', 'B', '1')], diez), []);
  assert.ok(validarArticulo(F, [V('M', 'B', '1')], [...diez, I('x')]).some((m) => m.includes('Máximo 10')));
});
test('archivos: formatos, tamaño y lectura', () => {
  assert.equal(validarImagen({ mimeType: 'image/jpeg', fileSize: 1000, width: 10, height: 10 }), null);
  assert.match(validarImagen({ mimeType: 'application/pdf', width: 1, height: 1 }) ?? '', /Formato/);
  assert.match(validarImagen({ mimeType: 'image/gif', width: 1, height: 1 }) ?? '', /Formato/);
  assert.match(validarImagen({ mimeType: 'image/png', fileSize: 16 * 1024 * 1024, width: 1, height: 1 }) ?? '', /15 MB/);
  assert.match(validarImagen({ mimeType: 'image/png', fileSize: 10 }) ?? '', /leer/);
  assert.equal(validarImagen({ uri: 'file:///x.heic', width: 5, height: 5 }), null);
  assert.match(validarImagen({ uri: 'file:///x.exe', width: 5, height: 5 }) ?? '', /formato/);
});
test('imágenes: principal, mover, quitar y sustituir mantienen exactamente una principal', () => {
  let l = asegurarPrincipal([I('a'), I('b'), I('c')]);
  assert.deepEqual(l.map((i) => i.principal), [true, false, false]);
  l = marcarPrincipal(l, 'c'); assert.deepEqual(l.map((i) => i.principal), [false, false, true]);
  l = mover(l, 2, 0); assert.deepEqual(l.map((i) => i.key), ['c', 'a', 'b']); assert.equal(l[0].principal, true);
  assert.deepEqual(mover(l, 0, 9).map((i) => i.key), ['c', 'a', 'b']);
  l = quitarImagen(l, 'c'); assert.deepEqual(l.map((i) => i.principal), [true, false]);
  assert.deepEqual(quitarImagen(quitarImagen(l, 'a'), 'b'), []);
  const s = sustituirImagen([I('a', { id: 'db1', url: 'https://x/a.webp', principal: true })], 'a', { localUri: 'file:///n.jpg', width: 3, height: 3 });
  assert.equal(s[0].id, null); assert.equal(s[0].url, null); assert.equal(s[0].principal, true);
});
test('listado: búsqueda por nombre/SKU, categoría, estado y agotados', () => {
  const rows = [
    { nombre: 'Camiseta', sku: 'CAM-1', estado: 'publicado', categoria_id: 'c1', tienda_variantes: [{ cantidad: 5, reservada: 5 }] },
    { nombre: 'Taza', sku: 'TAZ-1', estado: 'borrador', categoria_id: 'c2', tienda_variantes: [{ cantidad: 5, reservada: 1 }] }];
  assert.equal(filtrarArticulos(rows, { texto: 'taz' }).length, 1);
  assert.equal(filtrarArticulos(rows, { texto: 'cam-1' })[0].nombre, 'Camiseta');
  assert.equal(filtrarArticulos(rows, { categoria: 'c2' })[0].nombre, 'Taza');
  assert.equal(filtrarArticulos(rows, { estado: 'borrador' }).length, 1);
  assert.equal(filtrarArticulos(rows, { soloAgotados: true })[0].nombre, 'Camiseta');
  assert.equal(filtrarArticulos(rows, {}).length, 2);
});
test('cambios sin guardar: la instantánea detecta ediciones', () => {
  const a = snapshot(F, [V('M', 'B', '1')], [I('a')]);
  assert.equal(a, snapshot(F, [V('M', 'B', '1')], [I('a')]));
  assert.notEqual(a, snapshot({ ...F, precio: '999' }, [V('M', 'B', '1')], [I('a')]));
  assert.notEqual(a, snapshot(F, [V('M', 'B', '2')], [I('a')]));
});
test('errores de base de datos se traducen a mensajes comprensibles', () => {
  assert.match(mensajeError(new Error('update or delete on table "tienda_variantes" violates foreign key constraint on tienda_orden_lineas')), /órdenes asociadas/);
  assert.match(mensajeError(new Error('duplicate key value violates unique constraint "tienda_articulos_sku_idx"')), /SKU/);
  assert.match(mensajeError(new Error('Network request failed')), /Sin conexión/);
  assert.equal(mensajeError(new Error('No tienes permiso para publicar artículos.')), 'No tienes permiso para publicar artículos.');
});

// ---------- guardado con dependencias simuladas ----------
function fake(opts: { failUpload?: number; failDb?: string; failRemove?: boolean } = {}) {
  const log: string[] = []; let uploads = 0;
  const deps: Deps = {
    db: {
      insert: async (t, r) => { if (opts.failDb === `insert:${t}`) throw new Error('boom'); log.push(`insert ${t}`); void r; },
      update: async (t, _r, m) => { if (opts.failDb === `update:${t}`) throw new Error('boom'); log.push(`update ${t} ${m.col}`); },
      remove: async (t, m) => { log.push(`remove ${t} ${m.val}`); },
    },
    upload: async () => { uploads += 1; if (opts.failUpload === uploads) throw new Error('Network request failed'); return `https://x/storage/v1/object/public/mcp930-images/tienda/${uploads}.webp`; },
    removeFile: async (u) => { if (opts.failRemove) throw new Error('x'); log.push(`file-removed ${u.split('/').pop()}`); },
  };
  return { deps, log, uploads: () => uploads };
}
const entrada = (over: Partial<Parameters<typeof guardarArticulo>[1]> = {}) => ({
  id: 'art1', esNuevo: true, form: F, variantes: [V('M', 'B', '3')], imagenes: [I('a', { principal: true }), I('b')], original: { variantes: [], imagenes: [] }, ...over });

test('guardar: artículo nuevo sube imágenes, inserta artículo, variantes e imágenes y reporta progreso', async () => {
  const { deps, log } = fake(); const prog: string[] = [];
  await guardarArticulo(deps, entrada({ onProgreso: (h, t) => prog.push(`${h}/${t}`) }));
  assert.deepEqual(prog, ['0/2', '1/2', '2/2']);
  assert.equal(log[0], 'insert tienda_articulos');
  assert.equal(log.filter((l) => l === 'insert tienda_imagenes').length, 2);
  assert.ok(log.includes('insert tienda_variantes'));
});
test('guardar: si falla la subida no se toca la base de datos y el reintento no repite lo ya subido', async () => {
  const f = fake({ failUpload: 2 }); const e = entrada();
  await assert.rejects(guardarArticulo(f.deps, e), /Network/);
  assert.equal(f.log.length, 0);                                  // la base no se tocó
  assert.ok(e.imagenes[0].url && !e.imagenes[0].localUri);        // la primera ya quedó subida
  const f2 = fake(); await guardarArticulo(f2.deps, e);            // reintento
  assert.equal(f2.uploads(), 1);                                  // solo se sube la que faltaba
  assert.equal(f2.log.filter((l) => l === 'insert tienda_imagenes').length, 2);
});
test('guardar: edición actualiza, elimina variantes e imágenes quitadas y borra sus archivos solo al final', async () => {
  const f = fake();
  await guardarArticulo(f.deps, entrada({
    esNuevo: false, variantes: [V('M', 'B', '9', 0, 'v1')], imagenes: [I('k', { id: 'i1', url: 'https://x/storage/v1/object/public/mcp930-images/tienda/k.webp', localUri: null, principal: true })],
    original: { variantes: [{ id: 'v1' }, { id: 'v2' }], imagenes: [{ id: 'i1', url: 'https://x/a/k.webp' }, { id: 'i2', url: 'https://x/storage/v1/object/public/mcp930-images/tienda/old.webp' }] } }));
  assert.ok(f.log.includes('remove tienda_variantes v2')); assert.ok(f.log.includes('remove tienda_imagenes i2'));
  assert.equal(f.log[f.log.length - 1], 'file-removed old.webp');   // el archivo se borra después de confirmar la base
});
test('guardar: si la base falla, no se borra ningún archivo y las subidas se conservan para reintentar', async () => {
  const f = fake({ failDb: 'update:tienda_variantes' }); const e = entrada({ esNuevo: false, variantes: [V('M', 'B', '1', 0, 'v1')], original: { variantes: [{ id: 'v1' }], imagenes: [{ id: 'i9', url: 'https://x/storage/v1/object/public/mcp930-images/tienda/z.webp' }] } });
  await assert.rejects(guardarArticulo(f.deps, e), /boom/);
  assert.ok(!f.log.some((l) => l.startsWith('file-removed')));
  assert.ok(e.imagenes.every((i) => i.url));
});
test('guardar: un fallo al borrar un archivo viejo no invalida el guardado', async () => {
  const f = fake({ failRemove: true });
  await guardarArticulo(f.deps, entrada({ esNuevo: false, variantes: [V('M', 'B', '1', 0, 'v1')], imagenes: [], original: { variantes: [{ id: 'v1' }], imagenes: [{ id: 'i1', url: 'u' }] } }));
});
test('descartar: borra únicamente las subidas que no llegaron a la base', async () => {
  const f = fake();
  const n = await descartarSubidas(f.deps, [I('a', { url: 'https://x/n1.webp', localUri: null }), I('b', { id: 'db', url: 'https://x/n2.webp', localUri: null }), I('c')]);
  assert.equal(n, 1); assert.deepEqual(f.log, ['file-removed n1.webp']);
});

// ---------- DR-UX04: el aporte nunca viaja en la fila salvo acuerdo general; si no, función protegida con motivo ----------
test('DR-UX04: aporte por artículo → fila sin aporte_pct y tienda_articulo_aporte_fijar con motivo', async () => {
  const filas: Record<string, unknown>[] = []; const rpcs: { fn: string; args: Record<string, unknown> }[] = [];
  const deps: Deps = { db: { insert: async (t, r) => { if (t === 'tienda_articulos') filas.push(r); }, update: async (t, r) => { if (t === 'tienda_articulos') filas.push(r); }, remove: async () => {},
    rpc: async (fn, args) => { rpcs.push({ fn, args }); } }, upload: async () => 'u', removeFile: async () => {} };
  await guardarArticulo(deps, { id: 'a', esNuevo: false, form: { ...F, aporte_pct: '25' }, variantes: [V('M', 'B', '1')], imagenes: [], original: { variantes: [], imagenes: [] }, aporte: { modo: 'fijar', motivo: '  Renegociado en diciembre ' } });
  assert.ok(!('aporte_pct' in filas[0]));
  assert.deepEqual(rpcs, [{ fn: 'tienda_articulo_aporte_fijar', args: { p_articulo: 'a', p_pct: 25, p_motivo: 'Renegociado en diciembre' } }]);
  filas.length = 0; rpcs.length = 0;
  await guardarArticulo(deps, { id: 'b', esNuevo: true, form: { ...F, aporte_pct: '12.5' }, variantes: [V('M', 'B', '1')], imagenes: [], original: { variantes: [], imagenes: [] }, aporte: { modo: 'acuerdo' } });
  assert.equal(filas[0].aporte_pct, 12.5); assert.equal(rpcs.length, 0);   // acuerdo general: lo copia la fila (la base lo admite)
  filas.length = 0;
  await guardarArticulo(deps, { id: 'c', esNuevo: true, form: F, variantes: [V('M', 'B', '1')], imagenes: [], original: { variantes: [], imagenes: [] } });
  assert.ok(!('aporte_pct' in filas[0])); assert.equal(rpcs.length, 0);   // sin permiso: queda sin fijar
  assert.deepEqual(validarArticulo({ ...F, aporte_pct: '' }, [V('M', 'B', '1')], [], { aporteOpcional: true }), []);
});

// Android en Demo mostraba «fetch failed: java.net.ConnectException: Failed to connect to /127.0.0.1:59321» al usuario.
test('errores de red: se reconocen los textos de iOS, web y Android; los demás no', async () => {
  const { esErrorDeRed } = await import('../src/lib/errores-red.ts');
  for (const m of ['Network request failed', 'TypeError: Failed to fetch', 'fetch failed: java.net.ConnectException: Failed to connect to /127.0.0.1:59321',
    'java.net.UnknownHostException: Unable to resolve host', 'java.net.SocketTimeoutException: timeout']) assert.equal(esErrorDeRed(m), true, m);
  for (const m of ['Sin autorización.', 'duplicate key value', '', null, undefined]) assert.equal(esErrorDeRed(m), false, String(m));
  assert.match(mensajeError(new Error('fetch failed: java.net.ConnectException: Failed to connect')), /^Sin conexión/);
});
