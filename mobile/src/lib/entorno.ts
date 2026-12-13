// Selección del backend de Supabase según el tipo de compilación (único punto de decisión para api.ts y supabase.ts).
//
// - Desarrollo (__DEV__): solo el Supabase local configurado (localhost / 127.0.0.1); nunca el alojado.
// - Compilación de PRUEBAS (TestFlight, canal «testflight» embebido por eas.json o EXPO_PUBLIC_APP_ENV=testflight):
//   solo el backend de demostración HTTPS configurado. Sin URL válida, o si apunta a producción, NO hay backend
//   (la app muestra errores de conexión): nunca se recurre a producción por accidente.
//   EXCEPCIÓN EXPLÍCITA (2026-12-13, prueba en vivo de la Tienda Solidaria oculta): con
//   EXPO_PUBLIC_TESTFLIGHT_BACKEND=produccion la compilación de pruebas usa el proyecto alojado y mcp930.org. Hay que
//   pedirlo a propósito al publicar la OTA; cualquier otro valor mantiene el aislamiento anterior.
// - Compilación de producción (App Store): la configuración explícita o, en su defecto, el proyecto alojado.
export const PRODUCTION_SUPABASE_URL = 'https://jkunywiyiyidhyodsbfh.supabase.co';
export const PRODUCTION_SUPABASE_KEY = 'sb_publishable_To7eDo0ZnOqm9AjlkJ7u6A_pNMFvRjX';

// Carga diferida: si el módulo nativo no existe (pruebas), no hay canal; EXPO_PUBLIC_APP_ENV sigue marcando la compilación de pruebas.
const canal = (() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  try { return (require('expo-updates') as typeof import('expo-updates')).channel ?? null; } catch { return null; }
})();

/** true en la compilación de pruebas (TestFlight interno). */
export const esCompilacionPruebas = canal === 'testflight' || process.env.EXPO_PUBLIC_APP_ENV === 'testflight';

/** true si la compilación de pruebas se publicó a propósito contra producción (EXPO_PUBLIC_TESTFLIGHT_BACKEND=produccion). */
export const pruebasEnProduccion = esCompilacionPruebas && process.env.EXPO_PUBLIC_TESTFLIGHT_BACKEND?.trim() === 'produccion';

/** Backend de demostración aceptable: HTTPS, distinto de producción y con clave propia. */
export function esBackendPruebasValido(url: string, key: string) {
  return /^https:\/\/[^/\s]+$/.test(url) && url !== PRODUCTION_SUPABASE_URL && !url.includes('jkunywiyiyidhyodsbfh')
    && !!key && key !== PRODUCTION_SUPABASE_KEY;
}

export function resolverBackend(): { url: string; key: string } {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, '') ?? '';
  const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? '';
  if (__DEV__) return { url, key };
  if (pruebasEnProduccion) return { url: PRODUCTION_SUPABASE_URL, key: PRODUCTION_SUPABASE_KEY };
  if (esCompilacionPruebas) return esBackendPruebasValido(url, key) ? { url, key } : { url: '', key: '' };
  return { url: url || PRODUCTION_SUPABASE_URL, key: key || PRODUCTION_SUPABASE_KEY };
}

export const PRODUCTION_SITE_URL = 'https://mcp930.org';
/** Sitio web que abre la app (verificación anti-robots, privacidad, compartir). En la compilación de pruebas SOLO el sitio privado
 *  de demostración (HTTPS, nunca mcp930.org); sin él, la verificación falla de forma segura en lugar de recurrir a producción. */
export function resolverSitio(): string {
  const sitio = process.env.EXPO_PUBLIC_SITE_URL?.trim().replace(/\/+$/, '') ?? '';
  if (__DEV__) return sitio;
  if (pruebasEnProduccion) return PRODUCTION_SITE_URL;
  if (esCompilacionPruebas) return /^https:\/\/[^/\s]+$/.test(sitio) && !/^https:\/\/([^/:]+\.)?mcp930\.org(:\d+)?$/i.test(sitio) ? sitio : '';
  return sitio || PRODUCTION_SITE_URL;
}
