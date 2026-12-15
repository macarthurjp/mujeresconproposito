import { Ionicons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';

import { AdminLogin } from '@/components/admin-login';
import { UsuarioConectado } from '@/components/usuario-conectado';
import { KeyboardDoneBar } from '@/components/tienda-ds';
import { C, sans } from '@/constants/theme';
import { useAdmin } from '@/lib/use-admin';

// Mi Tienda Solidaria: misma sesión y mismo inicio de sesión por invitación que el panel privado.
/** «‹ Mi tienda» cuando una pantalla del portal es la primera de su pila (enlace, aviso o recarga): siempre hay forma de volver. */
const volverAlPortal = ({ navigation }: { navigation: { getState: () => { index: number } } }) => (navigation.getState().index > 0 ? {} : {
  headerLeft: () => (
    <Pressable accessibilityRole="button" accessibilityLabel="Volver a Mi Tienda Solidaria" hitSlop={10} onPress={() => router.replace('/mi-tienda')}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', height: 40, paddingRight: 8 }, pressed && { opacity: 0.6 }]}>
      <Ionicons name="chevron-back" size={22} color={C.ink} /><Text style={{ fontFamily: sans, fontSize: 17, color: C.ink, marginLeft: 1 }} maxFontSizeMultiplier={1.2}>Mi tienda</Text>
    </Pressable>),
});

export default function MiTiendaLayout() {
  const { access, ready } = useAdmin();
  if (!ready) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg }}><ActivityIndicator color={C.wine} /></View>;
  if (!access) return <AdminLogin tienda titulo="Acceso de colaboradores" texto="Para colaboradores invitados por MCP930. Inicia sesión con el correo en el que recibiste la invitación." />;
  return (
    <>
    <Stack screenOptions={{ headerTintColor: C.ink, headerStyle: { backgroundColor: C.bg }, headerShadowVisible: false, headerTitleStyle: { fontFamily: sans, fontWeight: '600', color: C.ink },
      headerBackTitle: 'Atrás', contentStyle: { backgroundColor: C.bg }, animation: Platform.OS === 'android' ? 'ios_from_right' : 'default' }}>
      <Stack.Screen name="index" options={{ title: 'Mi Tienda Solidaria', headerLeft: () => (
        <Pressable accessibilityRole="button" accessibilityLabel="Volver a la tienda" hitSlop={10} onPress={() => (router.canGoBack() ? router.back() : router.replace('/tienda'))}
          style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', height: 40, paddingRight: 8 }, pressed && { opacity: 0.6 }]}>
          <Ionicons name="chevron-back" size={22} color={C.ink} /><Text style={{ fontFamily: sans, fontSize: 17, color: C.ink, marginLeft: 1 }} maxFontSizeMultiplier={1.2}>Tienda</Text></Pressable>), headerRight: () => <UsuarioConectado access={access} tienda /> }} />
      <Stack.Screen name="articulos" options={(p) => ({ title: 'Mis artículos', ...volverAlPortal(p) })} />
      <Stack.Screen name="pedidos" options={(p) => ({ title: 'Pedidos y ventas', ...volverAlPortal(p) })} />
      <Stack.Screen name="aportes" options={(p) => ({ title: 'Aportes y liquidaciones', ...volverAlPortal(p) })} />
      <Stack.Screen name="perfil" options={(p) => ({ title: 'Perfil', ...volverAlPortal(p) })} />
    </Stack>
    <KeyboardDoneBar />
    </>
  );
}
