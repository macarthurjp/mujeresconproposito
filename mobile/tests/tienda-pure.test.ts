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
  assert.equal(pagada.confirmarPago, false); assert.equal(pagada.cancelar, false); assert.equal(pagada.reembolsar, true); assert.equal(pagada.entregar, true);
  const soloLeer = acc(viva, () => false, ahora);
  assert.deepEqual(Object.values(soloLeer).filter(Boolean), []);
});
