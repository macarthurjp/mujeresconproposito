// RC8-03 · Gestión financiera en la app: mismas reglas de presentación que la web (doble validación y permisos efectivos).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accionesAjuste, accionesCobro, accionesLiquidacion, importeValido, whatsappVendedor, type Liquidacion } from '../src/lib/tienda-gestion.ts';

const todo = () => true, nada = () => false;
const L = (x: Partial<Liquidacion> = {}): Liquidacion => ({ id: 'l', numero: 'LIQ-1', estado: 'preparada', aporte_neto: 100, preparada_por: 'A', saldo: { esperado: 100, pendiente: 100 }, cobros: [], regularizaciones: [], ...x });

test('quien prepara no valida ni cierra (aunque tenga todos los permisos); otra persona sí', () => {
  assert.equal(accionesLiquidacion(L(), 'A', todo).validar, false);
  assert.equal(accionesLiquidacion(L(), 'A', todo).esMia, true);
  assert.equal(accionesLiquidacion(L(), 'B', todo).validar, true);
  const cubierta = L({ estado: 'conciliada_parcial', saldo: { esperado: 100, pendiente: 0, elegible_cierre: true } });
  assert.equal(accionesLiquidacion(cubierta, 'A', todo).cerrar, false);
  assert.equal(accionesLiquidacion(cubierta, 'B', todo).cerrar, true);
  assert.equal(accionesLiquidacion({ ...cubierta, saldo: { esperado: 100, pendiente: 10, elegible_cierre: false } }, 'B', todo).cerrar, false);
  // Cubierta: ya no se ofrece registrar otro cobro (solo crearía un exceso); con pendiente, sí.
  assert.equal(accionesLiquidacion(cubierta, 'B', todo).registrarCobro, false);
  assert.equal(accionesLiquidacion({ ...cubierta, saldo: { esperado: 100, pendiente: 10, elegible_cierre: false } }, 'B', todo).registrarCobro, true);
  // Con exceso sin tratar (pendiente 0, aún no cerrable) tampoco.
  assert.equal(accionesLiquidacion({ ...cubierta, saldo: { esperado: 100, pendiente: 0, elegible_cierre: false } }, 'B', todo).registrarCobro, false);
});

test('sin permisos financieros no hay acciones; reenviada: tampoco valida quien reenvió', () => {
  const a = accionesLiquidacion(L({ estado: 'validada' }), 'B', nada);
  assert.deepEqual([a.validar, a.registrarCobro, a.cerrar, a.descartar, a.proponerAjuste], [false, false, false, false, false]);
  assert.equal(accionesLiquidacion(L({ reenviada_por: 'B' }), 'B', todo).validar, false);
});

test('cobro: quien lo registró no lo valida; sin justificante no se valida', () => {
  const l = L({ estado: 'validada' });
  const c = { id: 'c', estado: 'registrada', created_by: 'A', importe_bruto: 10, comision: 0, fecha: '2026-12-01', referencia_bancaria: null, justificantes: [] };
  assert.equal(accionesCobro(l, c, 'B', todo).validar, false);
  assert.equal(accionesCobro(l, c, 'B', todo).faltaJustificante, true);
  assert.equal(accionesCobro(l, { ...c, justificantes: [{ id: 'j' }] }, 'B', todo).validar, true);
  assert.equal(accionesCobro(l, { ...c, justificantes: [{ id: 'j' }] }, 'A', todo).validar, false);
  // Rechazar sí sin justificante, pero nunca quien lo registró.
  assert.equal(accionesCobro(l, c, 'B', todo).rechazar, true);
  assert.equal(accionesCobro(l, c, 'A', todo).rechazar, false);
});

test('ajuste: el crédito aplicado no exige evidencia; el resto sí; quien propone no aprueba pero puede retirar', () => {
  const l = L({ estado: 'conciliada_parcial' });
  const credito = { id: 'r', tipo: 'credito_aplicado', estado: 'propuesta', importe: 5, motivo: 'x', propuesta_por: 'A' };
  assert.equal(accionesAjuste(l, credito, 'B', todo).aprobar, true);
  assert.equal(accionesAjuste(l, credito, 'A', todo).aprobar, false);
  assert.equal(accionesAjuste(l, credito, 'A', todo).retirar, true);
  assert.equal(accionesAjuste(l, { ...credito, tipo: 'diferencia' }, 'B', todo).rechazar, true);
  assert.equal(accionesAjuste(l, credito, 'A', todo).rechazar, false);
  assert.equal(accionesAjuste(l, { ...credito, tipo: 'diferencia' }, 'B', todo).aprobar, false);
});

test('importes y WhatsApp al colaborador (sin importes en el mensaje)', () => {
  assert.equal(importeValido('12,50'), 12.5);
  assert.equal(importeValido('0'), null);
  assert.equal(importeValido('1.005'), null);
  const w = whatsappVendedor('+1 809 555 0101', 'MCP-2026-000001-V0001');
  assert.ok(w?.startsWith('https://wa.me/18095550101?text='));
  assert.ok(!decodeURIComponent(w!).match(/RD\$|€|\d+\.\d{2}/));
  assert.equal(whatsappVendedor('123', 'X'), null);
});

