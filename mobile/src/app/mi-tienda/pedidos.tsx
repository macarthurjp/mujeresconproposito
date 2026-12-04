import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';

import { m, Mini, Nota, Pill } from '@/components/mi-tienda-ui';
import { SheetModal } from '@/components/sheet-modal';
import { Campo, Entrada, Selector } from '@/components/tienda-form';
import { Button } from '@/components/ui';
import { C } from '@/constants/theme';
import { declaracionesPosibles, enFiltro, ESTADO_LIQ, ESTADO_OP, ESTADO_PAGO, type FiltroPedido, type OperacionPortal } from '@/lib/mi-tienda';
import { supabase } from '@/lib/supabase';
import { formatoTelefono, pct } from '@/lib/tienda-form';
import { money, whatsappUrl } from '@/lib/tienda-pure';

const FILTROS: { value: FiltroPedido; label: string }[] = [{ value: '', label: 'Todos' }, { value: 'pago', label: 'Pendientes de pago' }, { value: 'entrega', label: 'Pendientes de entrega' }, { value: 'completados', label: 'Completados' }, { value: 'cancelados', label: 'Cancelados' }];
const TONO_OP: Record<string, string> = { recibida: 'info', en_proceso: 'warn', completada: 'ok', entregada: 'ok', cancelada: 'bad', expirada: 'bad' };
const TONO_PAGO: Record<string, string> = { pendiente: 'warn', parcial: 'warn', pagado: 'ok', reembolsado_parcial: 'warn', reembolsado: 'bad' };
const DECL = { pago: ['Informar pago recibido', 'Referencia del pago (opcional)', false], entrega: ['Informar entrega', '', false], cancelacion: ['Solicitar cancelación', 'Motivo', true], reembolso: ['Solicitar reembolso', 'Motivo', true] } as const;
const fecha = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('es-DO', { dateStyle: 'medium' }) : '');

export default function Pedidos() {
  const [ops, setOps] = useState<OperacionPortal[] | null>(null);
  const [filtro, setFiltro] = useState<FiltroPedido>('');
  const [ver, setVer] = useState<OperacionPortal | null>(null);
  const cargar = useCallback(async () => { const r = await supabase.rpc('tienda_portal_pedidos', { p_desde: null, p_hasta: null }); setOps((r.data as OperacionPortal[]) ?? []); }, []);
  useFocusEffect(useCallback(() => { void cargar(); }, [cargar]));
  if (!ops) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.wine} /></View>;
  const lista = ops.filter((o) => enFiltro(o, filtro));
  return (
    <>
      <ScrollView contentContainerStyle={m.page} refreshControl={<RefreshControl refreshing={false} onRefresh={() => void cargar()} tintColor={C.wine} />}>
        <Nota>Solo tu parte de cada pedido. Lo que informes aquí no cambia el estado oficial: MCP930 confirma pagos, entregas, cancelaciones y reembolsos.</Nota>
        <Campo label="Situación"><Selector value={filtro} title="Situación" searchable={false} options={FILTROS} onChange={(x) => setFiltro(x as FiltroPedido)} /></Campo>
        {lista.length ? lista.map((o) => <Pressable key={o.id} accessibilityRole="button" accessibilityLabel={`Operación ${o.referencia}`} onPress={() => setVer(o)} style={({ pressed }) => [m.card, pressed && { opacity: 0.8 }]}>
          <Text style={m.filaTit}>{o.referencia}</Text>
          <Text style={m.muted}>Pedido {o.pedido} · {fecha(o.fecha)} · {o.comprador.nombre} {o.comprador.apellido}</Text>
          <Text style={m.muted} numberOfLines={2}>{(o.lineas ?? []).map((l) => `${l.cantidad}× ${l.nombre}`).join(', ')}</Text>
          <Text style={m.muted}>Total {money(o.total)} · aporte {money(o.aporte)}</Text>
          <View style={m.acciones}><Pill label={ESTADO_OP[o.estado] ?? o.estado} tono={TONO_OP[o.estado]} /><Pill label={ESTADO_PAGO[o.estado_pago] ?? o.estado_pago} tono={TONO_PAGO[o.estado_pago]} />
            {o.colab_pago_declarado_at ? <Pill label="Pago informado" tono="info" /> : null}{o.colab_entrega_declarada_at ? <Pill label="Entrega informada" tono="info" /> : null}</View>
        </Pressable>) : <View style={m.vacio}><Text style={m.vacioTit}>Sin pedidos</Text><Text style={[m.muted, { textAlign: 'center' }]}>{ops.length ? 'No hay pedidos con ese filtro.' : 'Cuando alguien compre tus artículos los verás aquí.'}</Text></View>}
      </ScrollView>
      {ver ? <Detalle o={ver} onClose={() => setVer(null)} onDone={() => { setVer(null); void cargar(); }} /> : null}
    </>
  );
}

