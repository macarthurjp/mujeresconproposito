import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tapFeedback } from '@/components/ui';
import { C, sans } from '@/constants/theme';
import { COMMUNITIES, dismissCommunityQuestion, setDeviceCommunity, shouldAskCommunity } from '@/lib/notifications';

const ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  Europa: 'earth',
  'Estados Unidos': 'flag',
  'República Dominicana': 'sunny',
};

/**
 * Asked once, when notifications are on and the phone has no community yet:
 * notices, meetings and birthdays then follow that community instead of a
 * guess from the phone's time zone. Changeable any time in Más → Mi comunidad.
 */
export function CommunityPrompt() {
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(false);

  useFocusEffect(useCallback(() => {
    let active = true;
    // Let the launch screen and Inicio settle before asking.
    const timer = setTimeout(() => {
      shouldAskCommunity().then((ask) => { if (active && ask) setVisible(true); }).catch(() => {});
    }, 2500);
    return () => { active = false; clearTimeout(timer); };
  }, []));

  const choose = (comunidad: string | null) => {
    tapFeedback();
    setVisible(false);
    void (comunidad ? setDeviceCommunity(comunidad) : dismissCommunityQuestion()).catch(() => {});
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => choose(null)}>
      <View style={s.backdrop}>
        <View style={[s.card, { marginBottom: insets.bottom + 12 }]} accessibilityViewIsModal>
          <View style={s.badge}><Ionicons name="notifications" size={24} color="#fff" /></View>
          <Text style={s.title}>¿De qué comunidad eres?</Text>
          <Text style={s.text}>Así te llegarán solo los avisos, reuniones y cumpleaños de tu comunidad, además de los que son para todas.</Text>
          <View style={s.options}>
            {COMMUNITIES.map((c) => (
              <Pressable key={c} accessibilityRole="button" onPress={() => choose(c)} style={({ pressed }) => [s.option, pressed && s.optionPressed]}>
                <Ionicons name={ICONS[c]} size={20} color={C.wine} />
                <Text style={s.optionText}>{c}</Text>
                <Ionicons name="chevron-forward" size={16} color="rgba(60,40,38,0.3)" />
              </Pressable>
            ))}
          </View>
          <Pressable accessibilityRole="button" onPress={() => choose(null)} hitSlop={8} style={s.skip}>
            <Text style={s.skipText}>Prefiero no decirlo</Text>
          </Pressable>
          <Text style={s.note}>Puedes cambiarlo cuando quieras en Más → Mi comunidad.</Text>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 12, backgroundColor: 'rgba(28,17,23,0.38)' },
  card: { backgroundColor: C.bg, borderRadius: 28, paddingHorizontal: 20, paddingTop: 24, paddingBottom: 16, alignItems: 'center', boxShadow: '0 20px 50px rgba(28,17,23,0.25)' },
  badge: { width: 52, height: 52, borderRadius: 16, backgroundColor: C.wine, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  title: { fontFamily: sans, fontSize: 21, fontWeight: '700', letterSpacing: -0.4, color: C.ink, textAlign: 'center' },
  text: { fontFamily: sans, fontSize: 15, lineHeight: 21, color: C.muted, textAlign: 'center', marginTop: 6, paddingHorizontal: 4 },
  options: { alignSelf: 'stretch', marginTop: 18, backgroundColor: C.card, borderRadius: 16, overflow: 'hidden' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, minHeight: 52, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.separator },
  optionPressed: { backgroundColor: C.fill },
  optionText: { flex: 1, fontFamily: sans, fontSize: 17, color: C.ink },
  skip: { marginTop: 14, paddingVertical: 6 },
  skipText: { fontFamily: sans, fontSize: 16, fontWeight: '600', color: C.wine },
  note: { fontFamily: sans, fontSize: 12.5, color: C.muted, marginTop: 6, textAlign: 'center' },
});
