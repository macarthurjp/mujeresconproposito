import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accionesArticulo, cambiosPerfil, datosArticulo, declaracionesPosibles, enFiltro, informePortalCsv, lineasReembolsables, prepararReembolso, ordenPdfDeOperacion, validarArticuloPortal, type LiquidacionPortal, type OperacionPortal } from '../src/lib/mi-tienda.ts';

test('Mi Tienda: informe CSV incluye solo datos portal y neutraliza fórmulas', () => {
  const ops = [{ referencia: 'R-1', pedido: 'P-1', fecha: '2026-12-04', estado: 'entregada', estado_pago: 'pagado',
    lineas: [{ nombre: '=HYPERLINK("x")', sku: 'SKU-1', talla: '', color: 'Azul', cantidad: 1, precio_unitario: 100, descuento: 0, itbis: 18, total: 118, aporte_pct: 15, aporte: 15 }] } as OperacionPortal];
  const liqs = [{ id: 'l1', numero: 'L-1', estado: 'validada', aporte_neto: 15, preparada_at: '', saldo: { pendiente: 15 }, operaciones: ['R-1'], declarados: null } as LiquidacionPortal];
  const csv = informePortalCsv(ops, liqs);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /'\=HYPERLINK\(""x""\)/);
  assert.match(csv, /"L-1";"Validada · pendiente de pago";"15";"0";"15";"15"/);
  assert.match(csv, /"Entregado";"Pagado"/);                                   // estados con su texto, no el código
  assert.doesNotMatch(csv, /Reembolsos/);                                        // sin reembolsos, sin sección
});

test('Mi Tienda: el CSV incluye los reembolsos (por línea y en su sección) y el crédito descontado', () => {
  const ops = [{ referencia: 'R-2', pedido: 'P-2', fecha: '2026-12-06', estado: 'entregada', estado_pago: 'reembolsado_parcial',
    lineas: [{ nombre: 'Taza', sku: 'T-1', talla: '', color: '', cantidad: 3, cantidad_reembolsada: 1, reemb_total: 649, precio_unitario: 649, descuento: 0, itbis: 0, total: 1947, aporte_pct: 17, aporte: 330 }],
    reembolsos: [{ fecha: '2026-12-06', total: 649, aporte: 110, aporte_ya_liquidado: false, motivo: 'Taza rota en la entrega', referencia: 'TRF-1' }] } as OperacionPortal];
  const liqs = [{ id: 'l8', numero: 'L-8', estado: 'confirmada', aporte_bruto: 220, ajustes_aplicados: 67.5, aporte_neto: 152.5, preparada_at: '', saldo: { pendiente: 0 }, operaciones: ['R-2'], declarados: null } as LiquidacionPortal];
  const csv = informePortalCsv(ops, liqs);
  assert.match(csv, /"330";"1";"649"/);
  assert.match(csv, /"R-2";"P-2";"2026-12-06";"649";"110";"Reduce el aporte exigible";"Taza rota en la entrega";"TRF-1"/);
  assert.match(csv, /"L-8";"Liquidada";"220";"67.5";"152.5";"0"/);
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
  assert.deepEqual(declaracionesPosibles(OP({})), ['pago', 'cancelacion']);                     // la entrega, después del pago
  assert.deepEqual(declaracionesPosibles(OP({ estado_pago: 'pagado' })), ['entrega']);          // el reembolso se registra, no se solicita
  assert.deepEqual(declaracionesPosibles(OP({ estado_pago: 'pagado', estado: 'entregada' })), []);
  assert.deepEqual(declaracionesPosibles(OP({ colab_pago_declarado_at: 'x' })), ['pago', 'cancelacion']);   // aviso antiguo: aún puede confirmarlo
  assert.deepEqual(declaracionesPosibles(OP({ estado: 'cancelada' })), []);
});

