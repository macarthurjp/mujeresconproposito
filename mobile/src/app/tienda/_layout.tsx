import { Stack } from 'expo-router';
import { Platform } from 'react-native';

import { KeyboardDoneBar, T } from '@/components/tienda-ds';
import { sans } from '@/constants/theme';

export default function TiendaLayout() {
  return (
    <>
      <Stack
        screenOptions={{
          headerTintColor: T.charcoal,
          headerStyle: { backgroundColor: T.ivory },
          headerShadowVisible: false,
          headerTitleStyle: { fontFamily: sans, fontWeight: '600', color: T.charcoal },
          headerBackTitle: 'Atrás',
          contentStyle: { backgroundColor: T.ivory },
          animation: Platform.OS === 'android' ? 'ios_from_right' : 'default',
        }}>
        <Stack.Screen name="index" options={{ title: 'Tienda Solidaria' }} />
        <Stack.Screen name="[id]" options={{ title: '' }} />
        <Stack.Screen name="carrito" options={{ title: 'Carrito' }} />
      </Stack>
      <KeyboardDoneBar />
    </>
  );
}
