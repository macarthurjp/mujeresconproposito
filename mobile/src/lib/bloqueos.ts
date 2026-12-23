import { useEffect, useState } from 'react';

import { api, type CalendarioBloqueo } from './api';

/**
 * Blocked calendar periods (holidays). No meetings are held or announced on
 * those days, so every screen that shows "next meeting" skips them.
 * Days are compared in the viewer's local calendar, like the month grid.
 */

const REFRESH_MS = 10 * 60_000;
let cache: { at: number; promise: Promise<CalendarioBloqueo[]> } | null = null;
const listeners = new Set<(rows: CalendarioBloqueo[]) => void>();

/**
 * Shared, cached fetch. A failure counts as "no blocked periods" (never hides meetings by mistake).
 * Every fresh fetch is pushed to the screens using useBloqueos, so a period saved in the admin
 * shows up at once in Reuniones, Inicio and the live banner.
 */
export function loadBloqueos(force = false): Promise<CalendarioBloqueo[]> {
  if (!cache || force || Date.now() - cache.at > REFRESH_MS) {
    const promise = api.calendarioBloqueos().catch(() => { cache = null; return [] as CalendarioBloqueo[]; });
    cache = { at: Date.now(), promise };
    void promise.then((rows) => { if (cache?.promise === promise) listeners.forEach((l) => l(rows)); });
  }
  return cache.promise;
}

export function useBloqueos(): CalendarioBloqueo[] {
  const [bloqueos, setBloqueos] = useState<CalendarioBloqueo[]>([]);
  useEffect(() => {
    let alive = true;
    const listener = (rows: CalendarioBloqueo[]) => { if (alive) setBloqueos(rows); };
    listeners.add(listener);
    loadBloqueos().then(listener);
    return () => { alive = false; listeners.delete(listener); };
  }, []);
  return bloqueos;
}

export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function bloqueosDelDia(d: Date, bloqueos: CalendarioBloqueo[]) {
  const key = dayKey(d);
  return bloqueos.filter((b) => key >= b.fecha_inicio && key <= b.fecha_fin);
}

export const diaBloqueado = (d: Date, bloqueos: CalendarioBloqueo[]) => bloqueosDelDia(d, bloqueos).length > 0;
