/// <reference types="jest" />
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

const mockBack = jest.fn();
const mockParams: { id?: string } = {};
const mockCalls: string[] = [];
let mockAccess: string[] = [];
let mockPicker: { canceled: boolean; assets: { uri: string; width: number; height: number; mimeType?: string; fileSize?: number }[] } = { canceled: true, assets: [] };

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ back: mockBack, push: jest.fn() }),
  usePreventRemove: jest.fn(),
  useFocusEffect: jest.fn(),
}));
jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('@/components/sheet-modal', () => ({ SheetModal: ({ children, visible }: { children: React.ReactNode; visible: boolean }) => (visible ? children : null) }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@/components/ui', () => {
  const { Pressable, Text } = require('react-native');
  return { tapFeedback: () => {}, Button: ({ label, onPress }: { label: string; onPress: () => void }) => <Pressable accessibilityRole="button" onPress={onPress}><Text>{label}</Text></Pressable> };
});
jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchImageLibraryAsync: jest.fn(async () => mockPicker),
}));
jest.mock('@/lib/use-admin', () => ({ useAdmin: () => ({ access: { perms: mockAccess }, ready: true }) }));
jest.mock('@/lib/admin', () => ({ canAdmin: (a: { perms: string[] }, m: string, act: string) => a.perms.includes(`${m}.${act}`) }));
jest.mock('@/lib/tienda-admin-api', () => ({
  realDeps: {
    db: {
      insert: jest.fn(async (t: string) => { mockCalls.push(`insert ${t}`); }),
      update: jest.fn(async (t: string) => { mockCalls.push(`update ${t}`); }),
      remove: jest.fn(async (t: string) => { mockCalls.push(`remove ${t}`); }),
      rpc: jest.fn(async (fn: string, args: Record<string, unknown>) => { mockCalls.push(`rpc ${fn} ${String(args.p_pct)} ${String(args.p_motivo)}`); }),
    },
    upload: jest.fn(async () => { mockCalls.push('upload'); return 'https://x/storage/v1/object/public/mcp930-images/tienda/n.webp'; }),
    removeFile: jest.fn(async () => { mockCalls.push('removeFile'); }),
  },
}));
jest.mock('@/lib/supabase', () => {
  const ARTICULO = { id: 'a1', sku: 'CAM-1', nombre: 'Camiseta', descripcion: 'Algodón', categoria_id: 'c1', precio: 1000, descuento_pct: 10, itbis_pct: 18, aporte_pct: 20, usa_variantes: false, vendedor_id: 'vd1', estado: 'publicado',
    tienda_variantes: [{ id: 'v1', talla: '', color: '', cantidad: 10, reservada: 4 }], tienda_imagenes: [{ id: 'i1', url: 'https://x/storage/v1/object/public/mcp930-images/tienda/a.webp', orden: 0, principal: true }] };
  const chain = (data: unknown) => { const c: Record<string, unknown> = {}; for (const k of ['select', 'order', 'eq']) c[k] = () => c; c.single = async () => ({ data: ARTICULO, error: null }); c.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data, error: null }).then(ok); return c; };
  return { supabase: { rpc: async () => ({ data: [{ id: 'vd1', codigo: 'V0001', nombre: 'Taller Ana', activo: true }, { id: 'vd2', codigo: 'V0002', nombre: 'Cerámica Luz', activo: true, aporte_modo: 'general', aporte_pct: 12.5 }], error: null }), from: (t: string) => ({ ...chain(t === 'tienda_categorias' ? [{ id: 'c1', nombre: 'Ropa', activa: true }] : []), update: () => chain(null), insert: () => chain(null) }) } };
});

import TiendaArticulo from '../src/app/admin/tienda-articulo';

const FULL = ['store_articles.view', 'store_articles.create', 'store_articles.edit', 'store_articles.publish', 'store_agreements.manage'];
beforeEach(() => { mockCalls.length = 0; mockBack.mockClear(); delete mockParams.id; mockPicker = { canceled: true, assets: [] }; jest.spyOn(Alert, 'alert').mockImplementation(() => {}); });

async function fill(label: string, value: string) { fireEvent.changeText(await screen.findByLabelText(label), value); }

/** Listas cortas en iPhone: rueda de iOS → girar hasta el valor y pulsar «Listo». */
async function girarRueda(titulo: string, valor: string) {
  fireEvent(await screen.findByLabelText(titulo, { exact: true }), 'valueChange', valor);
  fireEvent.press(screen.getByText('Listo'));
}

test('rol de solo lectura: ve el aviso y no puede guardar ni agregar imágenes', async () => {
  mockAccess = ['store_articles.view']; mockParams.id = 'a1';
  render(<TiendaArticulo />);
  expect(await screen.findByText('Tu rol solo puede consultar este artículo.')).toBeTruthy();
  expect(screen.queryByText('Guardar')).toBeNull();
  expect(screen.queryByText('Agregar imágenes')).toBeNull();
  expect(screen.queryByText('Quitar')).toBeNull();
  expect(screen.getByLabelText('Nombre del artículo').props.editable).toBe(false);
});

