// Pruebas unitarias de la lógica de la tienda en la app: node --test --experimental-strip-types tests/tienda-pure.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { calcLine, money, orderHtml, precioConDescuento, whatsappNumber, whatsappUrl } from '../src/lib/tienda-pure.ts';

test('ejemplo del requerimiento: 2 × 1000, 10 % desc., 18 % ITBIS', () => {
  const l = calcLine({ precio: 1000, descuento_pct: 10, itbis_pct: 18 }, 2);
  assert.deepEqual(l, { subtotal: 2000, descuento: 200, neta: 1800, itbis: 324, total: 2124 });
});

test('mismo redondeo que el servidor (999.99 × 1 con 12.5 % y 7 %)', () => {
  const l = calcLine({ precio: 333.33, descuento_pct: 12.5, itbis_pct: 7 }, 3);
  assert.equal(l.subtotal, 999.99); assert.equal(l.descuento, 125); assert.equal(l.neta, 874.99); assert.equal(l.itbis, 61.25); assert.equal(l.total, 936.24);
});

test('sin descuento ni impuesto y cantidades grandes no pierden centavos', () => {
  assert.equal(calcLine({ precio: 0.1, descuento_pct: 0, itbis_pct: 0 }, 3).total, 0.3);
  assert.equal(calcLine({ precio: 19.99, descuento_pct: 0, itbis_pct: 18 }, 50).total, 1179.41);
});

test('precio con descuento y formato de dinero', () => {
  assert.equal(precioConDescuento({ precio: 1000, descuento_pct: 10 }), 900);
  assert.equal(money(1234567.5, { simbolo: 'RD$' }), 'RD$ 1,234,567.50');
  assert.equal(money(-360, { simbolo: 'RD$' }), '-RD$ 360.00');
});

test('WhatsApp: normaliza teléfonos y arma el mensaje exacto', () => {
  assert.equal(whatsappNumber('+1 (809) 555-0100'), '18095550100');
  assert.equal(whatsappNumber('809 555 0100'), '18095550100');           // dominicano sin prefijo
  assert.equal(whatsappNumber('00 34 600 111 222'), '34600111222');
  assert.equal(whatsappNumber('123'), '');
  const url = whatsappUrl('Ana', 'MCP-2026-000123', '+1 809 555 0100') as string;
  assert.ok(url.startsWith('https://wa.me/18095550100?text='));
  assert.equal(decodeURIComponent(url.split('text=')[1]),
    'Hola, Ana. Te contactamos de Mujeres con Propósito en relación con tu orden MCP-2026-000123 de nuestra Tienda Solidaria. Nos gustaría coordinar contigo la forma de pago y entrega. Muchas gracias por apoyar nuestra comunidad.');
  assert.equal(whatsappUrl('Ana', 'X', 'abc'), null);
});

const orden = {
  numero: 'MCP-2026-000001', fecha: '2026-12-02T10:00:00Z', estado: 'recibida', estado_pago: 'pendiente', moneda: 'DOP',
  comprador: { nombre: '<script>alert(1)</script>', apellido: 'Pérez', email: null, telefono: '+1 809 555 0100', whatsapp: true },
  observaciones: '<img src=x onerror=alert(1)>', subtotal: 2000, descuento_total: 200, itbis_total: 324, total: 2124,
  lineas: [{ nombre: 'Camiseta "A" & <b>', sku: 'CAM', talla: 'M', color: 'Blanco', cantidad: 2, precio_unitario: 1000, descuento: 200, itbis: 324, total: 2124 }],
};

test('el PDF/HTML de la orden escapa el contenido, avisa que no es factura ni pago y oculta el aporte al comprador', () => {
  const html = orderHtml({ ...orden, aporte_total: 360 } as never, { simbolo: 'RD$', contacto_email: null, contacto_telefono: null });
  assert.ok(!html.includes('<script>')); assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes('&lt;script&gt;')); assert.ok(html.includes('&quot;A&quot; &amp; &lt;b&gt;'));
  assert.ok(html.includes('no constituye una factura fiscal ni un comprobante de pago'));
  assert.ok(!html.includes('Aporte a la comunidad'));
  assert.ok(orderHtml({ ...orden, aporte_total: 360 } as never, null, true).includes('Aporte a la comunidad'));
});

import { accionesOrden as acc, restante as resta } from '../src/lib/tienda-pure.ts';

