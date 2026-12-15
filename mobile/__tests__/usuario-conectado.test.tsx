/// <reference types="jest" />
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

let mockPerfil: { data: unknown; error: { message: string } | null } = { data: null, error: null };
const mockSignOut = jest.fn(async () => ({}));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (h: string) => mockPush(h) } }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('@/components/glass', () => {
  const { Pressable, View } = jest.requireActual('react-native');
  const Pass = ({ children, style }: { children?: React.ReactNode; style?: unknown }) => <View style={style}>{children}</View>;
  return { Material: Pass, FadeIn: Pass, MaterialFill: () => null, useReduceMotion: () => false, materialBackend: () => 'opaco', GlassIconButton: Pass,
    PressScale: ({ children, onPress, accessibilityLabel }: { children?: React.ReactNode; onPress?: () => void; accessibilityLabel?: string }) =>
      <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress}>{children}</Pressable> };
});
jest.mock('@/components/ui', () => ({ tapFeedback: () => {}, Button: () => null }));
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: async () => mockPerfil } }));
jest.mock('@/lib/admin', () => ({ signOut: () => mockSignOut() }));
jest.mock('@/lib/app-preferences', () => ({ deviceSupportsBiometrics: async () => true, getBiometricLoginAvailable: async () => false, biometricLabel: async () => 'Face ID',
  getSessionPassword: () => null, clearBiometricAdminCredentials: async () => {}, confirmWithBiometrics: async () => true, saveBiometricAdminCredentials: async () => {} }));

import { UsuarioConectado } from '../src/components/usuario-conectado';

const ACCESO = { isSuperAdmin: true, permissions: [], modulePermissions: [], roleName: 'Super Admin', isRevoked: false, nombre: 'Ana Nombre Muy Largo Pérez', email: 'correo.bastante.largo@test.local' };
const abrir = async () => { await act(async () => { fireEvent.press(screen.getByRole('button', { name: /^Tu cuenta/ })); }); };
beforeEach(() => { mockSignOut.mockClear(); mockPush.mockClear(); jest.spyOn(Alert, 'alert').mockImplementation(() => {}); });

test('la cabecera solo muestra el círculo; el nombre y el correo completos están en la hoja', async () => {
  render(<UsuarioConectado access={ACCESO} />);
  expect(screen.getByText('AN')).toBeTruthy();
  expect(screen.queryByText(ACCESO.nombre)).toBeNull();
  await abrir();
  expect(screen.getByText(ACCESO.nombre)).toBeTruthy();
  expect(screen.getAllByText(ACCESO.email).length).toBeGreaterThan(0);
  expect(screen.getByText('Cerrar sesión')).toBeTruthy();
  expect(screen.queryByText('Entrar con otra cuenta')).toBeNull();
});

test('portal con cuenta de administración, o si falla el perfil: se puede entrar con otra cuenta', async () => {
  mockPerfil = { data: null, error: { message: 'sin acceso' } };
  render(<UsuarioConectado access={ACCESO} tienda />);
  await abrir();
  expect(screen.queryByText('Perfil y acuerdo')).toBeNull();
  await act(async () => { fireEvent.press(screen.getByText('Entrar con otra cuenta')); });
  const botones = (Alert.alert as jest.Mock).mock.calls.at(-1)![2] as { text: string; onPress?: () => void }[];
  expect(mockSignOut).not.toHaveBeenCalled();   // primero se confirma
  await act(async () => { botones.find((b) => b.text === 'Continuar')!.onPress!(); });
  expect(mockSignOut).toHaveBeenCalledTimes(1);
});

test('colaborador: su tienda, la persona de contacto, su perfil, Face ID y cerrar sesión', async () => {
  mockPerfil = { data: { nombre_comercial: 'Taller Ana', contacto_nombre: 'Ana Pérez', logo_url: null }, error: null };
  render(<UsuarioConectado access={{ ...ACCESO, roleName: 'Colaborador' }} tienda />);
  await waitFor(() => expect(screen.getByText('TA')).toBeTruthy());
  await abrir();
  expect(screen.getByText('Taller Ana')).toBeTruthy();
  expect(screen.getByText('Ana Pérez')).toBeTruthy();
  expect(await screen.findByText('Entrar con Face ID')).toBeTruthy();
  expect(screen.getByText('Cerrar sesión')).toBeTruthy();
  await act(async () => { fireEvent.press(screen.getByText('Perfil y acuerdo')); });
  expect(mockPush).toHaveBeenCalledWith('/mi-tienda/perfil');
  expect(screen.queryByText('Perfil y acuerdo')).toBeNull();   // la hoja se cierra
});
