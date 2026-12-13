// Aislamiento de la compilación de pruebas (TestFlight): nunca recurre a producción.
const PROD = 'https://jkunywiyiyidhyodsbfh.supabase.co';

function cargar(canal: string | null, env: Record<string, string | undefined>, dev = false) {
  jest.resetModules();
  jest.doMock('expo-updates', () => ({ channel: canal }));
  const prev = { ...process.env };
  for (const k of ['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_ANON_KEY', 'EXPO_PUBLIC_APP_ENV', 'EXPO_PUBLIC_TESTFLIGHT_BACKEND', 'EXPO_PUBLIC_SITE_URL']) delete process.env[k];
  Object.assign(process.env, env);
  (globalThis as unknown as { __DEV__: boolean }).__DEV__ = dev;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const m = require('@/lib/entorno') as typeof import('@/lib/entorno');
  const r = { pruebas: m.esCompilacionPruebas, enProduccion: m.pruebasEnProduccion, ...m.resolverBackend(), sitio: m.resolverSitio() };
  process.env = prev;
  return r;
}

const DEMO = { EXPO_PUBLIC_SUPABASE_URL: 'https://mac-demo.tailnet-ejemplo.ts.net', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'clave-anon-demo' };

afterAll(() => { (globalThis as unknown as { __DEV__: boolean }).__DEV__ = true; });

test('producción (App Store) sin configuración: proyecto alojado (comportamiento actual intacto)', () => {
  expect(cargar('production', {})).toMatchObject({ pruebas: false, url: PROD });
});

test('TestFlight sin URL de demostración: sin backend, nunca producción', () => {
  expect(cargar('testflight', {})).toMatchObject({ pruebas: true, url: '', key: '' });
});

test('TestFlight apuntando a producción o por HTTP: rechazado', () => {
  expect(cargar('testflight', { EXPO_PUBLIC_SUPABASE_URL: PROD, EXPO_PUBLIC_SUPABASE_ANON_KEY: 'x' }).url).toBe('');
  expect(cargar('testflight', { ...DEMO, EXPO_PUBLIC_SUPABASE_URL: 'http://192.168.1.10:59321' }).url).toBe('');
  expect(cargar('testflight', { ...DEMO, EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_To7eDo0ZnOqm9AjlkJ7u6A_pNMFvRjX' }).url).toBe('');
});

test('TestFlight con backend de demostración HTTPS: se usa ese backend', () => {
  expect(cargar('testflight', DEMO)).toMatchObject({ pruebas: true, url: DEMO.EXPO_PUBLIC_SUPABASE_URL, key: 'clave-anon-demo' });
  expect(cargar(null, { ...DEMO, EXPO_PUBLIC_APP_ENV: 'testflight' })).toMatchObject({ pruebas: true, url: DEMO.EXPO_PUBLIC_SUPABASE_URL });
});

test('desarrollo: solo lo configurado (sin producción)', () => {
  expect(cargar(null, {}, true)).toMatchObject({ url: '' });
});

test('sitio web: TestFlight solo el sitio privado de demostración; nunca mcp930.org', () => {
  expect(cargar('testflight', DEMO).sitio).toBe('');
  expect(cargar('testflight', { ...DEMO, EXPO_PUBLIC_SITE_URL: 'https://mcp930.org' }).sitio).toBe('');
  expect(cargar('testflight', { ...DEMO, EXPO_PUBLIC_SITE_URL: 'https://mac-demo.tailnet-ejemplo.ts.net:8443' }).sitio).toBe('https://mac-demo.tailnet-ejemplo.ts.net:8443');
  expect(cargar('production', {}).sitio).toBe('https://mcp930.org');
});

test('TestFlight contra producción SOLO con la marca explícita EXPO_PUBLIC_TESTFLIGHT_BACKEND=produccion', () => {
  expect(cargar('testflight', { EXPO_PUBLIC_TESTFLIGHT_BACKEND: 'produccion' }))
    .toMatchObject({ pruebas: true, enProduccion: true, url: PROD, key: 'sb_publishable_To7eDo0ZnOqm9AjlkJ7u6A_pNMFvRjX', sitio: 'https://mcp930.org' });
  // Ignora cualquier URL de demostración: con la marca siempre es el proyecto alojado.
  expect(cargar('testflight', { ...DEMO, EXPO_PUBLIC_TESTFLIGHT_BACKEND: 'produccion' }).url).toBe(PROD);
  // Otros valores o sin marca: aislamiento anterior.
  expect(cargar('testflight', { EXPO_PUBLIC_TESTFLIGHT_BACKEND: 'si' })).toMatchObject({ enProduccion: false, url: '' });
  // La marca no afecta a la compilación de producción ni al desarrollo.
  expect(cargar('production', { EXPO_PUBLIC_TESTFLIGHT_BACKEND: 'produccion' })).toMatchObject({ pruebas: false, enProduccion: false, url: PROD });
  expect(cargar(null, { EXPO_PUBLIC_TESTFLIGHT_BACKEND: 'produccion' }, true)).toMatchObject({ enProduccion: false, url: '' });
});