test('reservas: tiempo restante legible y "vencida"', () => {
  const ahora = Date.UTC(2026, 11, 2, 12, 0, 0);
  assert.equal(resta(new Date(ahora + 5 * 3600000 + 30 * 60000).toISOString(), ahora), '5 h 30 min');
  assert.equal(resta(new Date(ahora + 71 * 3600000).toISOString(), ahora), '2 d 23 h');
  assert.equal(resta(new Date(ahora - 1000).toISOString(), ahora), 'vencida');
});
test('acciones de orden: prórroga solo con permiso, reserva viva y futura; expirada sin acciones de cobro', () => {
  const ahora = Date.UTC(2026, 11, 2, 12, 0, 0);
  const all = () => true;
  const viva = { estado: 'recibida', estado_pago: 'pendiente', reserva_vence_at: new Date(ahora + 3600000).toISOString() };
  assert.equal(acc(viva, all, ahora).prorrogar, true);
  assert.equal(acc(viva, (a) => a !== 'status', ahora).prorrogar, false);
  assert.equal(acc({ ...viva, reserva_vence_at: new Date(ahora - 1).toISOString() }, all, ahora).prorrogar, false);
  assert.equal(acc({ ...viva, estado_pago: 'pagado' }, all, ahora).prorrogar, false);
  const exp = acc({ estado: 'expirada', estado_pago: 'pendiente', reserva_vence_at: new Date(ahora - 1).toISOString() }, all, ahora);
  assert.deepEqual(Object.values(exp).filter(Boolean), []);
  const pagada = acc({ estado: 'recibida', estado_pago: 'pagado' }, all, ahora);
  assert.equal(pagada.confirmarPago, false); assert.equal(pagada.cancelar, false); assert.equal(pagada.entregar, true);
  assert.equal('reembolsar' in pagada, false);   // RC6: el reembolso no es una acción de estado; tiene su propia hoja (ReembolsoAdmin)
  const soloLeer = acc(viva, () => false, ahora);
  assert.deepEqual(Object.values(soloLeer).filter(Boolean), []);
});

import { accionesOperacion, agruparPorVendedor, gruposOrden } from '../src/lib/tienda-pure.ts';

test('RC6: el carrito se agrupa por colaborador con su total (orden alfabético)', () => {
  const A = { id: 'vd1', codigo: 'V0001', nombre: 'Taller Ana' }, B = { id: 'vd2', codigo: 'V0002', nombre: 'Cerámica Luz' };
  const g = agruparPorVendedor([{ a: { vendedor: A }, calc: { total: 10.1 } }, { a: { vendedor: B }, calc: { total: 5 } }, { a: { vendedor: A }, calc: { total: 0.2 } }]);
  assert.deepEqual(g.map((x) => [x.nombre, x.lineas.length, x.total]), [['Cerámica Luz', 1, 5], ['Taller Ana', 2, 10.3]]);
});

const multi = { ...orden, comprador: { ...orden.comprador, nombre: 'Ana' }, observaciones: null,
  lineas: [{ ...orden.lineas[0], operacion: 'MCP-2026-000001-V0002', vendedor: 'Taller B' }, { ...orden.lineas[0], nombre: 'Taza', operacion: 'MCP-2026-000001-V0001', vendedor: 'Taller A' }],
  operaciones: [{ referencia: 'MCP-2026-000001-V0002', vendedor: 'Taller B', instrucciones_pago: 'Cuenta <B>', telefono: '+1 809 222 0000', total: 2124 },
    { referencia: 'MCP-2026-000001-V0001', vendedor: 'Taller A', instrucciones_pago: null, telefono: null, total: 2124 }] };

test('RC6: grupos de la orden por operación (forma pública y administrativa)', () => {
  assert.deepEqual(gruposOrden(multi as never).map((g) => [g.op?.nombre, g.lineas.length]), [['Taller A', 1], ['Taller B', 1]]);
  const adm = { lineas: [{ ...orden.lineas[0], orden_vendedor_id: 'x' }], operaciones: [{ id: 'x', referencia: 'R-V0001', vendedor_nombre: 'Taller A', total: 1 }] };
  assert.equal(gruposOrden(adm as never)[0].op?.nombre, 'Taller A');
  assert.equal(gruposOrden({ lineas: orden.lineas } as never)[0].op, null);
});

