/// <reference types="jest" />
// RC8-03 · Administración móvil: los botones financieros siguen los permisos efectivos y la doble validación,
// y los cobros se registran en moneda única (sin campos de moneda ni tipo de cambio).
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';

const mockRpc: { fn: string; args: unknown }[] = [];
let mockLiqs: unknown[] = [];
let mockYo = 'u-yo';
const mockUpdates: { t: string; payload: unknown }[] = [];

jest.mock('expo-image-picker', () => ({ requestMediaLibraryPermissionsAsync: jest.fn(async () => ({ granted: true })), launchImageLibraryAsync: jest.fn(async () => ({ canceled: true, assets: [] })) }));
// Hojas propias (preparar liquidación, exportar Excel) y selector de justificantes: fuera del alcance de estas pruebas.
jest.mock('@/components/liquidacion-preparar', () => ({ PrepararLiquidacion: () => null }));
jest.mock('@/components/exportar-excel', () => ({ ExportarExcel: () => null }));
jest.mock('@/lib/justificante', () => ({ elegirJustificante: jest.fn(async () => null), bytesJustificante: jest.fn() }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@/lib/tienda', () => ({ ...jest.requireActual('../src/lib/tienda-pure'), money: (n: number, c: { simbolo?: string } | null) => `${c?.simbolo ?? ''}${Number(n).toFixed(2)}` }));
jest.mock('@/components/ui', () => {
  const { Pressable, Text } = require('react-native');
  return { Button: ({ label, onPress }: { label: string; onPress: () => void }) => <Pressable accessibilityRole="button" onPress={onPress}><Text>{label}</Text></Pressable> };
});
jest.mock('@/lib/supabase', () => {
  const tabla = (rows: unknown[], t = '') => { const c: Record<string, unknown> = {}; for (const k of ['select', 'order', 'eq', 'limit', 'neq']) c[k] = () => c; c.update = (payload: unknown) => { mockUpdates.push({ t, payload }); return c; }; c.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok); return c; };
  return {
    supabase: {
      auth: { getUser: async () => ({ data: { user: { id: mockYo } } }) },
      functions: { invoke: jest.fn(async () => ({ data: null, error: null })) },
      rpc: async (fn: string, args: unknown) => {
        mockRpc.push({ fn, args });
        if (fn === 'tienda_liquidaciones_admin') return { data: mockLiqs, error: null };
        if (fn === 'tienda_vendedores_opciones') return { data: [{ id: 'vd1', nombre: 'Taller Ana', codigo: 'V0001' }], error: null };
        if (fn === 'tienda_reporte') return { data: [], error: null };
        return { data: null, error: null };
      },
      from: (t: string) => tabla(t === 'tienda_vendedores' ? [{ id: 'vd1', codigo: 'V0001', nombre_comercial: 'Taller Ana', telefono_publico: null, instrucciones_pago: null, contacto_email: null, contacto_telefono: null, activo: true }]
        : t === 'tienda_categorias' ? [{ id: 'c1', nombre: 'Libros', activa: true, descuento_pct: 0, descuento_desde: null, descuento_hasta: null }]
        : t === 'tienda_articulos' ? [{ categoria_id: 'c1', vendedor_id: 'vd1' }, { categoria_id: 'c1', vendedor_id: 'vd2' }, { categoria_id: 'c1', vendedor_id: null }] : [], t),
    },
  };
});

import { Categorias, Finanzas, Vendedores } from '../src/components/tienda-gestion';

const s = new Proxy({}, { get: () => ({}) }) as Record<string, object>;
const cfg = { moneda: 'DOP', simbolo: 'RD$' } as never;
const must = async <T,>(p: PromiseLike<{ data: T; error: { message: string } | null }>) => { const r = await p; if (r.error) throw new Error(r.error.message); return r.data; };
const guard = async (fn: () => Promise<void>) => { await fn(); };
let respuesta: Record<string, string | boolean> | null = null;
const ask = jest.fn(async () => respuesta);
const permisos = (...p: string[]) => (m: string, a: string) => p.includes(`${m}.${a}`);

const liq = (o: Record<string, unknown>) => ({ id: 'l1', numero: 'LIQ-0001', vendedor: 'Taller Ana', estado: 'preparada', moneda: 'DOP', aporte_neto: 500, preparada_por: 'u-otra',
  saldo: { esperado: 500, recibido: 0, ajustes: 0, pendiente: 500, credito_disponible: 0, elegible_cierre: false }, cobros: [], regularizaciones: [], ...o });

beforeEach(() => { mockRpc.length = 0; mockYo = 'u-yo'; respuesta = null; ask.mockClear(); jest.spyOn(Alert, 'alert').mockImplementation(() => {}); });

test('valida quien tiene settle y no la preparó; quien la preparó ve el aviso y no puede validar', async () => {
  mockLiqs = [liq({})];
  const { unmount } = render(<Finanzas cfg={cfg} can={permisos('store_finance.view', 'store_finance.settle')} ask={ask} guard={guard} must={must} s={s} />);
  expect(await screen.findByText('Validar')).toBeTruthy();
  unmount();
  mockLiqs = [liq({ preparada_por: 'u-yo' })];
  render(<Finanzas cfg={cfg} can={permisos('store_finance.view', 'store_finance.settle', 'store_finance.prepare')} ask={ask} guard={guard} must={must} s={s} />);
  expect(await screen.findByText('La preparaste tú: debe validarla otra persona.')).toBeTruthy();
  expect(screen.queryByText('Validar')).toBeNull();
});

test('solo consulta: sin botones financieros ni preparación', async () => {
  mockLiqs = [liq({ estado: 'validada' })];
  render(<Finanzas cfg={cfg} can={permisos('store_finance.view')} ask={ask} guard={guard} must={must} s={s} />);
  // Rediseño: tarjeta compacta con colaborador, número, estado y cifras clave (esperado, recibido, pendiente).
  // El número se muestra con guion no separable (U+2011) para que no se parta entre líneas (sinCortes, d2b3c3c);
  // el dato sigue siendo «LIQ-0001». Se comprueba el carácter exacto: un guion normal aquí sería una regresión.
  expect(await screen.findByText('LIQ\u20110001')).toBeTruthy();
  expect(screen.queryByText('LIQ-0001')).toBeNull();
  expect(screen.getByText('Taller Ana')).toBeTruthy();
  expect(screen.getByText('Esperado')).toBeTruthy();
  for (const b of ['Validar', 'Registrar cobro', 'Proponer ajuste', 'Cerrar liquidación', 'Descartar']) expect(screen.queryByText(b)).toBeNull();
  expect(screen.queryByText('Preparar liquidación')).toBeNull();
});

test('registrar cobro: moneda única, sin moneda ni tipo de cambio en los datos', async () => {
  mockLiqs = [liq({ estado: 'validada' })];
  render(<Finanzas cfg={cfg} can={permisos('store_finance.view', 'store_finance.prepare')} ask={ask} guard={guard} must={must} s={s} />);
  respuesta = { fecha: '2026-12-10', metodo: 'deposito', importe: '250.50', comision: '5', ref: 'TRF-1', obs: '' };   // fecha elegida en el calendario (antes solo «hoy»)
  const boton = await screen.findByText('Registrar cobro');
  await act(async () => { fireEvent.press(boton); });
  const call = mockRpc.find((c) => c.fn === 'tienda_conciliacion_registrar');
  expect(call?.args).toEqual({ p_liquidacion: 'l1', p_datos: { fecha: '2026-12-10', metodo: 'deposito', importe_bruto: 250.5, comision: 5, referencia_bancaria: 'TRF-1' }, p_excepcion: null });
});

test('ajuste de crédito a favor: lo aprueba otra persona sin evidencia; quien lo propuso solo puede retirarlo', async () => {
  const g = { id: 'g1', tipo: 'credito_aplicado', estado: 'propuesta', importe: 100, motivo: 'Crédito previo del colaborador', propuesta_por: 'u-otra', justificantes: [] };
  mockLiqs = [liq({ estado: 'validada', regularizaciones: [g] })];
  const { unmount } = render(<Finanzas cfg={cfg} can={permisos('store_finance.settle')} ask={ask} guard={guard} must={must} s={s} />);
  fireEvent.press(await screen.findByText('Ver detalle'));               // los ajustes están en el detalle desplegable
  expect(await screen.findByText('Aprobar ajuste')).toBeTruthy();
  expect(screen.queryByText('Retirar')).toBeNull();
  unmount();
  mockLiqs = [liq({ estado: 'validada', regularizaciones: [{ ...g, propuesta_por: 'u-yo' }] })];
  render(<Finanzas cfg={cfg} can={permisos('store_finance.settle')} ask={ask} guard={guard} must={must} s={s} />);
  fireEvent.press(await screen.findByText('Ver detalle'));
  expect(await screen.findByText('Retirar')).toBeTruthy();
  expect(screen.queryByText('Aprobar ajuste')).toBeNull();
});

test('colaboradores: sin store_vendors.manage no se crea ni edita', async () => {
  const { unmount } = render(<Vendedores cfg={cfg} can={permisos('store_vendors.view')} ask={ask} guard={guard} must={must} s={s} />);
  expect(await screen.findByText('Taller Ana')).toBeTruthy();
  expect(screen.queryByText('Nuevo colaborador')).toBeNull();
  expect(screen.queryByText('Editar')).toBeNull();
  unmount();
  render(<Vendedores cfg={cfg} can={permisos('store_vendors.view', 'store_vendors.manage')} ask={ask} guard={guard} must={must} s={s} />);
  expect(await screen.findByText('Nuevo colaborador')).toBeTruthy();
});

test('promoción de categoría: pide confirmación avisando a los colaboradores y guarda % y fechas', async () => {
  mockUpdates.length = 0;
  let textoConfirmacion = '';
  (Alert.alert as jest.Mock).mockImplementation((_t: string, texto?: string, botones?: { text: string; onPress?: () => void }[]) => { textoConfirmacion = texto ?? ''; botones?.find((b) => b.text === 'Aplicar')?.onPress?.(); });
  render(<Categorias cfg={cfg} can={permisos('store_settings.params')} ask={ask} guard={guard} must={must} s={s} />);
  fireEvent.press(await screen.findByLabelText('Crear una promoción para Libros'));
  fireEvent.changeText(await screen.findByLabelText('Descuento de la categoría en porcentaje'), '20');
  expect(screen.getByText('Se avisará a los 2 colaboradores con artículos en «Libros», en la app y por correo.')).toBeTruthy();
  await act(async () => { fireEvent.press(screen.getByText('Guardar')); });
  expect(textoConfirmacion).toContain('Se avisará a los 2 colaboradores');
  expect(mockUpdates).toEqual([{ t: 'tienda_categorias', payload: { descuento_pct: 20, descuento_desde: null, descuento_hasta: null } }]);
});
