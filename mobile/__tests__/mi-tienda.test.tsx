/// <reference types="jest" />
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

let mockRpc: Record<string, { data: unknown; error: { message: string } | null }> = {};
const mockCalls: string[] = [];
jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() }, useFocusEffect: (cb: () => void) => { const { useEffect } = require('react'); useEffect(cb, [cb]); } }));
// Materiales (Liquid Glass/Reanimated) sin módulos nativos en Jest: componentes de paso con la misma API.
jest.mock('@/components/glass', () => {
  const { Pressable, View } = jest.requireActual('react-native');
  const Pass = ({ children, style }: { children?: React.ReactNode; style?: unknown }) => <View style={style}>{children}</View>;
  return {
    Material: Pass, FadeIn: Pass, MaterialFill: () => null, useReduceMotion: () => false, materialBackend: () => 'opaco',
    PressScale: ({ children, onPress, accessibilityLabel, disabled, style }: { children?: React.ReactNode; onPress?: () => void; accessibilityLabel?: string; disabled?: boolean; style?: unknown }) =>
      <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} disabled={disabled} onPress={onPress} style={style}>{children}</Pressable>,
    GlassIconButton: ({ children, onPress, accessibilityLabel }: { children?: React.ReactNode; onPress: () => void; accessibilityLabel: string }) =>
      <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress}>{children}</Pressable>,
  };
});
jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('@/components/ui', () => {
  const { Pressable, Text } = require('react-native');
  return { tapFeedback: () => {}, Button: ({ label, onPress }: { label: string; onPress: () => void }) => <Pressable accessibilityRole="button" onPress={onPress}><Text>{label}</Text></Pressable> };
});
jest.mock('@/lib/supabase', () => ({ supabase: {
  rpc: async (fn: string, args: unknown) => { mockCalls.push(`${fn} ${JSON.stringify(args ?? {})}`); return mockRpc[fn] ?? { data: null, error: null }; },
  auth: { refreshSession: async () => ({}) },
} }));

// Sesión y sección «Cuenta» (Face ID/Keychain/AsyncStorage son nativos): sesión fija y sección de paso con su texto visible.
const mockAccess = { email: 'colab@test.local', isSuperAdmin: false, isRevoked: false, permissions: [] as string[], modulePermissions: ['store_portal.access'], roleName: 'Colaborador', nombre: 'Colab' };
let mockAccessActual = mockAccess;
jest.mock('@/lib/use-admin', () => ({ useAdmin: () => ({ access: mockAccessActual, ready: true }) }));
jest.mock('@/components/acceso-biometrico', () => {
  const { Text } = require('react-native');
  return { CuentaAcceso: ({ email }: { email: string }) => <Text>{`Cerrar sesión · ${email}`}</Text>, ofrecerBiometria: async () => {} };
});

import MiTienda from '../src/app/mi-tienda/index';

beforeEach(() => { mockCalls.length = 0; jest.spyOn(Alert, 'alert').mockImplementation(() => {}); });

test('sin perfil y con invitación vigente: muestra la invitación y la acepta una vez', async () => {
  mockRpc = { tienda_portal_perfil: { data: null, error: { message: 'sin acceso' } }, tienda_colab_mi_invitacion: { data: { id: 'i1', colaborador: 'Taller Ana', codigo: 'V0001', expira_at: '2026-12-31T00:00:00Z', vigente: true }, error: null },
    tienda_colab_aceptar: { data: { vendedor: 'v1' }, error: null } };
  render(<MiTienda />);
  expect(await screen.findByText('Invitación de MCP930')).toBeTruthy();
  expect(screen.getByText(/Taller Ana/)).toBeTruthy();
  await act(async () => { fireEvent.press(screen.getByText('Aceptar y entrar')); });
  await waitFor(() => expect(mockCalls).toContain('tienda_colab_aceptar {"p_invitacion":"i1"}'));
});

