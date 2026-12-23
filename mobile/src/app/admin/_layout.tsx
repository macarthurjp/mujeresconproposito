import { Ionicons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';

import { AdminLogin } from '@/components/admin-login';
import { KeyboardDoneBar } from '@/components/tienda-ds';
import { UsuarioConectado } from '@/components/usuario-conectado';
import { C, sans } from '@/constants/theme';
import { useAdmin } from '@/lib/use-admin';

/** Botón «‹ …» para las pantallas que abren la pila de administración (sin pantalla anterior a la que volver). */
function Volver({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Volver a ${label}`} hitSlop={10} onPress={onPress}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', height: 40, paddingRight: 8 }, pressed && { opacity: 0.6 }]}>
      <Ionicons name="chevron-back" size={22} color={C.ink} />
      <Text style={{ fontFamily: sans, fontSize: 17, color: C.ink, marginLeft: 1 }} maxFontSizeMultiplier={1.2}>{label}</Text>
    </Pressable>
  );
}

export default function AdminLayout() {
  const { access, ready } = useAdmin();
  if (!ready) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg }}><ActivityIndicator color={C.wine} /></View>;
  if (!access) return <AdminLogin />;
  return (
    <>
    <Stack
      screenOptions={{
        headerTintColor: C.ink,
        headerStyle: { backgroundColor: C.bg },
        headerShadowVisible: false,
        headerTitleStyle: { fontFamily: sans, fontWeight: '600', color: C.ink },
        headerBackTitle: 'Atrás',
        contentStyle: { backgroundColor: C.bg },
        animation: Platform.OS === 'android' ? 'ios_from_right' : 'default',
      }}>
      <Stack.Screen name="index" options={{ title: 'Administración', headerLeft: () => <Volver label="Atrás" onPress={() => (router.canGoBack() ? router.back() : router.navigate('/(tabs)/mas'))} />, headerRight: () => <UsuarioConectado access={access} /> }} />
      <Stack.Screen name="eventos" options={{ title: 'Eventos' }} />
      <Stack.Screen name="evento" options={{ title: 'Evento', presentation: 'modal' }} />
      <Stack.Screen name="periodo" options={{ title: 'Periodo bloqueado', presentation: 'modal' }} />
      <Stack.Screen name="galeria" options={{ title: 'Galería', presentation: 'modal' }} />
      <Stack.Screen name="usuarios" options={{ title: 'Usuarios y roles' }} />
      <Stack.Screen name="roles" options={{ title: 'Roles y permisos' }} />
      <Stack.Screen name="correos" options={{ title: 'Destinatarios de correo' }} />
      <Stack.Screen name="seguimiento" options={{ title: 'Seguimiento de nuevas' }} />
      <Stack.Screen name="avisos" options={{ title: 'Enviar aviso' }} />
      <Stack.Screen name="estadisticas" options={{ title: 'Estadísticas' }} />
      <Stack.Screen name="dashboard" options={{ title: 'Dashboard' }} />
      <Stack.Screen name="contenido" options={{ title: 'Contenido' }} />
      <Stack.Screen name="inscripciones" options={{ title: 'Inscripciones' }} />
      <Stack.Screen name="devocionales" options={{ title: 'Devocionales' }} />
      <Stack.Screen name="tienda" options={({ navigation }) => ({ title: 'Tienda Solidaria',
        // Primera pantalla de esta pila (p. ej. abierta desde el portal o un enlace): canGoBack() mira también la pila padre, por eso se usa el índice propio.
        headerLeft: navigation.getState().index > 0 ? undefined : () => <Volver label="Administración" onPress={() => router.replace('/admin')} />, headerRight: () => <UsuarioConectado access={access} /> })} />
      <Stack.Screen name="tienda-articulo" options={{ title: 'Artículo' }} />
      <Stack.Screen name="tienda-informe" options={{ title: 'Informe de aportes' }} />
    </Stack>
    <KeyboardDoneBar />
    </>
  );
}
