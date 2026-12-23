/** Pure helpers for blocked calendar periods (no React, no network: testable with node). */

export type EstadoPeriodo = 'pausado' | 'en_curso' | 'proximo' | 'terminado';

const fecha = /^\d{4}-\d{2}-\d{2}$/;
const aFecha = (v: string) => { const [y, m, d] = v.split('-').map(Number); return new Date(y, m - 1, d); };

export const hoyLocal = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function estadoPeriodo(p: { fecha_inicio: string; fecha_fin: string; activa: boolean }, hoy = hoyLocal()): EstadoPeriodo {
  if (!p.activa) return 'pausado';
  if (hoy < p.fecha_inicio) return 'proximo';
  if (hoy > p.fecha_fin) return 'terminado';
  return 'en_curso';
}

export const ETIQUETA_ESTADO: Record<EstadoPeriodo, string> = {
  pausado: 'Pausado', en_curso: 'En curso', proximo: 'Próximo', terminado: 'Terminado',
};

/** «24–28 dic 2026», «30 dic 2026 – 3 ene 2027», «24 dic 2026» (one day). */
export function rangoPeriodo(desde: string, hasta: string) {
  if (!fecha.test(desde) || !fecha.test(hasta)) return '';
  const a = aFecha(desde), b = aFecha(hasta);
  const dm = (d: Date) => new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' }).format(d).replace(/\./g, '');
  const dmy = (d: Date) => `${dm(d)} ${d.getFullYear()}`;
  if (desde === hasta) return dmy(a);
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) return `${a.getDate()}–${dmy(b)}`;
  if (a.getFullYear() === b.getFullYear()) return `${dm(a)} – ${dmy(b)}`;
  return `${dmy(a)} – ${dmy(b)}`;
}

/** Number of calendar days, both ends included. */
export function diasPeriodo(desde: string, hasta: string) {
  if (!fecha.test(desde) || !fecha.test(hasta) || hasta < desde) return 0;
  return Math.round((aFecha(hasta).getTime() - aFecha(desde).getTime()) / 86_400_000) + 1;
}

/** A block: loose days (`dias`) or, for older rows, every day from fecha_inicio to fecha_fin. `eventos` null = every meeting. */
export type BloqueoBase = { fecha_inicio: string; fecha_fin: string; dias?: string[] | null; eventos?: (number | string)[] | null };

const clave = (d: Date) => hoyLocal(d);

/** Every blocked day (YYYY-MM-DD), sorted. */
export function diasDe(b: BloqueoBase): string[] {
  if (b.dias?.length) return [...new Set(b.dias)].sort();
  if (!fecha.test(b.fecha_inicio) || !fecha.test(b.fecha_fin) || b.fecha_fin < b.fecha_inicio) return [];
  const out: string[] = [];
  for (let d = aFecha(b.fecha_inicio); clave(d) <= b.fecha_fin && out.length < 400; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) out.push(clave(d));
  return out;
}

export const cubreDia = (b: BloqueoBase, dia: string) =>
  b.dias?.length ? b.dias.includes(dia) : dia >= b.fecha_inicio && dia <= b.fecha_fin;

/** True when it cancels every meeting (not only some). */
export const esGeneral = (b: BloqueoBase) => !b.eventos?.length;

/** Is this meeting cancelled on this day? Without a meeting id, only blocks for every meeting count. */
export function cubreReunion(b: BloqueoBase, dia: string, eventoId?: number | string | null) {
  if (!cubreDia(b, dia)) return false;
  if (esGeneral(b)) return true;
  return eventoId != null && b.eventos!.some((e) => String(e) === String(eventoId));
}

/** True when the days follow one another with no gaps. */
export function esSeguido(dias: string[]) {
  return dias.every((d, i) => i === 0 || diasPeriodo(dias[i - 1], d) === 2);
}

/**
 * Short text for the days: «24–28 dic 2026», «24, 25 y 31 dic 2026 · 1, 2 y 4 ene 2027», «3 y 5 mar · 2 abr 2027».
 * Three or more days in a row become a range.
 */
