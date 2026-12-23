import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { eventStatus } from '@/components/event-card';
import { AgendaRow, MeetingHero } from '@/components/meeting-card';
import { VacationCard } from '@/components/vacation-card';
import { ErrorNote, Eyebrow, Loading, Reveal, Screen, tapFeedback, Title, useAsync } from '@/components/ui';
import { C, sans } from '@/constants/theme';
import { api, type Evento } from '@/lib/api';
import { bloqueosDelDia, diaBloqueado, loadBloqueos, useBloqueos } from '@/lib/bloqueos';
import { esGeneral } from '@/lib/bloqueos-pure';
import { isValidTimeZone, occurrencesBetween, parseSchedule } from '@/lib/schedule';

// iOS opens webcal:// straight in Calendar; Android goes through Google Calendar.
const CALENDAR_URL = Platform.OS === 'ios'
  ? 'webcal://mcp930.org/calendario.ics'
  : 'https://calendar.google.com/calendar/render?cid=webcal%3A%2F%2Fmcp930.org%2Fcalendario.ics';

const LIVE_MS = 90 * 60_000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

function zoneOf(e: Evento) {
  return e.zona_horaria && isValidTimeZone(e.zona_horaria)
    ? e.zona_horaria
    : /europ/i.test(e.titulo) ? 'Europe/Luxembourg' : 'America/Santo_Domingo';
}

type Occurrence = { e: Evento; start: Date; live: boolean };

