import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { DescuentoFechas } from '@/components/descuento-fechas';
import { m, Mini } from '@/components/mi-tienda-ui';
import { SheetHeader } from '@/components/sheet-header';
import { SheetModal } from '@/components/sheet-modal';
import { Campo, EntradaConUnidad, Segmentado, Selector } from '@/components/tienda-form';
import { Button } from '@/components/ui';
import { C, sans } from '@/constants/theme';
import { tituloPromo, validarPromocion, type PromocionPortal } from '@/lib/mi-tienda';
import { procesarAvisos } from '@/lib/avisos-cola';
import { supabase } from '@/lib/supabase';
import { estadoDescuento, textoVigencia } from '@/lib/tienda-pure';

type Cat = { id: string; nombre: string; activa: boolean };
const TONO: Record<string, string> = { vigente: '#1f7a4a', programado: '#8a5a00', vencido: '#b3261e', sin: C.muted };

export function resumenPromo(p: Pick<PromocionPortal, 'descuento_pct' | 'descuento_desde' | 'descuento_hasta'>) {
  const e = estadoDescuento(p.descuento_pct, p.descuento_desde, p.descuento_hasta); const v = textoVigencia(p.descuento_desde, p.descuento_hasta).toLowerCase();
  return { estado: e, texto: `−${Number(p.descuento_pct)} % · ${e === 'programado' ? `programada, ${v}` : e === 'vencido' ? 'terminada' : v || 'sin fecha de fin'}` };
}

/**
 * «Mis promociones» del portal: un descuento con fechas opcionales para todos los artículos del colaborador o para los
 * suyos de una categoría. Se aplica el mayor entre su promoción, el descuento del artículo y la promoción de MCP930.
 */
export function MisPromociones({ promos, cats, categoriasConArticulos, onChanged }: { promos: PromocionPortal[]; cats: Cat[]; categoriasConArticulos: string[]; onChanged: () => void }) {
  const [edit, setEdit] = useState<{ p: PromocionPortal | null } | null>(null);
  return (
    <View style={m.card}>
      <Text style={m.h3}>Mis promociones</Text>
      <Text style={s.hint}>Un descuento para todos tus artículos o para los de una categoría. Se aplica el mayor entre tu promoción, el descuento propio del artículo y la promoción de MCP930; nunca se suman.</Text>
      {promos.map((p, i) => { const r = resumenPromo(p); return (
        <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={`${p.categoria ? `Promoción en ${p.categoria}` : 'Promoción en todos tus artículos'}: ${r.texto}, ${p.articulos} artículos. Cambiar`}
          onPress={() => setEdit({ p })} style={({ pressed }) => [s.row, i > 0 && s.sep, pressed && { opacity: 0.7 }]}>
          <View style={[s.badge, { backgroundColor: r.estado === 'vigente' ? C.wine : '#f3efed' }]}><Ionicons name="pricetag" size={14} color={r.estado === 'vigente' ? '#fff' : C.muted} /></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.title}>{p.categoria ? `«${p.categoria}»` : 'Todos mis artículos'}</Text>
            <Text style={[s.sub, { color: TONO[r.estado] }]}>{r.texto} · {p.articulos} {p.articulos === 1 ? 'artículo' : 'artículos'}</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={C.muted} />
        </Pressable>); })}
      <Mini label="Nueva promoción" onPress={() => setEdit({ p: null })} />
      {edit ? <PromoSheet p={edit.p} promos={promos} cats={cats.filter((c) => c.activa && (categoriasConArticulos.includes(c.id) || c.id === edit.p?.categoria_id))}
        onClose={() => setEdit(null)} onSaved={() => { setEdit(null); onChanged(); }} /> : null}
    </View>
  );
}