test('Mi Tienda: reembolso registrado por la colaboradora (regla 2026-12-06)', () => {
  const L = (id: string, cantidad: number, cantidad_reembolsada = 0) => ({ id, cantidad, cantidad_reembolsada, nombre: `Art ${id}`, sku: '', talla: '', color: '', total: 100, aporte_pct: 20, aporte: 20 });
  const o = OP({ estado_pago: 'reembolsado_parcial', lineas: [L('a', 2, 1), L('b', 1, 1), L('c', 3)] });
  assert.deepEqual(lineasReembolsables(o).map((l) => [l.id, l.disponibles]), [['a', 1], ['c', 3]]);   // «b» ya está reembolsada
  assert.deepEqual(lineasReembolsables(OP({ lineas: [L('a', 1)] })), []);                              // sin pago confirmado: nada
  const ok = prepararReembolso(o, { a: '1', c: '0' }, true, 'La clienta devolvió el artículo', 'Transferencia 123');
  assert.deepEqual(ok, { lineas: [{ linea_id: 'a', cantidad: 1, tratamiento: 'devolucion_reponer' }] });
  assert.match((prepararReembolso(o, { a: '2' }, false, 'Motivo suficiente', 'Efectivo') as { error: string }).error, /máximo/);
  assert.match((prepararReembolso(o, { a: '1.5' }, false, 'Motivo suficiente', 'Efectivo') as { error: string }).error, /enteros/);
  assert.match((prepararReembolso(o, {}, false, 'Motivo suficiente', 'Efectivo') as { error: string }).error, /al menos una/);
  assert.match((prepararReembolso(o, { c: '1' }, false, 'Corto', 'Efectivo') as { error: string }).error, /10 caracteres/);
  assert.match((prepararReembolso(o, { c: '1' }, false, 'Motivo suficiente', ' ') as { error: string }).error, /devolviste/);
});

test('Mi Tienda: reembolso de una parte del precio (pruebas build 9)', () => {
  const L = (id: string, total: number, reemb_total = 0) => ({ id, cantidad: 1, cantidad_reembolsada: 0, reemb_total, nombre: `Art ${id}`, sku: '', talla: '', color: '', total, aporte_pct: 20, aporte: 20 });
  const o = OP({ estado_pago: 'pagado', lineas: [L('a', 100, 30), L('b', 50)] });
  assert.deepEqual(lineasReembolsables(o).map((l) => [l.id, l.pendiente]), [['a', 70], ['b', 50]]);
  const ok = prepararReembolso(o, { a: '20,50', b: '' }, true, 'Descuento por un defecto', 'Transferencia 1', 'importe');
  assert.deepEqual(ok, { lineas: [{ linea_id: 'a', importe: 20.5, tratamiento: 'sin_devolucion' }] });   // nunca repone existencias
  assert.match((prepararReembolso(o, { a: '70.01' }, false, 'Descuento por un defecto', 'Efectivo', 'importe') as { error: string }).error, /como máximo/);
  assert.match((prepararReembolso(o, { a: '1.234' }, false, 'Descuento por un defecto', 'Efectivo', 'importe') as { error: string }).error, /2 decimales/);
  assert.match((prepararReembolso(o, { a: '0' }, false, 'Descuento por un defecto', 'Efectivo', 'importe') as { error: string }).error, /al menos un artículo/);
});

test('Mi Tienda: validación del artículo y datos sin ITBIS ni aporte', () => {
  const f = { nombre: 'Taza', descripcion: 'Cerámica', categoria_id: 'c1', precio: '500,5', descuento_pct: '' };
  assert.deepEqual(validarArticuloPortal(f, [{ talla: '', color: '', cantidad: '3', reservada: 0 }], false), {});
  const d = datosArticulo(f);
  assert.deepEqual(d, { nombre: 'Taza', descripcion: 'Cerámica', categoria_id: 'c1', precio: 500.5, descuento_pct: 0, descuento_desde: null, descuento_hasta: null });
  assert.ok(!('itbis_pct' in d) && !('aporte_pct' in d));
  const e = validarArticuloPortal({ ...f, nombre: ' ', precio: '-1', descuento_pct: '120' }, [{ talla: 'M', color: '', cantidad: '1', reservada: 2 }], true);
  assert.ok(e.nombre && e.precio && e.descuento_pct && /reservado/.test(e.otros ?? ''));
});

