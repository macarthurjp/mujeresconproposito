// Catálogos y validaciones estructuradas de la tienda (sin React Native: se prueban con `node --test`).
// Países ISO 3166-1 alfa-2, monedas ISO 4217, tallas por tipo de producto, colores con muestra, correo y teléfono internacional (E.164).
// Solo presentan y validan en la app: la base de datos sigue aplicando sus propias reglas.
import { AsYouType, parsePhoneNumberFromString, validatePhoneNumberLength, type CountryCode } from 'libphonenumber-js';

import { MONEDAS, PAISES } from './paises-es.ts';

export type Pais = { code: string; name: string; dial: string; flag: string };
export const flag = (cc: string) => String(cc || '').toUpperCase().replace(/./g, (ch) => String.fromCodePoint(127397 + ch.charCodeAt(0)));
export const paises: readonly Pais[] = PAISES.map(([code, name, dial]) => ({ code, name, dial: `+${dial}`, flag: flag(code) }));
export const pais = (code?: string | null) => paises.find((p) => p.code === String(code || '').toUpperCase()) ?? null;
export const paisTexto = (code?: string | null) => { const p = pais(code); return p ? `${p.flag} ${p.name}` : 'Sin país registrado'; };
const sinAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const buscarPaises = (q: string) => { const t = sinAcentos(q.trim()); return t ? paises.filter((p) => sinAcentos(`${p.name} ${p.code} ${p.dial}`).includes(t)) : paises; };

// Una sola moneda operativa (RC8-01). Solo son seleccionables las que admiten las reglas actuales del servidor.
export const MONEDAS_SOPORTADAS = ['DOP', 'EUR'] as const;
export type Moneda = { code: string; name: string; symbol: string; supported: boolean };
export const monedas: readonly Moneda[] = MONEDAS.map(([code, name, symbol]) => ({ code, name, symbol, supported: (MONEDAS_SOPORTADAS as readonly string[]).includes(code) }))
  .sort((a, b) => Number(b.supported) - Number(a.supported) || a.code.localeCompare(b.code));