test('liquidación cobrada por completo pero sin cerrar: «Cobrada · lista para cerrar», no «Parcialmente conciliada»', async () => {
  const { etiquetaLiquidacion } = await import('../src/lib/tienda-gestion.ts');
  const saldo = (pendiente: number, elegible: boolean) => ({ esperado: 291, validado: 291 - pendiente, regularizado: 0, pendiente, elegible_cierre: elegible }) as never;
  assert.equal(etiquetaLiquidacion({ estado: 'conciliada_parcial', saldo: saldo(0, true) }), 'Cobrada · lista para cerrar');
  assert.equal(etiquetaLiquidacion({ estado: 'conciliada_parcial', saldo: saldo(91, false) }), 'Parcialmente conciliada');
  assert.equal(etiquetaLiquidacion({ estado: 'confirmada', saldo: saldo(0, true) }), 'Cerrada');
});

test('excepción superadministradora: quien preparó puede validar, cerrar, validar su cobro y aprobar su ajuste', async () => {
  const { accionesLiquidacion, accionesCobro, accionesAjuste } = await import('../src/lib/tienda-gestion.ts');
  const fin = () => true;
  const l = { id: 'l', numero: 'LIQ-1', estado: 'preparada', preparada_por: 'yo', reenviada_por: null, cobros: [], regularizaciones: [], saldo: { elegible_cierre: false } } as never;
  assert.equal(accionesLiquidacion(l, 'yo', fin).validar, false);
  assert.equal(accionesLiquidacion(l, 'yo', fin, true).validar, true);
  assert.equal(accionesLiquidacion(l, 'yo', fin, true).esMia, false);
  const viva = { ...(l as object), estado: 'validada', saldo: { elegible_cierre: true } } as never;
  assert.equal(accionesLiquidacion(viva, 'yo', fin, true).cerrar, true);
  const c = { id: 'c', estado: 'registrada', created_by: 'yo', justificantes: [{ id: 'j' }] } as never;
  assert.equal(accionesCobro(viva, c, 'yo', fin).validar, false);
  assert.equal(accionesCobro(viva, c, 'yo', fin, true).validar, true);
  const a = { id: 'a', estado: 'propuesta', tipo: 'credito_aplicado', propuesta_por: 'yo', justificantes: [] } as never;
  assert.equal(accionesAjuste(viva, a, 'yo', fin).aprobar, false);
  assert.equal(accionesAjuste(viva, a, 'yo', fin, true).aprobar, true);
});

test('reembolso admin por líneas: valida unidades, importes, fecha y motivo como la web', async () => {
  const { prepararReembolsoAdmin, lineasConReembolso, tratamientosPara } = await import('../src/lib/tienda-gestion.ts');
  const ls = [{ id: 'a', nombre: 'Blusa', cantidad: 2, cantidad_reembolsada: 1, total: 200, reemb_total: 100 }, { id: 'b', nombre: 'Falda', cantidad: 1, total: 150 }, { id: 'c', nombre: 'Hecha', cantidad: 1, cantidad_reembolsada: 1, total: 50, reemb_total: 50 }];
  assert.deepEqual(lineasConReembolso(ls).map((l) => l.id), ['a', 'b']);
  assert.ok(!tratamientosPara('entregada').some(([v]) => v === 'cancelacion_previa'));
  assert.ok(tratamientosPara('en_proceso').some(([v]) => v === 'cancelacion_previa'));
  const d = { motivo: 'Talla equivocada', referencia: '', fecha: '2026-12-13', tratamientoTotal: 'sin_devolucion' as const };
  const hoy = '2026-12-13';
  assert.deepEqual(prepararReembolsoAdmin('lineas', ls, {}, d, hoy), { error: 'Elige al menos una línea a reembolsar.' });
  assert.deepEqual(prepararReembolsoAdmin('lineas', ls, { a: { tipo: 'unidades', valor: '2', tratamiento: 'sin_devolucion' } }, d, hoy), { error: 'Blusa: como máximo 1 unidad.' });
  assert.deepEqual(prepararReembolsoAdmin('lineas', ls, { b: { tipo: 'importe', valor: '150,01', tratamiento: 'sin_devolucion' } }, d, hoy), { error: 'Falda: el importe supera lo pendiente de la línea.' });
  assert.deepEqual(prepararReembolsoAdmin('lineas', ls, { a: { tipo: 'unidades', valor: '1', tratamiento: 'devolucion_reponer' }, b: { tipo: 'importe', valor: '75,50', tratamiento: 'sin_devolucion' } }, d, hoy),
    { rpc: 'tienda_reembolsar', lineas: [{ linea_id: 'a', cantidad: 1, tratamiento: 'devolucion_reponer' }, { linea_id: 'b', importe: 75.5, tratamiento: 'sin_devolucion' }] });
  assert.deepEqual(prepararReembolsoAdmin('total', ls, {}, { ...d, motivo: 'no' }, hoy), { error: 'Indica el motivo del reembolso (mínimo 5 caracteres).' });
  assert.deepEqual(prepararReembolsoAdmin('total', ls, {}, { ...d, fecha: '2026-12-14' }, hoy), { error: 'La fecha del reembolso no puede ser futura.' });
  assert.deepEqual(prepararReembolsoAdmin('total', ls, {}, d, hoy), { rpc: 'tienda_reembolsar_total', tratamiento: 'sin_devolucion' });
});
