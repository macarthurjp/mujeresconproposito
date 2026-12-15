// Acceso con Face ID / Touch ID para Mi Tienda Solidaria (colaboradores).
// Reutiliza el mismo almacenamiento seguro que el panel privado (llavero del dispositivo, una sola cuenta por dispositivo):
// no hay credenciales nuevas ni otra lógica de sesión.
import { useEffect, useState } from 'react';
import { Alert, Switch, Text, View } from 'react-native';

import { Fila, m } from '@/components/mi-tienda-ui';
import { T } from '@/components/tienda-ds';
import { signOut } from '@/lib/admin';
import {
  biometricLabel, clearBiometricAdminCredentials, confirmWithBiometrics, deviceSupportsBiometrics,
  getBiometricLoginAvailable, getSessionPassword, saveBiometricAdminCredentials,
} from '@/lib/app-preferences';

async function activar(email: string, password: string, label: string) {
  if (!(await confirmWithBiometrics(`Activar ${label}`))) return false;
  await saveBiometricAdminCredentials(email, password);
  return true;
}

/** Tras entrar con correo y contraseña: ofrece activar Face ID / Touch ID si el dispositivo lo admite y aún no está activo. */
export async function ofrecerBiometria(email: string, password: string) {
  try {
    if (!(await deviceSupportsBiometrics()) || (await getBiometricLoginAvailable())) return;
    const label = await biometricLabel();
    Alert.alert(`¿Entrar con ${label} la próxima vez?`, `Podrás abrir Mi Tienda Solidaria sin escribir tu contraseña. Puedes desactivarlo cuando quieras.`, [
      { text: 'Ahora no', style: 'cancel' },
      { text: `Activar ${label}`, onPress: () => { void activar(email, password, label).catch(() => Alert.alert('No se pudo activar', 'Inténtalo de nuevo más tarde.')); } },
    ]);
  } catch { /* sin biometría disponible: no se ofrece nada */ }
}

/** Acciones de la hoja «Tu cuenta» (usuario-conectado.tsx). `tienda`: la cuenta gestiona un colaborador → Face ID / Touch ID y
 *  cierre de sesión. `cambiar`: cuenta sin colaborador en el portal → solo entrar con otra. `administracion`: solo cerrar sesión
 *  (Face ID del panel se activa en su pantalla principal). `alSalir` cierra la hoja antes de cerrar la sesión. */
export function CuentaAcceso({ email, modo = 'tienda', alSalir }: { email: string; modo?: 'tienda' | 'cambiar' | 'administracion'; alSalir?: () => void }) {
  const cambia = modo === 'cambiar';
  const [soporta, setSoporta] = useState(false);
  const [activo, setActivo] = useState(false);
  const [label, setLabel] = useState('Face ID');
  useEffect(() => {
    void Promise.all([deviceSupportsBiometrics(), getBiometricLoginAvailable(), biometricLabel()])
      .then(([s, a, l]) => { setSoporta(s); setActivo(a); setLabel(l); }).catch(() => {});
  }, []);

  const cambiar = (on: boolean) => {
    if (!on) { void clearBiometricAdminCredentials().then(() => setActivo(false)); return; }
    const saved = getSessionPassword();
    if (!saved || saved.email !== email.trim().toLowerCase()) {
      Alert.alert(`Activar ${label}`, `Por seguridad, cierra sesión y vuelve a entrar con tu contraseña: al entrar te ofreceremos activar ${label}.`);
      return;
    }
    void activar(saved.email, saved.password, label).then((ok) => { if (ok) setActivo(true); })
      .catch(() => Alert.alert('No se pudo activar', 'Inténtalo de nuevo más tarde.'));
  };

  const salir = () => Alert.alert(cambia ? 'Entrar con otra cuenta' : 'Cerrar sesión',
    modo === 'tienda' ? '¿Quieres salir de Mi Tienda Solidaria?' : modo === 'administracion' ? '¿Quieres salir del panel?' : `Se cerrará la sesión de ${email} y podrás entrar con el correo de colaborador.`, [
    { text: 'Cancelar', style: 'cancel' },
    { text: cambia ? 'Continuar' : 'Cerrar sesión', style: cambia ? 'default' : 'destructive', onPress: () => { alSalir?.(); void signOut(); } },
  ]);

  return (
    <View style={m.group}>
      {soporta && modo === 'tienda' ? <>
        <View style={[m.fila, { justifyContent: 'space-between' }]} accessible accessibilityRole="switch" accessibilityState={{ checked: activo }} accessibilityLabel={`Entrar con ${label}`}>
          <View style={{ flex: 1 }}>
            <Text style={m.filaTit}>Entrar con {label}</Text>
            <Text style={m.filaSub}>Sin escribir tu contraseña</Text>
          </View>
          <Switch value={activo} onValueChange={cambiar} trackColor={{ true: T.terracotta }} />
        </View>
        <View style={m.sep} />
      </> : null}
      <Fila icon={cambia ? 'swap-horizontal-outline' : 'log-out-outline'} titulo={cambia ? 'Entrar con otra cuenta' : 'Cerrar sesión'} sub={email} onPress={salir} />
    </View>
  );
}
