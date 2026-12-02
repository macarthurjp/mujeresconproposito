import { Stack } from 'expo-router';
import { Platform } from 'react-native';

import { C, sans } from '@/constants/theme';

export default function TiendaLayout() {
  return (
    <Stack
      screenOptions={{
        headerTintColor: C.wine,
        headerStyle: { backgroundColor: C.bg },
        headerShadowVisible: false,
        headerTitleStyle: { fontFamily: sans, fontWeight: '600', color: C.ink },
        headerBackTitle: 'Atrás',
        contentStyle: { backgroundColor: C.bg },
        animation: Platform.OS === 'android' ? 'ios_from_right' : 'default',
      }}>
      <Stack.Screen name="index" options={{ title: 'Tienda Solidaria' }} />
      <Stack.Screen name="[id]" options={{ title: 'Artículo' }} />
      <Stack.Screen name="carrito" options={{ title: 'Mi carrito' }} />
    </Stack>
  );
}
