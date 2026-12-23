import test from 'node:test';
import assert from 'node:assert/strict';
import { cubreReunion, diasDe, diasPeriodo, errorBloqueo, avisoAutomatico, errorPeriodo, estadoPeriodo, rangoPeriodo, resumenDias } from '../src/lib/bloqueos-pure.ts';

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

const NAVIDAD = ['2026-12-24', '2026-12-25', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-04'];

test('días sueltos: solo esos días, no los de en medio', () => {
  const b = { fecha_inicio: '2026-12-24', fecha_fin: '2027-01-04', dias: NAVIDAD, eventos: null };
  assert.equal(cubreReunion(b, '2026-12-25', 3), true);
  assert.equal(cubreReunion(b, '2026-12-28', 3), false);
  assert.equal(cubreReunion(b, '2027-01-03', 3), false);
  assert.deepEqual(diasDe(b), NAVIDAD);
  assert.deepEqual(diasDe({ fecha_inicio: '2026-12-30', fecha_fin: '2027-01-02' }), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
});

test('reuniones concretas: solo la Oración Vespertina se cancela', () => {
  const b = { fecha_inicio: '2026-12-24', fecha_fin: '2027-01-04', dias: NAVIDAD, eventos: [3] };
  assert.equal(cubreReunion(b, '2026-12-24', 3), true);
  assert.equal(cubreReunion(b, '2026-12-24', '3'), true);
  assert.equal(cubreReunion(b, '2026-12-24', 2), false);
  assert.equal(cubreReunion(b, '2026-12-24'), false, 'sin reunión concreta, el día no queda bloqueado entero');
  assert.equal(cubreReunion({ ...b, eventos: null }, '2026-12-24'), true);
});

test('resumen de días', () => {
  assert.equal(resumenDias(NAVIDAD), '24, 25 y 31 dic 2026 · 1, 2 y 4 ene 2027');
  assert.equal(resumenDias(['2026-12-28', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']), '24–28 dic 2026');
  assert.equal(resumenDias(['2027-03-03', '2027-03-05', '2027-04-02']), '3 y 5 mar · 2 abr 2027');
  assert.equal(resumenDias(['2027-03-01', '2027-03-02', '2027-03-03', '2027-03-09']), '1–3 y 9 mar 2027');
  assert.equal(resumenDias(['2026-12-24']), '24 dic 2026');
  assert.equal(resumenDias([]), '');
});

test('validación con días y reuniones', () => {
  const ok = { titulo: 'Oración Vespertina', mensaje: '', dias: NAVIDAD, todas: false, eventos: [3] };
  assert.equal(errorBloqueo(ok), null);
  assert.match(errorBloqueo({ ...ok, dias: [] })!, /días/);
  assert.match(errorBloqueo({ ...ok, eventos: [] })!, /reunión/);
  assert.equal(errorBloqueo({ ...ok, eventos: [], todas: true }), null);
});

test('aviso automático cuando el mensaje queda vacío', () => {
  assert.equal(avisoAutomatico(['2026-12-24', '2026-12-25', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-04'], ['Oración Vespertina - América'], 'Oración Vespertina'),
    'No tendremos Oración Vespertina el 24, 25 y 31 de diciembre, ni el 1, 2 y 4 de enero.');
  assert.equal(avisoAutomatico(['2027-03-03', '2027-03-05'], ['Devocional', 'Oración de los viernes']), 'No tendremos Devocional ni Oración de los viernes el 3 y 5 de marzo.');
  assert.equal(avisoAutomatico(['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28']), 'No tendremos reuniones del 24 al 28 de diciembre.');
  assert.equal(avisoAutomatico(['2027-05-01']), 'No tendremos reuniones el 1 de mayo.');
  assert.equal(avisoAutomatico([]), '');
});
