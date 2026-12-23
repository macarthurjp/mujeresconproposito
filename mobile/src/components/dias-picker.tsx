import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeInLeft, FadeInRight, FadeOut, runOnJS, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';

import { tapFeedback } from '@/components/ui';
import { C, sans } from '@/constants/theme';
import { dayKey } from '@/lib/bloqueos';
import { resumenDias } from '@/lib/bloqueos-pure';

const WEEK = ['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB', 'DOM'];
const aFecha = (v: string) => { const [y, m, d] = v.split('-').map(Number); return new Date(y, m - 1, d); };
const upper = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** One day. Selected days pop with a spring; neighbours in the same week are joined by a soft band. */
function Day({ d, on, inMonth, isToday, past, joinRight, onPress }: {
  d: Date; on: boolean; inMonth: boolean; isToday: boolean; past: boolean; joinRight: boolean; onPress: () => void;
}) {
  const scale = useSharedValue(1);
  useEffect(() => {
    if (on) scale.value = withSequence(withTiming(0.86, { duration: 70 }), withSpring(1, { damping: 11, stiffness: 320 }));
  }, [on, scale]);
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <View style={k.cell}>
      {/* One band per gap (from this day's centre to the next one's): no seams between cells. */}
      {on && joinRight ? <View style={k.band} /> : null}
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: on }}
        accessibilityLabel={`${new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long' }).format(d)}${isToday ? ', hoy' : ''}`}
        onPress={onPress}
        hitSlop={2}>
        {({ pressed }) => (
          <Animated.View style={[k.day, isToday && !on && k.today, on && k.dayOn, pressed && !on && k.dayPressed, pop]}>
            <Text style={[k.dayText, !inMonth && k.dayOut, past && !on && k.dayPast, isToday && !on && k.todayText, on && k.dayOnText]}>{d.getDate()}</Text>
            {isToday ? <View style={[k.todayDot, on && { backgroundColor: C.wine }]} /> : null}
          </Animated.View>
        )}
      </Pressable>
    </View>
  );
}

/**
 * Premium month calendar to pick loose days (24, 25, 31, 1, 2, 4…): each tap adds or removes a day,
 * with a haptic tick and a spring. Swipe left/right or use the arrows to change month.
 */
export function DiasPicker({ value, onChange }: { value: string[]; onChange: (dias: string[]) => void }) {
  const [month, setMonth] = useState(() => {
    const d = value.length ? aFecha([...value].sort()[0]) : new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [dir, setDir] = useState(1);
  const today = dayKey(new Date());
  const selected = new Set(value);
  const offset = (month.getDay() + 6) % 7;
  const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = Array.from({ length: Math.ceil((offset + count) / 7) * 7 }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i - offset + 1));
  const monthName = upper(new Intl.DateTimeFormat('es', { month: 'long' }).format(month));
  const meses = new Set(value.map((d) => d.slice(0, 7))).size;

  const step = (delta: number) => { tapFeedback(); setDir(delta); setMonth((m) => new Date(m.getFullYear(), m.getMonth() + delta, 1)); };
  const toggle = (key: string) => {
    tapFeedback();
    const next = new Set(selected);
    if (next.has(key)) next.delete(key); else next.add(key);
    onChange([...next].sort());
  };
  const swipe = Gesture.Pan().activeOffsetX([-24, 24]).failOffsetY([-14, 14]).onEnd((e) => {
    if (Math.abs(e.translationX) > 50) runOnJS(step)(e.translationX < 0 ? 1 : -1);
  });

  return (
    <View style={k.card}>
      <LinearGradient colors={['#8f3f38', '#6e2c27', '#4f201c']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      {/* Soft light from the top, like glass. */}
      <LinearGradient colors={['rgba(255,255,255,0.14)', 'rgba(255,255,255,0)']} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 0.45 }} style={StyleSheet.absoluteFill} pointerEvents="none" />

      <View style={k.head}>
        <View style={{ flex: 1 }}>
          <Text style={k.year}>{month.getFullYear()}</Text>
          <Animated.Text key={monthName + month.getFullYear()} entering={FadeIn.duration(220)} style={k.month}>{monthName}</Animated.Text>
        </View>
        <View style={k.buttons}>
          <Pressable accessibilityRole="button" accessibilityLabel="Mes anterior" hitSlop={6} onPress={() => step(-1)} style={({ pressed }) => [k.nav, pressed && k.navPressed]}>
            <Ionicons name="chevron-back" size={20} color="#fff" />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Mes siguiente" hitSlop={6} onPress={() => step(1)} style={({ pressed }) => [k.nav, pressed && k.navPressed]}>
            <Ionicons name="chevron-forward" size={20} color="#fff" />
          </Pressable>
        </View>
      </View>

      <View style={k.week}>{WEEK.map((w) => <Text key={w} style={k.weekText} importantForAccessibility="no">{w}</Text>)}</View>

      <GestureDetector gesture={swipe}>
        <Animated.View key={dayKey(month)} entering={(dir > 0 ? FadeInRight : FadeInLeft).duration(260)} exiting={FadeOut.duration(90)} style={k.grid}>
          {cells.map((d, i) => {
            const key = dayKey(d);
            const on = selected.has(key);
            const col = i % 7;
            const next = dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1));
            return (
              <Day key={key} d={d} on={on} inMonth={d.getMonth() === month.getMonth()} isToday={key === today} past={key < today}
                joinRight={col < 6 && selected.has(next)} onPress={() => toggle(key)} />
            );
          })}
        </Animated.View>
      </GestureDetector>

      <View style={k.foot}>
        {value.length ? (
          <>
            <View style={k.summaryRow}>
              <View style={k.countPill}><View style={k.countDot} /><Text style={k.countText}>{value.length} {value.length === 1 ? 'día' : 'días'}{meses > 1 ? ` · ${meses} meses` : ''}</Text></View>
              <Pressable accessibilityRole="button" onPress={() => { tapFeedback(); onChange([]); }} hitSlop={8} style={({ pressed }) => [k.clear, pressed && k.navPressed]}>
                <Ionicons name="close" size={14} color="rgba(255,255,255,0.85)" /><Text style={k.clearText}>Quitar</Text>
              </Pressable>
            </View>
            <Text style={k.summary}>{resumenDias(value)}</Text>
          </>
        ) : (
          <View style={k.hintRow}><Ionicons name="hand-left-outline" size={15} color="rgba(255,255,255,0.7)" /><Text style={k.hint}>Toca los días sin reunión · desliza para cambiar de mes</Text></View>
        )}
      </View>
    </View>
  );
}

