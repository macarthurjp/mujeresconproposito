// Administración de la tienda (app): reembolso de una operación por líneas (unidades o importe) o de todo lo pendiente.
// Antes solo existía «Reembolso total» y los parciales se hacían desde la web; ahora es el mismo diálogo que tienda-admin.js.
import { useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { DateField } from '@/components/date-field';
import { m, Nota } from '@/components/mi-tienda-ui';
import { SheetHeader } from '@/components/sheet-header';
import { SheetModal } from '@/components/sheet-modal';
import { T } from '@/components/tienda-ds';
import { Campo, Entrada, EntradaConUnidad, Segmentado, Selector } from '@/components/tienda-form';
import { C, sans } from '@/constants/theme';
import { sinCortes } from '@/lib/avisos-tienda';
import { supabase } from '@/lib/supabase';
import { importePendiente, lineasConReembolso, prepararReembolsoAdmin, tratamientosPara, unidadesLibres,
  type EleccionLinea, type LineaReembolsable, type TratamientoReembolso } from '@/lib/tienda-gestion';
import type { TiendaConfigPublica } from '@/lib/api';
import { hoyTienda, money } from '@/lib/tienda-pure';

type Linea = LineaReembolsable & { talla?: string | null; color?: string | null };

export function ReembolsoAdmin({ op, lineas, cfg, onClose, onDone }: {
  op: { id: string; referencia: string; estado: string }; lineas: Linea[]; cfg: TiendaConfigPublica | null;
  onClose: () => void; onDone: (mensaje: string) => void;
}) {
  const disponibles = useMemo(() => lineasConReembolso(lineas), [lineas]);
  const trats = tratamientosPara(op.estado);
  const opcionesTrat = trats.map(([value, label]) => ({ value, label }));
  const [modo, setModo] = useState<'lineas' | 'total'>(disponibles.length ? 'lineas' : 'total');
  const [el, setEl] = useState<Record<string, EleccionLinea>>({});
  const [tratTotal, setTratTotal] = useState<TratamientoReembolso>('sin_devolucion');
  const [motivo, setMotivo] = useState('');
  const [ref, setRef] = useState('');
  const [fecha, setFecha] = useState(hoyTienda());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const eleccion = (id: string): EleccionLinea => el[id] ?? { tipo: '', valor: '', tratamiento: 'sin_devolucion' };
  const cambiar = (id: string, x: Partial<EleccionLinea>) => { setEl((e) => ({ ...e, [id]: { ...eleccion(id), ...x } })); setError(''); };

  const registrar = async () => {
    if (busy) return;
    const p = prepararReembolsoAdmin(modo, disponibles, el, { motivo, referencia: ref, fecha, tratamientoTotal: tratTotal }, hoyTienda());
    if ('error' in p) return setError(p.error);
    const base = { p_operacion: op.id, p_motivo: motivo.trim(), p_referencia: ref.trim() || null, p_fecha: fecha, p_excepcion: null };
    const confirmar = () => new Promise<boolean>((ok) => Alert.alert('Registrar reembolso', `${sinCortes(op.referencia)} · ${p.rpc === 'tienda_reembolsar_total' ? 'todo lo pendiente de la operación' : `${p.lineas.length} ${p.lineas.length === 1 ? 'línea' : 'líneas'}`}. No se puede deshacer.`,
      [{ text: 'Volver', style: 'cancel', onPress: () => ok(false) }, { text: 'Registrar', style: 'destructive', onPress: () => ok(true) }]));
    if (!(await confirmar())) return;
    setBusy(true);
    const r = p.rpc === 'tienda_reembolsar_total'
      ? await supabase.rpc('tienda_reembolsar_total', { ...base, p_tratamiento: p.tratamiento })
      : await supabase.rpc('tienda_reembolsar', { ...base, p_lineas: p.lineas });
    setBusy(false);
    if (r.error) return setError(r.error.message);
    const d = (r.data ?? {}) as { total?: number; efecto_aporte?: string };
    onDone(d.total != null ? `Reembolso de ${money(Number(d.total), cfg)} registrado.` : 'Reembolso registrado.');
  };

  return (
    <SheetModal visible onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <SheetHeader eyebrow="Reembolso" title={sinCortes(op.referencia)}
          left={{ label: 'Cancelar', onPress: onClose }} right={{ label: busy ? '…' : 'Registrar', strong: true, disabled: busy, onPress: () => void registrar() }} />
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
            <Nota>El importe lo calcula el servidor. Si el aporte de esta operación ya se liquidó, el ajuste queda como crédito a favor del colaborador en sus próximas liquidaciones.</Nota>
            <Segmentado opciones={[['lineas', 'Por líneas'], ['total', 'Todo lo pendiente']]} value={modo} onChange={(v) => { setModo(v as 'lineas' | 'total'); setError(''); }} />

            {modo === 'lineas' ? (disponibles.length ? disponibles.map((l) => {
              const e = eleccion(l.id as string); const libres = unidadesLibres(l); const pend = importePendiente(l);
              const tipos: [string, string][] = [['', 'No'], ...(libres > 0 ? [['unidades', 'Unidades'] as [string, string]] : []), ...(pend > 0 ? [['importe', 'Importe'] as [string, string]] : [])];
              return (
                <View key={l.id} style={m.card}>
                  <View>
                    <Text style={r.nombre}>{l.nombre}</Text>
                    {[l.talla, l.color].filter(Boolean).length ? <Text style={r.sub}>{[l.talla, l.color].filter(Boolean).join(' · ')}</Text> : null}
                    <Text style={r.sub}>{libres} de {l.cantidad} {l.cantidad === 1 ? 'unidad' : 'unidades'} · {money(pend, cfg)} pendiente</Text>
                  </View>
                  <Segmentado opciones={tipos} value={e.tipo} onChange={(v) => cambiar(l.id as string, { tipo: v as EleccionLinea['tipo'], valor: v === 'unidades' && libres === 1 ? '1' : '' })} />
                  {e.tipo === 'unidades' ? <Campo label="Unidades a reembolsar" hint={`Máximo ${libres}`}>
                    <Entrada value={e.valor} onChangeText={(x) => cambiar(l.id as string, { valor: x.replace(/\D/g, '') })} keyboardType="number-pad" accessibilityLabel={`Unidades a reembolsar de ${l.nombre}`} />
                  </Campo> : null}
                  {e.tipo === 'importe' ? <Campo label="Importe a reembolsar" hint={`Máximo ${money(pend, cfg)}`}>
                    <EntradaConUnidad prefijo={cfg?.moneda === 'EUR' ? '€' : 'RD$'} value={e.valor} onChangeText={(x) => cambiar(l.id as string, { valor: x })} keyboardType="decimal-pad" accessibilityLabel={`Importe a reembolsar de ${l.nombre}`} />
                  </Campo> : null}
                  {e.tipo ? <Campo label="Inventario">
                    <Selector value={e.tratamiento} title="Inventario" options={opcionesTrat} searchable={false} onChange={(v) => cambiar(l.id as string, { tratamiento: v as TratamientoReembolso })} accessibilityLabel={`Inventario de ${l.nombre}`} />
                  </Campo> : null}
                </View>
              );
            }) : <Text style={m.muted}>No quedan líneas con unidades o importe por reembolsar.</Text>) : (
              <View style={m.card}>
                <Campo label="Inventario">
                  <Selector value={tratTotal} title="Inventario" options={opcionesTrat} searchable={false} onChange={(v) => setTratTotal(v as TratamientoReembolso)} accessibilityLabel="Inventario" />
                </Campo>
              </View>
            )}

            <View style={m.card}>
              <Campo label="Motivo" required hint="Mínimo 5 caracteres.">
                <Entrada value={motivo} onChangeText={(x) => { setMotivo(x); setError(''); }} multiline maxLength={500} accessibilityLabel="Motivo del reembolso" />
              </Campo>
              <Campo label="Referencia" optional>
                <Entrada value={ref} onChangeText={setRef} maxLength={300} accessibilityLabel="Referencia del reembolso" />
              </Campo>
              <Campo label="Fecha del reembolso" required>
                <DateField calendar title="Fecha del reembolso" value={fecha} onChange={(x) => { setFecha(x); setError(''); }} minimumDate={new Date(2024, 0, 1)} maximumDate={new Date()} defaultDate={new Date()} />
              </Campo>
            </View>
            {error ? <Text style={r.error} accessibilityRole="alert">{error}</Text> : null}
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </SheetModal>
  );
}

const r = StyleSheet.create({
  nombre: { fontFamily: sans, fontSize: 16, fontWeight: '700', color: T.charcoal },
  sub: { fontFamily: sans, fontSize: 13.5, color: T.muted, marginTop: 2 },
  error: { fontFamily: sans, fontSize: 14.5, lineHeight: 20, color: T.bad, fontWeight: '600', paddingHorizontal: 4 },
});