function Detalle({ o, onClose, onDone }: { o: OperacionPortal; onClose: () => void; onDone: () => void }) {
  const [tipo, setTipo] = useState<keyof typeof DECL | null>(null);
  const [texto, setTexto] = useState('');
  const [busy, setBusy] = useState(false);
  const wa = o.comprador.telefono ? whatsappUrl(o.comprador.nombre, o.pedido, o.comprador.telefono) : null;
  const enviar = async () => {
    if (!tipo || busy) return;
    if (DECL[tipo][2] && texto.trim().length < 10) return Alert.alert('Falta el motivo', 'Explica el motivo (mínimo 10 caracteres).');
    setBusy(true);
    const r = await supabase.rpc('tienda_portal_operacion_declarar', { p_operacion: o.id, p_tipo: tipo, p_texto: texto.trim() || null });
    setBusy(false);
    if (r.error) return Alert.alert('No se pudo enviar', r.error.message);
    Alert.alert('Informado a MCP930', 'MCP930 lo revisará y confirmará oficialmente.'); onDone();
  };
  return (
    <SheetModal visible onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16 }}>
          <Text style={[m.filaTit, { flex: 1 }]} numberOfLines={1}>{o.referencia}</Text>
          <Pressable accessibilityRole="button" onPress={onClose} hitSlop={10}><Text style={{ color: C.wine, fontSize: 17, fontWeight: '600' }}>Cerrar</Text></Pressable>
        </View>
        <ScrollView contentContainerStyle={m.page} keyboardShouldPersistTaps="handled">
          <View style={m.acciones}><Pill label={ESTADO_OP[o.estado] ?? o.estado} tono={TONO_OP[o.estado]} /><Pill label={ESTADO_PAGO[o.estado_pago] ?? o.estado_pago} tono={TONO_PAGO[o.estado_pago]} /></View>
          <View style={m.card}>
            <Text style={m.h3}>Comprador</Text>
            <Text style={m.filaTit}>{o.comprador.nombre} {o.comprador.apellido}</Text>
            <Text style={m.muted}>{formatoTelefono(o.comprador.telefono)}{o.comprador.email ? ` · ${o.comprador.email}` : ''}</Text>
            {wa ? <Mini label="Escribir por WhatsApp" onPress={() => void Linking.openURL(wa)} /> : null}
          </View>
          <View style={m.card}>
            <Text style={m.h3}>Artículos</Text>
            {(o.lineas ?? []).map((l, i) => <View key={i} style={{ flexDirection: 'row', gap: 8 }}>
              <Text style={[m.muted, { flex: 1, color: C.ink }]}>{l.cantidad}× {l.nombre}{l.talla || l.color ? ` (${[l.talla && `Talla ${l.talla}`, l.color].filter(Boolean).join(' · ')})` : ''}</Text>
              <Text style={m.muted}>{money(l.total)} · aporte {pct(l.aporte_pct)}</Text></View>)}
            <Text style={m.muted}>Venta neta {money(o.venta_neta)} · ITBIS {money(o.itbis)} · Total {money(o.total)}</Text>
            <Text style={m.muted}>Aporte solidario {money(o.aporte)} · {o.liquidacion ? `${o.liquidacion.numero} · ${ESTADO_LIQ[o.liquidacion.estado] ?? o.liquidacion.estado}` : 'sin liquidar'}</Text>
          </View>
          {o.colab_nota ? <Nota>Tu nota: {o.colab_nota}</Nota> : null}
          {declaracionesPosibles(o).length ? <View style={m.card}>
            <Text style={m.h3}>Informar a MCP930</Text>
            <Text style={m.muted}>Avisos operativos: no cambian el estado oficial ni los importes.</Text>
            <View style={m.acciones}>{declaracionesPosibles(o).map((t) => <Mini key={t} label={DECL[t][0]} onPress={() => { setTipo(t); setTexto(''); }} />)}</View>
            {tipo ? <View style={{ gap: 10 }}>
              {DECL[tipo][1] ? <Campo label={DECL[tipo][1]} required={DECL[tipo][2]}><Entrada value={texto} onChangeText={setTexto} multiline={DECL[tipo][2]} maxLength={500} accessibilityLabel={DECL[tipo][1]} /></Campo> : null}
              <Button label={busy ? 'Enviando…' : DECL[tipo][0]} icon="paper-plane-outline" onPress={() => void enviar()} />
            </View> : null}
          </View> : null}
        </ScrollView>
      </View>
    </SheetModal>
  );
}
