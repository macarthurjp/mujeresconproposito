// Rediseño UX de la tienda: catálogos estructurados y validaciones de formularios (node --test --experimental-strip-types).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { analizarTelefono, buscarPaises, combinar, errorEmail, errorPorcentaje, formatearMientras, monedas, normalizarEmail, ordenarTallas, pais, paises, pct, sistemaDe, telefonoParaEditar } from '../src/lib/tienda-form.ts';

test('países ISO 3166-1 alfa-2 con nombre en español, bandera y prefijo', () => {
  assert.ok(paises.length > 230);
  assert.deepEqual(pais('DO'), { code: 'DO', name: 'República Dominicana', dial: '+1', flag: '🇩🇴' });
  assert.equal(pais('HT')?.dial, '+509'); assert.equal(pais('LU')?.dial, '+352'); assert.equal(pais('FR')?.dial, '+33');
  assert.equal(pais('PT')?.dial, '+351'); assert.equal(pais('ES')?.dial, '+34'); assert.equal(pais('US')?.name, 'Estados Unidos');
  assert.ok(paises.every((p) => /^[A-Z]{2}$/.test(p.code)));
  assert.equal(pais(''), null);
  assert.deepEqual(buscarPaises('haiti').map((p) => p.code), ['HT']);           // búsqueda sin acentos
});

test('monedas: solo DOP y EUR seleccionables (una moneda operativa); el resto se muestra como no disponible', () => {
  assert.deepEqual(monedas.filter((m) => m.supported).map((m) => m.code), ['DOP', 'EUR']);
  const dop = monedas.find((m) => m.code === 'DOP');
  assert.equal(dop?.symbol, 'RD$'); assert.match(dop?.name ?? '', /^Peso dominicano$/i);
  assert.equal(monedas.find((m) => m.code === 'USD')?.supported, false);
});

test('teléfono: validación por país, E.164 y números de otro país escritos con «+»', () => {
  assert.deepEqual(analizarTelefono('809 555 0177', 'DO'), { empty: false, valid: true, e164: '+18095550177', international: '+1 809 555 0177', country: 'DO', error: '' });
  assert.equal(analizarTelefono('34 12 3456', 'HT').e164, '+50934123456');
  assert.equal(analizarTelefono('621 123 456', 'LU').e164, '+352621123456');
  assert.equal(analizarTelefono('06 12 34 56 78', 'FR').e164, '+33612345678');
  assert.equal(analizarTelefono('912 345 678', 'PT').e164, '+351912345678');
  assert.equal(analizarTelefono('612 34 56 78', 'ES').e164, '+34612345678');
  assert.equal(analizarTelefono('+33 6 12 34 56 78', 'DO').e164, '+33612345678');      // el país solo sugiere el prefijo
  assert.equal(analizarTelefono('0033612345678', 'DO').e164, '+33612345678');
  assert.equal(analizarTelefono('', 'DO').empty, true);
  assert.equal(analizarTelefono('555', 'DO').valid, false);
  assert.match(analizarTelefono('555', 'DO').error, /Faltan dígitos|no es válido|no se reconoce/);
  assert.match(analizarTelefono('809 555 0177 99', 'DO').error, /Sobran dígitos|no es válido/);
});

test('teléfono: formato mientras se escribe y edición de un número guardado en E.164', () => {
  assert.equal(formatearMientras('8095550177', 'DO'), '(809) 555-0177');
  assert.equal(formatearMientras('+352', 'DO'), '+352');
  assert.deepEqual(telefonoParaEditar('+352621123456', 'DO'), { pais: 'LU', numero: '621 123 456' });
  assert.deepEqual(telefonoParaEditar(null, 'HT'), { pais: 'HT', numero: '' });
});

