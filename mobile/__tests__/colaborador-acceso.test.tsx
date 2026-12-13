/// <reference types="jest" />
// Acceso del colaborador desde la ficha de la app (2026-12-13): invitar, confirmar una cuenta existente, revocar y
// los avisos cuando falta el contacto o no hay permiso. El servidor decide; aquí solo se comprueba lo que la app envía.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';

let mockAcceso: Record<string, unknown> = { acceso_estado: 'sin_acceso', cuenta: null, invitaciones: [] };
const mockRpc: { fn: string; args: unknown }[] = [];
const mockInvoke = jest.fn();

jest.mock('@/components/ui', () => {
  const { Pressable, Text } = require('react-native');
  return { Button: ({ label, onPress }: { label: string; onPress: () => void }) => <Pressable accessibilityRole="button" onPress={onPress}><Text>{label}</Text></Pressable> };
});
jest.mock('@/lib/supabase', () => ({
  supabase: {
    functions: { invoke: (...a: unknown[]) => mockInvoke(...a) },
    rpc: async (fn: string, args: unknown) => { mockRpc.push({ fn, args }); return fn === 'tienda_colab_acceso_admin' ? { data: mockAcceso, error: null } : { data: null, error: null }; },
  },
}));

import { AccesoColaborador } from '../src/components/colaborador-acceso';

const V = { id: '11111111-1111-1111-1111-111111111111', nombre_comercial: 'Taller Ana', contacto_nombre: 'Ana', contacto_email: 'ana@ejemplo.com', contacto_telefono: '+18095550111', activo: true };
const pintar = async (props: Partial<Parameters<typeof AccesoColaborador>[0]> = {}) => { render(<AccesoColaborador v={V} puedeGestionar {...props} />); await act(async () => { await new Promise((r) => setTimeout(r, 5)); }); };
const alertas = () => (Alert.alert as jest.Mock).mock.calls;

beforeEach(() => {
  mockAcceso = { acceso_estado: 'sin_acceso', cuenta: null, invitaciones: [] }; mockRpc.length = 0; mockInvoke.mockReset();
  jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, botones) => { const ok = (botones || []).find((b) => b.style !== 'cancel'); ok?.onPress?.(); });
});

test('invita con el correo de contacto (editable) y avisa del envío', async () => {
  mockInvoke.mockResolvedValue({ data: { ok: true, message: 'Invitación enviada por correo.' }, error: null });
  await pintar();
  fireEvent.press(screen.getByText('Invitar a Mi Tienda Solidaria'));
  expect(screen.getByLabelText('Correo de acceso').props.value).toBe('ana@ejemplo.com');
  fireEvent.changeText(screen.getByLabelText('Correo de acceso'), ' Acceso@Ejemplo.com ');
  await act(async () => { fireEvent.press(screen.getByText('Enviar invitación')); });
  expect(mockInvoke).toHaveBeenCalledWith('manage-users', { body: { action: 'invite_collaborator', vendedorId: V.id, email: 'acceso@ejemplo.com', nombre: 'Ana' } });
  expect(alertas().some(([t]) => t === 'Invitación enviada')).toBe(true);
});

test('si el correo ya tiene cuenta, pide confirmarlo y reenvía con confirmExisting', async () => {
  const conflicto = new Response(JSON.stringify({ ok: false, needsConfirmation: true, error: 'Ese correo ya tiene una cuenta de MCP930.', cuenta: { nombre: 'Ana' } }), { status: 409 });
  mockInvoke.mockResolvedValueOnce({ data: null, error: { message: 'Edge Function returned a non-2xx status code', context: conflicto } })
    .mockResolvedValueOnce({ data: { ok: true, message: 'Invitación creada.' }, error: null });
  await pintar();
  fireEvent.press(screen.getByText('Invitar a Mi Tienda Solidaria'));
  await act(async () => { fireEvent.press(screen.getByText('Enviar invitación')); });
  expect(alertas().some(([t]) => t === 'Ese correo ya tiene cuenta')).toBe(true);
  expect(mockInvoke).toHaveBeenLastCalledWith('manage-users', { body: { action: 'invite_collaborator', vendedorId: V.id, email: 'ana@ejemplo.com', confirmExisting: true } });
});

