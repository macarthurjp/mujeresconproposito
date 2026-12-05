import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { m, Mini, Nota, Pill } from '@/components/mi-tienda-ui';
import { SheetModal } from '@/components/sheet-modal';
import { Campo, Entrada, Selector } from '@/components/tienda-form';
import { T } from '@/components/tienda-ds';
import { Button } from '@/components/ui';
import { C } from '@/constants/theme';
import { declaracionesPosibles, enFiltro, ordenPdfDeOperacion, ESTADO_LIQ, ESTADO_OP, ESTADO_PAGO, type FiltroPedido, type OperacionPortal } from '@/lib/mi-tienda';
import { supabase } from '@/lib/supabase';
import { formatoTelefono, pct } from '@/lib/tienda-form';
import { money, whatsappUrl } from '@/lib/tienda-pure';
import { shareOrderPdf } from '@/lib/tienda';
import { api } from '@/lib/api';
import { sinCortes } from '@/lib/avisos-tienda';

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
  // Desde un aviso: /mi-tienda/pedidos?op=MCP-…-V0001&pedido=MCP-… abre directamente el detalle de esa operación.
  const { op, pedido } = useLocalSearchParams<{ op?: string; pedido?: string }>();
  const desdeAviso = ops && (op || pedido) ? (ops.find((x) => !!op && x.referencia === op) ?? ops.find((x) => !!pedido && x.pedido === pedido) ?? null) : null;
  const abierto = ver ?? desdeAviso;
  const cerrar = () => { setVer(null); if (op || pedido) router.setParams({ op: '', pedido: '' }); };
  if (!ops) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.wine} /></View>;
  const lista = ops.filter((o) => enFiltro(o, filtro));
  return (
    <>
      <ScrollView contentContainerStyle={m.page} refreshControl={<RefreshControl refreshing={false} onRefresh={() => void cargar()} tintColor={C.wine} />}>
        {(op || pedido) && !desdeAviso ? <Nota tono="alerta">El pedido {sinCortes(pedido || op || '')} ya no aparece en tu portal.</Nota> : null}
        <Nota>Solo tu parte de cada pedido. Lo que informes aquí no cambia el estado oficial: MCP930 confirma pagos, entregas, cancelaciones y reembolsos.</Nota>
        <Campo label="Situación"><Selector value={filtro} title="Situación" searchable={false} options={FILTROS} onChange={(x) => setFiltro(x as FiltroPedido)} /></Campo>
        {lista.length ? lista.map((o) => <Pressable key={o.id} accessibilityRole="button" accessibilityLabel={`Pedido ${o.pedido}, ${o.comprador.nombre} ${o.comprador.apellido}, total ${money(o.total)}`} onPress={() => setVer(o)} style={({ pressed }) => [m.card, pressed && { opacity: 0.8 }]}>
          <View style={x.cabeza}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={m.filaTit}>{sinCortes(o.pedido)}</Text>
              <Text style={x.sub}>{fecha(o.fecha)}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={x.total}>{money(o.total)}</Text>
              <Text style={x.sub}>Aporte {money(o.aporte)}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={T.muted} style={{ alignSelf: 'center' }} />
          </View>
          <Text style={x.comprador}>{o.comprador.nombre} {o.comprador.apellido}</Text>
          {(o.lineas ?? []).map((l, i) => <Text key={i} style={x.linea}>{l.cantidad}× {l.nombre}</Text>)}
          <View style={m.acciones}><Pill label={ESTADO_OP[o.estado] ?? o.estado} tono={TONO_OP[o.estado]} /><Pill label={ESTADO_PAGO[o.estado_pago] ?? o.estado_pago} tono={TONO_PAGO[o.estado_pago]} />
            {o.colab_pago_declarado_at ? <Pill label="Pago informado" tono="info" /> : null}{o.colab_entrega_declarada_at ? <Pill label="Entrega informada" tono="info" /> : null}</View>
        </Pressable>) : <View style={m.vacio}><Text style={m.vacioTit}>Sin pedidos</Text><Text style={[m.muted, { textAlign: 'center' }]}>{ops.length ? 'No hay pedidos con ese filtro.' : 'Cuando alguien compre tus artículos los verás aquí.'}</Text></View>}
      </ScrollView>
      {abierto ? <Detalle o={abierto} onClose={cerrar} onDone={() => { cerrar(); void cargar(); }} /> : null}
    </>
  );
}