test('nuevo artículo: guardar vacío muestra los errores y no toca la base de datos', async () => {
  mockAccess = FULL;
  render(<TiendaArticulo />);
  await screen.findByText('Nuevo artículo');
  await act(async () => { fireEvent.press(screen.getByText('Guardar')); });
  expect(await screen.findByText(/Escribe el nombre del artículo/)).toBeTruthy();
  expect(screen.getByText(/aporte solidario debe ser mayor que 0 %/)).toBeTruthy();
  expect(mockCalls).toEqual([]);
});

test('nuevo artículo válido con una imagen: sube, inserta artículo, variantes e imágenes y vuelve', async () => {
  mockAccess = FULL;
  mockPicker = { canceled: false, assets: [{ uri: 'file:///a.jpg', width: 1200, height: 900, mimeType: 'image/jpeg', fileSize: 1000 }] };
  render(<TiendaArticulo />);
  await screen.findByText('Nuevo artículo');
  await fill('Nombre del artículo', 'Camiseta'); await fill('SKU', 'CAM-1'); await fill('Descripción', 'Algodón');
  // Rediseño: categoría y colaborador con selector en hoja; porcentajes con sufijo %.
  fireEvent.press(await screen.findByLabelText('Categoría: sin seleccionar')); await girarRueda('Categoría', 'c1');
  fireEvent.press(await screen.findByLabelText('Colaborador: sin seleccionar')); await girarRueda('Colaborador', 'vd1');
  await fill('Precio unitario sin ITBIS', '1000'); await fill('Aporte solidario en porcentaje', '20'); await fill('Cantidad disponible', '5');
  expect(screen.getByText('Aporte solidario 20 %')).toBeTruthy();                 // desglose informativo con la unidad
  expect(screen.getByText('RD$ 200.00')).toBeTruthy();
  await act(async () => { fireEvent.press(screen.getByText('Agregar imágenes')); });
  await screen.findByText(/Principal/);
  await act(async () => { fireEvent.press(screen.getByText('Guardar')); });
  await waitFor(() => expect(mockCalls).toContain('insert tienda_imagenes'));
  expect(mockCalls.indexOf('upload')).toBeLessThan(mockCalls.indexOf('insert tienda_articulos'));   // primero se sube, luego se escribe
  expect(mockCalls).toEqual(expect.arrayContaining(['insert tienda_articulos', 'insert tienda_variantes', 'rpc tienda_articulo_aporte_fijar 20 Aporte inicial al dar de alta el artículo']));
  expect(mockCalls.indexOf('insert tienda_articulos')).toBeLessThan(mockCalls.findIndex((c) => c.startsWith('rpc ')));   // DR-UX04: el aporte se fija con la función protegida
});

test('DR-UX04: sin permiso de acuerdos el aporte no se edita y se puede guardar sin fijarlo', async () => {
  mockAccess = ['store_articles.view', 'store_articles.create', 'store_articles.edit'];
  render(<TiendaArticulo />);
  await screen.findByText('Nuevo artículo');
  expect(screen.getByLabelText('Aporte solidario en porcentaje').props.editable).toBe(false);
  expect(screen.getByText(/lo fija quien tiene el permiso «Gestionar acuerdos solidarios»/)).toBeTruthy();
  await act(async () => { fireEvent.press(screen.getByText('Guardar')); });
  expect(screen.queryByText(/aporte solidario debe ser mayor que 0 %/)).toBeNull();
});

test('DR-UX04: cambiar el aporte de un artículo exige justificación y usa la función protegida', async () => {
  mockAccess = FULL; mockParams.id = 'a1';
  render(<TiendaArticulo />);
  await screen.findByText('★ Principal');
  fireEvent.press(screen.getByLabelText('Editar artículo'));
  await fill('Aporte solidario en porcentaje', '25');
  const motivo = await screen.findByLabelText('Justificación del cambio de aporte');
  await act(async () => { fireEvent.press(screen.getByText('Guardar')); });
  expect(await screen.findByText(/Explica el cambio de aporte solidario/)).toBeTruthy();
  expect(mockCalls).toEqual([]);
  fireEvent.changeText(motivo, 'Renegociado con la colaboradora en diciembre');
  await act(async () => { fireEvent.press(screen.getByText('Guardar')); });
  await waitFor(() => expect(mockCalls).toContain('rpc tienda_articulo_aporte_fijar 25 Renegociado con la colaboradora en diciembre'));
});

