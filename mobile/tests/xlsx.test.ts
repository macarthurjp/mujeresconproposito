// Escritor .xlsx de la app e informes exportables (misma definición que la web).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { celdaSegura, columna, crc32, libroXlsx, nombreHoja } from '../src/lib/xlsx.ts';
import { hojaInforme, INFORMES, nombreInforme } from '../src/lib/informes-tienda.ts';

test('xlsx: CRC-32, columnas y nombres de hoja', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  assert.deepEqual([0, 25, 26, 51, 52, 701, 702].map(columna), ['A', 'Z', 'AA', 'AZ', 'BA', 'ZZ', 'AAA']);
  assert.equal(nombreHoja('Por colaborador [saldos]: 2026/12'), 'Por colaborador  saldos   2026');
  assert.equal(celdaSegura('=SUM(A1)'), "'=SUM(A1)"); assert.equal(celdaSegura('-5'), "'-5"); assert.equal(celdaSegura('Blusa'), 'Blusa');
});

test('xlsx: ZIP válido con las 6 partes y textos escapados', () => {
  const b = libroXlsx('Pedidos', ['Pedido', 'Total'], [['P-1 <&>', 1062.5], ['=HYPERLINK("x")', null]]);
  const dv = new DataView(b.buffer);
  assert.equal(dv.getUint32(0, true), 0x04034b50);
  assert.equal(dv.getUint32(b.length - 22, true), 0x06054b50);
  assert.equal(dv.getUint16(b.length - 22 + 10, true), 6);
  const txt = new TextDecoder().decode(b);
  assert.match(txt, /P-1 &lt;&amp;&gt;/); assert.match(txt, /'=HYPERLINK\(&quot;x&quot;\)/); assert.match(txt, /<v>1062.5<\/v>/);
});

test('informes: importes como números, estados con texto, sin «vendedores» en el nombre del fichero', () => {
  const h = hojaInforme('operaciones', [{ referencia: 'OP-1', estado: 'entregada', estado_pago: 'pendiente', total: '1062.00', aporte: null, entregada_at: null }]);
  assert.equal(h.titulo, 'Operaciones por colaborador');
  assert.equal(h.cabecera.length, INFORMES.operaciones.cols.length);
  assert.equal(h.filas[0][0], 'OP-1'); assert.equal(h.filas[0][4], 'Entregada'); assert.equal(h.filas[0][5], 'Pago por recibir'); assert.equal(h.filas[0][7], 1062); assert.equal(h.filas[0][9], null);
  assert.equal(hojaInforme('vendedores', [{ activo: true }]).filas[0][2], 'Sí');
  assert.equal(nombreInforme('vendedores', '2026-12-13'), 'tienda-solidaria-colaboradores-2026-12-13');
  assert.equal(nombreInforme('pedidos', '2026-12-13'), 'tienda-solidaria-2026-12-13');
});
