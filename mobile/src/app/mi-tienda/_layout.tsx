import { router, Stack } from 'expo-router';
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';

import { AdminLogin } from '@/components/admin-login';
import { C, sans } from '@/constants/theme';
import { useAdmin } from '@/lib/use-admin';

// Mi Tienda Solidaria: misma sesión y mismo inicio de sesión por invitación que el panel privado.
export default function MiTiendaLayout() {
  const { access, ready } = useAdmin();
  if (!ready) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg }}><ActivityIndicator color={C.wine} /></View>;
  if (!access) return <AdminLogin titulo="Mi Tienda Solidaria" texto="Para colaboradores invitados por MCP930. Inicia sesión con el correo en el que recibiste la invitación." />;
  return (
    <Stack screenOptions={{ headerTintColor: C.wine, headerStyle: { backgroundColor: C.bg }, headerShadowVisible: false, headerTitleStyle: { fontFamily: sans, fontWeight: '600', color: C.ink },
      headerBackTitle: 'Atrás', contentStyle: { backgroundColor: C.bg }, animation: Platform.OS === 'android' ? 'ios_from_right' : 'default' }}>
      <Stack.Screen name="index" options={{ title: 'Mi Tienda Solidaria', headerLeft: () => (
        <Pressable accessibilityRole="button" accessibilityLabel="Cerrar Mi Tienda Solidaria" hitSlop={10} onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/mas'))}>
          <Text style={{ fontFamily: sans, fontSize: 17, color: C.wine }}>Cerrar</Text></Pressable>) }} />
      <Stack.Screen name="articulos" options={{ title: 'Mis artículos' }} />
      <Stack.Screen name="pedidos" options={{ title: 'Pedidos y ventas' }} />
      <Stack.Screen name="aportes" options={{ title: 'Aportes y liquidaciones' }} />
      <Stack.Screen name="perfil" options={{ title: 'Perfil' }} />
    </Stack>
  );
}
