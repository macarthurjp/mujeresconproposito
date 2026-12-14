import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { BlurView } from 'expo-blur';
import { useMemo, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { C, sans } from '@/constants/theme';

import { tapFeedback } from './ui';

/**
 * Calendario de la casa (app): tarjeta de cristal flotante, semana desde el lunes, día elegido en un círculo vino,
 * banda suave para un rango, fila «Hora» opcional y pie con «Restablecer» y el botón redondo ✓.
 * Lo usan DateField y las pantallas que eligen fecha y hora (devocionales, ficha de miembro).
 */
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB', 'DOM'];
const VINO = '#a44840';
const pad = (n: number) => String(n).padStart(2, '0');
const dia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const mismoDia = (a: Date | null | undefined, b: Date | null | undefined) => !!a && !!b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const horaTexto = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function CalendarioModal({
  visible,
  value,
  onCancel,
  onConfirm,
  minimumDate,
  maximumDate,
  title,
  withTime = false,
  otherEnd,
}: {
  visible: boolean;
  value: Date;
  onCancel: () => void;
  onConfirm: (d: Date) => void;
  minimumDate?: Date;
  maximumDate?: Date;
  title?: string;
  /** Muestra la fila «Hora» (la fecha conserva la hora elegida). */
  withTime?: boolean;
  /** El otro extremo de un rango (Desde/Hasta): se pinta la banda entre los dos días. */
  otherEnd?: Date | null;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      {visible ? <Tarjeta value={value} onCancel={onCancel} onConfirm={onConfirm} minimumDate={minimumDate} maximumDate={maximumDate} title={title} withTime={withTime} otherEnd={otherEnd} /> : null}
    </Modal>
  );
}

function Tarjeta({ value, onCancel, onConfirm, minimumDate, maximumDate, title, withTime, otherEnd }: Omit<Parameters<typeof CalendarioModal>[0], 'visible'>) {
  const [inicial] = useState(value);
  const [sel, setSel] = useState<Date>(value);
  const [mes, setMes] = useState(() => new Date(value.getFullYear(), value.getMonth(), 1));
  const [anios, setAnios] = useState(false);
  const min = minimumDate ? dia(minimumDate) : null;
  const max = maximumDate ? dia(maximumDate) : null;
  const fuera = (d: Date) => (!!min && d < min) || (!!max && d > max);
  const hoy = dia(new Date());

  const celdas = useMemo(() => {
    const primero = new Date(mes.getFullYear(), mes.getMonth(), 1);
    const desplaza = (primero.getDay() + 6) % 7; // lunes = 0
    const total = new Date(mes.getFullYear(), mes.getMonth() + 1, 0).getDate();
    const out: (Date | null)[] = Array.from({ length: desplaza }, () => null);
    for (let i = 1; i <= total; i++) out.push(new Date(mes.getFullYear(), mes.getMonth(), i));
    while (out.length % 7) out.push(null);
    return out;
  }, [mes]);

  const otro = otherEnd ? dia(otherEnd) : null;
  const [r0, r1] = otro ? (otro < dia(sel) ? [otro, dia(sel)] : [dia(sel), otro]) : [null, null];
  const puedeAtras = !min || new Date(mes.getFullYear(), mes.getMonth(), 0) >= min;
  const puedeAdelante = !max || new Date(mes.getFullYear(), mes.getMonth() + 1, 1) <= max;
  const mover = (n: number) => { tapFeedback(); setMes((m) => new Date(m.getFullYear(), m.getMonth() + n, 1)); };
  const elegir = (d: Date) => { tapFeedback(); setSel(new Date(d.getFullYear(), d.getMonth(), d.getDate(), sel.getHours(), sel.getMinutes())); };
  const fijarHora = (h: Date) => setSel((s) => new Date(s.getFullYear(), s.getMonth(), s.getDate(), h.getHours(), h.getMinutes()));
  const primerAnio = (min ?? new Date(1920, 0, 1)).getFullYear();
  const ultimoAnio = (max ?? new Date(hoy.getFullYear() + 10, 11, 31)).getFullYear();
  const listaAnios = Array.from({ length: ultimoAnio - primerAnio + 1 }, (_, i) => ultimoAnio - i);

  return (
    <Pressable style={k.fondo} onPress={onCancel} accessibilityLabel="Cerrar calendario">
      <Pressable onPress={() => {}} style={k.sombra} accessibilityViewIsModal>
        <BlurView intensity={Platform.OS === 'ios' ? 55 : 0} tint="light" style={k.tarjeta}>
          {title ? <Text style={k.titulo} accessibilityRole="header">{title}</Text> : null}
          <View style={k.cabecera}>
            <Pressable accessibilityRole="button" accessibilityLabel={anios ? 'Volver al mes' : 'Elegir año'} onPress={() => { tapFeedback(); setAnios((v) => !v); }} hitSlop={8} style={k.mesBtn}>
              <Text style={k.mes}>{MESES[mes.getMonth()].replace(/^./, (c) => c.toUpperCase())} {mes.getFullYear()}</Text>
              <Ionicons name={anios ? 'chevron-down' : 'chevron-forward'} size={16} color={VINO} />
            </Pressable>
            {!anios ? <View style={k.flechas}>
              <Pressable accessibilityRole="button" accessibilityLabel="Mes anterior" disabled={!puedeAtras} onPress={() => mover(-1)} hitSlop={8} style={k.flecha}><Ionicons name="chevron-back" size={22} color={puedeAtras ? VINO : '#d6cbc9'} /></Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Mes siguiente" disabled={!puedeAdelante} onPress={() => mover(1)} hitSlop={8} style={k.flecha}><Ionicons name="chevron-forward" size={22} color={puedeAdelante ? VINO : '#d6cbc9'} /></Pressable>
            </View> : null}
          </View>

          {anios ? (
            <ScrollView style={k.anios} contentContainerStyle={k.aniosGrid} showsVerticalScrollIndicator={false}>
              {listaAnios.map((a) => {
                const on = a === mes.getFullYear();
                return <Pressable key={a} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => { tapFeedback(); setMes(new Date(a, mes.getMonth(), 1)); setAnios(false); }} style={[k.anio, on && k.anioOn]}>
                  <Text style={[k.anioTxt, on && k.anioTxtOn]}>{a}</Text>
                </Pressable>;
              })}
            </ScrollView>
          ) : (
            <>
              <View style={k.semana}>{DIAS.map((d) => <Text key={d} style={k.diaSemana}>{d}</Text>)}</View>
              <View style={k.grid}>
                {celdas.map((d, i) => {
                  if (!d) return <View key={`v${i}`} style={k.celda} />;
                  const on = mismoDia(d, sel); const extremo = on || mismoDia(d, otro);
                  const enRango = !!r0 && !!r1 && d >= r0 && d <= r1 && r0.getTime() !== r1.getTime();
                  const off = fuera(d);
                  const col = i % 7;
                  return (
                    <Pressable key={d.toISOString()} disabled={off} onPress={() => elegir(d)} style={k.celda}
                      accessibilityRole="button" accessibilityState={{ selected: on, disabled: off }} accessibilityLabel={`${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`}>
                      {enRango ? <View style={[k.banda, mismoDia(d, r0) && k.bandaIni, mismoDia(d, r1) && k.bandaFin, col === 0 && !mismoDia(d, r0) && k.bordeIzq, col === 6 && !mismoDia(d, r1) && k.bordeDer]} /> : null}
                      <View style={[k.circulo, extremo && k.circuloOn, !extremo && mismoDia(d, hoy) && k.hoy]}>
                        <Text style={[k.num, off && k.numOff, mismoDia(d, hoy) && k.numHoy, extremo && k.numOn]}>{d.getDate()}</Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </>
          )}

          {withTime ? <View style={k.fila}>
            <Text style={k.filaLabel}>Hora</Text>
            {Platform.OS === 'ios'
              ? <DateTimePicker value={sel} mode="time" display="compact" locale="es-ES" themeVariant="light" accentColor={VINO} onChange={(_, h) => { if (h) fijarHora(h); }} />
              : <Pressable accessibilityRole="button" accessibilityLabel={`Hora ${horaTexto(sel)}. Cambiar`} style={k.pastilla}
                  onPress={() => { tapFeedback(); DateTimePickerAndroid.open({ value: sel, mode: 'time', is24Hour: true, onChange: (e, h) => { if (e.type === 'set' && h) fijarHora(h); } }); }}>
                  <Text style={k.pastillaTxt}>{horaTexto(sel)}</Text>
                </Pressable>}
          </View> : null}

          <View style={k.pie}>
            <Pressable accessibilityRole="button" onPress={() => { tapFeedback(); setSel(inicial); setMes(new Date(inicial.getFullYear(), inicial.getMonth(), 1)); setAnios(false); }} style={({ pressed }) => [k.reset, pressed && { opacity: 0.7 }]}>
              <Text style={k.resetTxt}>Restablecer</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Confirmar" disabled={fuera(dia(sel))} onPress={() => { tapFeedback(); onConfirm(sel); }} style={({ pressed }) => [k.ok, fuera(dia(sel)) && { opacity: 0.4 }, pressed && { transform: [{ scale: 0.95 }] }]}>
              <Ionicons name="checkmark" size={24} color="#fff" />
            </Pressable>
          </View>
        </BlurView>
      </Pressable>
    </Pressable>
  );
}

const k = StyleSheet.create({
  fondo: { flex: 1, backgroundColor: 'rgba(25,14,16,0.28)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  sombra: { width: '100%', maxWidth: 380, borderRadius: 30, boxShadow: '0 24px 60px rgba(41,37,36,0.28), 0 2px 8px rgba(41,37,36,0.10)' },
  tarjeta: { borderRadius: 30, overflow: 'hidden', paddingHorizontal: 18, paddingTop: 18, paddingBottom: 16, backgroundColor: Platform.OS === 'ios' ? 'rgba(255,255,255,0.72)' : 'rgba(255,255,255,0.97)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.7)' },
  titulo: { fontFamily: sans, fontSize: 13, fontWeight: '600', color: C.muted, textAlign: 'center', marginBottom: 6, letterSpacing: 0.2 },
  cabecera: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, paddingHorizontal: 4 },
  mesBtn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  mes: { fontFamily: sans, fontSize: 18, fontWeight: '700', color: C.ink, letterSpacing: -0.3 },
  flechas: { flexDirection: 'row', gap: 18 },
  flecha: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  semana: { flexDirection: 'row', marginBottom: 4 },
  diaSemana: { width: `${100 / 7}%`, textAlign: 'center', fontFamily: sans, fontSize: 11.5, fontWeight: '600', color: '#a8a29e', letterSpacing: 0.3 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  celda: { width: `${100 / 7}%`, height: 46, alignItems: 'center', justifyContent: 'center' },
  banda: { position: 'absolute', top: 4, bottom: 4, left: 0, right: 0, backgroundColor: 'rgba(164,72,64,0.12)' },
  bandaIni: { left: '50%' },
  bandaFin: { right: '50%' },
  bordeIzq: { borderTopLeftRadius: 19, borderBottomLeftRadius: 19 },
  bordeDer: { borderTopRightRadius: 19, borderBottomRightRadius: 19 },
  circulo: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  circuloOn: { backgroundColor: VINO, boxShadow: '0 4px 12px rgba(164,72,64,0.35)' },
  hoy: { borderWidth: 1.5, borderColor: 'rgba(164,72,64,0.45)' },
  num: { fontFamily: sans, fontSize: 17, color: C.ink, fontVariant: ['tabular-nums'] },
  numOff: { color: '#d6cbc9' },
  numHoy: { color: VINO, fontWeight: '700' },
  numOn: { color: '#fff', fontWeight: '700' },
  anios: { maxHeight: 276 },
  aniosGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 6 },
  anio: { width: '30.6%', paddingVertical: 10, borderRadius: 999, alignItems: 'center', backgroundColor: 'rgba(41,37,36,0.05)' },
  anioOn: { backgroundColor: VINO },
  anioTxt: { fontFamily: sans, fontSize: 16, fontWeight: '600', color: C.ink, fontVariant: ['tabular-nums'] },
  anioTxtOn: { color: '#fff' },
  fila: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(41,37,36,0.15)', minHeight: 50 },
  filaLabel: { fontFamily: sans, fontSize: 17, fontWeight: '600', color: C.ink },
  pastilla: { backgroundColor: 'rgba(41,37,36,0.07)', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  pastillaTxt: { fontFamily: sans, fontSize: 17, fontWeight: '600', color: C.ink, fontVariant: ['tabular-nums'] },
  pie: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 },
  reset: { backgroundColor: 'rgba(41,37,36,0.07)', borderRadius: 999, paddingHorizontal: 18, paddingVertical: 11 },
  resetTxt: { fontFamily: sans, fontSize: 15, fontWeight: '600', color: C.ink },
  ok: { width: 50, height: 50, borderRadius: 25, backgroundColor: VINO, alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 16px rgba(164,72,64,0.38)' },
});
