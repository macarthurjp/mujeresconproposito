import test from 'node:test';
import assert from 'node:assert/strict';
import { diasPeriodo, errorPeriodo, estadoPeriodo, rangoPeriodo } from '../src/lib/bloqueos-pure.ts';

const P = { fecha_inicio: '2026-12-24', fecha_fin: '2026-12-28', activa: true };

test('estado: próximo, en curso (ambos extremos incluidos), terminado y pausado', () => {
  assert.equal(estadoPeriodo(P, '2026-12-23'), 'proximo');
  assert.equal(estadoPeriodo(P, '2026-12-24'), 'en_curso');
  assert.equal(estadoPeriodo(P, '2026-12-28'), 'en_curso');
  assert.equal(estadoPeriodo(P, '2026-12-29'), 'terminado');
  assert.equal(estadoPeriodo({ ...P, activa: false }, '2026-12-25'), 'pausado');
});

test('rango: mismo mes, meses distintos, años distintos y un solo día', () => {
  assert.equal(rangoPeriodo('2026-12-24', '2026-12-28'), '24–28 dic 2026');
  assert.equal(rangoPeriodo('2026-11-30', '2026-12-02'), '30 nov – 2 dic 2026');
  assert.equal(rangoPeriodo('2026-12-30', '2027-01-03'), '30 dic 2026 – 3 ene 2027');
  assert.equal(rangoPeriodo('2026-12-24', '2026-12-24'), '24 dic 2026');
});

test('días: incluye los dos extremos y cruza cambios de hora', () => {
  assert.equal(diasPeriodo('2026-12-24', '2026-12-28'), 5);
  assert.equal(diasPeriodo('2027-03-27', '2027-03-29'), 3);
  assert.equal(diasPeriodo('2026-12-28', '2026-12-24'), 0);
});

test('validación del formulario', () => {
  const ok = { titulo: 'Vacaciones de Navidad', mensaje: '', desde: '2026-12-24', hasta: '2026-12-28' };
  assert.equal(errorPeriodo(ok), null);
  assert.match(errorPeriodo({ ...ok, titulo: '  ' })!, /nombre/);
  assert.match(errorPeriodo({ ...ok, desde: '' })!, /Desde/);
  assert.match(errorPeriodo({ ...ok, hasta: '2026-12-20' })!, /posterior/);
  assert.match(errorPeriodo({ ...ok, mensaje: 'x'.repeat(501) })!, /500/);
});