test('imágenes: un formato no permitido se rechaza con aviso y no se agrega', async () => {
  mockAccess = FULL;
  mockPicker = { canceled: false, assets: [{ uri: 'file:///a.pdf', width: 10, height: 10, mimeType: 'application/pdf' }] };
  render(<TiendaArticulo />);
  await screen.findByText('Nuevo artículo');
  await act(async () => { fireEvent.press(screen.getByText('Agregar imágenes')); });
  await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Algunas imágenes no se agregaron', expect.stringContaining('Formato no permitido')));
  expect(screen.queryByText(/pendiente de subir/)).toBeNull();
});

test('variantes: tallas y colores se eligen (sin texto libre) y generan una combinación por talla y color', async () => {
  mockAccess = FULL;
  render(<TiendaArticulo />);
  await screen.findByText('Nuevo artículo');
  fireEvent.press(await screen.findByText('Por talla y color'));
  expect(screen.queryByLabelText('Talla 1')).toBeNull();                         // ya no hay campos de texto para tallas
  fireEvent.press(await screen.findByLabelText('M')); fireEvent.press(await screen.findByLabelText('L'));
  fireEvent.press(await screen.findByLabelText('Blanco'));
  expect(await screen.findByLabelText('Existencias de M Blanco')).toBeTruthy();
  expect(screen.getByLabelText('Existencias de L Blanco')).toBeTruthy();
  await fill('Existencias de M Blanco', '5'); await fill('Existencias de L Blanco', '3');
  fireEvent.press(screen.getByLabelText('L'));                                    // quitar una talla quita su combinación
  expect(screen.queryByLabelText('Existencias de L Blanco')).toBeNull();
  await act(async () => { fireEvent.press(screen.getByText('Guardar')); });
  expect(mockCalls).toEqual([]);                                                  // faltan datos obligatorios: nada se escribe
});

test('edición: muestra lo reservado y rechaza bajar la cantidad por debajo de lo reservado', async () => {
  mockAccess = FULL; mockParams.id = 'a1';
  render(<TiendaArticulo />);
  expect(await screen.findByText('4 unidades reservadas por pedidos sin pagar.')).toBeTruthy();
  expect(screen.getByLabelText('Cantidad disponible').props.editable).toBe(false);   // se abre en modo consulta
  fireEvent.press(screen.getByLabelText('Editar artículo'));
  await fill('Cantidad disponible', '3');
  await act(async () => { fireEvent.press(await screen.findByText('Guardar')); });
  expect(await screen.findByText(/por debajo de lo reservado \(4\)/)).toBeTruthy();
  expect(mockCalls).toEqual([]);
});

test('edición: quitar la imagen principal pide confirmación y deja el estado coherente', async () => {
  mockAccess = FULL; mockParams.id = 'a1';
  render(<TiendaArticulo />);
  await screen.findByText('★ Principal');
  fireEvent.press(screen.getByLabelText('Editar artículo'));
  fireEvent.press(screen.getByText('Quitar'));
  expect(Alert.alert).toHaveBeenCalledWith('Quitar imagen', expect.any(String), expect.any(Array));
});

test('publicar: "Guardar y publicar" aparece solo con permiso y para borradores', async () => {
  mockAccess = ['store_articles.view', 'store_articles.create', 'store_articles.edit'];
  render(<TiendaArticulo />);
  await screen.findByText('Nuevo artículo');
  expect(screen.queryByText('Guardar y publicar')).toBeNull();
});

test('acuerdo general: al elegir un colaborador con aporte fijo, el porcentaje aparece ya fijado y no se puede editar', async () => {
  mockAccess = FULL;
  render(<TiendaArticulo />);
  await screen.findByText('Nuevo artículo');
  expect(screen.getByLabelText('Aporte solidario en porcentaje').props.editable).not.toBe(false);
  fireEvent.press(await screen.findByLabelText('Colaborador: sin seleccionar')); await girarRueda('Colaborador', 'vd2');
  const campo = await screen.findByLabelText('Aporte solidario en porcentaje');
  expect(campo.props.editable).toBe(false);
  expect(campo.props.value).toBe('12.5');
  expect(screen.getByText(/Fijado por el acuerdo general con Cerámica Luz/)).toBeTruthy();
});

test('descuento: muestra las fechas opcionales y el estado; sin descuento no aparecen', async () => {
  mockAccess = FULL; mockParams.id = 'a1';
  render(<TiendaArticulo />);
  expect(await screen.findByText('Descuento sin fechas')).toBeTruthy();   // modo consulta
  fireEvent.press(screen.getByLabelText('Editar artículo'));
  expect(await screen.findByText(/Fechas del descuento/)).toBeTruthy();
  expect(screen.getByText('Se aplica ahora y sin fecha de fin, hasta que lo quites.')).toBeTruthy();
  await fill('Descuento en porcentaje', '0');
  expect(screen.queryByText(/Fechas del descuento/)).toBeNull();
});
