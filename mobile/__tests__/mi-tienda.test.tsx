/// <reference types="jest" />
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

let mockRpc: Record<string, { data: unknown; error: { message: string } | null }> = {};
const mockCalls: string[] = [];
jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() }, useFocusEffect: (cb: () => void) => { const { useEffect } = require('react'); useEffect(cb, [cb]); } }));
jest.mock('@/components/ui', () => {
  const { Pressable, Text } = require('react-native');
  return { tapFeedback: () => {}, Button: ({ label, onPress }: { label: string; onPress: () => void }) => <Pressable accessibilityRole="button" onPress={onPress}><Text>{label}</Text></Pressable> };
});
jest.mock('@/lib/supabase', () => ({ supabase: {
  rpc: async (fn: string, args: unknown) => { mockCalls.push(`${fn} ${JSON.stringify(args ?? {})}`); return mockRpc[fn] ?? { data: null, error: null }; },
  auth: { refreshSession: async () => ({}) },
} }));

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