function PromoSheet({ p, promos, cats, onClose, onSaved }: { p: PromocionPortal | null; promos: PromocionPortal[]; cats: Cat[]; onClose: () => void; onSaved: () => void }) {
  const [alcance, setAlcance] = useState(p?.categoria_id ? 'categoria' : 'todas');
  const [cat, setCat] = useState(p?.categoria_id ?? '');
  const [pct, setPct] = useState(p ? String(Number(p.descuento_pct)) : '');
  const [desde, setDesde] = useState(p?.descuento_desde ?? ''); const [hasta, setHasta] = useState(p?.descuento_hasta ?? '');
  const [err, setErr] = useState<{ pct?: string; hasta?: string; alcance?: string; cat?: string }>({});
  const [busy, setBusy] = useState(false);
  const categoria = alcance === 'categoria' ? cat || null : null;

  const guardar = async () => {
    if (busy) return;
    const e: typeof err = validarPromocion({ categoria_id: categoria, pct, desde, hasta }, promos.filter((x) => x.id !== p?.id).map((x) => x.categoria_id));
    if (alcance === 'categoria' && !cat) e.cat = 'Elige la categoría.';
    setErr(e); if (Object.keys(e).length) return;
    setBusy(true);
    const r = await supabase.rpc('tienda_portal_promocion_guardar', { p_id: p?.id ?? null, p_categoria: categoria, p_pct: Number(pct.replace(',', '.')), p_desde: desde || null, p_hasta: hasta || null });
    setBusy(false);
    if (r.error) return Alert.alert('No se pudo guardar', r.error.message);
    void procesarAvisos();
    onSaved();
  };
  const quitar = () => p && Alert.alert('Quitar promoción', `${tituloPromo(p)} deja de aplicarse. Tus artículos vuelven a su precio, con su propio descuento si lo tienen.`, [
    { text: 'Cancelar', style: 'cancel' },
    { text: 'Quitar', style: 'destructive', onPress: () => { void (async () => { const r = await supabase.rpc('tienda_portal_promocion_quitar', { p_id: p.id }); if (r.error) Alert.alert('No se pudo quitar', r.error.message); else { void procesarAvisos(); onSaved(); } })(); } }]);

  return (
    <SheetModal visible onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <SheetHeader eyebrow="Mi promoción" title={p ? (p.categoria ? `«${p.categoria}»` : 'Todos mis artículos') : 'Nueva promoción'}
          left={{ label: 'Cancelar', onPress: onClose }} right={{ label: busy ? '…' : 'Guardar', strong: true, disabled: busy, onPress: () => void guardar() }} />
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
            <View style={m.card}>
              <Campo label="¿A qué artículos?" error={err.alcance}>
                <Segmentado opciones={[['todas', 'Todos mis artículos'], ['categoria', 'Una categoría']]} value={alcance} onChange={(v) => { setAlcance(v); setErr({}); }} />
              </Campo>
              {alcance === 'categoria' ? <Campo label="Categoría" required error={err.cat}>
                <Selector value={cat} title="Categoría" placeholder={cats.length ? 'Elige una categoría' : 'No tienes artículos en ninguna categoría'} options={cats.map((c) => ({ value: c.id, label: c.nombre }))} onChange={(v) => { setCat(v); setErr({}); }} error={err.cat} />
              </Campo> : null}
              <Campo label="Descuento" required error={err.pct} hint="Solo afecta a tus artículos. El aporte solidario se calcula sobre el precio con descuento.">
                <EntradaConUnidad unidad="%" value={pct} onChangeText={(v) => { setPct(v); if (err.pct) setErr({ ...err, pct: undefined }); }} keyboardType="decimal-pad" placeholder="Ej. 15" accessibilityLabel="Descuento de la promoción en porcentaje" error={err.pct} />
              </Campo>
              <DescuentoFechas pct={Number(pct.replace(',', '.')) || 0} desde={desde} hasta={hasta} onChange={(k, v) => (k === 'descuento_desde' ? setDesde(v) : setHasta(v))} />
            </View>
            {p ? <Button label="Quitar promoción" variant="ghost" onPress={quitar} /> : null}
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </SheetModal>
  );
}

const s = StyleSheet.create({
  hint: { fontFamily: sans, fontSize: 13.5, lineHeight: 19, color: C.muted },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  badge: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: sans, fontSize: 15.5, fontWeight: '700', color: C.ink },
  sub: { fontFamily: sans, fontSize: 13, fontWeight: '600', marginTop: 2 },
});
