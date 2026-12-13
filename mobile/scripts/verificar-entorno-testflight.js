#!/usr/bin/env node
// Hook de EAS (eas-build-pre-install): la compilación del perfil «testflight» se DETIENE si no apunta a un backend de
// demostración HTTPS distinto de producción. Complementa la protección en ejecución de src/lib/entorno.ts.
const perfil = process.env.EAS_BUILD_PROFILE || '';
if (perfil !== 'testflight') process.exit(0);
// 2026-12-13: excepción EXPLÍCITA para la prueba en vivo de la Tienda Solidaria oculta (ver src/lib/entorno.ts).
if ((process.env.EXPO_PUBLIC_TESTFLIGHT_BACKEND || '').trim() === 'produccion') {
  if (process.env.EXPO_PUBLIC_APP_ENV !== 'testflight') { console.error('✖ EXPO_PUBLIC_APP_ENV debe ser «testflight»'); process.exit(1); }
  console.log('⚠ Compilación testflight contra PRODUCCIÓN (EXPO_PUBLIC_TESTFLIGHT_BACKEND=produccion): proyecto alojado y mcp930.org');
  process.exit(0);
}
const url = (process.env.EXPO_PUBLIC_SUPABASE_URL || '').trim().replace(/\/+$/, '');
const key = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '').trim();
const fallos = [];
if (!/^https:\/\/[^/\s]+$/.test(url)) fallos.push('EXPO_PUBLIC_SUPABASE_URL debe ser una URL HTTPS sin ruta');
if (url.includes('jkunywiyiyidhyodsbfh')) fallos.push('EXPO_PUBLIC_SUPABASE_URL apunta a PRODUCCIÓN');
if (!key || key.startsWith('sb_publishable_To7eDo0Z')) fallos.push('EXPO_PUBLIC_SUPABASE_ANON_KEY ausente o de producción');
const sitio = (process.env.EXPO_PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');
if (!/^https:\/\/[^/\s]+$/.test(sitio) || /mcp930\.org(:\d+)?$/i.test(sitio)) fallos.push('EXPO_PUBLIC_SITE_URL debe ser el sitio privado HTTPS de demostración (nunca mcp930.org)');
if (process.env.EXPO_PUBLIC_APP_ENV !== 'testflight') fallos.push('EXPO_PUBLIC_APP_ENV debe ser «testflight»');
if (fallos.length) { console.error(`✖ Compilación testflight bloqueada:\n - ${fallos.join('\n - ')}`); process.exit(1); }
console.log(`✔ Compilación testflight aislada: backend ${url}`);
