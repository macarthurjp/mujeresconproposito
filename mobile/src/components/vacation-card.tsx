import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { type ComponentRef, useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { tapFeedback } from '@/components/ui';
import { C, sans } from '@/constants/theme';
import type { CalendarioBloqueo } from '@/lib/api';
import { diasPeriodo } from '@/lib/bloqueos-pure';

const aFecha = (v: string) => { const [y, m, d] = v.split('-').map(Number); return new Date(y, m - 1, d); };
const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es', o).format(d).replace(/\./g, '');
/** Longer periods show only the from/to dates (no strip of days). */
const MAX_STRIP = 21;
const PILL = 52;

function DateBlock({ d, label }: { d: Date; label: string }) {
  return (
    <View style={v.dateBlock}>
      <Text style={v.dateLabel}>{label}</Text>
      <Text style={v.dateDay}>{d.getDate()}</Text>
      <Text style={v.dateMonth}>{fmt(d, { weekday: 'short' })} · {fmt(d, { month: 'short' })}</Text>
    </View>
  );
}

/**
 * Blocked period (holidays) for the selected day in Reuniones: the dates stand out,
 * every day of the period is a pill (the selected one filled) and it says when meetings resume.
 */
export function VacationCard({ bloqueo, selected, onSelect, resumes }: {
  bloqueo: CalendarioBloqueo;
  selected: Date;
  onSelect: (d: Date) => void;
  resumes: Date | null;
}) {
  const desde = aFecha(bloqueo.fecha_inicio);
  const hasta = aFecha(bloqueo.fecha_fin);
  const total = diasPeriodo(bloqueo.fecha_inicio, bloqueo.fecha_fin);
  const index = Math.round((selected.getTime() - desde.getTime()) / 86_400_000) + 1;
  const days = total <= MAX_STRIP ? Array.from({ length: total }, (_, i) => new Date(desde.getFullYear(), desde.getMonth(), desde.getDate() + i)) : [];
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  useEffect(() => { scroll.current?.scrollTo({ x: Math.max(0, (index - 3) * (PILL + 8)), animated: true }); }, [index]);

  return (
    <View style={v.card} accessible={false}>
      <LinearGradient colors={['#fbeae6', '#f6dcd6']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={v.head}>
        <View style={v.titleRow}>
          <View style={v.icon}><Ionicons name="lock-closed" size={16} color="#fff" /></View>
          <View style={{ flex: 1 }}>
            <Text style={v.eyebrow}>SIN REUNIONES</Text>
            <Text style={v.title} numberOfLines={2}>{bloqueo.titulo}</Text>
          </View>
          <View style={v.count}><Text style={v.countText}>{total === 1 ? '1 día' : `Día ${index} de ${total}`}</Text></View>
        </View>

        {total > 1 ? (
          <View style={v.range} accessible accessibilityLabel={`Del ${fmt(desde, { weekday: 'long', day: 'numeric', month: 'long' })} al ${fmt(hasta, { weekday: 'long', day: 'numeric', month: 'long' })}, ${total} días`}>
            <DateBlock d={desde} label="Desde" />
            <View style={v.arrow}><Ionicons name="arrow-forward" size={16} color={C.wine} /><Text style={v.arrowText}>{total} días</Text></View>
            <DateBlock d={hasta} label="Hasta" />
          </View>
        ) : null}
      </LinearGradient>

      {days.length > 1 ? (
        <ScrollView ref={scroll} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={v.strip}>
          {days.map((d) => {
            const on = d.getTime() === selected.getTime();
            return (
              <Pressable key={d.getTime()} onPress={() => { tapFeedback(); onSelect(d); }}
                accessibilityRole="button" accessibilityState={{ selected: on }}
                accessibilityLabel={fmt(d, { weekday: 'long', day: 'numeric', month: 'long' })}
                style={({ pressed }) => [v.pill, on && v.pillOn, pressed && { opacity: 0.7 }]}>
                <Text style={[v.pillWeek, on && v.pillOnText]}>{fmt(d, { weekday: 'short' }).toUpperCase()}</Text>
                <Text style={[v.pillDay, on && v.pillOnText]}>{d.getDate()}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      <View style={v.body}>
        {bloqueo.mensaje ? <Text style={v.message}>{bloqueo.mensaje}</Text> : null}
        {resumes ? (
          <View style={v.resume}>
            <Ionicons name="calendar-outline" size={16} color={C.wine} />
            <Text style={v.resumeText}>
              Las reuniones vuelven el <Text style={v.resumeStrong}>{fmt(resumes, { weekday: 'long', day: 'numeric', month: 'long' })}</Text>
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const v = StyleSheet.create({
  card: { borderRadius: 24, backgroundColor: '#fff', overflow: 'hidden', marginBottom: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: '#efd9d4', shadowColor: '#5a201b', shadowOpacity: 0.08, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } },
  head: { padding: 16, gap: 14 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 36, height: 36, borderRadius: 11, backgroundColor: C.wine, alignItems: 'center', justifyContent: 'center' },
  eyebrow: { fontFamily: sans, fontSize: 11, fontWeight: '800', letterSpacing: 1.2, color: C.wine },
  title: { fontFamily: sans, fontSize: 18, fontWeight: '800', color: C.ink, marginTop: 1 },
  count: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: 'rgba(164,72,64,0.12)' },
  countText: { fontFamily: sans, fontSize: 12, fontWeight: '700', color: C.wine },
  range: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dateBlock: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.75)' },
  dateLabel: { fontFamily: sans, fontSize: 11, fontWeight: '700', letterSpacing: 0.6, color: C.muted, textTransform: 'uppercase' },
  dateDay: { fontFamily: sans, fontSize: 34, fontWeight: '800', color: C.wine, lineHeight: 40, fontVariant: ['tabular-nums'] },
  dateMonth: { fontFamily: sans, fontSize: 13, fontWeight: '600', color: C.ink },
  arrow: { alignItems: 'center', gap: 2, width: 56 },
  arrowText: { fontFamily: sans, fontSize: 11, fontWeight: '700', color: C.wine },
  strip: { paddingHorizontal: 16, paddingTop: 14, gap: 8 },
  pill: { width: PILL, paddingVertical: 8, borderRadius: 16, alignItems: 'center', backgroundColor: '#faf1ef', borderWidth: 1, borderColor: '#f0dcd7' },
  pillOn: { backgroundColor: C.wine, borderColor: C.wine },
  pillWeek: { fontFamily: sans, fontSize: 10, fontWeight: '700', letterSpacing: 0.5, color: C.muted },
  pillDay: { fontFamily: sans, fontSize: 18, fontWeight: '800', color: C.ink, marginTop: 2 },
  pillOnText: { color: '#fff' },
  body: { padding: 16, paddingTop: 14, gap: 12 },
  message: { fontFamily: sans, fontSize: 15, lineHeight: 21, color: C.ink },
  resume: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#ecdcd8' },
  resumeText: { flex: 1, fontFamily: sans, fontSize: 13, color: C.muted },
  resumeStrong: { fontWeight: '700', color: C.ink },
});
