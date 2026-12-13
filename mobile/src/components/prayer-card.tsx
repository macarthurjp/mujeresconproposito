import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { C, sans, serif } from '@/constants/theme';

import { tapFeedback } from './ui';

const openPrayerForm = () => {
  tapFeedback();
  router.push({ pathname: '/contacto', params: { tema: 'oracion' } });
};

/** "¿Necesitas oración?" card — same design as the website section. */
export function PrayerCard() {
  return (
    <View style={s.card}>
      <LinearGradient colors={['#ffffff', '#fbf9f7', '#f3eee9']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={s.head}>
        <View style={s.icon}><MaterialCommunityIcons name="hands-pray" size={26} color="#fff" /></View>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>No tienes que cargarlo sola</Text>
          <Text style={s.copy}>Cuéntanos tu petición. Nuestro equipo orará por ti con cariño y en confidencialidad.</Text>
        </View>
      </View>

      <View style={s.quote}>
        <Text style={s.quoteMark}>“</Text>
        <Text style={s.quoteText}>Echa sobre Él toda tu ansiedad, porque Él tiene cuidado de ti.</Text>
        <Text style={s.quoteRef}>1 Pedro 5:7</Text>
      </View>

      <View style={s.points}>
        {[
          { icon: 'lock-closed-outline', label: 'Confidencial' },
          { icon: 'people-outline', label: 'Equipo de oración' },
          { icon: 'heart-outline', label: 'Con amor' },
        ].map((point) => (
          <View key={point.label} style={s.point}>
            <Ionicons name={point.icon as keyof typeof Ionicons.glyphMap} size={20} color={C.wine} />
            <Text style={s.pointText} maxFontSizeMultiplier={1.25}>{point.label}</Text>
          </View>
        ))}
      </View>

      <Pressable accessibilityRole="button" onPress={openPrayerForm} style={({ pressed }) => [s.cta, pressed && { transform: [{ scale: 0.98 }], opacity: 0.94 }]}>
        <Ionicons name="create-outline" size={18} color="#fff" />
        <Text style={s.ctaText}>Escríbenos tu petición</Text>
      </Pressable>
    </View>
  );
}

/** Donation header ("Cada aporte es una semilla") — shown on the Aportar screen. */
const FLOR_BLANCA = require('@/assets/images/flor-blanca.png');

/** Cabecera de «Aportar»: tarjeta terracota con la flor de marca (como la tarjeta de la Tienda Solidaria) y el versículo en cristal. */
export function GiveHeader() {
  return (
    <View style={s.give}>
      <LinearGradient colors={['#b85c52', '#93403a', '#5f2723']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <Image source={FLOR_BLANCA} style={s.giveFlor} contentFit="contain" accessible={false} />
      <View style={s.giveIcon}><Ionicons name="heart" size={20} color="#fff" /></View>
      <Text style={s.giveEyebrow}>APORTA A LA COMUNIDAD</Text>
      <Text style={s.giveTitle} accessibilityRole="header">Cada aporte es una semilla</Text>
      <Text style={s.giveCopy}>Tu generosidad lleva esperanza, fe y propósito a mujeres alrededor del mundo.</Text>
      <View style={s.giveQuote} accessible accessibilityLabel="Dios ama al dador alegre. 2 Corintios 9:7">
        <Text style={s.giveQuoteText}>“Dios ama al dador alegre.”</Text>
        <Text style={s.giveQuoteRef}>2 Corintios 9:7</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  give: { borderRadius: 28, overflow: 'hidden', paddingHorizontal: 22, paddingTop: 22, paddingBottom: 20, gap: 6, boxShadow: '0 18px 40px rgba(95,39,35,0.28)' },
  giveFlor: { position: 'absolute', top: -36, right: -30, width: 160, height: 257, opacity: 0.16, transform: [{ rotate: '-14deg' }] },
  giveIcon: { width: 40, height: 40, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.18)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.35)', alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  giveEyebrow: { fontFamily: sans, fontSize: 11.5, fontWeight: '700', letterSpacing: 1.1, color: 'rgba(255,255,255,0.82)' },
  giveTitle: { fontFamily: serif, fontSize: 30, lineHeight: 35, color: '#fff', letterSpacing: -0.4 },
  giveCopy: { fontFamily: sans, fontSize: 15, lineHeight: 21, color: 'rgba(255,255,255,0.88)' },
  giveQuote: { marginTop: 12, borderRadius: 18, paddingVertical: 14, paddingHorizontal: 16, backgroundColor: 'rgba(255,255,255,0.13)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.3)', alignItems: 'center' },
  giveQuoteText: { fontFamily: serif, fontStyle: 'italic', fontSize: 19, lineHeight: 26, color: '#fff', textAlign: 'center' },
  giveQuoteRef: { fontFamily: sans, fontSize: 11.5, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: 'rgba(255,255,255,0.78)', marginTop: 6 },
  card: { borderRadius: 24, overflow: 'hidden', padding: 20, gap: 18, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(41,37,36,0.10)', boxShadow: '0 1px 2px rgba(41,37,36,0.05), 0 10px 28px rgba(41,37,36,0.08)' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  icon: { width: 52, height: 52, borderRadius: 16, backgroundColor: C.wine, alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 14px rgba(164,72,64,0.22)' },
  title: { fontFamily: sans, fontSize: 19, fontWeight: '700', letterSpacing: -0.4, color: C.ink },
  copy: { fontFamily: sans, fontSize: 14, lineHeight: 20, color: C.muted, marginTop: 3 },
  quote: { backgroundColor: '#fff', borderRadius: 16, paddingVertical: 14, paddingHorizontal: 16, borderLeftWidth: 3, borderLeftColor: C.gold },
  quoteMark: { fontFamily: serif, fontSize: 40, lineHeight: 40, height: 22, color: C.gold },
  quoteText: { fontFamily: serif, fontStyle: 'italic', fontSize: 19, lineHeight: 26, color: C.ink },
  quoteRef: { fontFamily: sans, fontSize: 12, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', color: C.wine, marginTop: 6 },
  points: { flexDirection: 'row', gap: 8 },
  point: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12, paddingHorizontal: 8, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.75)' },
  pointText: { fontFamily: sans, fontSize: 12, lineHeight: 15, fontWeight: '600', color: C.ink, textAlign: 'center' },
  cta: { minHeight: 52, borderRadius: 14, backgroundColor: C.wine, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, boxShadow: '0 10px 24px rgba(166,75,67,0.3)' },
  ctaText: { fontFamily: sans, fontSize: 16, fontWeight: '700', color: '#fff', letterSpacing: -0.2 },
});
