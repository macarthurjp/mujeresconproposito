import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Picker } from '@react-native-picker/picker';
import { ActivityIndicator, Alert, Linking, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { m, Mini, Nota, Pill } from '@/components/mi-tienda-ui';
import { SheetHeader } from '@/components/sheet-header';
import { SheetModal } from '@/components/sheet-modal';
import { Campo, Entrada, Segmentado, Selector } from '@/components/tienda-form';
import { StoreButton, T } from '@/components/tienda-ds';
import { WheelPicker } from '@/components/wheel-picker';
import { Button } from '@/components/ui';
import { C } from '@/constants/theme';
import { declaracionesPosibles, enFiltro, lineasReembolsables, operacionDeAviso, prepararReembolso, type ModoReembolso, ordenPdfDeOperacion, ESTADO_LIQ, ESTADO_OP, ESTADO_PAGO, type FiltroPedido, type OperacionPortal } from '@/lib/mi-tienda';
import { supabase } from '@/lib/supabase';
import { formatoTelefono, pct } from '@/lib/tienda-form';
import { money, whatsappUrl } from '@/lib/tienda-pure';
import { shareOrderPdf } from '@/lib/tienda';
import { api } from '@/lib/api';
import { procesarAvisos } from '@/lib/avisos-cola';
import { sinCortes } from '@/lib/avisos-tienda';

const FILTROS: { value: FiltroPedido; label: string }[] = [{ value: '', label: 'Todos' }, { value: 'pago', label: 'Pagos por recibir' }, { value: 'entrega', label: 'Pendientes de entrega' }, { value: 'completados', label: 'Completados' }, { value: 'cancelados', label: 'Cancelados' }];
const TONO_OP: Record<string, string> = { recibida: 'info', en_proceso: 'warn', completada: 'ok', entregada: 'ok', cancelada: 'bad', expirada: 'bad' };
const TONO_PAGO: Record<string, string> = { pendiente: 'warn', parcial: 'warn', pagado: 'ok', reembolsado_parcial: 'warn', reembolsado: 'bad' };
// [texto del botón, campo de texto, motivo obligatorio, nombre en la rueda, explicación, mensaje al terminar]
// 2026-12-13: el comprador paga al colaborador; el colaborador confirma y el cambio se aplica al momento (MCP930 recibe el aviso).
const DECL = {
  pago: ['Confirmar pago recibido', 'Referencia del pago (opcional)', false, 'Pago recibido', 'El comprador te pagó su parte. Las existencias reservadas se descuentan y el comprador recibe la confirmación por correo.', 'Pago confirmado'],
  entrega: ['Marcar entregado', '', false, 'Entrega realizada', 'Entregaste los artículos al comprador. Desde ese momento el aporte solidario de este pedido entra en tu próxima liquidación.', 'Entrega confirmada'],
  cancelacion: ['Cancelar pedido', 'Motivo', true, 'Cancelar el pedido', 'Se cancela tu parte del pedido y las existencias reservadas vuelven a estar disponibles. No se puede deshacer.', 'Pedido cancelado'],
  reembolso: ['Solicitar reembolso', 'Motivo', true, 'Reembolso', '', 'Solicitud enviada'],
} as const;
type TipoDecl = keyof typeof DECL;
const fecha = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('es-DO', { dateStyle: 'medium' }) : '');

