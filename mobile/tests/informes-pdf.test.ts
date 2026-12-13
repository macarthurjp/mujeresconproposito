// Pruebas de los PDF generados en el teléfono: constancia de aportes, informe de aportes, pie con logo y agradecimiento.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { constanciaHtml, fechaDoc, informeAportesHtml, periodoRapido, textoConstancia, totalesInforme, type Constancia, type InformeAportes } from '../src/lib/informes-pdf.ts';
import { LOGO_PDF } from '../src/lib/logo-pdf.ts';

const C: Constancia = {
  numero: 'LIQ-V0003-000020', moneda: 'DOP', colaborador: 'Librería <Fe> y Vida', codigo: 'V0003', periodo_desde: '2026-12-01', periodo_hasta: '2026-12-31',
  fecha_cierre: '2026-12-13', aporte_bruto: 600, creditos: 100, aporte_neto: 500, recibido: 500,
  ventas: [{ referencia: 'MCP-2026-000012-V0003', fecha: '2026-12-04', aporte: 283.5 }], pagos: [{ fecha: '2026-12-13', importe: 500, moneda: 'DOP', metodo: 'transferencia' }],
};
const I: InformeAportes = { desde: '2026-12-01', hasta: '2026-12-31', moneda: 'DOP', tiendas: [
  { id: 'a', codigo: 'V0001', tienda: 'Costura Esperanza', activo: true, ventas_n: 6, ventas: 8973.9, reembolsado: 2478, aporte_reembolsado: 397.5, aporte: 1566, pagado: 1174, pendiente: 392, por_cobrar: 0, en_preparacion: 0, sin_liquidar: 392, credito_hoy: 0 },
  { id: 'b', codigo: 'V0002', tienda: 'Taller Manos Unidas', activo: true, ventas_n: 5, ventas: 8578.01, reembolsado: 2124, aporte_reembolsado: 450, aporte: 1899.88, pagado: 0, pendiente: 1899.88, por_cobrar: 947.38, en_preparacion: 0, sin_liquidar: 952.5, credito_hoy: 0 },
] };

test('fechaDoc: dd/mm/aaaa; vacío → guion', () => {
  assert.equal(fechaDoc('2026-12-01'), '01/12/2026');
  assert.equal(fechaDoc(null), '—');
});

test('constancia: texto con colaborador, periodo e importe; HTML escapado; logo al pie', () => {
  assert.match(textoConstancia(C), /del 01\/12\/2026 al 31\/12\/2026, por un importe de RD\$ 500\.00/);
  const h = constanciaHtml(C);
  assert.ok(h.includes('Librería &lt;Fe&gt; y Vida') && !h.includes('<Fe>'));
  assert.ok(h.includes(LOGO_PDF));
  assert.ok(!/vendedor/i.test(h));
});

test('informe: totales sumados por tienda y aporte = pagado + pendiente', () => {
  const t = totalesInforme(I);
  assert.equal(t.aporte, 3465.88); assert.equal(t.pagado, 1174); assert.equal(t.pendiente, 2291.88);
  assert.equal(t.aporte, Math.round((t.pagado + t.pendiente) * 100) / 100);
  const h = informeAportesHtml(I, 'Todas las tiendas');
  assert.ok(h.includes('Costura Esperanza') && h.includes('Taller Manos Unidas') && h.includes('Total'));
  assert.ok(h.includes(LOGO_PDF));
});

test('periodos rápidos: mes, mes anterior (cruce de año), trimestre y año', () => {
  const hoy = new Date(2026, 0, 15);
  assert.deepEqual(periodoRapido('mes', hoy), { desde: '2026-01-01', hasta: '2026-01-31' });
  assert.deepEqual(periodoRapido('mes_anterior', hoy), { desde: '2025-12-01', hasta: '2025-12-31' });
  assert.deepEqual(periodoRapido('trimestre', hoy), { desde: '2025-11-01', hasta: '2026-01-31' });
  assert.deepEqual(periodoRapido('anio', hoy), { desde: '2026-01-01', hasta: '2026-12-31' });
});