test('Mi Tienda: cambios de perfil (directos vs revisión, contra lo pendiente)', () => {
  const actual = { nombre_comercial: 'Taller', contacto_email: 'a@b.do', nombre_legal: 'Ana SRL', pais: 'DO', perfil_pendiente: { pais: 'HT' } };
  assert.deepEqual(cambiosPerfil(actual, { nombre_comercial: 'Taller Ana', contacto_email: 'a@b.do', nombre_legal: 'Ana SRL', pais: 'HT' }), { nombre_comercial: 'Taller Ana' });
  assert.deepEqual(cambiosPerfil(actual, { pais: 'LU' }), { pais: 'LU' });
});

test('recibo PDF del colaborador: solo su parte, con códigos de producto y sin aporte solidario', async () => {
  const { orderHtml } = await import('../src/lib/tienda-pure.ts');
  const op = {
    id: 'op1', referencia: 'MCP-2026-000021-V0001', pedido: 'MCP-2026-000021', fecha: '2026-12-04T20:00:00Z', estado: 'recibida', estado_pago: 'pendiente',
    venta_neta: 1710, itbis: 307.8, total: 2017.8, aporte: 342, colab_pago_declarado_at: null, colab_entrega_declarada_at: null,
    colab_cancelacion_solicitada_at: null, colab_reembolso_solicitado_at: null, colab_nota: null,
    comprador: { nombre: 'Prueba', apellido: 'Aviso', telefono: '+18095579001', whatsapp: true, email: null }, liquidacion: null,
    lineas: [{ nombre: 'Camiseta «Comunidad MCP930»', sku: 'C0001-2612041200', talla: 'M', color: 'Azul marino', cantidad: 2, precio_unitario: 950, descuento: 190, itbis: 307.8, total: 2017.8, aporte_pct: 20, aporte: 342 }],
  } as OperacionPortal;
  const pdf = ordenPdfDeOperacion(op);
  assert.equal(pdf.numero, 'MCP-2026-000021');
  assert.equal(pdf.subtotal, 1900); assert.equal(pdf.descuento_total, 190); assert.equal(pdf.total, 2017.8);
  const html = orderHtml(pdf, null);
  assert.match(html, /MCP-2026-000021/);
  assert.match(html, /C0001-2612041200/);                       // código del producto
  assert.match(html, /2,017\.80/);
  assert.doesNotMatch(html, /[Aa]porte/);                        // el recibo para el comprador nunca muestra el aporte solidario
  assert.match(html, /Contacto: mcp930\.org</);                 // sin correo ni teléfono configurados: el sitio una sola vez
  assert.doesNotMatch(html, /mcp930\.org · mcp930\.org/);
  assert.match(orderHtml(pdf, { simbolo: 'RD$', contacto_email: 'tienda@mcp930.org', contacto_telefono: null }), /Contacto: tienda@mcp930\.org · mcp930\.org</);
});

