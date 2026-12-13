import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { C, sans } from '@/constants/theme';

export type SheetAction = { label: string; onPress: () => void; disabled?: boolean; strong?: boolean; accessibilityLabel?: string };

/**
 * Cabecera roja de las hojas (modales) de toda la app: etiqueta, título grande y subtítulo en blanco sobre el rojo de marca.
 * - Solo `onClose`: «Cerrar» a la derecha del título (como el detalle de un pedido).
 * - Con `left`/`right` (formularios: Cancelar · Guardar): las acciones van en una fila superior y el título debajo.
 */
export function SheetHeader({ eyebrow, title, subtitle, onClose, closeLabel = 'Cerrar', left, right, extra }: {
  eyebrow?: string; title: string; subtitle?: string; onClose?: () => void; closeLabel?: string;
  left?: SheetAction | null; right?: SheetAction | null; extra?: ReactNode;
}) {
  const btn = (a: SheetAction, align: 'left' | 'right') => (
    <Pressable key={a.label} accessibilityRole="button" accessibilityLabel={a.accessibilityLabel ?? a.label} accessibilityState={{ disabled: !!a.disabled }}
      disabled={a.disabled} onPress={a.onPress} hitSlop={10} style={({ pressed }) => [pressed && { opacity: 0.6 }, align === 'right' && { alignItems: 'flex-end' }]}>
      <Text style={[h.accion, a.strong && h.fuerte, a.disabled && { opacity: 0.45 }]} numberOfLines={1}>{a.label}</Text>
    </Pressable>
  );
  const conAcciones = !!(left || right);
  const bloque = (
    <View style={{ flex: 1, minWidth: 0 }}>
      {eyebrow ? <Text style={h.eyebrow} numberOfLines={1}>{eyebrow}</Text> : null}
      <Text style={h.titulo} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8} accessibilityRole="header">{title}</Text>
      {subtitle ? <Text style={h.sub} numberOfLines={2}>{subtitle}</Text> : null}
    </View>
  );
  return (
    <View style={h.barra}>
      {conAcciones ? <View style={h.fila}>
        <View style={{ flex: 1, alignItems: 'flex-start' }}>{left ? btn(left, 'left') : null}</View>
        <View style={{ flex: 1, alignItems: 'flex-end' }}>{right ? btn(right, 'right') : null}</View>
      </View> : null}
      <View style={[h.cuerpo, conAcciones && { marginTop: 10 }]}>
        {bloque}
        {!conAcciones && onClose ? btn({ label: closeLabel, onPress: onClose, strong: true }, 'right') : null}
      </View>
      {extra}
    </View>
  );
}

const h = StyleSheet.create({
  barra: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 18, backgroundColor: C.wine },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cuerpo: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  eyebrow: { fontFamily: sans, fontSize: 12, fontWeight: '600', letterSpacing: 1.2, textTransform: 'uppercase', color: 'rgba(255,255,255,0.78)' },
  titulo: { fontFamily: sans, fontSize: 22, fontWeight: '700', color: '#fff', marginTop: 2, letterSpacing: -0.2, fontVariant: ['tabular-nums'] },
  sub: { fontFamily: sans, fontSize: 13, color: 'rgba(255,255,255,0.85)', marginTop: 3, fontVariant: ['tabular-nums'] },
  accion: { fontFamily: sans, fontSize: 17, color: '#fff' },
  fuerte: { fontWeight: '700' },
});