export const SISTEMAS_TALLA: Record<string, { label: string; tallas: string[] }> = {
  ropa: { label: 'Ropa', tallas: ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'] },
  ninos: { label: 'Ropa infantil', tallas: ['2', '4', '6', '8', '10', '12', '14', '16'] },
  calzado: { label: 'Calzado (EU)', tallas: ['35', '36', '37', '38', '39', '40', '41', '42', '43', '44', '45', '46'] },
  calzado_us: { label: 'Calzado (US)', tallas: ['5', '5.5', '6', '6.5', '7', '7.5', '8', '8.5', '9', '9.5', '10', '10.5', '11', '12', '13'] },
  unica: { label: 'Talla única', tallas: ['Única'] },
};
export function sistemaDe(tallas: string[]) {
  let best = '', score = 0;
  Object.entries(SISTEMAS_TALLA).forEach(([k, s]) => { const n = tallas.filter((t) => s.tallas.includes(t)).length; if (n > score) { best = k; score = n; } });
  return best || 'ropa';
}
const ORDEN_TALLAS = Object.values(SISTEMAS_TALLA).flatMap((x) => x.tallas);
export const ordenarTallas = (ts: string[]) => [...ts].sort((x, y) => (ORDEN_TALLAS.indexOf(x) + 1 || 999) - (ORDEN_TALLAS.indexOf(y) + 1 || 999));

export const COLORES: readonly (readonly [string, string])[] = [
  ['Blanco', '#ffffff'], ['Negro', '#1d1d1f'], ['Gris', '#8e8e93'], ['Beige', '#e8dcc4'], ['Natural', '#efe6d6'], ['Marrón', '#7b4a2b'],
  ['Azul marino', '#1c3460'], ['Azul', '#2f6fd1'], ['Celeste', '#8cc4ee'], ['Turquesa', '#2bb3b1'], ['Verde', '#2e8b57'], ['Verde oliva', '#6b7a3a'],
  ['Amarillo', '#f2c94c'], ['Naranja', '#f08a24'], ['Rojo', '#d23b32'], ['Vino', '#7d2635'], ['Rosa', '#f3a6c0'], ['Salmón', '#f0a08f'],
  ['Morado', '#7a4fb3'], ['Lila', '#c7a8e8'], ['Dorado', '#c9a24a'], ['Plateado', '#c0c4ca'], ['Multicolor', 'multi'],
];
export const colorHex = (nombre: string) => COLORES.find(([n]) => n.toLowerCase() === String(nombre || '').trim().toLowerCase())?.[1] ?? null;

/** Combinaciones talla × color; conserva las existentes (con su id y cantidad) y las que tienen unidades reservadas. */
export function combinar<T extends { talla: string; color: string; reservada: number }>(tallas: string[], colores: string[], previas: T[], nuevo: (talla: string, color: string) => T): T[] {
  const key = (t: string, c: string) => `${t}|${c}`;
  const ts = tallas.length ? tallas : ['']; const cs = colores.length ? colores : [''];
  const combos: string[] = []; ts.forEach((t) => cs.forEach((c) => { if (t || c) combos.push(key(t, c)); }));
  const prev = new Map(previas.map((v) => [key(v.talla, v.color), v]));
  const next = combos.map((k) => prev.get(k) ?? nuevo(k.split('|')[0], k.split('|')[1]));
  previas.filter((v) => v.reservada > 0 && !combos.includes(key(v.talla, v.color))).forEach((v) => next.push(v));
  return next;
}

// ---------------- validaciones ----------------
const EMAIL_RE = /^[^\s@"(),:;<>[\]\\]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/;
export const normalizarEmail = (v: string) => String(v || '').replace(/\s+/g, '');
export function errorEmail(v: string, required = false) {
  const e = normalizarEmail(v);
  if (!e) return required ? 'Este campo es obligatorio.' : '';
  if (e.length > 200 || !EMAIL_RE.test(e) || e.includes('..')) return 'Introduce una dirección de correo electrónico válida.';
  return '';
}

export type Telefono = { empty: boolean; valid: boolean; e164: string; international: string; country: string; error: string };
/** Analiza un número con el país elegido como prefijo sugerido; si empieza por «+» (o «00») se respeta su propio país. */
export function analizarTelefono(texto: string, paisPorDefecto = 'DO'): Telefono {
  const raw = String(texto || '').trim().replace(/^00/, '+');
  if (!raw) return { empty: true, valid: false, e164: '', international: '', country: '', error: '' };
  const cc = (pais(paisPorDefecto)?.code ?? 'DO') as CountryCode;
  const n = parsePhoneNumberFromString(raw, cc);
  if (!n) return { empty: false, valid: false, e164: '', international: raw, country: '', error: 'El número no se reconoce. Revisa el país y los dígitos.' };
  if (!n.isValid()) {
    const len = validatePhoneNumberLength(raw, cc);
    const error = len === 'TOO_SHORT' ? 'Faltan dígitos para un número de este país.' : len === 'TOO_LONG' ? 'Sobran dígitos para un número de este país.' : 'Este número no es válido para el país seleccionado.';
    return { empty: false, valid: false, e164: '', international: raw, country: n.country ?? '', error };
  }
  return { empty: false, valid: true, e164: n.number, international: n.formatInternational(), country: n.country ?? cc, error: '' };
}
/** Formato mientras se escribe (número nacional del país elegido).
 *  `anterior` = valor mostrado antes del cambio: si el usuario borra un separador («)», «-», espacio), los dígitos no cambian
 *  y el formato lo volvería a poner (el borrado quedaría «atascado» en «(809)»); en ese caso se borra también el dígito previo. */
export function formatearMientras(texto: string, cc: string, anterior = '') {
  if (!texto || texto.startsWith('+')) return texto;
  let digitos = texto.replace(/[^\d]/g, '');
  if (texto.length < anterior.length && digitos === anterior.replace(/[^\d]/g, '')) digitos = digitos.slice(0, -1);
  if (!digitos) return '';
  try { return new AsYouType((pais(cc)?.code ?? 'DO') as CountryCode).input(digitos); } catch { return texto; }
}
/** Separa un teléfono guardado (E.164 u otro) en país + número nacional para editarlo. */
export function telefonoParaEditar(guardado: string | null | undefined, paisPorDefecto = 'DO') {
  const r = analizarTelefono(guardado ?? '', paisPorDefecto);
  if (!r.valid) return { pais: pais(paisPorDefecto)?.code ?? 'DO', numero: guardado ?? '' };
  const n = parsePhoneNumberFromString(r.e164);
  return { pais: r.country || paisPorDefecto, numero: n ? n.formatNational() : (guardado ?? '') };
}
export const formatoTelefono = (t?: string | null) => { const r = analizarTelefono(t ?? ''); return r.valid ? r.international : (t ?? ''); };

export const pct = (n: number | string) => `${Number(n).toLocaleString('es-DO', { maximumFractionDigits: 2 })} %`;
/** Porcentaje válido (0 < x ≤ 100 para el aporte, 0 ≤ x ≤ 100 para descuento e impuesto) con hasta 2 decimales. */
export function errorPorcentaje(v: string, { min0 = false, nombre = 'El porcentaje' } = {}) {
  const t = String(v ?? '').trim().replace(',', '.');
  if (!t) return 'Este campo es obligatorio.';
  const n = Number(t);
  if (!Number.isFinite(n) || !/^\d+(\.\d{1,2})?$/.test(t)) return `${nombre} debe ser un número con hasta 2 decimales.`;
  if (min0 ? !(n > 0 && n <= 100) : !(n >= 0 && n <= 100)) return min0 ? `${nombre} debe ser mayor que 0 % y no superar el 100 %.` : `${nombre} debe estar entre 0 % y 100 %.`;
  return '';
}
