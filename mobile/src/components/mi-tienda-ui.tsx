// Piezas visuales compartidas por las pantallas de Mi Tienda Solidaria (mismo lenguaje que la gestión de la tienda).
import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { tapFeedback } from '@/components/ui';
import { C, sans } from '@/constants/theme';

const TONO: Record<string, string> = { ok: '#2e7d4f', warn: '#9a6a00', bad: '#b3261e', info: '#2f6db5', '': C.muted };

export function Pill({ label, tono = '' }: { label: string; tono?: string }) {
  const c = TONO[tono] ?? C.muted;
  return <View style={[m.pill, { borderColor: `${c}33`, backgroundColor: `${c}12` }]}><View style={[m.dot, { backgroundColor: c }]} /><Text style={[m.pillText, { color: c }]} numberOfLines={1}>{label}</Text></View>;
}
export function Kpi({ label, value, hint, fuerte }: { label: string; value: string; hint?: string; fuerte?: boolean }) {
  return <View style={[m.kpi, fuerte && m.kpiFuerte]} accessible accessibilityLabel={`${label}: ${value}`}>
    <Text style={[m.kpiLabel, fuerte && { color: 'rgba(255,255,255,.75)' }]} numberOfLines={2}>{label}</Text>
    <Text style={[m.kpiValue, fuerte && { color: '#fff' }]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
    {hint ? <Text style={[m.kpiHint, fuerte && { color: 'rgba(255,255,255,.7)' }]} numberOfLines={2}>{hint}</Text> : null}
  </View>;
}
export function Fila({ icon, titulo, sub, onPress, derecha }: { icon: keyof typeof Ionicons.glyphMap; titulo: string; sub?: string; onPress: () => void; derecha?: ReactNode }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={`${titulo}${sub ? `. ${sub}` : ''}`} onPress={() => { tapFeedback(); onPress(); }} style={({ pressed }) => [m.fila, pressed && { backgroundColor: C.fill }]}>
    <View style={m.filaIcon}><Ionicons name={icon} size={18} color={C.wine} /></View>
    <View style={{ flex: 1, minWidth: 0 }}><Text style={m.filaTit} numberOfLines={1}>{titulo}</Text>{sub ? <Text style={m.filaSub} numberOfLines={2}>{sub}</Text> : null}</View>
    {derecha}<Ionicons name="chevron-forward" size={16} color={C.muted} />
  </Pressable>;
}
export function Nota({ children, tono, titulo }: { children: ReactNode; tono?: 'alerta' | 'exito' | 'error'; titulo?: string }) {
  const c = tono === 'alerta' ? '#9a6a00' : tono === 'error' ? '#b3261e' : tono === 'exito' ? '#2e7d4f' : C.wine;
  const title = titulo || (tono === 'alerta' ? 'Revisión pendiente' : tono === 'error' ? 'No se pudo completar' : tono === 'exito' ? 'Completado' : 'Información');
  const icon = tono === 'alerta' ? 'alert-circle-outline' : tono === 'error' ? 'close-circle-outline' : tono === 'exito' ? 'checkmark-circle-outline' : 'information-circle-outline';
  return <View style={[m.nota, { borderLeftColor: c, backgroundColor: `${c}0b` }]} accessibilityRole={tono === 'error' || tono === 'alerta' ? 'alert' : undefined}>
    <View style={[m.notaIcon, { backgroundColor: `${c}16` }]}><Ionicons name={icon} size={19} color={c} /></View>
    <View style={m.notaCopy}><Text style={[m.notaTitle, { color: c }]}>{title}</Text><Text style={m.notaText}>{children}</Text></View>
  </View>;
}
export function Mini({ label, onPress, peligro, disabled }: { label: string; onPress: () => void; peligro?: boolean; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={() => { tapFeedback(); onPress(); }} style={({ pressed }) => [m.mini, pressed && { opacity: 0.7 }, disabled && { opacity: 0.4 }]}>
    <Text style={[m.miniText, peligro && { color: C.live }]}>{label}</Text></Pressable>;
}

export const m = StyleSheet.create({
  page: { padding: 16, gap: 16, paddingBottom: 48 },
  h2: { fontFamily: sans, fontSize: 22, fontWeight: '700', color: C.ink, letterSpacing: -0.3 },
  h3: { fontFamily: sans, fontSize: 13, fontWeight: '700', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 4 },
  muted: { color: C.muted, fontSize: 14, lineHeight: 20 },
  card: { backgroundColor: C.card, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: C.separator, padding: 14, gap: 8 },
  group: { backgroundColor: C.card, borderRadius: 14, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: C.separator },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: C.separator, marginLeft: 56 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, height: 26 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  pillText: { fontSize: 12.5, fontWeight: '600' },
  kpis: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpi: { flexBasis: '47%', flexGrow: 1, backgroundColor: C.card, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: C.separator, padding: 12, gap: 2 },
  kpiFuerte: { backgroundColor: C.ink, borderColor: C.ink },
  kpiLabel: { fontSize: 12.5, fontWeight: '600', color: C.muted },
  kpiValue: { fontSize: 20, fontWeight: '700', color: C.ink, fontVariant: ['tabular-nums'] },
  kpiHint: { fontSize: 11.5, color: C.muted },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 56 },
  filaIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: C.blush, alignItems: 'center', justifyContent: 'center' },
  filaTit: { fontSize: 16, fontWeight: '600', color: C.ink },
  filaSub: { fontSize: 13, color: C.muted, marginTop: 1 },
  nota: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, backgroundColor: '#fff', borderRadius: 14, padding: 13, borderWidth: StyleSheet.hairlineWidth, borderColor: C.separator, borderLeftWidth: 3, borderLeftColor: C.wine, shadowColor: '#2a1d1b', shadowOpacity: 0.045, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
  notaIcon: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  notaCopy: { flex: 1, minWidth: 0, gap: 3 },
  notaTitle: { fontSize: 13, fontWeight: '700', lineHeight: 18 },
  notaText: { color: C.muted, fontSize: 13.5, lineHeight: 19 },
  mini: { borderRadius: 999, paddingHorizontal: 12, height: 32, justifyContent: 'center', backgroundColor: C.fill },
  miniText: { color: C.wine, fontWeight: '600', fontSize: 13.5 },
  acciones: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  vacio: { alignItems: 'center', padding: 28, gap: 6 },
  vacioTit: { fontSize: 17, fontWeight: '700', color: C.ink },
});
