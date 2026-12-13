/// <reference types="jest" />
// Regresión: en la pantalla real de administración, «Nueva categoría» no hacía nada. guard/must se recreaban en cada
// render, la pestaña Categorías recargaba sin fin y el estado «ocupado» descartaba la pulsación.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

const mockInserts: { t: string; payload: unknown }[] = [];
let mockSelects = 0;

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ tab: 'categorias' }),
  useRouter: () => ({ back: jest.fn(), push: jest.fn(), replace: jest.fn() }),
  useFocusEffect: jest.fn(),
}));
jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('expo-image-picker', () => ({ requestMediaLibraryPermissionsAsync: jest.fn(), launchImageLibraryAsync: jest.fn() }));
jest.mock('@/components/sheet-modal', () => ({ SheetModal: ({ children, visible }: { children: React.ReactNode; visible: boolean }) => (visible ? children : null) }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@/components/ui', () => {
  const { Pressable, Text } = require('react-native');
  return { tapFeedback: () => {}, Button: ({ label, onPress }: { label: string; onPress: () => void }) => <Pressable accessibilityRole="button" onPress={onPress}><Text>{label}</Text></Pressable> };
});
jest.mock('@/components/glass', () => {
  const { Pressable, View } = jest.requireActual('react-native');
  const Pass = ({ children, style }: { children?: React.ReactNode; style?: unknown }) => <View style={style}>{children}</View>;
  return { Material: Pass, FadeIn: Pass, MaterialFill: () => null, useReduceMotion: () => false, materialBackend: () => 'opaco',
    PressScale: ({ children, onPress, accessibilityLabel, style }: { children?: React.ReactNode; onPress?: () => void; accessibilityLabel?: string; style?: unknown }) =>
      <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} style={style}>{children}</Pressable>,
    GlassIconButton: ({ children, onPress, accessibilityLabel }: { children?: React.ReactNode; onPress: () => void; accessibilityLabel: string }) =>
      <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress}>{children}</Pressable> };
});
jest.mock('@/lib/tienda', () => ({ ...jest.requireActual('../src/lib/tienda-pure'), money: (n: number) => String(n), shareOrderPdf: jest.fn() }));
jest.mock('@/lib/use-admin', () => ({ useAdmin: () => ({ access: { perms: ['store_settings.params'] }, ready: true }) }));
jest.mock('@/lib/admin', () => ({ canAdmin: (a: { perms: string[] }, m: string, act: string) => a.perms.includes(`${m}.${act}`) }));
jest.mock('@/lib/supabase', () => {
  const chain = (t: string) => {
    const c: Record<string, unknown> = {};
    for (const k of ['order', 'eq', 'neq', 'limit']) c[k] = () => c;
    c.select = () => { if (t === 'tienda_categorias') mockSelects += 1; return c; };
    c.maybeSingle = async () => ({ data: null, error: null });
    c.insert = (payload: unknown) => { mockInserts.push({ t, payload }); return c; };
    // Con latencia, como la red real: sin ella React agrupa «ocupado» sí/no en un solo render y el bucle no aparece.
    c.then = (ok: (v: unknown) => unknown) => new Promise((r) => setTimeout(() => r({ data: [], error: null }), 20)).then(ok);
    return c;
  };
  return { supabase: { from: (t: string) => chain(t), rpc: async () => ({ data: [], error: null }) } };
});

import TiendaAdmin from '../src/app/admin/tienda';

beforeEach(() => { mockInserts.length = 0; mockSelects = 0; jest.spyOn(Alert, 'alert').mockImplementation(() => {}); });

test('Categorías carga una sola vez y «Nueva categoría» → Guardar inserta la categoría', async () => {
  // Como en el teléfono: las actualizaciones se aplican sin esperar a act() (en modo act React las retiene y el bucle no se ve).
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  try {
    render(<TiendaAdmin />);
    await waitFor(() => expect(screen.getByText('Nueva categoría')).toBeTruthy());
    await new Promise((r) => setTimeout(r, 400));
    expect(mockSelects).toBe(1);   // antes: recarga continua mientras la pestaña estaba abierta

    fireEvent.press(screen.getByText('Nueva categoría'));
    await waitFor(() => expect(screen.getByLabelText('Nombre')).toBeTruthy());
    fireEvent.changeText(screen.getByLabelText('Nombre'), 'Libros');
    fireEvent.press(screen.getByText('Guardar'));
    await waitFor(() => expect(mockInserts).toEqual([{ t: 'tienda_categorias', payload: { nombre: 'Libros' } }]));
    expect(Alert.alert).not.toHaveBeenCalled();
  } finally {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  }
});
