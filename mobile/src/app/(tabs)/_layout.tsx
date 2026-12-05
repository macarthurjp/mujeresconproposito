import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { useState } from 'react';
import { Platform, View, type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MaterialFill } from '@/components/glass';
import { LiveBanner } from '@/components/live-banner';
import { PrayerButton } from '@/components/prayer-button';
import { TabSwipe } from '@/components/tab-swipe';
import { tapFeedback } from '@/components/ui';
import { C, sans } from '@/constants/theme';

type IconName = keyof typeof Ionicons.glyphMap;

const tab = (title: string, icon: IconName, iconActive: IconName) => ({
  title,
  tabBarIcon: ({ color, focused }: { color: ColorValue; focused: boolean }) => (
    <Ionicons name={focused ? iconActive : icon} size={25} color={typeof color === 'string' ? color : C.muted} />
  ),
});

// Material de la barra: Liquid Glass nativo en iOS 26+, desenfoque del sistema en iOS anterior y superficie opaca en Android
// o con «Reducir transparencia» (ver components/glass.tsx).
function TabBarBackground() {
  return <MaterialFill variant="floating" radius={31} interactive />;
}

export default function TabsLayout() {
  const [liveVisible, setLiveVisible] = useState(false);
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1 }}>
    <TabSwipe>
    <Tabs
      screenListeners={{ tabPress: () => tapFeedback() }}
      screenOptions={{
        headerShown: false,
        animation: 'fade',
        tabBarActiveTintColor: '#A44840',
        tabBarInactiveTintColor: '#57534E',
        tabBarBackground: () => <TabBarBackground />,
        tabBarStyle: {
          position: 'absolute',
          start: 20,
          end: 20,
          bottom: Math.max(insets.bottom, 8) + 8,
          height: 62,
          paddingTop: 3,
          paddingBottom: 3,
          borderRadius: 31,
          overflow: 'hidden',
          backgroundColor: Platform.OS === 'web' ? 'rgba(255,247,246,0.70)' : 'transparent',
          borderTopWidth: 0,
          borderWidth: 1,
          borderColor: Platform.OS === 'ios' ? 'rgba(255,255,255,0.55)' : 'rgba(41,37,36,0.10)',
          // Android draws higher-elevation views on top regardless of order, and
          // cards with shadows have elevation, so the bar needs a higher one.
          elevation: Platform.OS === 'android' ? 24 : 0,
          zIndex: 20,
          boxShadow: '0 10px 30px rgba(41,37,36,0.14)',
        },
        tabBarLabelStyle: { fontFamily: sans, fontSize: 10, fontWeight: '600', letterSpacing: 0.1 },
      }}>
      <Tabs.Screen name="index" options={tab('Inicio', 'home-outline', 'home')} />
      <Tabs.Screen name="eventos" options={tab('Reuniones', 'videocam-outline', 'videocam')} />
      <Tabs.Screen name="unirse" options={tab('Únete', 'person-add-outline', 'person-add')} />
      <Tabs.Screen
        name="devocionales"
        options={{
          title: 'Devocional',
          // Closed Bible with a cross (Ionicons only has an open book)
          tabBarIcon: ({ color }: { color: ColorValue }) => (
            <MaterialCommunityIcons name="book-cross" size={25} color={typeof color === 'string' ? color : C.muted} />
          ),
        }}
      />
      <Tabs.Screen name="mas" options={tab('Más', 'grid-outline', 'grid')} />
    </Tabs>
    </TabSwipe>
    <LiveBanner onVisibleChange={setLiveVisible} />
    <PrayerButton raised={liveVisible} />
    </View>
  );
}