test('RC6: el PDF con dos colaboradores muestra secciones, importe e instrucciones escapadas; el comprador nunca ve el aporte', () => {
  const html = orderHtml({ ...multi, aporte_total: 300 } as never, null);
  assert.ok(html.indexOf('Taller A') < html.indexOf('Taller B'));
  assert.ok(html.includes('Importe de este colaborador')); assert.ok(html.includes('Cómo pagar: Cuenta &lt;B&gt;'));
  assert.ok(html.includes('Cada colaborador coordinará contigo'));
  assert.ok(!/aporte/i.test(html));
  const interno = orderHtml({ ...multi, aporte_total: 300, operaciones: multi.operaciones.map((o) => ({ ...o, aporte: 150 })) } as never, null, true);
  assert.ok(interno.includes('Aporte de la operación')); assert.ok(!interno.includes('Cómo pagar'));
});

test('RC6: acciones por operación (pago, entrega, cancelación) según su propio estado', () => {
  const all = () => true;
  assert.deepEqual(accionesOperacion({ estado: 'recibida', estado_pago: 'pendiente' }, all), { enProceso: true, confirmarPago: true, completar: false, entregar: false, cancelar: true });
  assert.deepEqual(accionesOperacion({ estado: 'en_proceso', estado_pago: 'reembolsado_parcial' }, all), { enProceso: false, confirmarPago: false, completar: true, entregar: true, cancelar: false });
  assert.deepEqual(Object.values(accionesOperacion({ estado: 'expirada', estado_pago: 'pendiente' }, all)).filter(Boolean), []);
  assert.deepEqual(Object.values(accionesOperacion({ estado: 'entregada', estado_pago: 'pagado' }, all)).filter(Boolean), []);
  assert.deepEqual(Object.values(accionesOperacion({ estado: 'recibida', estado_pago: 'pendiente' }, () => false)).filter(Boolean), []);
});

// DEF-02 (2026-12-11): códigos copiados desde la app (guion U+2011), WhatsApp, PDF o documentos con guiones Unicode,
// espacios especiales o caracteres invisibles deben encontrarse igual que si se escribieran con «-».
import { textoBusqueda } from '../src/lib/tienda-pure.ts';
import { sinCortes } from '../src/lib/avisos-tienda.ts';
import { filtrarArticulos } from '../src/lib/tienda-articulos.ts';

test('DEF-02: textoBusqueda convierte guiones Unicode y espacios especiales', () => {
  const casos: [string, string][] = [
    ['MCP‑2026‑000027', 'MCP-2026-000027'],      // confirmación de pedido en la app (sinCortes)
    ['MCP‐2026–000027', 'MCP-2026-000027'],      // guion y semirraya
    ['MCP—2026−000027', 'MCP-2026-000027'],      // raya y signo menos
    ['LIQ－V0001﹣000008', 'LIQ-V0001-000008'],    // guiones de ancho completo y pequeño
    ['​ MCP 2026-000027  ', 'MCP 2026-000027'], // invisibles y espacios especiales (WhatsApp)
    ['  Taza   de cerámica ', 'Taza de cerámica'],
    ['', ''],
  ];
  for (const [entrada, esperado] of casos) assert.equal(textoBusqueda(entrada), esperado, JSON.stringify(entrada));
  assert.equal(textoBusqueda(null), '');
});

test('DEF-02: lo que muestra la app (sinCortes) vuelve a ser el código original al buscar', () => {
  for (const c of ['MCP-2026-000027', 'LIQ-V0001-000008', 'V0001-000012']) {
    assert.notEqual(sinCortes(c), c);                       // se muestra con U+2011
    assert.equal(textoBusqueda(sinCortes(c)), c);           // y se busca como el original
  }
});

test('DEF-02: el buscador de artículos encuentra un SKU copiado con guiones Unicode', () => {
  const filas = [{ nombre: 'Taza', sku: 'TZ-001-AZ', categoria_id: null, estado: 'publicado', usa_variantes: false, tienda_variantes: [] },
    { nombre: 'Gorra', sku: 'GR-002', categoria_id: null, estado: 'publicado', usa_variantes: false, tienda_variantes: [] }];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = filtrarArticulos(filas as any, { texto: 'tz‑001‑az' });
  assert.deepEqual(r.map((a) => a.sku), ['TZ-001-AZ']);
});