export default function Eventos() {
  const { data, error, loading, reload } = useAsync(api.eventos);
  const bdays = useAsync(api.birthdays);
  const bloqueos = useBloqueos();
  const [now, setNow] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState(() => startOfDay(new Date()));
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  const dayKey = startOfDay(now).getTime();
  const today = useMemo(() => new Date(dayKey), [dayKey]);
  // Every occurrence in the visible grid, in the visitor's local time.
  const occurrences = useMemo(() => {
    // The whole visible grid (it also shows the neighbouring months' days).
    const offset = (new Date(month.getFullYear(), month.getMonth(), 1).getDay() + 6) % 7;
    const from = new Date(month.getFullYear(), month.getMonth(), 1 - offset);
    const to = new Date(month.getFullYear(), month.getMonth() + 1, 7);
    const list: Occurrence[] = [];
    for (const e of data ?? []) {
      const schedule = parseSchedule(e.horario);
      if (!schedule) continue;
      for (const start of occurrencesBetween(schedule, zoneOf(e), from, to)) {
        const live = start.getTime() <= now.getTime() && now.getTime() - start.getTime() < LIVE_MS;
        list.push({ e, start, live });
      }
    }
    return list.sort((a, b) => a.start.getTime() - b.start.getTime());
  }, [data, now, month]);

  const hero = useMemo(() => {
    const items = (data ?? []).map((e) => ({ e, ...eventStatus(e, now, bloqueos) })).filter((x) => x.next);
    items.sort((a, b) => Number(b.live) - Number(a.live) || a.next!.getTime() - b.next!.getTime());
    return items[0] ?? null;
  }, [data, now, bloqueos]);

  const birthdaysOn = (d: Date) => {
    const list = [
      ...(bdays.data?.cumpleanerasHoy ?? []).map((p) => ({ nombreCompleto: p.nombreCompleto, dias: 0 })),
      ...(bdays.data?.proximosCumpleanos ?? []),
    ];
    return list.filter((p) => typeof p.dias === 'number' && addDays(today, p.dias).getTime() === d.getTime());
  };
  const dayBirthdays = birthdaysOn(selectedDate);
  // Blocks cancel every meeting that day (holidays) or only some meetings (e.g. only the evening prayer).
  const blocksOn = (d: Date) => bloqueosDelDia(d, bloqueos);
  const meetingsOn = (d: Date) => occurrences.filter((o) => startOfDay(o.start).getTime() === d.getTime() && !diaBloqueado(d, bloqueos, o.e.id));
  const dayItems = meetingsOn(selectedDate);
  const hasMeetings = (d: Date) => meetingsOn(d).length > 0;
  const selectedLabel = selectedDate.getTime() === today.getTime() ? 'Hoy' : (() => {
    const t = new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long' }).format(selectedDate);
    return t.charAt(0).toUpperCase() + t.slice(1);
  })();
  // Full weeks (Monday first), with the neighbouring months' days shown lighter.
  const firstOffset = (new Date(month.getFullYear(), month.getMonth(), 1).getDay() + 6) % 7;
  const monthDays = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cellCount = Math.ceil((firstOffset + monthDays) / 7) * 7;
  const cells = Array.from({ length: cellCount }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i - firstOffset + 1));
  const monthName = (() => { const t = new Intl.DateTimeFormat('es', { month: 'long' }).format(month); return t.charAt(0).toUpperCase() + t.slice(1); })();
  const stepMonth = (delta: number) => { tapFeedback(); setMonth((m) => new Date(m.getFullYear(), m.getMonth() + delta, 1)); };
  const blocksSelected = blocksOn(selectedDate);
  // When the cancelled meetings come back: the first one after the selected day that is not blocked.
  const resumesAfter = (b: (typeof bloqueos)[number]) => {
    const from = addDays(selectedDate, 1);
    const afectadas = (data ?? []).filter((e) => esGeneral(b) || b.eventos!.some((id) => String(id) === String(e.id)));
    const next = afectadas.map((e) => eventStatus(e, from, bloqueos).next).filter((x): x is Date => !!x).sort((a, b2) => a.getTime() - b2.getTime())[0];
    return next ?? null;
  };
  const nombresDe = (b: (typeof bloqueos)[number]) => esGeneral(b) ? [] : (data ?? []).filter((e) => b.eventos!.some((id) => String(id) === String(e.id))).map((e) => e.titulo);
  const hayParcial = cells.some((d) => blocksOn(d).length > 0 && !diaBloqueado(d, bloqueos));
  const pickDay = (d: Date) => { setSelectedDate(d); if (d.getMonth() !== month.getMonth() || d.getFullYear() !== month.getFullYear()) setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); };

  return (
    <Screen onRefresh={() => { reload(); bdays.reload(); void loadBloqueos(true); }} refreshing={loading && !!data}>
      <View style={{ paddingHorizontal: 20 }}>
        <Eyebrow>Agenda</Eyebrow>
        <Title>Reuniones</Title>
        <Text style={s.intro}>En tu hora local. Te avisamos 15 minutos antes y cuando empiece.</Text>

        {loading && !data ? <Loading /> : null}
        {error ? <ErrorNote message={error} onRetry={reload} /> : null}

        {hero ? <MeetingHero evento={hero.e} next={hero.next!} live={hero.live} now={now} /> : null}

        {data ? (
          <>
            <View style={s.calCard}>
              <LinearGradient colors={['#8f3f38', '#6e2c27', '#4f201c']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
              <View style={s.calHead}>
                <View accessible accessibilityRole="header" accessibilityLabel={`${monthName} de ${month.getFullYear()}`}>
                  <Text style={s.calYear}>{month.getFullYear()}</Text>
                  <Text style={s.calMonth}>{monthName}</Text>
                </View>
                <View style={s.calButtons}>
                  <Pressable accessibilityRole="button" accessibilityLabel="Mes anterior" hitSlop={6} onPress={() => stepMonth(-1)} style={({ pressed }) => [s.calButton, pressed && s.calButtonPressed]}><Ionicons name="chevron-back" size={20} color="#fff" /></Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel="Mes siguiente" hitSlop={6} onPress={() => stepMonth(1)} style={({ pressed }) => [s.calButton, pressed && s.calButtonPressed]}><Ionicons name="chevron-forward" size={20} color="#fff" /></Pressable>
                </View>
              </View>
              <View style={s.calGrid}>
                {['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB', 'DOM'].map((d) => <Text key={d} style={s.calWeekday} importantForAccessibility="no">{d}</Text>)}
                {cells.map((d) => {
                  const inMonth = d.getMonth() === month.getMonth();
                  const weekend = d.getDay() === 0 || d.getDay() === 6;
                  const on = d.getTime() === selectedDate.getTime();
                  const isToday = d.getTime() === today.getTime();
                  const blocked = diaBloqueado(d, bloqueos); // every meeting cancelled
                  const partial = !blocked && blocksOn(d).length > 0; // only some meetings cancelled
                  const meeting = hasMeetings(d);
                  const birthday = birthdaysOn(d).length > 0;
                  return (
                    <View key={d.toISOString()} style={s.calCell}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        accessibilityLabel={`${new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long' }).format(d)}${isToday ? ', hoy' : ''}${blocked ? ', sin reuniones' : ''}${partial ? ', alguna reunión cancelada' : ''}${meeting ? ', con reunión' : ''}${birthday ? ', cumpleaños' : ''}`}
                        onPress={() => { tapFeedback(); setSelectedDate(d); if (!inMonth) setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); }}
                        style={[s.calDay, blocked && !on && s.calDayBlocked, isToday && !on && s.calDayToday, on && s.calDayOn]}>
                        <Text style={[s.calDayText, (!inMonth || weekend) && s.calDayDim, !inMonth && s.calDayOut, blocked && s.calDayBlockedText, isToday && s.calDayTodayText, on && s.calDayOnText]}>{d.getDate()}</Text>
                        <View style={s.calMarks}>
                          {/* Blocked days only cancel meetings: birthdays keep their dot next to the lock. */}
                          {blocked ? <Ionicons name="lock-closed" size={8} color={on ? C.wine : '#ffd9d3'} />
                            : meeting ? <View style={[s.calDot, { backgroundColor: on ? C.gold2 : '#e6c48d' }, !inMonth && s.calDotOut]} /> : null}
                          {birthday ? <View style={[s.calDot, { backgroundColor: on ? '#d9566b' : '#f4a3ae' }, !inMonth && s.calDotOut]} /> : null}
                          {partial ? <Ionicons name="close-circle" size={8} color={on ? C.wine : '#ffd9d3'} /> : null}
                        </View>
                      </Pressable>
                    </View>
                  );
                })}
              </View>
              <View style={s.calLegend}>
                <View style={s.calLegendItem}><View style={[s.calDot, { backgroundColor: '#e6c48d' }]} /><Text style={s.calLegendText}>Reunión</Text></View>
                <View style={s.calLegendItem}><View style={[s.calDot, { backgroundColor: '#f4a3ae' }]} /><Text style={s.calLegendText}>Cumpleaños</Text></View>
                <View style={s.calLegendItem}><Ionicons name="lock-closed" size={9} color="#ffd9d3" /><Text style={s.calLegendText}>Sin reuniones</Text></View>
                {hayParcial ? <View style={s.calLegendItem}><Ionicons name="close-circle" size={9} color="#ffd9d3" /><Text style={s.calLegendText}>Cancelada</Text></View> : null}
              </View>
            </View>

            <Text style={s.dayTitle}>{selectedLabel}</Text>
            {blocksSelected.map((b) => <VacationCard key={b.id} bloqueo={b} selected={selectedDate} onSelect={pickDay} resumes={resumesAfter(b)} reuniones={nombresDe(b)} />)}
            {dayItems.length || dayBirthdays.length ? (
              <View style={s.list}>
                {dayBirthdays.map((p) => (
                  <View key={`bday-${p.nombreCompleto}`} style={s.bday}>
                    <View style={s.bdayTime}><Text style={{ fontSize: 20 }}>🎂</Text><Text style={s.bdaySub} numberOfLines={1}>Todo el día</Text></View>
                    <View style={s.bdayRule} />
                    <View style={{ flex: 1 }}>
                      <Text style={s.bdayTitle}>Cumpleaños de {p.nombreCompleto}</Text>
                      <Text style={s.bdaySub}>{p.dias === 0 ? '¡Hoy! No olvides felicitarla' : 'No olvides felicitarla'}</Text>
                    </View>
                  </View>
                ))}
                {dayItems.map((o, i) => <Reveal key={`${o.e.id}-${o.start.getTime()}`} index={i}><AgendaRow evento={o.e} start={o.start} live={o.live} now={now} /></Reveal>)}
              </View>
            ) : blocksSelected.length ? null : (
              <View style={s.empty}>
                <Ionicons name="cafe-outline" size={20} color={C.wine} />
                <Text style={s.emptyText}>No hay reuniones este día. Descansa y vuelve pronto.</Text>
              </View>
            )}
          </>
        ) : null}

        <Pressable
          accessibilityRole="button"
          onPress={() => { tapFeedback(); void Linking.openURL(CALENDAR_URL); }}
          style={({ pressed }) => [s.calendar, pressed && { opacity: 0.85 }]}>
          <View style={s.calendarIcon}><Ionicons name="calendar" size={18} color="#fff" /></View>
          <View style={{ flex: 1 }}>
            <Text style={s.calendarTitle}>Añadir a mi calendario</Text>
            <Text style={s.calendarSub}>{Platform.OS === 'ios' ? 'Todas las reuniones en tu iPhone o Google Calendar' : 'Todas las reuniones en el calendario de tu teléfono'}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="rgba(60,40,38,0.35)" />
        </Pressable>
      </View>
    </Screen>
  );
}