export default function Pedidos() {
  const [ops, setOps] = useState<OperacionPortal[] | null>(null);
  const [filtro, setFiltro] = useState<FiltroPedido>('');
  const [ver, setVer] = useState<OperacionPortal | null>(null);
  const cargar = useCallback(async () => { const r = await supabase.rpc('tienda_portal_pedidos', { p_desde: null, p_hasta: null }); setOps((r.data as OperacionPortal[]) ?? []); }, []);
  useFocusEffect(useCallback(() => { void cargar(); }, [cargar]));
  // Desde un aviso: /mi-tienda/pedidos?op=MCP-…-V0001&pedido=MCP-… abre directamente el detalle de esa operación.
  const { op, pedido } = useLocalSearchParams<{ op?: string; pedido?: string }>();
  const desdeAviso = ops && (op || pedido) ? operacionDeAviso(ops, op, pedido) : null;
  const abierto = ver ?? desdeAviso;
  const cerrar = () => { setVer(null); if (op || pedido) router.setParams({ op: '', pedido: '' }); };
  if (!ops) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.wine} /></View>;
  const lista = ops.filter((o) => enFiltro(o, filtro));
  return (
    <>
      <ScrollView contentContainerStyle={m.page} refreshControl={<RefreshControl refreshing={false} onRefresh={() => void cargar()} tintColor={C.wine} />}>
        {(op || pedido) && !desdeAviso ? <Nota tono="alerta">El pedido {sinCortes(pedido || op || '')} ya no aparece en tu portal.</Nota> : null}
        <Nota>Solo tu parte de cada pedido. Tú coordinas con el comprador el pago, la entrega y los reembolsos, y los confirmas aquí; MCP930 recibe un aviso de cada paso.</Nota>
        <Campo label="Situación"><Selector value={filtro} title="Situación" searchable={false} options={FILTROS} onChange={(x) => setFiltro(x as FiltroPedido)} /></Campo>
        {lista.length ? lista.map((o) => <Pressable key={o.id} accessibilityRole="button" accessibilityLabel={`Pedido ${o.pedido}, ${o.comprador.nombre} ${o.comprador.apellido}, total ${money(o.total)}`} onPress={() => setVer(o)} style={({ pressed }) => [m.card, pressed && { opacity: 0.8 }]}>
          <View style={x.cabeza}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={m.filaTit} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{sinCortes(o.pedido)}</Text>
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
            {o.colab_pago_declarado_at && o.estado_pago === 'pendiente' ? <Pill label="Pago informado" tono="info" /> : null}{o.colab_entrega_declarada_at && o.estado !== 'entregada' ? <Pill label="Entrega informada" tono="info" /> : null}</View>
        </Pressable>) : <View style={m.vacio}><Text style={m.vacioTit}>Sin pedidos</Text><Text style={[m.muted, { textAlign: 'center' }]}>{ops.length ? 'No hay pedidos con ese filtro.' : 'Cuando alguien compre tus artículos los verás aquí.'}</Text></View>}
      </ScrollView>
      {abierto ? <Detalle o={abierto} onClose={cerrar} onDone={() => { cerrar(); void cargar(); }} /> : null}
    </>
  );
}