import { errorFechasDescuento, estadoDescuento, hoyTienda, textoVigencia } from '../src/lib/tienda-pure.ts';
test('descuento con fechas: estado, texto y «hoy» en hora de RD', () => {
  const hoy = '2026-12-13';
  assert.equal(estadoDescuento(0, null, null, hoy), 'sin');
  assert.equal(estadoDescuento(10, null, null, hoy), 'vigente');
  assert.equal(estadoDescuento(10, '2026-12-14', null, hoy), 'programado');
  assert.equal(estadoDescuento(10, '2026-12-01', '2026-12-12', hoy), 'vencido');
  assert.equal(estadoDescuento(10, '2026-12-13', '2026-12-13', hoy), 'vigente');   // días completos, ambos incluidos
  assert.equal(textoVigencia('2026-12-15', '2026-12-31', hoy), 'Del 15 dic al 31 dic');
  assert.equal(textoVigencia(null, '2027-01-06', hoy), 'Hasta el 6 ene 2027');
  assert.equal(textoVigencia('2026-12-15', null, hoy), 'Desde el 15 dic');
  assert.equal(textoVigencia(null, null, hoy), '');
  assert.ok(errorFechasDescuento('2026-12-20', '2026-12-10'));
  assert.equal(errorFechasDescuento('2026-12-10', null), null);
  // 02:00 UTC del 14 = 22:00 del 13 en Santo Domingo (UTC−4).
  assert.equal(hoyTienda(new Date('2026-12-14T02:00:00Z')), '2026-12-13');
  assert.equal(hoyTienda(new Date('2026-12-14T05:00:00Z')), '2026-12-14');
});

test('orderHtml: agradecimiento y logo de Mujeres con Propósito al pie', async () => {
  const { LOGO_PDF } = await import('../src/lib/logo-pdf.ts');
  const o = { numero: 'MCP-2026-000001', fecha: '2026-12-13T12:00:00Z', comprador: { nombre: 'Ana', apellido: 'Pérez', telefono: '+1 809 555 0101', whatsapp: false, email: null },
    lineas: [], subtotal: 0, descuento_total: 0, itbis_total: 0, total: 0, observaciones: null } as unknown as Parameters<typeof orderHtml>[0];
  const h = orderHtml(o, null);
  assert.ok(h.includes('¡Muchas gracias por tu compra!'));
  assert.ok(h.includes('cada compra es también un apoyo a la comunidad'));
  assert.ok(h.indexOf(LOGO_PDF) > h.indexOf('¡Muchas gracias'));
});

test('conAgotado: publicado sin existencias en ninguna variante → agotado; con alguna existencia o sin variantes, no', async () => {
  const { conAgotado } = await import('../src/lib/tienda-pure.ts');
  const v = (disponible: number) => ({ id: 'v', talla: '', color: 'X', disponible });
  assert.equal(conAgotado({ agotado: false, variantes: [v(0), v(0)] }).agotado, true);
  assert.equal(conAgotado({ agotado: false, variantes: [v(0), v(3)] }).agotado, false);
  assert.equal(conAgotado({ agotado: false, variantes: [] }).agotado, false);
  assert.equal(conAgotado({ agotado: true, variantes: [v(5)] }).agotado, true);   // estado manual «Agotado» se respeta
});

test('existencias: avisos claros según lo que ya está en el carrito', async () => {
  const { avisoExistencias, pistaExistencias } = await import('../src/lib/tienda-pure.ts');
  assert.equal(avisoExistencias(5, 0, 2), null);
  assert.deepEqual(avisoExistencias(1, 1, 1), { titulo: 'Ya está todo en tu carrito', texto: 'Solo hay 1 unidad de esta opción y ya está en tu carrito.', enCarrito: true });
  assert.deepEqual(avisoExistencias(3, 3, 1), { titulo: 'Ya está todo en tu carrito', texto: 'Solo hay 3 unidades de esta opción y ya están en tu carrito.', enCarrito: true });
  assert.deepEqual(avisoExistencias(3, 1, 3), { titulo: 'Solo puedes añadir 2 unidades más', texto: 'Hay 3 unidades de esta opción y una ya está en tu carrito.', enCarrito: true });
  assert.equal(avisoExistencias(0, 0, 1)?.titulo, 'Agotado');
  assert.equal(pistaExistencias(1, 1), 'Todas las disponibles ya están en tu carrito');
  assert.equal(pistaExistencias(10, 2), '8 disponibles');
  assert.equal(pistaExistencias(4, 2), '¡Solo quedan 2!');
});