const s = StyleSheet.create({
  intro: { fontFamily: sans, color: C.muted, fontSize: 15, lineHeight: 21, marginTop: 8, marginBottom: 18 },
  calCard: { marginTop: 26, borderRadius: 28, overflow: 'hidden', paddingHorizontal: 14, paddingTop: 18, paddingBottom: 14, boxShadow: '0 10px 28px rgba(79,32,28,0.28)' },
  calHead: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingHorizontal: 8, marginBottom: 14 },
  calYear: { fontFamily: sans, fontSize: 14, fontWeight: '500', color: 'rgba(255,255,255,0.62)', fontVariant: ['tabular-nums'] },
  calMonth: { fontFamily: sans, fontSize: 30, fontWeight: '700', letterSpacing: -0.6, color: '#fff', marginTop: 1 },
  calButtons: { flexDirection: 'row', gap: 10 },
  calButton: { width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  calButtonPressed: { backgroundColor: 'rgba(255,255,255,0.22)' },
  calGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calWeekday: { width: '14.2857%', textAlign: 'center', fontFamily: sans, fontSize: 11, fontWeight: '600', letterSpacing: 0.6, color: 'rgba(255,255,255,0.55)', marginBottom: 8 },
  calCell: { width: '14.2857%', height: 52, alignItems: 'center', justifyContent: 'center' },
  calDay: { width: 44, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingTop: 4 },
  calDayOn: { backgroundColor: '#fff', boxShadow: '0 4px 12px rgba(0,0,0,0.22)' },
  calDayToday: { borderWidth: 1.5, borderColor: 'rgba(230,196,141,0.75)' },
  calDayBlocked: { backgroundColor: 'rgba(255,217,211,0.14)' },
  calDayText: { fontFamily: sans, fontSize: 18, fontWeight: '600', color: '#fff', fontVariant: ['tabular-nums'] },
  calDayDim: { color: 'rgba(255,255,255,0.6)' },
  calDayOut: { color: 'rgba(255,255,255,0.32)' },
  calDayBlockedText: { color: '#ffd9d3' },
  calDayTodayText: { color: '#e6c48d', fontWeight: '700' },
  calDayOnText: { color: C.ink, fontWeight: '700' },
  calMarks: { height: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, marginTop: 1 },
  calDot: { width: 5, height: 5, borderRadius: 3 },
  calDotOut: { opacity: 0.45 },
  calLegend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 16, rowGap: 6, marginTop: 8, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.16)' },
  calLegendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  calLegendText: { fontFamily: sans, fontSize: 12, fontWeight: '500', color: 'rgba(255,255,255,0.7)' },
  dayTitle: { fontFamily: sans, fontSize: 15, fontWeight: '700', color: C.muted, marginTop: 20, marginBottom: 10, marginLeft: 4 },
  list: { gap: 10 },
  bday: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 18, backgroundColor: '#fdf1ee' },
  bdayTime: { minWidth: 64 },
  bdayRule: { width: 3, alignSelf: 'stretch', borderRadius: 2, backgroundColor: C.gold },
  bdayTitle: { fontFamily: sans, fontSize: 16, fontWeight: '600', color: C.ink },
  bdaySub: { fontFamily: sans, fontSize: 12, color: C.muted, marginTop: 1 },
  empty: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 16, borderRadius: 18, backgroundColor: C.sand },
  emptyText: { flex: 1, fontFamily: sans, fontSize: 14, color: C.muted },
  calendar: { marginTop: 28, flexDirection: 'row', alignItems: 'center', gap: 13, padding: 14, borderRadius: 18, backgroundColor: C.card, boxShadow: '0 1px 2px rgba(63,38,35,0.04), 0 8px 24px rgba(63,38,35,0.06)' },
  calendarIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: C.wine, alignItems: 'center', justifyContent: 'center' },
  calendarTitle: { fontFamily: sans, fontSize: 16, fontWeight: '600', letterSpacing: -0.3, color: C.ink },
  calendarSub: { fontFamily: sans, fontSize: 13, color: C.muted, marginTop: 1 },
});
