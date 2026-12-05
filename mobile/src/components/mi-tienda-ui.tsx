// Piezas visuales compartidas por las pantallas de Mi Tienda Solidaria. Misma API que antes; ahora sobre el sistema de la tienda
// (components/tienda-ds): superficies neutras, carbón para texto, terracota para identidad y estados semánticos sobrios.
import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { PressScale } from '@/components/glass';
import { InfoNote, Metric, R, S, StatusBadge, T, type } from '@/components/tienda-ds';
import { sans } from '@/constants/theme';

const TONO: Record<string, 'ok' | 'warn' | 'bad' | 'info' | 'neutral'> = { ok: 'ok', warn: 'warn', bad: 'bad', info: 'info', '': 'neutral' };

export function Pill({ label, tono = '' }: { label: string; tono?: string }) {
  return <StatusBadge label={label} tone={TONO[tono] ?? 'neutral'} />;
}
export function Kpi({ label, value, hint, fuerte }: { label: string; value: string; hint?: string; fuerte?: boolean }) {
  return <Metric label={label} value={value} hint={hint} hero={fuerte} />;
}
export function Fila({ icon, titulo, sub, onPress, derecha }: { icon: keyof typeof Ionicons.glyphMap; titulo: string; sub?: string; onPress: () => void; derecha?: ReactNode }) {
  return (
    <PressScale scale={0.985} accessibilityLabel={`${titulo}${sub ? `. ${sub}` : ''}`} onPress={onPress} style={m.fila}>
      <View style={m.filaIcon}><Ionicons name={icon} size={18} color={T.terracotta} /></View>
      <View style={{ flex: 1, minWidth: 0 }}><Text style={m.filaTit}>{titulo}</Text>{sub ? <Text style={m.filaSub}>{sub}</Text> : null}</View>
      {derecha}<Ionicons name="chevron-forward" size={16} color={T.muted} />
    </PressScale>
  );
}
export function Nota({ children, tono, titulo }: { children: ReactNode; tono?: 'alerta' | 'exito' | 'error'; titulo?: string }) {
  const t = tono === 'alerta' ? 'warn' : tono === 'error' ? 'bad' : tono === 'exito' ? 'ok' : 'info';
  return <InfoNote tone={t} title={titulo}>{children}</InfoNote>;
}
export function Mini({ label, onPress, peligro, disabled }: { label: string; onPress: () => void; peligro?: boolean; disabled?: boolean }) {
  return (
    <PressScale disabled={disabled} accessibilityLabel={label} onPress={onPress} style={[m.mini, peligro && { borderColor: 'rgba(179,38,30,0.25)' }]}>
      <Text style={[m.miniText, peligro && { color: T.bad }]}>{label}</Text>
    </PressScale>
  );
}

export const m = StyleSheet.create({
  page: { padding: S.xl, gap: 14, paddingBottom: 56 },
  h2: { ...type.title, fontSize: 24, lineHeight: 29 },
  h3: { ...type.caption, marginTop: 6 },
  muted: { ...type.callout },
  card: { backgroundColor: T.white, borderRadius: R.md, borderWidth: StyleSheet.hairlineWidth, borderColor: T.line, padding: S.lg, gap: 8 },
  group: { backgroundColor: T.white, borderRadius: R.md, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: T.line },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: T.line, marginLeft: 58 },
  pill: {}, dot: {}, pillText: {},
  kpis: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpi: {}, kpiFuerte: {}, kpiLabel: {}, kpiValue: {}, kpiHint: {},
  fila: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: S.lg, paddingVertical: 12, minHeight: 60, backgroundColor: T.white },
  filaIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: T.salmonSoft, alignItems: 'center', justifyContent: 'center' },
  filaTit: { fontFamily: sans, fontSize: 16, fontWeight: '600', color: T.charcoal },
  filaSub: { fontFamily: sans, fontSize: 13, color: T.muted, marginTop: 1 },
  nota: {}, notaIcon: {}, notaCopy: {}, notaTitle: {}, notaText: {},
  mini: { borderRadius: R.pill, paddingHorizontal: 14, height: 34, justifyContent: 'center', backgroundColor: T.white, borderWidth: 1, borderColor: T.lineStrong },
  miniText: { color: T.charcoal, fontWeight: '600', fontSize: 13.5 },
  acciones: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  vacio: { alignItems: 'center', padding: 28, gap: 6 },
  vacioTit: { ...type.headline, textAlign: 'center' },
});
