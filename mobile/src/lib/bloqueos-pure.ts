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