test('invitación bloqueada por un caso ambiguo: avisa y no entra', async () => {
  mockRpc = { tienda_portal_perfil: { data: null, error: { message: 'sin acceso' } }, tienda_colab_mi_invitacion: { data: { id: 'i2', colaborador: 'Taller Ana', codigo: 'V0001', expira_at: '2026-12-31T00:00:00Z', vigente: true }, error: null },
    tienda_colab_aceptar: { data: { bloqueada: true, mensaje: 'MCP930 revisará el caso.' }, error: null } };
  render(<MiTienda />);
  const boton = await screen.findByText('Aceptar y entrar');
  await act(async () => { fireEvent.press(boton); });
  await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Invitación en revisión', 'MCP930 revisará el caso.'));
});

test('sin perfil ni invitación: explica que no hay acceso', async () => {
  mockRpc = { tienda_portal_perfil: { data: null, error: { message: 'sin acceso' } }, tienda_colab_mi_invitacion: { data: null, error: null } };
  render(<MiTienda />);
  expect(await screen.findByText('Sin acceso a Mi Tienda Solidaria')).toBeTruthy();
  // Sin acceso también se puede cerrar sesión (p. ej. entró con otro correo).
  expect(screen.getByText('Cerrar sesión · colab@test.local')).toBeTruthy();
});

test('cuenta de administración sin perfil de colaborador: lleva a la administración, no a un callejón sin salida', async () => {
  mockAccessActual = { ...mockAccess, email: 'admin@test.local', modulePermissions: ['store_orders.view'] };
  mockRpc = { tienda_portal_perfil: { data: null, error: { message: 'sin acceso' } }, tienda_colab_mi_invitacion: { data: null, error: null } };
  render(<MiTienda />);
  expect(await screen.findByText('Esta es una cuenta de administración')).toBeTruthy();
  expect(screen.getByText('Abrir la administración de la tienda')).toBeTruthy();
  expect(screen.queryByText('Sin acceso a Mi Tienda Solidaria')).toBeNull();
  mockAccessActual = mockAccess;
});

test('colaborador activo: resumen propio, acuerdo de solo lectura y avisos', async () => {
  mockRpc = { tienda_portal_perfil: { data: { id: 'v1', codigo: 'V0001', nombre_comercial: 'Taller Ana', pais: 'DO', activo: true, aporte_modo: 'general', aporte_pct: 15 }, error: null },
    tienda_portal_resumen: { data: { ventas_pagadas: 1180, ventas_completadas: 1180, pedidos_recibidos: 2, pendientes_pago: 1, pendientes_entrega: 0, articulos_activos: 3, aporte_generado: 150, aporte_recibido: 0, aporte_pendiente: 150, acuerdo: { modo: 'general', pct: 15 } }, error: null },
    tienda_mis_avisos: { data: [{ id: 'n1', titulo: 'Artículo aprobado · Bolso', cuerpo: 'Ya está publicado.', fecha: '2026-12-04T10:00:00Z', leida: false }], error: null } };
  render(<MiTienda />);
  expect(await screen.findByText('Taller Ana')).toBeTruthy();
  expect(screen.getByText(/aporte solidario general del 15 %/)).toBeTruthy();
  expect(screen.getByText('Artículo aprobado · Bolso')).toBeTruthy();
  expect(screen.getByText('Mis artículos')).toBeTruthy();
});

// ---------- Mis promociones ----------
import { MisPromociones } from '../src/components/promociones-colaborador';
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

test('mis promociones: crea una para todos los artículos y no deja duplicar el alcance', async () => {
  mockCalls.length = 0;
  const onChanged = jest.fn();
  const existente = { id: 'p1', categoria_id: 'h', categoria: 'Hogar', descuento_pct: 25, descuento_desde: null, descuento_hasta: null, vigente: 25, articulos: 4 };
  render(<MisPromociones promos={[existente]} cats={[{ id: 'h', nombre: 'Hogar', activa: true }]} categoriasConArticulos={['h']} onChanged={onChanged} />);
  expect(screen.getByText('«Hogar»')).toBeTruthy();
  fireEvent.press(screen.getByText('Nueva promoción'));
  fireEvent.changeText(await screen.findByLabelText('Descuento de la promoción en porcentaje'), '15');
  await act(async () => { fireEvent.press(screen.getByText('Guardar')); });
  expect(mockCalls).toEqual(['tienda_portal_promocion_guardar {"p_id":null,"p_categoria":null,"p_pct":15,"p_desde":null,"p_hasta":null}']);
  expect(onChanged).toHaveBeenCalled();
});