function Detalle({ o, onClose, onDone }: { o: OperacionPortal; onClose: () => void; onDone: () => void }) {
  const [tipo, setTipo] = useState<TipoDecl | null>(null);
  const opciones = declaracionesPosibles(o);
  const [texto, setTexto] = useState('');
  const [busy, setBusy] = useState(false);
  const [pdf, setPdf] = useState(false);
  const [reemb, setReemb] = useState<{ modo: ModoReembolso; unidades: Record<string, string>; importes: Record<string, string>; reponer: boolean; motivo: string; ref: string } | null>(null);
  const reembolsables = lineasReembolsables(o);
  // Regla 2026-12-06: la colaboradora devuelve el dinero al comprador y lo registra; MCP930 recibe el aviso.
  const registrarReembolso = async () => {
    if (!reemb || busy) return;
    const p = reemb.modo === 'importe'
      ? prepararReembolso(o, reemb.importes, false, reemb.motivo, reemb.ref, 'importe')
      : prepararReembolso(o, reemb.unidades, reemb.reponer, reemb.motivo, reemb.ref);
    if ('error' in p) return Alert.alert('Revisa el reembolso', p.error);
    setBusy(true);
    const r = await supabase.rpc('tienda_portal_reembolsar', { p_operacion: o.id, p_lineas: p.lineas, p_motivo: reemb.motivo.trim(), p_referencia: reemb.ref.trim(), p_fecha: null });
    setBusy(false);
    if (r.error) return Alert.alert('No se pudo registrar', r.error.message);
    const d = r.data as { efecto_aporte?: string; aporte?: number } | null;
    void procesarAvisos();
    Alert.alert('Reembolso registrado', d?.efecto_aporte === 'credito_proxima_liquidacion'
      ? `Listo, no tienes que hacer nada más. Los ${money(Number(d.aporte ?? 0))} de aporte de lo reembolsado se descontarán de tu próxima liquidación.`
      : 'Listo, no tienes que hacer nada más. El aporte solidario de lo reembolsado ya no se cobra; si estaba en una liquidación pendiente, su importe se actualizó solo.');
    onDone();
  };
  // Recibo de SU parte del pedido (versión para el comprador: sin aporte solidario), compartible por WhatsApp, correo, etc.
  const compartirPdf = async () => {
    if (pdf) return; setPdf(true);
    try {
      const [cfg] = await Promise.all([api.tiendaConfig().catch(() => null)]);
      await shareOrderPdf(ordenPdfDeOperacion(o), cfg);
    } catch (e) { Alert.alert('No se pudo compartir', e instanceof Error ? e.message : 'Inténtalo de nuevo.'); } finally { setPdf(false); }
  };
  const wa = o.comprador.telefono ? whatsappUrl(o.comprador.nombre, o.pedido, o.comprador.telefono) : null;
  const aplicar = async () => {
    if (!tipo || busy) return;
    setBusy(true);
    const r = await supabase.rpc('tienda_portal_operacion_declarar', { p_operacion: o.id, p_tipo: tipo, p_texto: texto.trim() || null });
    setBusy(false);
    if (r.error) return Alert.alert('No se pudo completar', r.error.message);
    void procesarAvisos();
    Alert.alert(DECL[tipo][5], tipo === 'pago' ? 'Ya puedes coordinar la entrega con el comprador.' : tipo === 'entrega' ? 'El pedido queda completado.' : 'MCP930 recibe el aviso.'); onDone();
  };
  const enviar = () => {
    if (!tipo || busy) return;
    if (DECL[tipo][2] && texto.trim().length < 10) return Alert.alert('Falta el motivo', 'Explica el motivo (mínimo 10 caracteres).');
    if (tipo !== 'cancelacion') return void aplicar();
    Alert.alert('¿Cancelar tu parte del pedido?', 'Las existencias reservadas vuelven a estar disponibles. No se puede deshacer.', [
      { text: 'Volver', style: 'cancel' }, { text: 'Cancelar pedido', style: 'destructive', onPress: () => void aplicar() }]);
  };
  return (
    <SheetModal visible onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <SheetHeader eyebrow="Pedido" title={sinCortes(o.pedido)} subtitle={`${fecha(o.fecha)} · Ref. ${sinCortes(o.referencia)}`} onClose={onClose} />
        <ScrollView contentContainerStyle={m.page} keyboardShouldPersistTaps="handled">
          <View style={m.acciones}><Pill label={ESTADO_OP[o.estado] ?? o.estado} tono={TONO_OP[o.estado]} /><Pill label={ESTADO_PAGO[o.estado_pago] ?? o.estado_pago} tono={TONO_PAGO[o.estado_pago]} /></View>
          <View style={m.card}>
            <Text style={x.seccion}>Comprador</Text>
            <Text style={m.filaTit}>{o.comprador.nombre} {o.comprador.apellido}</Text>
            {o.comprador.telefono ? <Dato icon="call-outline" texto={formatoTelefono(o.comprador.telefono)} /> : null}
            {o.comprador.email ? <Dato icon="mail-outline" texto={o.comprador.email} /> : null}
            {wa ? <Mini label="Escribir por WhatsApp" onPress={() => void Linking.openURL(wa)} /> : null}
          </View>
          <View style={m.card}>
            <Text style={x.seccion}>Artículos</Text>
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
            <Text style={x.seccion}>Importes de tu parte</Text>
            <Importe label={`Venta neta (sin ${o.impuesto_nombre || 'ITBIS'})`} valor={money(o.venta_neta)} />
            <Importe label={o.impuesto_nombre || 'ITBIS'} valor={money(o.itbis)} />
            <View style={x.filaSep} />
            <Importe label="Total" valor={money(o.total)} fuerte />
            <Importe label="Aporte solidario" valor={money(o.aporte)} />
            <Importe label="Liquidación" valor={o.liquidacion ? `${sinCortes(o.liquidacion.numero)} · ${ESTADO_LIQ[o.liquidacion.estado] ?? o.liquidacion.estado}` : 'Sin liquidar'} />
          </View>
          {(o.reembolsos ?? []).length ? <View style={m.card}>
            <Text style={x.seccion}>Reembolsos</Text>
            {(o.reembolsos ?? []).map((r, i) => <View key={i} style={[x.reemb, i > 0 && x.filaSep]} accessible accessibilityLabel={`Reembolso de ${money(r.total)} el ${fecha(r.fecha)}. ${r.motivo}${r.referencia ? `. ${r.referencia}` : ''}`}>
              <View style={x.reembIcono}><Ionicons name="arrow-undo" size={16} color={T.terracotta} /></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={x.lineaNombre}>{r.motivo}</Text>
                <Text style={x.sub}>{fecha(r.fecha)}{r.referencia ? ` · ${r.referencia}` : ''}</Text>
              </View>
              <Text style={x.reembImporte}>− {money(r.total)}</Text>
            </View>)}
            <View style={[x.importe, x.filaSep]}>
              <Text style={[x.linea, x.fuerte, { flex: 1 }]}>Total reembolsado</Text>
              <Text style={[x.reembImporte, x.fuerte, { color: T.terracotta }]}>− {money((o.reembolsos ?? []).reduce((a, r) => a + Number(r.total ?? 0), 0))}</Text>
            </View>
            <View style={x.nota}>
              <Ionicons name="information-circle-outline" size={18} color={T.terracotta} />
              <Text style={[m.muted, { flex: 1 }]}>{(o.reembolsos ?? []).some((r) => r.aporte_ya_liquidado && Number(r.aporte) > 0) ? 'El aporte que ya habías pagado por lo reembolsado se descuenta de tu próxima liquidación.' : 'El aporte solidario de lo reembolsado ya no se cobra.'}</Text>
            </View>
          </View> : null}
          <Button label={pdf ? 'Preparando PDF…' : 'Compartir pedido (PDF)'} icon="document-outline" variant="ghost" onPress={() => void compartirPdf()} />
          {o.colab_nota ? <Nota>Tu nota: {o.colab_nota}</Nota> : null}
          {opciones.length ? <View style={m.card}>
            <Text style={x.seccion}>Gestionar el pedido</Text>
            <Text style={m.muted}>Desliza para elegir qué quieres confirmar.</Text>
            <SelectorAviso value={tipo ?? ''} opciones={opciones} onChange={(t) => { setTipo(t ? t as TipoDecl : null); setTexto(''); }} />
            {tipo ? <View style={x.explica}><Ionicons name="information-circle-outline" size={18} color={T.terracotta} /><Text style={[m.muted, { flex: 1 }]}>{DECL[tipo][4]}</Text></View> : null}
            {tipo && DECL[tipo][1] ? <Campo label={DECL[tipo][1]} required={DECL[tipo][2]}><Entrada value={texto} onChangeText={setTexto} multiline={DECL[tipo][2]} maxLength={500} accessibilityLabel={DECL[tipo][1]} /></Campo> : null}
            <StoreButton label={busy ? 'Guardando…' : tipo ? DECL[tipo][0] : 'Elige una acción'} icon={tipo === 'cancelacion' ? 'close-circle-outline' : 'checkmark-circle-outline'} disabled={!tipo || busy} onPress={enviar} style={{ minHeight: 48, borderRadius: 18, marginTop: 4 }} />
          </View> : null}
          {reembolsables.length ? <View style={m.card}>
            <Text style={x.seccion}>Reembolso al comprador</Text>
            <Text style={m.muted}>Si devolviste dinero al comprador, regístralo aquí: MCP930 recibe el aviso. El aporte solidario que ya pagaste por lo reembolsado no se te devuelve: se descuenta de tu próxima liquidación.</Text>
            {!reemb ? <Mini label="Registrar reembolso" onPress={() => setReemb({ modo: 'unidades', unidades: reembolsables.length === 1 && reembolsables[0].disponibles === 1 ? { [reembolsables[0].id]: '1' } : {}, importes: {}, reponer: false, motivo: '', ref: '' })} /> : <View style={{ gap: 10 }}>
              <Campo label="¿Qué devolviste?"><Segmentado opciones={[['unidades', 'Artículos completos'], ['importe', 'Parte del precio']]} value={reemb.modo} onChange={(v) => setReemb({ ...reemb, modo: v as ModoReembolso })} /></Campo>
              {reemb.modo === 'unidades' ? <>
              {reembolsables.map((l) => <Campo key={l.id} label={`Unidades reembolsadas · ${l.nombre}`} hint={`Máximo ${l.disponibles}`}>
                <Entrada value={reemb.unidades[l.id] ?? ''} placeholder="0" keyboardType="number-pad" maxLength={4} onChangeText={(v) => setReemb({ ...reemb, unidades: { ...reemb.unidades, [l.id]: v.replace(/[^0-9]/g, '') } })} accessibilityLabel={`Unidades reembolsadas de ${l.nombre}`} />
              </Campo>)}
              <Campo label="¿El comprador devolvió los artículos?"><Segmentado opciones={[['no', 'No'], ['si', 'Sí, a mis existencias']]} value={reemb.reponer ? 'si' : 'no'} onChange={(v) => setReemb({ ...reemb, reponer: v === 'si' })} /></Campo>
              </> : <>
              <Text style={m.muted}>Por ejemplo, un descuento por un defecto o un retraso. El artículo sigue vendido y tus existencias no cambian; el impuesto y el aporte se ajustan en proporción.</Text>
              {reembolsables.filter((l) => l.pendiente > 0).map((l) => <Campo key={l.id} label={`Importe devuelto · ${l.nombre}`} hint={`Máximo ${money(l.pendiente)}`}>
                <Entrada value={reemb.importes[l.id] ?? ''} placeholder="0,00" keyboardType="decimal-pad" maxLength={10} onChangeText={(v) => setReemb({ ...reemb, importes: { ...reemb.importes, [l.id]: v.replace(/[^0-9.,]/g, '') } })} accessibilityLabel={`Importe devuelto de ${l.nombre}`} />
              </Campo>)}
              </>}
              <Campo label="Motivo" required><Entrada value={reemb.motivo} onChangeText={(v) => setReemb({ ...reemb, motivo: v })} multiline maxLength={500} accessibilityLabel="Motivo del reembolso" /></Campo>
              <Campo label="Cómo devolviste el dinero" required hint="Por ejemplo: transferencia BHD 12345 o efectivo en mano"><Entrada value={reemb.ref} onChangeText={(v) => setReemb({ ...reemb, ref: v })} maxLength={200} accessibilityLabel="Cómo devolviste el dinero" /></Campo>
              <Button label={busy ? 'Registrando…' : 'Registrar reembolso'} icon="return-down-back-outline" onPress={() => void registrarReembolso()} />
              <Mini label="Volver" onPress={() => setReemb(null)} />
            </View>}
          </View> : null}
        </ScrollView>
      </View>
    </SheetModal>
  );
}