const CELL = 46;
const k = StyleSheet.create({
  card: { borderRadius: 28, overflow: 'hidden', paddingHorizontal: 14, paddingTop: 18, paddingBottom: 16, boxShadow: '0 12px 30px rgba(79,32,28,0.30), 0 2px 6px rgba(79,32,28,0.18)' },
  head: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 8, marginBottom: 16 },
  year: { fontFamily: sans, fontSize: 14, fontWeight: '500', color: 'rgba(255,255,255,0.62)', fontVariant: ['tabular-nums'] },
  month: { fontFamily: sans, fontSize: 30, fontWeight: '700', letterSpacing: -0.6, color: '#fff', marginTop: 1 },
  buttons: { flexDirection: 'row', gap: 10 },
  nav: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.18)' },
  navPressed: { backgroundColor: 'rgba(255,255,255,0.24)' },
  week: { flexDirection: 'row', marginBottom: 6 },
  weekText: { width: '14.2857%', textAlign: 'center', fontFamily: sans, fontSize: 11, fontWeight: '600', letterSpacing: 0.6, color: 'rgba(255,255,255,0.55)' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '14.2857%', height: CELL + 6, alignItems: 'center', justifyContent: 'center' },
  band: { position: 'absolute', top: 5, bottom: 5, left: '50%', width: '100%', backgroundColor: 'rgba(255,255,255,0.16)' },
  day: { width: CELL - 2, height: CELL, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  dayPressed: { backgroundColor: 'rgba(255,255,255,0.12)' },
  dayOn: { backgroundColor: '#fff', boxShadow: '0 6px 14px rgba(0,0,0,0.25)' },
  today: { borderWidth: 1.5, borderColor: 'rgba(230,196,141,0.8)' },
  dayText: { fontFamily: sans, fontSize: 18, fontWeight: '600', color: '#fff', fontVariant: ['tabular-nums'] },
  dayOut: { color: 'rgba(255,255,255,0.3)' },
  dayPast: { color: 'rgba(255,255,255,0.45)' },
  todayText: { color: '#e6c48d', fontWeight: '700' },
  dayOnText: { color: C.wine, fontWeight: '800' },
  todayDot: { position: 'absolute', bottom: 6, width: 4, height: 4, borderRadius: 2, backgroundColor: '#e6c48d' },
  foot: { marginTop: 10, paddingTop: 12, paddingHorizontal: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.16)', gap: 6 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  countPill: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.14)' },
  countDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#e6c48d' },
  countText: { fontFamily: sans, fontSize: 13, fontWeight: '700', color: '#fff' },
  clear: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.1)' },
  clearText: { fontFamily: sans, fontSize: 13, fontWeight: '600', color: 'rgba(255,255,255,0.85)' },
  summary: { fontFamily: sans, fontSize: 15, fontWeight: '600', color: '#fff', lineHeight: 21 },
  hintRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  hint: { fontFamily: sans, fontSize: 13, color: 'rgba(255,255,255,0.75)', flex: 1 },
});
