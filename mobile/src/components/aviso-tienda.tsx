// Contenido de un aviso de la Tienda Solidaria: título, referencia, detalle en líneas, importe destacado y acción.
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { T } from '@/components/tienda-ds';
import { sans } from '@/constants/theme';
import { horaAviso, type AvisoEstructurado } from '@/lib/avisos-tienda';

export function AvisoContenido({ e, fecha, leida, accion, encabezado }: {
  e: AvisoEstructurado; fecha: string; leida: boolean; accion?: string | null;
  /** Línea superior opcional (p. ej. «Tienda Solidaria» en Notificaciones). */
  encabezado?: string;
}) {
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
      <View style={a.top}>
        {encabezado ? <Text style={a.kind}>{encabezado}</Text> : <Text style={[a.titulo, !leida && { fontWeight: '700' }]}>{e.titulo}</Text>}
        <Text style={a.hora}>{horaAviso(fecha)}</Text>
      </View>
      {encabezado ? <Text style={[a.titulo, !leida && { fontWeight: '700' }]}>{e.titulo}</Text> : null}
      {e.ref ? <Text style={a.ref}>{e.ref}</Text> : null}
      {e.detalle.map((l, i) => <Text key={i} style={[a.detalle, leida && { color: T.muted }]}>{l}</Text>)}
      {e.importe || accion ? (
        <View style={a.pie}>
          {e.importe ? <View style={a.importe}>
            <Text style={a.importeLabel}>{e.importe.label}</Text>
            <Text style={a.importeValor}>{e.importe.valor}</Text>
          </View> : <View />}
          {accion ? <View style={a.accion}><Text style={a.accionTxt}>{accion}</Text><Ionicons name="chevron-forward" size={15} color={T.terracotta} /></View> : null}
        </View>
      ) : null}
    </View>
  );
}

const a = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  titulo: { flex: 1, fontFamily: sans, fontSize: 15.5, lineHeight: 20, fontWeight: '600', color: T.charcoal, letterSpacing: -0.2 },
  kind: { flex: 1, fontFamily: sans, fontSize: 13, fontWeight: '600', color: T.muted },
  hora: { fontFamily: sans, fontSize: 13, color: T.muted, marginTop: 1, fontVariant: ['tabular-nums'] },
  ref: { fontFamily: sans, fontSize: 13, fontWeight: '600', color: T.ink2, letterSpacing: 0.2, fontVariant: ['tabular-nums'] },
  detalle: { fontFamily: sans, fontSize: 14.5, lineHeight: 20, color: T.ink2 },
  pie: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 6 },
  importe: { flexDirection: 'row', alignItems: 'baseline', gap: 6, backgroundColor: T.ivory, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  importeLabel: { fontFamily: sans, fontSize: 13, color: T.muted },
  importeValor: { fontFamily: sans, fontSize: 15, fontWeight: '700', color: T.charcoal, fontVariant: ['tabular-nums'] },
  accion: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  accionTxt: { fontFamily: sans, fontSize: 14, fontWeight: '600', color: T.terracotta },
});