/** Rueda al estilo iOS (en línea, sin otra hoja) para elegir el aviso; en Android, el selector nativo del sistema. */
function SelectorAviso({ value, opciones, onChange }: { value: string; opciones: TipoDecl[]; onChange: (t: string) => void }) {
  if (Platform.OS !== 'ios') {
    return <WheelPicker value={value} title="Qué quieres confirmar" placeholder="Elige una opción" options={opciones.map((t) => ({ value: t, label: DECL[t][3] }))} onChange={onChange} />;
  }
  return (
    <View style={x.rueda}>
      <Picker selectedValue={value} onValueChange={(v) => onChange(String(v))} itemStyle={x.ruedaItem} accessibilityLabel="Qué quieres confirmar">
        <Picker.Item label="Elige una opción" value="" color={T.muted} />
        {opciones.map((t) => <Picker.Item key={t} label={DECL[t][3]} value={t} color={T.charcoal} />)}
      </Picker>
    </View>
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
  barra: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 18, backgroundColor: T.terracotta },
  barraEtiqueta: { fontSize: 12, fontWeight: '600', letterSpacing: 1.2, textTransform: 'uppercase', color: 'rgba(255,255,255,0.78)' },
  barraTit: { fontSize: 22, fontWeight: '700', color: '#fff', fontVariant: ['tabular-nums'], marginTop: 2 },
  barraSub: { fontSize: 13, color: 'rgba(255,255,255,0.85)', marginTop: 3, fontVariant: ['tabular-nums'] },
  barraCerrar: { color: '#fff', fontSize: 17, fontWeight: '600' },
  rueda: { borderRadius: 14, backgroundColor: T.ivory, overflow: 'hidden', marginTop: 2 },
  ruedaItem: { fontSize: 19, height: 150 },
  explica: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  seccion: { fontSize: 18, fontWeight: '700', color: T.charcoal, marginBottom: 2 },
  reemb: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 4 },
  reembIcono: { width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(164,72,64,0.1)', alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  reembImporte: { fontSize: 15, fontWeight: '600', color: T.charcoal, fontVariant: ['tabular-nums'] },
  nota: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, backgroundColor: T.ivory, borderRadius: 12, padding: 12, marginTop: 4 },
  fila: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 4 },
  filaSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: T.line, paddingTop: 10, marginTop: 2 },
  lineaNombre: { fontSize: 15, fontWeight: '500', color: T.charcoal },
  valor: { fontSize: 15, color: T.charcoal, fontVariant: ['tabular-nums'] },
  dato: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  importe: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  fuerte: { fontWeight: '700', fontSize: 16, color: T.charcoal },
});