test('PDF con reembolsos: total del pedido, cada reembolso y total final (portal y administración)', async () => {
  const { orderHtml, reembolsosPdf } = await import('../src/lib/tienda-pure.ts');
  const L = { nombre: 'Vela', sku: 'V1', talla: '', color: '', cantidad: 2, precio_unitario: 531, descuento: 0, itbis: 162, total: 1062, aporte_pct: 15, aporte: 135, id: 'l1', cantidad_reembolsada: 1 };
  const op = { id: 'op', referencia: 'MCP-2026-000024-V0001', pedido: 'MCP-2026-000024', fecha: '2026-12-06T18:00:00Z', estado: 'entregada', estado_pago: 'reembolsado_parcial',
    venta_neta: 900, itbis: 162, total: 1062, aporte: 135, colab_pago_declarado_at: null, colab_entrega_declarada_at: null, colab_cancelacion_solicitada_at: null,
    colab_reembolso_solicitado_at: null, colab_nota: null, comprador: { nombre: 'Ana', apellido: 'P', telefono: '+18095550188', whatsapp: true, email: null }, liquidacion: null,
    lineas: [L], reembolsos: [{ fecha: '2026-12-06', total: 531, aporte: 67.5, aporte_ya_liquidado: true, motivo: 'Vidrio rajado (interno)', referencia: 'BHD 1' }] } as OperacionPortal;
  const html = orderHtml(ordenPdfDeOperacion(op), null);
  assert.match(html, /Total del pedido<\/span><span>RD\$ 1,062\.00/);
  assert.match(html, /Reembolsado · 6 dic 2026<\/span><span>- RD\$ 531\.00/);
  assert.match(html, /Total final<\/span><span>RD\$ 531\.00/);
  assert.doesNotMatch(html, /Total a pagar|Vidrio rajado|BHD 1|[Aa]porte/);   // ni motivo ni referencia interna ni aporte en el recibo
  // Administración: los reembolsos llegan por operación.
  assert.deepEqual(reembolsosPdf({ total: 3000, operaciones: [{ referencia: 'A', total: 1000, reembolsos: [{ fecha: '2026-12-02', total: 100 }] }, { referencia: 'B', total: 2000, reembolsos: [{ fecha: '2026-12-01', total: 250.5 }] }] }),
    { lista: [{ fecha: '2026-12-01', total: 250.5, aporte: 0 }, { fecha: '2026-12-02', total: 100, aporte: 0 }], reembolsado: 350.5, aporteReembolsado: 0, final: 2649.5 });
  // PDF interno: el aporte se muestra ya descontado lo reembolsado.
  const interno = orderHtml({ ...ordenPdfDeOperacion(op), aporte_total: 637.5, reembolsos: [{ fecha: '2026-12-06', total: 2124, aporte: 450 }] }, null, true);
  assert.match(interno, /Aporte a la comunidad \(tras reembolsos\)<\/span><span>RD\$ 187\.50/);
  assert.match(orderHtml(ordenPdfDeOperacion({ ...op, reembolsos: [] }), null), /Total a pagar/);   // sin reembolsos: como siempre
});

test('Mi Tienda: un aviso abre su operación con la referencia o el número de pedido, en el título o en el cuerpo', async () => {
  const { operacionDeAviso } = await import('../src/lib/mi-tienda.ts');
  const ops = [{ referencia: 'MCP-2026-000024-V0001', pedido: 'MCP-2026-000024' }, { referencia: 'MCP-2026-000021-V0001', pedido: 'MCP-2026-000021' }];
  assert.equal(operacionDeAviso(ops, null, 'MCP-2026-000024-V0001')?.pedido, 'MCP-2026-000024');   // «Pedido entregado · MCP-…-V0001» (antes: no encontrado)
  assert.equal(operacionDeAviso(ops, 'MCP-2026-000021-V0001', 'MCP-2026-000021')?.pedido, 'MCP-2026-000021');
  assert.equal(operacionDeAviso(ops, 'MCP-2026-000024', null)?.referencia, 'MCP-2026-000024-V0001');
  assert.equal(operacionDeAviso(ops, null, 'MCP‑2026‑000021')?.referencia, 'MCP-2026-000021-V0001');   // guiones no separables del aviso
  assert.equal(operacionDeAviso(ops, 'MCP-2026-999999', ''), null);
});

