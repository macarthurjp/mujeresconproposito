import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { DateField } from '@/components/date-field';
import { Campo } from '@/components/tienda-form';
import { C, sans } from '@/constants/theme';
import { errorFechasDescuento, estadoDescuento, fechaDescuento, hoyTienda, textoVigencia } from '@/lib/tienda-pure';

const TONO = { ok: { bg: '#f2faf5', fg: '#1f7a4a' }, warn: { bg: '#fefaf0', fg: '#8a5a00' }, bad: { bg: '#fdf3f2', fg: '#b3261e' } };
const aFecha = (v: string) => { const [y, m, d] = v.split('-').map(Number); return new Date(y, m - 1, d); };

/**
 * Fechas opcionales del descuento (inicio y fin, días completos en hora de RD) con el estado resultante.
 * Solo se muestra si hay descuento. Vacío = sin límite. El servidor aplica el mismo criterio al crear cada pedido.
 */
export function DescuentoFechas({ pct, desde, hasta, onChange, readOnly }: {
  pct: number; desde: string; hasta: string; onChange: (campo: 'descuento_desde' | 'descuento_hasta', valor: string) => void; readOnly?: boolean;
}) {
  if (!(pct > 0)) return null;
  const hoy = hoyTienda();
  const estado = estadoDescuento(pct, desde, hasta, hoy);
  const error = errorFechasDescuento(desde, hasta);
  const nota = error ? null
    : estado === 'programado' ? { icon: 'time-outline' as const, tono: TONO.warn, texto: `Programado: empieza el ${fechaDescuento(desde, hoy)}. Hasta entonces se vende a precio normal.` }
    : estado === 'vencido' ? { icon: 'alert-circle-outline' as const, tono: TONO.bad, texto: `Terminó el ${fechaDescuento(hasta, hoy)}: ya no se aplica. Cambia las fechas o pon el descuento en 0 %.` }
    : { icon: 'checkmark-circle-outline' as const, tono: TONO.ok, texto: hasta ? `Se aplica ahora, hasta el ${fechaDescuento(hasta, hoy)} incluido.` : 'Se aplica ahora y sin fecha de fin, hasta que lo quites.' };
  return (
    <View style={{ gap: 6 }}>
      {readOnly ? <Text style={s.ro}>{textoVigencia(desde, hasta, hoy) || 'Descuento sin fechas'}</Text> : (
        <View style={s.row}>
          <View style={{ flex: 1 }}><Campo label="Descuento desde" optional>
            <DateField calendar compact title="Inicio del descuento" placeholder="Desde hoy" value={desde} onChange={(v) => onChange('descuento_desde', v)} onClear={() => onChange('descuento_desde', '')}
              minimumDate={new Date(2024, 0, 1)} maximumDate={hasta ? aFecha(hasta) : new Date(2035, 11, 31)} defaultDate={hasta && aFecha(hasta) < new Date() ? aFecha(hasta) : new Date()} />
          </Campo></View>
          <View style={{ flex: 1 }}><Campo label="Hasta" optional error={error ?? undefined}>
            <DateField calendar compact title="Fin del descuento" placeholder="Sin fin" value={hasta} onChange={(v) => onChange('descuento_hasta', v)} onClear={() => onChange('descuento_hasta', '')}
              minimumDate={desde ? aFecha(desde) : new Date(2024, 0, 1)} maximumDate={new Date(2035, 11, 31)} defaultDate={desde && aFecha(desde) > new Date() ? aFecha(desde) : new Date()} />
          </Campo></View>
        </View>)}
      {nota ? <View style={[s.nota, { backgroundColor: nota.tono.bg }]} accessibilityLiveRegion="polite"><Ionicons name={nota.icon} size={16} color={nota.tono.fg} /><Text style={[s.notaText, { color: nota.tono.fg }]}>{nota.texto}</Text></View> : null}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10 },
  ro: { fontFamily: sans, fontSize: 15, color: C.ink },
  nota: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
  notaText: { flex: 1, fontFamily: sans, fontSize: 13.5, lineHeight: 18 },
});
