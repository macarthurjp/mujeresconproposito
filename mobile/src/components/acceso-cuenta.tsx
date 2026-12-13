// Mi Tienda (app): cambiar la contraseña o el correo de acceso sin salir de la app (antes solo en Mi Tienda web).
// Mismas reglas y mismo efecto que la web: supabase.auth.updateUser con la sesión del colaborador.
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';

import { m, Nota } from '@/components/mi-tienda-ui';
import { SheetHeader } from '@/components/sheet-header';
import { SheetModal } from '@/components/sheet-modal';
import { Campo, Entrada, EntradaCorreo } from '@/components/tienda-form';
import { C } from '@/constants/theme';
import { errorClaveNueva, errorCorreoNuevo } from '@/lib/mi-tienda';
import { supabase } from '@/lib/supabase';
import { errorEmail, normalizarEmail } from '@/lib/tienda-form';

export type CambioAcceso = 'clave' | 'correo';

export function AccesoCuenta({ tipo, correoActual, onClose }: { tipo: CambioAcceso; correoActual: string | null; onClose: () => void }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [correo, setCorreo] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const guardar = async () => {
    if (busy) return;
    const e = tipo === 'clave' ? errorClaveNueva(a, b) : errorCorreoNuevo(correo, correoActual, errorEmail);
    setError(e); if (e) return;
    setBusy(true);
    const { error: err } = await supabase.auth.updateUser(tipo === 'clave' ? { password: a } : { email: normalizarEmail(correo).toLowerCase() });
    setBusy(false);
    if (err) {
      const msg = /different from the old/i.test(err.message) ? 'La contraseña nueva debe ser distinta de la actual.'
        : /already (been )?registered|already exists/i.test(err.message) ? 'Ese correo ya pertenece a otra cuenta.'
        : /weak|pwned|leaked/i.test(err.message) ? 'Esa contraseña es demasiado fácil de adivinar. Elige otra.'
        : err.message;
      return setError(msg);
    }
    onClose();
    if (tipo === 'clave') Alert.alert('Contraseña actualizada', 'La próxima vez que entres, usa la contraseña nueva.');
    else Alert.alert('Revisa tu correo nuevo', 'Te enviamos un enlace de confirmación. Hasta que lo abras, sigues entrando con tu correo actual.');
  };

  const clave = tipo === 'clave';
  return (
    <SheetModal visible onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <SheetHeader eyebrow="Acceso" title={clave ? 'Cambiar contraseña' : 'Cambiar correo de acceso'}
          left={{ label: 'Cancelar', onPress: onClose }}
          right={{ label: busy ? '…' : clave ? 'Cambiar' : 'Enviar', strong: true, disabled: busy, onPress: () => void guardar() }} />
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
            {clave ? <View style={m.card}>
              <Campo label="Nueva contraseña" required hint="Al menos 8 caracteres.">
                <Entrada value={a} onChangeText={(x) => { setA(x); setError(''); }} secureTextEntry autoFocus autoCapitalize="none" autoCorrect={false}
                  textContentType="newPassword" autoComplete="new-password" maxLength={72} accessibilityLabel="Nueva contraseña" />
              </Campo>
              <Campo label="Repite la contraseña" required error={error}>
                <Entrada value={b} onChangeText={(x) => { setB(x); setError(''); }} secureTextEntry autoCapitalize="none" autoCorrect={false} error={error}
                  textContentType="newPassword" autoComplete="new-password" maxLength={72} accessibilityLabel="Repite la contraseña" returnKeyType="done" onSubmitEditing={() => void guardar()} />
              </Campo>
            </View> : <>
              <Nota>Te enviaremos un enlace de confirmación al correo nuevo. Hasta que lo abras, sigues entrando con {correoActual || 'tu correo actual'}.</Nota>
              <View style={m.card}>
                <Campo label="Correo nuevo" required error={error}>
                  <EntradaCorreo value={correo} onChangeText={(x) => { setCorreo(x); setError(''); }} autoFocus error={error} accessibilityLabel="Correo nuevo"
                    returnKeyType="send" onSubmitEditing={() => void guardar()} />
                </Campo>
              </View>
            </>}
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </SheetModal>
  );
}