export function resumenDias(lista: string[]) {
  const dias = [...new Set(lista.filter((d) => fecha.test(d)))].sort();
  if (!dias.length) return '';
  if (dias.length > 1 && esSeguido(dias)) return rangoPeriodo(dias[0], dias[dias.length - 1]);
  const mes = (d: string) => new Intl.DateTimeFormat('es', { month: 'short' }).format(aFecha(d)).replace(/\./g, '');
  const grupos: string[][] = [];
  for (const d of dias) {
    const g = grupos[grupos.length - 1];
    if (g && g[0].slice(0, 7) === d.slice(0, 7)) g.push(d); else grupos.push([d]);
  }
  const unAnio = dias[0].slice(0, 4) === dias[dias.length - 1].slice(0, 4);
  return grupos.map((g, gi) => {
    const partes: string[] = [];
    for (let i = 0; i < g.length;) {
      let j = i;
      while (j + 1 < g.length && diasPeriodo(g[j], g[j + 1]) === 2) j++;
      const a = Number(g[i].slice(8)), b = Number(g[j].slice(8));
      if (j - i >= 2) partes.push(`${a}–${b}`); else for (let k = i; k <= j; k++) partes.push(String(Number(g[k].slice(8))));
      i = j + 1;
    }
    const texto = partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}` : partes[0];
    const anio = !unAnio || gi === grupos.length - 1 ? ` ${g[0].slice(0, 4)}` : '';
    return `${texto} ${mes(g[0])}${anio}`;
  }).join(' · ');
}

/**
 * Notice written from the days and meetings, used when the admin leaves the message empty:
 * «No tendremos Oración Vespertina el 24, 25 y 31 de diciembre, ni el 1, 2 y 4 de enero.»
 * With one meeting whose name starts with `titulo`, the shorter `titulo` is used. `reuniones` empty = every meeting («No tendremos reuniones…»).
 */
export function avisoAutomatico(lista: string[], reuniones: string[] = [], titulo = '') {
  const dias = [...new Set(lista.filter((d) => fecha.test(d)))].sort();
  if (!dias.length) return '';
  const mes = (d: string) => new Intl.DateTimeFormat('es', { month: 'long' }).format(aFecha(d));
  const y = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}` : xs[0]);
  const grupos: string[][] = [];
  for (const d of dias) {
    const g = grupos[grupos.length - 1];
    if (g && g[0].slice(0, 7) === d.slice(0, 7)) g.push(d); else grupos.push([d]);
  }
  const textos = grupos.map((g) => {
    const partes: string[] = [];
    for (let i = 0; i < g.length;) {
      let j = i;
      while (j + 1 < g.length && diasPeriodo(g[j], g[j + 1]) === 2) j++;
      const a = Number(g[i].slice(8)), b = Number(g[j].slice(8));
      if (j - i >= 2) partes.push(`del ${a} al ${b}`); else for (let k = i; k <= j; k++) partes.push(String(Number(g[k].slice(8))));
      i = j + 1;
    }
    return `${partes[0].startsWith('del ') ? '' : 'el '}${y(partes)} de ${mes(g[0])}`;
  });
  // One meeting whose name starts with the notice's name («Oración Vespertina - América») → the shorter name.
  const t = titulo.trim();
  const quien = !reuniones.length ? 'reuniones'
    : reuniones.length === 1 && t && reuniones[0].trim().toLowerCase().startsWith(t.toLowerCase()) ? t
    : reuniones.map((r) => r.trim()).join(' ni ');
  return `No tendremos ${quien} ${textos.join(', ni ')}.`;
}

/** Spanish validation message, or null when the form can be saved. */
export function errorBloqueo(f: { titulo: string; mensaje: string; dias: string[]; todas: boolean; eventos: (number | string)[] }) {
  if (!f.titulo.trim()) return 'Escribe el nombre (por ejemplo, «Vacaciones de Navidad»).';
  if (f.titulo.trim().length > 120) return 'El nombre no puede pasar de 120 caracteres.';
  if (f.mensaje.trim().length > 500) return 'El mensaje no puede pasar de 500 caracteres.';
  if (!f.dias.length) return 'Toca en el calendario los días sin reunión.';
  if (f.dias.length > 366) return 'Elige como máximo 366 días.';
  if (!f.todas && !f.eventos.length) return 'Elige al menos una reunión, o marca «Todas las reuniones».';
  return null;
}

/** Spanish validation message, or null when the form can be saved. */
export function errorPeriodo(f: { titulo: string; mensaje: string; desde: string; hasta: string }) {
  if (!f.titulo.trim()) return 'Escribe el nombre del periodo (por ejemplo, «Vacaciones de Navidad»).';
  if (f.titulo.trim().length > 120) return 'El nombre no puede pasar de 120 caracteres.';
  if (f.mensaje.trim().length > 500) return 'El mensaje no puede pasar de 500 caracteres.';
  if (!fecha.test(f.desde)) return 'Elige la fecha «Desde».';
  if (!fecha.test(f.hasta)) return 'Elige la fecha «Hasta».';
  if (f.hasta < f.desde) return 'La fecha «Hasta» debe ser igual o posterior a «Desde».';
  return null;
}
