import assert from 'node:assert/strict';
import test from 'node:test';

import { margenFoto } from '../src/lib/foto-encajada.ts';

test('la etiqueta se mide desde la foto: cuadrada, vertical y apaisada en un marco 4:5', () => {
  const marco = { width: 400, height: 500 };
  assert.deepEqual(margenFoto(marco, { width: 1000, height: 1000 }), { x: 0, y: 50 });
  assert.deepEqual(margenFoto(marco, { width: 500, height: 1000 }), { x: 75, y: 0 });
  assert.deepEqual(margenFoto(marco, { width: 800, height: 400 }), { x: 0, y: 150 });
  assert.equal(margenFoto(marco, null), null);
  assert.equal(margenFoto({ width: 0, height: 0 }, { width: 10, height: 10 }), null);
});