test('Mi Tienda: fechas del descuento (validación y datos)', () => {
  const base = { nombre: 'Taza', descripcion: 'Cerámica', categoria_id: 'c1', precio: '500', descuento_pct: '10' };
  const inv = [{ talla: '', color: '', cantidad: '3', reservada: 0 }];
  assert.ok(validarArticuloPortal({ ...base, descuento_desde: '2026-12-20', descuento_hasta: '2026-12-10' }, inv, false).descuento_hasta);
  assert.equal(validarArticuloPortal({ ...base, descuento_desde: '2026-12-10', descuento_hasta: '2026-12-10' }, inv, false).descuento_hasta, undefined);
  const d = datosArticulo({ ...base, descuento_desde: '2026-12-10', descuento_hasta: '' });
  assert.equal(d.descuento_desde, '2026-12-10'); assert.equal(d.descuento_hasta, null);
  // Sin descuento no se guardan fechas.
  const z = datosArticulo({ ...base, descuento_pct: '0', descuento_desde: '2026-12-10', descuento_hasta: '2026-12-31' });
  assert.equal(z.descuento_desde, null); assert.equal(z.descuento_hasta, null);
});

import { promosDelArticulo, tituloPromo, validarPromocion, type PromocionPortal } from '../src/lib/mi-tienda.ts';
test('promociones del colaborador: alcance, títulos y validación', () => {
  const pr = (o: Partial<PromocionPortal>): PromocionPortal => ({ id: 'p', categoria_id: null, categoria: null, descuento_pct: 10, descuento_desde: null, descuento_hasta: null, vigente: 10, articulos: 3, ...o });
  const todas = pr({ id: 'a' }); const hogar = pr({ id: 'b', categoria_id: 'h', categoria: 'Hogar' });
  assert.deepEqual(promosDelArticulo([todas, hogar], 'h').map((p) => p.id), ['a', 'b']);
  assert.deepEqual(promosDelArticulo([todas, hogar], 'x').map((p) => p.id), ['a']);
  assert.equal(tituloPromo(hogar), 'Tu promoción en «Hogar»');
  assert.equal(tituloPromo(todas, 'colaborador'), 'La promoción del colaborador para todos sus artículos');
  assert.deepEqual(validarPromocion({ categoria_id: null, pct: '15', desde: '', hasta: '' }, []), {});
  assert.ok(validarPromocion({ categoria_id: null, pct: '0', desde: '', hasta: '' }, []).pct);
  assert.ok(validarPromocion({ categoria_id: null, pct: '12.345', desde: '', hasta: '' }, []).pct);
  assert.ok(validarPromocion({ categoria_id: 'h', pct: '10', desde: '2026-12-20', hasta: '2026-12-10' }, []).hasta);
  assert.ok(validarPromocion({ categoria_id: 'h', pct: '10', desde: '', hasta: '' }, ['h']).alcance);
});

test('Mi Tienda: validación de contraseña y correo de acceso como en la web', async () => {
  const { errorClaveNueva, errorCorreoNuevo } = await import('../src/lib/mi-tienda.ts');
  const { errorEmail } = await import('../src/lib/tienda-form.ts');
  assert.equal(errorClaveNueva('corta', 'corta'), 'Usa al menos 8 caracteres.');
  assert.equal(errorClaveNueva('x'.repeat(73), 'x'.repeat(73)), 'Usa como máximo 72 caracteres.');
  assert.equal(errorClaveNueva('segura123', 'segura124'), 'Las contraseñas no coinciden.');
  assert.equal(errorClaveNueva('segura123', 'segura123'), '');
  assert.equal(errorCorreoNuevo('', 'a@b.com', errorEmail), 'Este campo es obligatorio.');
  assert.equal(errorCorreoNuevo('no-es-correo', 'a@b.com', errorEmail), 'Introduce una dirección de correo electrónico válida.');
  assert.equal(errorCorreoNuevo(' A@B.com ', 'a@b.com', errorEmail), 'Ese ya es tu correo de acceso.');
  assert.equal(errorCorreoNuevo('nuevo@b.com', 'a@b.com', errorEmail), '');
});
