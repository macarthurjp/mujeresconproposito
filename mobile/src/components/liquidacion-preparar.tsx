// Administración de la tienda (app): preparar una liquidación eligiendo operaciones concretas, periodo y notas
// (antes la app incluía siempre todas y para elegir había que ir a la web). Mismo RPC y reglas que tienda-admin.js.
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { DateField } from '@/components/date-field';
import { m, Nota } from '@/components/mi-tienda-ui';
import { SheetHeader } from '@/components/sheet-header';
import { SheetModal } from '@/components/sheet-modal';
import { T } from '@/components/tienda-ds';
import { Campo, Entrada } from '@/components/tienda-form';
import { Button } from '@/components/ui';
import { C, sans } from '@/constants/theme';
import type { TiendaConfigPublica } from '@/lib/api';
import { sinCortes } from '@/lib/avisos-tienda';
import { supabase } from '@/lib/supabase';
import { money } from '@/lib/tienda-pure';

export type Liquidable = { id: string; referencia: string; pedido: string; exigible: number; total?: number; entregada_at?: string | null };
const dia = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('es-DO', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

export function PrepararLiquidacion({ vendedor, cfg, onClose, onDone }: {
  vendedor: { id: string; nombre: string }; cfg: TiendaConfigPublica | null; onClose: () => void; onDone: () => void;
}) {
  const [ops, setOps] = useState<Liquidable[] | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [notas, setNotas] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      const r = await supabase.rpc('tienda_liquidables', { p_vendedor: vendedor.id });
      if (!vivo) return;
      if (r.error) { setError(r.error.message); setOps([]); return; }
      const lista = (r.data ?? []) as Liquidable[];
      setOps(lista); setSel(new Set(lista.map((o) => o.id)));
    })();
    return () => { vivo = false; };
  }, [vendedor.id]);

  const total = (ops ?? []).filter((o) => sel.has(o.id)).reduce((t, o) => t + Number(o.exigible), 0);
  const todas = !!ops?.length && sel.size === ops.length;
  const alternar = (id: string) => { setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }); setError(''); };

  const preparar = async () => {
    if (busy || !ops) return;
    if (!sel.size) return setError('Selecciona al menos una operación.');
    if (desde && hasta && desde > hasta) return setError('El periodo «desde» no puede ser posterior a «hasta».');
    setBusy(true);
    const r = await supabase.rpc('tienda_liquidacion_preparar', { p_vendedor: vendedor.id, p_operaciones: ops.filter((o) => sel.has(o.id)).map((o) => o.id),
      p_desde: desde || null, p_hasta: hasta || null, p_notas: notas.trim() || null, p_excepcion: null });
    setBusy(false);
    if (r.error) return setError(r.error.message);
    onDone();
  };

  return (
    <SheetModal visible onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <SheetHeader eyebrow="Preparar liquidación" title={vendedor.nombre}
          left={{ label: 'Cancelar', onPress: onClose }} right={ops?.length ? { label: busy ? '…' : 'Preparar', strong: true, disabled: busy, onPress: () => void preparar() } : null} />
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
            <Nota>Si el colaborador tiene crédito a favor, se descuenta automáticamente. Otra persona valida la liquidación; nada se cobra ni se cierra todavía.</Nota>
            {!ops ? <ActivityIndicator color={C.wine} /> : !ops.length ? (
              <View style={m.vacio}><Text style={m.vacioTit}>Nada que liquidar</Text><Text style={[m.muted, { textAlign: 'center' }]}>{vendedor.nombre} no tiene operaciones pagadas, entregadas y sin liquidar.</Text></View>
            ) : <>
              <View style={l.cabecera}>
                <Text style={m.h3}>{sel.size} de {ops.length} {ops.length === 1 ? 'operación' : 'operaciones'}</Text>
                <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setSel(todas ? new Set() : new Set(ops.map((o) => o.id)))}>
                  <Text style={l.enlace}>{todas ? 'Quitar todas' : 'Elegir todas'}</Text>
                </Pressable>
              </View>
              <View style={l.lista}>
                {ops.map((o, i) => {
                  const on = sel.has(o.id);
                  return (
                    <Pressable key={o.id} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`${o.referencia}, aporte ${money(Number(o.exigible), cfg)}`}
                      onPress={() => alternar(o.id)} style={({ pressed }) => [l.fila, i > 0 && l.linea, pressed && { backgroundColor: 'rgba(41,37,36,0.04)' }]}>
                      <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={on ? C.wine : '#c4b3b0'} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={l.ref} numberOfLines={1}>{sinCortes(o.referencia)}</Text>
                        <Text style={l.sub} numberOfLines={1}>Pedido {sinCortes(o.pedido)}{o.entregada_at ? ` · entregada ${dia(o.entregada_at)}` : ''}</Text>
                      </View>
                      <Text style={l.importe}>{money(Number(o.exigible), cfg)}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={l.total}><Text style={l.totalLabel}>Aporte seleccionado</Text><Text style={l.totalValor}>{money(total, cfg)}</Text></View>
              <View style={m.card}>
                <Text style={m.h3}>Datos opcionales</Text>
                <Campo label="Periodo desde" optional><DateField calendar title="Periodo desde" rangeWith={hasta} value={desde} onChange={setDesde} minimumDate={new Date(2024, 0, 1)} maximumDate={new Date()} defaultDate={new Date()} /></Campo>
                <Campo label="Periodo hasta" optional><DateField calendar title="Periodo hasta" rangeWith={desde} value={hasta} onChange={setHasta} minimumDate={new Date(2024, 0, 1)} maximumDate={new Date()} defaultDate={new Date()} /></Campo>
                <Campo label="Notas" optional><Entrada value={notas} onChangeText={setNotas} multiline maxLength={1000} returnKeyType="done" submitBehavior="blurAndSubmit" accessibilityLabel="Notas de la liquidación" /></Campo>
              </View>
            </>}
            {error ? <Text style={l.error} accessibilityRole="alert">{error}</Text> : null}
            {ops?.length ? <Button label={busy ? 'Preparando…' : `Preparar liquidación · ${money(total, cfg)}`} icon="checkmark-circle-outline" onPress={() => { Keyboard.dismiss(); void preparar(); }} /> : null}
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </SheetModal>
  );
}

const l = StyleSheet.create({
  cabecera: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  enlace: { fontFamily: sans, fontSize: 15, fontWeight: '600', color: C.wine },
  lista: { backgroundColor: '#fff', borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(41,37,36,0.08)', overflow: 'hidden' },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  linea: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(41,37,36,0.08)' },
  ref: { fontFamily: sans, fontSize: 15, fontWeight: '600', color: T.charcoal },
  sub: { fontFamily: sans, fontSize: 13, color: T.muted, marginTop: 1 },
  importe: { fontFamily: sans, fontSize: 15, fontWeight: '600', color: T.charcoal, fontVariant: ['tabular-nums'] },
  total: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: T.ivory, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 12 },
  totalLabel: { fontFamily: sans, fontSize: 15, color: T.muted },
  totalValor: { fontFamily: sans, fontSize: 17, fontWeight: '700', color: T.charcoal, fontVariant: ['tabular-nums'] },
  error: { fontFamily: sans, fontSize: 14.5, lineHeight: 20, color: T.bad, fontWeight: '600', paddingHorizontal: 4 },
});