test('correo: espacios eliminados, formato validado, opcional salvo que se exija', () => {
  assert.equal(normalizarEmail('  ana.ux@ejemplo .com '), 'ana.ux@ejemplo.com');
  assert.equal(errorEmail(''), '');
  assert.equal(errorEmail('', true), 'Este campo es obligatorio.');
  for (const bad of ['ana@', 'ana@ejemplo', '@ejemplo.com', 'ana@@ejemplo.com', 'ana@ejemplo..com', 'ana ejemplo@x.com'.replace(' ', ',')]) assert.equal(errorEmail(bad), 'Introduce una dirección de correo electrónico válida.', bad);
  for (const ok of ['ana@ejemplo.com', 'a.b+tienda@sub.ejemplo.org', 'ANA@EJEMPLO.DO']) assert.equal(errorEmail(ok), '', ok);
});

test('porcentajes: unidad visible y límites de las reglas actuales', () => {
  assert.equal(pct(15), '15 %'); assert.equal(pct('12.5'), '12.5 %');                     // es-DO: punto decimal, como en los importes
  assert.equal(errorPorcentaje('15', { min0: true }), '');
  assert.match(errorPorcentaje('0', { min0: true, nombre: 'El aporte solidario' }), /mayor que 0 %/);
  assert.match(errorPorcentaje('150', { min0: true }), /no superar el 100 %/);
  assert.equal(errorPorcentaje('0'), '');
  assert.match(errorPorcentaje('10.555'), /hasta 2 decimales/);
});

test('tallas y colores: combinaciones conservan cantidades e ids y no pierden variantes con reservas', () => {
  type V = { id: string | null; talla: string; color: string; cantidad: number; reservada: number };
  const nuevo = (talla: string, color: string): V => ({ id: null, talla, color, cantidad: 0, reservada: 0 });
  const previas: V[] = [{ id: 'v1', talla: 'M', color: 'Negro', cantidad: 5, reservada: 0 }, { id: 'v2', talla: 'XL', color: 'Rojo', cantidad: 2, reservada: 1 }];
  const r = combinar(['S', 'M'], ['Negro'], previas, nuevo);
  assert.deepEqual(r.map((v) => `${v.talla}|${v.color}|${v.cantidad}|${v.id}`), ['S|Negro|0|null', 'M|Negro|5|v1', 'XL|Rojo|2|v2']);  // XL/Rojo tiene reservas: se conserva
  assert.deepEqual(combinar([], ['Blanco'], [], nuevo).map((v) => `${v.talla}|${v.color}`), ['|Blanco']);
  assert.deepEqual(combinar([], [], [], nuevo), []);
  assert.deepEqual(ordenarTallas(['XL', 'S', 'M', 'Especial']), ['S', 'M', 'XL', 'Especial']);   // las históricas se conservan al final
  assert.equal(sistemaDe(['38', '40']), 'calzado'); assert.equal(sistemaDe(['M']), 'ropa');
});

test('M5: teléfono — el retroceso nunca queda atascado en un separador y se puede borrar todo', () => {
  // Escritura dígito a dígito (cada pulsación parte del valor ya formateado).
  let v = '';
  for (const d of '8095550142') v = formatearMientras(v + d, 'DO', v);
  assert.equal(v, '(809) 555-0142');
  // Retroceso hasta vaciar: cada pulsación quita un carácter del valor mostrado.
  const pasos: string[] = [];
  for (let i = 0; i < 20 && v; i++) { const n = formatearMientras(v.slice(0, -1), 'DO', v); assert.notEqual(n, v, `atascado en «${v}»`); v = n; pasos.push(v); }
  assert.equal(v, '');
  assert.ok(pasos.includes('(809) 555'));
  // Pegado, internacional y sin valor anterior: comportamiento previo intacto.
  assert.equal(formatearMientras('809 555 0142', 'DO', ''), '(809) 555-0142');
  assert.equal(formatearMientras('+352 621 123 456', 'DO', '(809)'), '+352 621 123 456');
  assert.equal(analizarTelefono('(809) 555-0142', 'DO').valid, true);
});
