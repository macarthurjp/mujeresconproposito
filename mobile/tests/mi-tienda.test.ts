import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accionesArticulo, cambiosPerfil, datosArticulo, declaracionesPosibles, enFiltro, informePortalCsv, validarArticuloPortal, type LiquidacionPortal, type OperacionPortal } from '../src/lib/mi-tienda.ts';

test('Mi Tienda: informe CSV incluye solo datos portal y neutraliza fórmulas', () => {
  const ops = [{ referencia: 'R-1', pedido: 'P-1', fecha: '2026-12-04', estado: 'entregada', estado_pago: 'pagado',
    lineas: [{ nombre: '=HYPERLINK("x")', sku: 'SKU-1', talla: '', color: 'Azul', cantidad: 1, precio_unitario: 100, descuento: 0, itbis: 18, total: 118, aporte_pct: 15, aporte: 15 }] } as OperacionPortal];
  const liqs = [{ id: 'l1', numero: 'L-1', estado: 'validada', aporte_neto: 15, preparada_at: '', saldo: { pendiente: 15 }, operaciones: ['R-1'], declarados: null } as LiquidacionPortal];
  const csv = informePortalCsv(ops, liqs);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /'\=HYPERLINK\(""x""\)/);
  assert.match(csv, /"L-1";"validada";"15";"15"/);
});

test('Mi Tienda: acciones por estado visible del artículo', () => {
  assert.deepEqual(accionesArticulo({ estado_visible: 'borrador' }), ['enviar']);
  assert.deepEqual(accionesArticulo({ estado_visible: 'rechazado' }), ['enviar']);
  assert.deepEqual(accionesArticulo({ estado_visible: 'pendiente' }), []);                 // ya en revisión
  assert.deepEqual(accionesArticulo({ estado_visible: 'publicado_cambios' }), ['retirar']); // la versión aprobada sigue publicada
  assert.deepEqual(accionesArticulo({ estado_visible: 'retirado' }), ['publicar']);
  assert.deepEqual(accionesArticulo({ estado_visible: 'desactivado' }), []);               // decisión de MCP930
});

const OP = (o: Partial<OperacionPortal>): OperacionPortal => ({ id: 'o', referencia: 'R', pedido: 'P', fecha: '', estado: 'recibida', estado_pago: 'pendiente', venta_neta: 0, itbis: 0, total: 0, aporte: 0,
  colab_pago_declarado_at: null, colab_entrega_declarada_at: null, colab_cancelacion_solicitada_at: null, colab_reembolso_solicitado_at: null, colab_nota: null,
  comprador: { nombre: 'A', apellido: 'B', telefono: '', whatsapp: false, email: null }, liquidacion: null, lineas: [], ...o });

test('Mi Tienda: filtros de pedidos y avisos operativos permitidos', () => {
  assert.ok(enFiltro(OP({}), 'pago'));
  assert.ok(enFiltro(OP({ estado_pago: 'pagado', estado: 'en_proceso' }), 'entrega'));
  assert.ok(enFiltro(OP({ estado_pago: 'pagado', estado: 'entregada' }), 'completados'));
  assert.ok(enFiltro(OP({ estado: 'expirada' }), 'cancelados'));
  assert.ok(!enFiltro(OP({ estado: 'cancelada' }), 'pago'));
  assert.deepEqual(declaracionesPosibles(OP({})), ['pago', 'entrega', 'cancelacion']);
  assert.deepEqual(declaracionesPosibles(OP({ estado_pago: 'pagado' })), ['entrega', 'reembolso']);
  assert.deepEqual(declaracionesPosibles(OP({ colab_pago_declarado_at: 'x' })), ['entrega', 'cancelacion']);   // no se repite
  assert.deepEqual(declaracionesPosibles(OP({ estado: 'cancelada' })), []);
});

test('Mi Tienda: validación del artículo y datos sin ITBIS ni aporte', () => {
  const f = { nombre: 'Taza', descripcion: 'Cerámica', categoria_id: 'c1', precio: '500,5', descuento_pct: '' };
  assert.deepEqual(validarArticuloPortal(f, [{ talla: '', color: '', cantidad: '3', reservada: 0 }], false), {});
  const d = datosArticulo(f);
  assert.deepEqual(d, { nombre: 'Taza', descripcion: 'Cerámica', categoria_id: 'c1', precio: 500.5, descuento_pct: 0 });
  assert.ok(!('itbis_pct' in d) && !('aporte_pct' in d));
  const e = validarArticuloPortal({ ...f, nombre: ' ', precio: '-1', descuento_pct: '120' }, [{ talla: 'M', color: '', cantidad: '1', reservada: 2 }], true);
  assert.ok(e.nombre && e.precio && e.descuento_pct && /reservado/.test(e.otros ?? ''));
});

test('Mi Tienda: cambios de perfil (directos vs revisión, contra lo pendiente)', () => {
  const actual = { nombre_comercial: 'Taller', contacto_email: 'a@b.do', nombre_legal: 'Ana SRL', pais: 'DO', perfil_pendiente: { pais: 'HT' } };
  assert.deepEqual(cambiosPerfil(actual, { nombre_comercial: 'Taller Ana', contacto_email: 'a@b.do', nombre_legal: 'Ana SRL', pais: 'HT' }), { nombre_comercial: 'Taller Ana' });
  assert.deepEqual(cambiosPerfil(actual, { pais: 'LU' }), { pais: 'LU' });
});
