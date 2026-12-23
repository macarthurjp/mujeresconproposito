import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { type ComponentRef, useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { tapFeedback } from '@/components/ui';
import { C, sans } from '@/constants/theme';
import type { CalendarioBloqueo } from '@/lib/api';
import { dayKey } from '@/lib/bloqueos';
import { avisoAutomatico, diasDe, esGeneral, esSeguido } from '@/lib/bloqueos-pure';

const aFecha = (v: string) => { const [y, m, d] = v.split('-').map(Number); return new Date(y, m - 1, d); };
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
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
 * Blocked days for the selected day in Reuniones: holidays (every meeting) or only some meetings.
 * The dates stand out, every blocked day is a pill (the selected one filled) and it says when meetings resume.
 */
export function VacationCard({ bloqueo, selected, onSelect, resumes, reuniones = [] }: {
  bloqueo: CalendarioBloqueo;
  selected: Date;
  onSelect: (d: Date) => void;
  resumes: Date | null;
  /** Names of the cancelled meetings; empty = every meeting. */
  reuniones?: string[];
}) {
  const general = esGeneral(bloqueo);
  const lista = diasDe(bloqueo);
  const seguido = esSeguido(lista);
  const desde = aFecha(lista[0] ?? bloqueo.fecha_inicio);
  const hasta = aFecha(lista[lista.length - 1] ?? bloqueo.fecha_fin);
  const total = lista.length;
  const index = Math.max(1, lista.indexOf(dayKey(selected)) + 1);
  const days = total <= MAX_STRIP ? lista.map(aFecha) : [];
  const variosMeses = lista.length > 0 && lista[0].slice(0, 7) !== lista[lista.length - 1].slice(0, 7);
  // Empty message → the notice is written from the days and meetings.
  const aviso = bloqueo.mensaje?.trim() || avisoAutomatico(lista, general ? [] : reuniones, bloqueo.titulo);
  const eyebrow = general ? 'SIN REUNIONES' : reuniones.length > 1 ? 'REUNIONES CANCELADAS' : 'REUNIÓN CANCELADA';
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  useEffect(() => { scroll.current?.scrollTo({ x: Math.max(0, (index - 3) * (PILL + 8)), animated: true }); }, [index]);

  return (
    <View style={v.card} accessible={false}>
      <LinearGradient colors={['#fbeae6', '#f6dcd6']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={v.head}>
        <View style={v.titleRow}>
          <View style={v.icon}><Ionicons name={general ? 'lock-closed' : 'close'} size={general ? 16 : 20} color="#fff" /></View>
          <View style={{ flex: 1 }}>
            <Text style={v.eyebrow}>{eyebrow}</Text>
            <Text style={v.title} numberOfLines={2}>{bloqueo.titulo}</Text>
          </View>
          <View style={v.count}><Text style={v.countText}>{total === 1 ? '1 día' : `Día ${index} de ${total}`}</Text></View>
        </View>

        {!general && reuniones.length && !(reuniones.length === 1 && (reuniones[0].trim().toLowerCase().startsWith(bloqueo.titulo.trim().toLowerCase()) || bloqueo.titulo.trim().toLowerCase().startsWith(reuniones[0].trim().toLowerCase()))) ? (
          <View style={v.meetings} accessible accessibilityLabel={`No se celebra: ${reuniones.join(', ')}`}>
            {reuniones.map((r) => <View key={r} style={v.meeting}><Ionicons name="videocam" size={13} color={C.wine} /><Text style={v.meetingText} numberOfLines={1}>{r}</Text></View>)}
          </View>
        ) : null}

        {total > 1 && seguido ? (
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
                {variosMeses ? <Text style={[v.pillWeek, on && v.pillOnText]}>{fmt(d, { month: 'short' })}</Text> : null}
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      <View style={v.body}>
        {aviso ? (
          <View style={v.note}>
            <View style={v.noteIcon}><Ionicons name="chatbubble-ellipses" size={15} color={C.wine} /></View>
            <View style={{ flex: 1 }}>
              <Text style={v.noteLabel}>AVISO</Text>
              <Text style={v.message}>{aviso}</Text>
            </View>
          </View>
        ) : null}
        {resumes ? (
          <View style={v.resume}>
            <View style={v.resumeIcon}><Ionicons name="calendar" size={15} color="#fff" /></View>
            <View style={{ flex: 1 }}>
              <Text style={v.resumeText}>{general ? 'Las reuniones vuelven' : reuniones.length > 1 ? 'Vuelven' : 'Vuelve'}</Text>
              <Text style={v.resumeStrong}>{cap(fmt(resumes, general ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }))}</Text>
            </View>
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
  meetings: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  meeting: { flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: '100%', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.8)' },
  meetingText: { fontFamily: sans, fontSize: 13, fontWeight: '700', color: C.ink, flexShrink: 1 },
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
  body: { padding: 16, paddingTop: 14, gap: 10 },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14, borderRadius: 18, backgroundColor: '#fbf3f1', borderWidth: StyleSheet.hairlineWidth, borderColor: '#f0dcd7' },
  noteIcon: { width: 30, height: 30, borderRadius: 10, backgroundColor: 'rgba(164,72,64,0.12)', alignItems: 'center', justifyContent: 'center' },
  noteLabel: { fontFamily: sans, fontSize: 11, fontWeight: '800', letterSpacing: 1.1, color: C.wine, marginBottom: 3 },
  message: { fontFamily: sans, fontSize: 16, lineHeight: 23, fontWeight: '600', color: C.ink, letterSpacing: -0.2 },
  resume: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 18, backgroundColor: '#fff', borderWidth: StyleSheet.hairlineWidth, borderColor: '#ecdcd8' },
  resumeIcon: { width: 30, height: 30, borderRadius: 10, backgroundColor: C.wine, alignItems: 'center', justifyContent: 'center' },
  resumeText: { fontFamily: sans, fontSize: 12, fontWeight: '600', color: C.muted },
  resumeStrong: { fontFamily: sans, fontSize: 15, fontWeight: '700', color: C.ink, marginTop: 1 },
});