function Detalle({ o, onClose, onDone }: { o: OperacionPortal; onClose: () => void; onDone: () => void }) {
  const [tipo, setTipo] = useState<keyof typeof DECL | null>(null);
  const [texto, setTexto] = useState('');
  const [busy, setBusy] = useState(false);
  const [pdf, setPdf] = useState(false);
  // Recibo de SU parte del pedido (versión para el comprador: sin aporte solidario), compartible por WhatsApp, correo, etc.
  const compartirPdf = async () => {
    if (pdf) return; setPdf(true);
    try {
      const [cfg] = await Promise.all([api.tiendaConfig().catch(() => null)]);
      await shareOrderPdf(ordenPdfDeOperacion(o), cfg);
    } catch (e) { Alert.alert('No se pudo compartir', e instanceof Error ? e.message : 'Inténtalo de nuevo.'); } finally { setPdf(false); }
  };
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
        <View style={x.barra}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={x.barraTit}>Pedido {sinCortes(o.pedido)}</Text>
            <Text style={x.sub}>{fecha(o.fecha)} · Ref. {sinCortes(o.referencia)}</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={onClose} hitSlop={10}><Text style={{ color: C.wine, fontSize: 17, fontWeight: '600' }}>Cerrar</Text></Pressable>
        </View>
        <ScrollView contentContainerStyle={m.page} keyboardShouldPersistTaps="handled">
          <View style={m.acciones}><Pill label={ESTADO_OP[o.estado] ?? o.estado} tono={TONO_OP[o.estado]} /><Pill label={ESTADO_PAGO[o.estado_pago] ?? o.estado_pago} tono={TONO_PAGO[o.estado_pago]} /></View>
          <View style={m.card}>
            <Text style={m.h3}>Comprador</Text>
            <Text style={m.filaTit}>{o.comprador.nombre} {o.comprador.apellido}</Text>
            {o.comprador.telefono ? <Dato icon="call-outline" texto={formatoTelefono(o.comprador.telefono)} /> : null}
            {o.comprador.email ? <Dato icon="mail-outline" texto={o.comprador.email} /> : null}
            {wa ? <Mini label="Escribir por WhatsApp" onPress={() => void Linking.openURL(wa)} /> : null}
          </View>
          <View style={m.card}>
            <Text style={m.h3}>Artículos</Text>
            {(o.lineas ?? []).map((l, i) => <View key={i} style={[x.fila, i > 0 && x.filaSep]}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={x.lineaNombre}>{l.cantidad}× {l.nombre}</Text>
                {l.sku ? <Text style={x.sub}>Código {sinCortes(l.sku)}</Text> : null}
                {l.talla || l.color ? <Text style={x.sub}>{[l.talla && `Talla ${l.talla}`, l.color].filter(Boolean).join(' · ')}</Text> : null}
                <Text style={x.sub}>Aporte solidario {pct(l.aporte_pct)}</Text>
              </View>
              <Text style={x.valor}>{money(l.total)}</Text>
            </View>)}
          </View>
          <View style={m.card}>
            <Text style={m.h3}>Importes de tu parte</Text>
            <Importe label="Venta neta (sin ITBIS)" valor={money(o.venta_neta)} />
            <Importe label="ITBIS" valor={money(o.itbis)} />
            <View style={x.filaSep} />
            <Importe label="Total" valor={money(o.total)} fuerte />
            <Importe label="Aporte solidario" valor={money(o.aporte)} />
            <Importe label="Liquidación" valor={o.liquidacion ? `${sinCortes(o.liquidacion.numero)} · ${ESTADO_LIQ[o.liquidacion.estado] ?? o.liquidacion.estado}` : 'Sin liquidar'} />
          </View>
          <Button label={pdf ? 'Preparando PDF…' : 'Compartir pedido (PDF)'} icon="document-outline" variant="ghost" onPress={() => void compartirPdf()} />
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

function Dato({ icon, texto }: { icon: keyof typeof Ionicons.glyphMap; texto: string }) {
  return <View style={x.dato}><Ionicons name={icon} size={16} color={T.muted} /><Text style={[x.linea, { flex: 1 }]} selectable>{texto}</Text></View>;
}
function Importe({ label, valor, fuerte }: { label: string; valor: string; fuerte?: boolean }) {
  return <View style={x.importe}><Text style={[x.linea, { flex: 1 }, fuerte && x.fuerte]}>{label}</Text><Text style={[x.valor, fuerte && x.fuerte, { flexShrink: 1, textAlign: 'right' }]}>{valor}</Text></View>;
}

const x = StyleSheet.create({
  cabeza: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  sub: { fontSize: 13, color: T.muted, marginTop: 1, fontVariant: ['tabular-nums'] },
  total: { fontSize: 16, fontWeight: '700', color: T.charcoal, fontVariant: ['tabular-nums'] },
  comprador: { fontSize: 15, fontWeight: '500', color: T.charcoal },
  linea: { fontSize: 14.5, lineHeight: 20, color: T.ink2 },
  barra: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: T.line },
  barraTit: { fontSize: 17, fontWeight: '700', color: T.charcoal },
  fila: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 4 },
  filaSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: T.line, paddingTop: 10, marginTop: 2 },
  lineaNombre: { fontSize: 15, fontWeight: '500', color: T.charcoal },
  valor: { fontSize: 15, color: T.charcoal, fontVariant: ['tabular-nums'] },
  dato: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  importe: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  fuerte: { fontWeight: '700', fontSize: 16, color: T.charcoal },
});