test('con una invitación pendiente: no ofrece otra y permite revocarla', async () => {
  mockAcceso = { acceso_estado: 'invitado', cuenta: null, invitaciones: [{ id: 'inv1', email: 'ana@ejemplo.com', estado: 'pendiente', created_at: '2026-12-13T10:00:00Z', expira_at: '2026-12-20T10:00:00Z' }] };
  await pintar();
  expect(screen.queryByText('Invitar a Mi Tienda Solidaria')).toBeNull();
  expect(screen.getByText('Pendiente')).toBeTruthy();
  await act(async () => { fireEvent.press(screen.getByText('Revocar')); });
  expect(mockRpc).toContainEqual({ fn: 'tienda_colab_invitacion_revocar', args: { p_id: 'inv1', p_motivo: null } });
});

test('sin correo o teléfono válidos explica qué completar; sin permiso no muestra acciones', async () => {
  await pintar({ v: { ...V, contacto_telefono: null } });
  expect(screen.queryByText('Invitar a Mi Tienda Solidaria')).toBeNull();
  expect(screen.getByText(/completa en la ficha/)).toBeTruthy();
  screen.unmount();
  await pintar({ puedeGestionar: false });
  expect(screen.queryByText('Invitar a Mi Tienda Solidaria')).toBeNull();
});

test('reenviar una invitación pendiente manda otra al mismo correo; si caducó ofrece una nueva', async () => {
  mockInvoke.mockResolvedValue({ data: { ok: true, reenvio: true, message: 'Invitación reenviada.' }, error: null });
  mockAcceso = { acceso_estado: 'invitado', cuenta: null, invitaciones: [{ id: 'inv1', email: 'ana@ejemplo.com', estado: 'pendiente', created_at: '2026-12-13T10:00:00Z', expira_at: '2026-12-20T10:00:00Z' }] };
  await pintar();
  await act(async () => { fireEvent.press(screen.getByText('Reenviar')); });
  expect(mockInvoke).toHaveBeenCalledWith('manage-users', { body: { action: 'invite_collaborator', vendedorId: V.id, email: 'ana@ejemplo.com', nombre: 'Ana' } });
  screen.unmount();
  mockAcceso = { acceso_estado: 'sin_acceso', cuenta: null, invitaciones: [{ id: 'inv1', email: 'ana@ejemplo.com', estado: 'expirada', created_at: '2026-12-01T10:00:00Z', expira_at: '2026-12-08T10:00:00Z' }] };
  await pintar();
  expect(screen.getByText('Caducada')).toBeTruthy();
  expect(screen.getByText('Enviar una invitación nueva')).toBeTruthy();
});

test('vinculación bloqueada: explica el motivo y ofrece una invitación nueva', async () => {
  mockAcceso = { acceso_estado: 'bloqueado', cuenta: null, invitaciones: [{ id: 'inv1', email: 'ana@ejemplo.com', estado: 'bloqueada', motivo: 'la cuenta ya tiene un rol administrativo', created_at: '2026-12-13T10:00:00Z', expira_at: '2026-12-20T10:00:00Z' }] };
  await pintar();
  expect(screen.getByText('No se pudo vincular la cuenta')).toBeTruthy();
  expect(screen.getAllByText(/la cuenta ya tiene un rol administrativo/).length).toBeGreaterThan(0);
  expect(screen.getByText('Enviar una invitación nueva')).toBeTruthy();
});

test('si la cuenta tiene un rol administrativo, avisa al invitar sin pedir confirmación', async () => {
  const conflicto = new Response(JSON.stringify({ ok: false, conflicto: true, error: 'Esa cuenta tiene el rol «Editor» en MCP930.' }), { status: 409 });
  mockInvoke.mockResolvedValueOnce({ data: null, error: { message: 'non-2xx', context: conflicto } });
  await pintar();
  fireEvent.press(screen.getByText('Invitar a Mi Tienda Solidaria'));
  await act(async () => { fireEvent.press(screen.getByText('Enviar invitación')); });
  expect(alertas().some(([t, m]) => t === 'No se puede invitar a esa cuenta' && String(m).includes('Editor'))).toBe(true);
  expect(mockInvoke).toHaveBeenCalledTimes(1);
});
