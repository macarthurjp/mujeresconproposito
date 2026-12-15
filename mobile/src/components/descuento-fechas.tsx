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
export type PromoCategoria = { nombre: string; descuento_pct: number; descuento_desde: string | null; descuento_hasta: string | null };

export type OtraPromo = { titulo: string; descuento_pct: number; descuento_desde: string | null; descuento_hasta: string | null };

export function DescuentoFechas({ pct, desde, hasta, onChange, readOnly, categoria, otras }: {
  pct: number; desde: string; hasta: string; onChange: (campo: 'descuento_desde' | 'descuento_hasta', valor: string) => void; readOnly?: boolean;
  /** Promoción de la categoría del artículo (si tiene): se informa y se aplica el mayor de los dos. */
  categoria?: PromoCategoria | null;
  /** Otras promociones que alcanzan al artículo (p. ej. las del colaborador). */
  otras?: OtraPromo[];
}) {
  const hoy = hoyTienda();
  const lista: OtraPromo[] = [...(otras ?? []), ...(categoria ? [{ titulo: `La categoría «${categoria.nombre}»`, descuento_pct: categoria.descuento_pct, descuento_desde: categoria.descuento_desde, descuento_hasta: categoria.descuento_hasta }] : [])];
  const notaCat = <NotasPromo promos={lista} pct={pct} desde={desde} hasta={hasta} hoy={hoy} />;
  if (!(pct > 0)) return notaCat;
  const estado = estadoDescuento(pct, desde, hasta, hoy);
  const error = errorFechasDescuento(desde, hasta);
  const nota = error ? null
    : estado === 'programado' ? { icon: 'time-outline' as const, tono: TONO.warn, texto: `Programado: empieza el ${fechaDescuento(desde, hoy)}. Hasta entonces se vende a precio normal.` }
    : estado === 'vencido' ? { icon: 'alert-circle-outline' as const, tono: TONO.bad, texto: `Terminó el ${fechaDescuento(hasta, hoy)}: ya no se aplica. Cambia las fechas o pon el descuento en 0 %.` }
    : { icon: 'checkmark-circle-outline' as const, tono: TONO.ok, texto: hasta ? `Se aplica ahora, hasta el ${fechaDescuento(hasta, hoy)} incluido.` : 'Se aplica ahora y sin fecha de fin, hasta que lo quites.' };
  return (
    <View style={{ gap: 6 }}>
      {readOnly ? <Text style={s.ro}>{textoVigencia(desde, hasta, hoy) || 'Descuento sin fechas'}</Text> : (
        // Título común y etiquetas cortas: con «(opcional)» en cada una, la primera ocupaba dos líneas y bajaba su campo.
        <View style={{ gap: 8 }}>
        <Text style={s.titulo}>Fechas del descuento<Text style={s.opcional}> (opcional)</Text></Text>
        <View style={s.row}>
          <View style={{ flex: 1 }}><Campo label="Desde">
            <DateField calendar compact title="Inicio del descuento" rangeWith={hasta} placeholder="Desde hoy" value={desde} onChange={(v) => onChange('descuento_desde', v)} onClear={() => onChange('descuento_desde', '')}
              minimumDate={new Date(2024, 0, 1)} maximumDate={hasta ? aFecha(hasta) : new Date(2035, 11, 31)} defaultDate={hasta && aFecha(hasta) < new Date() ? aFecha(hasta) : new Date()} />
          </Campo></View>
          <View style={{ flex: 1 }}><Campo label="Hasta" error={error ?? undefined}>
            <DateField calendar compact title="Fin del descuento" rangeWith={desde} placeholder="Sin fin" value={hasta} onChange={(v) => onChange('descuento_hasta', v)} onClear={() => onChange('descuento_hasta', '')}
              minimumDate={desde ? aFecha(desde) : new Date(2024, 0, 1)} maximumDate={new Date(2035, 11, 31)} defaultDate={desde && aFecha(desde) > new Date() ? aFecha(desde) : new Date()} />
          </Campo></View>
        </View>
        </View>)}
      {notaCat}
      {nota ? <View style={[s.nota, { backgroundColor: nota.tono.bg }]} accessibilityLiveRegion="polite"><Ionicons name={nota.icon} size={16} color={nota.tono.fg} /><Text style={[s.notaText, { color: nota.tono.fg }]}>{nota.texto}</Text></View> : null}
    </View>
  );
}

function NotasPromo({ promos, pct, desde, hasta, hoy }: { promos: OtraPromo[]; pct: number; desde: string; hasta: string; hoy: string }) {
  const visibles = promos.filter((p) => Number(p.descuento_pct) > 0 && estadoDescuento(p.descuento_pct, p.descuento_desde, p.descuento_hasta, hoy) !== 'vencido');
  if (!visibles.length) return null;
  const propio = estadoDescuento(pct, desde, hasta, hoy) === 'vigente' ? pct : 0;
  const activas = visibles.filter((p) => estadoDescuento(p.descuento_pct, p.descuento_desde, p.descuento_hasta, hoy) === 'vigente');
  const mejor = activas.reduce<OtraPromo | null>((m, p) => (!m || Number(p.descuento_pct) > Number(m.descuento_pct) ? p : m), null);
  const efecto = !mejor ? '' : Number(mejor.descuento_pct) > propio ? ` Hoy se aplica el ${Number(mejor.descuento_pct)} % (el mayor).` : propio > 0 ? ` Hoy se mantiene el ${propio} % del artículo (el mayor); nunca se suman.` : '';
  const lineas = visibles.map((p) => {
    const e = estadoDescuento(p.descuento_pct, p.descuento_desde, p.descuento_hasta, hoy); const v = textoVigencia(p.descuento_desde, p.descuento_hasta, hoy).toLowerCase();
    return `${p.titulo} tiene una promoción de −${Number(p.descuento_pct)} % (${e === 'programado' ? `programada, ${v}` : v || 'sin fecha de fin'}).`;
  });
  return <View style={[s.nota, { backgroundColor: '#f3f7fd' }]}><Ionicons name="pricetag-outline" size={16} color="#2b5fab" /><Text style={[s.notaText, { color: '#2b5fab' }]}>{lineas.join(' ') + efecto}</Text></View>;
}

const s = StyleSheet.create({
  titulo: { fontFamily: sans, fontSize: 14, fontWeight: '600', color: C.ink },
  opcional: { fontWeight: '400', color: C.muted },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  ro: { fontFamily: sans, fontSize: 15, color: C.ink },
  nota: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
  notaText: { flex: 1, fontFamily: sans, fontSize: 13.5, lineHeight: 18 },
});
