import { File, Paths } from 'expo-file-system';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { DateField } from '@/components/date-field';
import { Kpi, m, Mini, Nota, Pill } from '@/components/mi-tienda-ui';
import { Campo, Entrada, EntradaConUnidad } from '@/components/tienda-form';
import { T } from '@/components/tienda-ds';
import { Button } from '@/components/ui';
import { C } from '@/constants/theme';
import { ESTADO_DECL, ESTADO_LIQ, informePortalCsv, type LiquidacionPortal, type OperacionPortal } from '@/lib/mi-tienda';
import { bytesJustificante, elegirJustificante, pdfDisponible, type Justificante } from '@/lib/justificante';
import { procesarAvisos } from '@/lib/avisos-cola';
import { supabase } from '@/lib/supabase';
import { money } from '@/lib/tienda-pure';
import { compartirPdf } from '@/lib/tienda';
import { constanciaHtml, fechaDoc, type Constancia } from '@/lib/informes-pdf';
import { sinCortes } from '@/lib/avisos-tienda';

const TONO: Record<string, string> = { preparada: 'warn', devuelta: 'warn', validada: 'info', conciliada_parcial: 'warn', confirmada: 'ok', presentado: 'info', procesado: 'ok', rechazado: 'bad' };
const fechaCorta = (iso: string) => { const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00` : iso); return isNaN(d.getTime()) ? iso : d.toLocaleDateString('es-DO', { day: 'numeric', month: 'short', year: 'numeric' }); };
const hoy = () => new Date().toISOString().slice(0, 10);
const uuid = () => globalThis.crypto?.randomUUID?.() ?? 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); });

export default function Aportes() {
  const [res, setRes] = useState<Record<string, number> | null>(null);
  const [liqs, setLiqs] = useState<LiquidacionPortal[]>([]);
  const [perfilId, setPerfilId] = useState('');
  const [pago, setPago] = useState<{ l: LiquidacionPortal; importe: string; fecha: string; ref: string; img: Justificante | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [pdfId, setPdfId] = useState<string | null>(null);
  // Desde un aviso: /mi-tienda/aportes?liquidacion=<id> pone esa liquidación la primera.
  const { liquidacion } = useLocalSearchParams<{ liquidacion?: string }>();
  const cargar = useCallback(async () => {
    const [r, l, p] = await Promise.all([supabase.rpc('tienda_portal_resumen', { p_desde: null, p_hasta: null }), supabase.rpc('tienda_portal_liquidaciones'), supabase.rpc('tienda_portal_perfil')]);
    setRes((r.data as Record<string, number>) ?? {}); const ls = (l.data as LiquidacionPortal[]) ?? []; const pedida = liquidacion ? ls.find((x) => x.id === liquidacion) : undefined;
    setLiqs(pedida ? [pedida, ...ls.filter((x) => x !== pedida)] : ls); setPerfilId((p.data as { id?: string } | null)?.id ?? '');
  }, [liquidacion]);
  useFocusEffect(useCallback(() => { void cargar(); }, [cargar]));

  // Constancia de aportes entregados (misma que llega por correo al cerrarse la liquidación).
  const descargarConstancia = async (l: LiquidacionPortal) => {
    if (pdfId) return; setPdfId(l.id);
    try {
      const r = await supabase.rpc('tienda_portal_constancia', { p_liquidacion: l.id });
      if (r.error) throw new Error(r.error.message);
      await compartirPdf(constanciaHtml(r.data as Constancia), `Constancia-aportes-${l.numero}`, `Constancia ${l.numero}`, { width: 595, height: 842 });
    } catch (e) { Alert.alert('No se pudo preparar la constancia', e instanceof Error ? e.message : 'Inténtalo de nuevo.'); } finally { setPdfId(null); }
  };
  const descargarInforme = async () => {
    if (exportando) return;
    setExportando(true);
    try {
      const { data, error } = await supabase.rpc('tienda_portal_pedidos', { p_desde: null, p_hasta: null });
      if (error) throw new Error(error.message);
      const ops = (data ?? []) as OperacionPortal[];
      const contenido = informePortalCsv(ops, liqs);
      const archivo = new File(Paths.cache, `mi-tienda-solidaria-${Date.now()}.csv`);
      archivo.create();
      await archivo.write(contenido);
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(archivo.uri, { mimeType: 'text/csv', dialogTitle: 'Informe de Mi Tienda Solidaria' });
      else Alert.alert('Informe preparado', `CSV guardado temporalmente: ${archivo.uri}`);
    } catch (e) {
      Alert.alert('No se pudo exportar', e instanceof Error ? e.message : 'Inténtalo de nuevo.');
    } finally { setExportando(false); }
  };

  const elegir = async () => {
    if (!pago) return;
    try { const j = await elegirJustificante(); if (j) setPago({ ...pago, img: j }); }
    catch (e) { Alert.alert('No se pudo adjuntar', e instanceof Error ? e.message : 'Inténtalo de nuevo.'); }
  };
  const enviar = async () => {
    if (!pago || busy) return;
    const importe = Number(pago.importe.replace(',', '.'));
    if (!(importe > 0)) return Alert.alert('Falta el importe', 'Indica el importe pagado.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(pago.fecha)) return Alert.alert('Falta la fecha', 'Elige en el calendario la fecha del pago.');
    if (!pago.img) return Alert.alert('Falta el justificante', pdfDisponible() ? 'Adjunta una foto o un PDF del justificante.' : 'Adjunta una foto o captura del justificante.');
    setBusy(true);
    try {
      const ruta = `aportes/${perfilId}/${uuid()}.${pago.img.ext}`;
      const bytes = await bytesJustificante(pago.img);
      const up = await supabase.storage.from('tienda-justificantes').upload(ruta, bytes, { contentType: pago.img.mime, upsert: false });
      if (up.error) throw new Error(up.error.message);
      const r = await supabase.rpc('tienda_portal_aporte_declarar', { p_liquidacion: pago.l.id, p_importe: importe, p_fecha: pago.fecha, p_referencia: pago.ref.trim() || null, p_ruta: ruta, p_nombre: pago.img.nombre });
      if (r.error) throw new Error(r.error.message);
      void procesarAvisos();
      setPago(null); Alert.alert('Justificante enviado', 'MCP930 lo registrará como cobro con su doble validación.'); void cargar();
    } catch (e) { Alert.alert('No se pudo enviar', (e as Error).message); }
    finally { setBusy(false); }
  };

  if (!res) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.wine} /></View>;
  return (
    <ScrollView contentContainerStyle={m.page} refreshControl={<RefreshControl refreshing={false} onRefresh={() => void cargar()} tintColor={C.wine} />} keyboardShouldPersistTaps="handled">
      <Nota>El aporte solidario se calcula sobre la venta neta (sin impuestos) y es exigible con el pedido pagado y entregado.</Nota>
      <View style={m.kpis}><Kpi label="Generado" value={money(res.aporte_generado ?? 0)} /><Kpi label="Exigible" value={money(res.aporte_exigible ?? 0)} /><Kpi label="Recibido" value={money(res.aporte_recibido ?? 0)} /><Kpi label="Pendiente" value={money(res.aporte_pendiente ?? 0)} fuerte /></View>
      {Number(res.creditos ?? 0) > 0 ? <Nota>Tienes {money(Number(res.creditos))} de crédito a tu favor (aporte ya pagado de ventas que reembolsaste). Se descuenta de tu próxima liquidación.</Nota> : null}
      <Text style={m.h3}>Liquidaciones</Text>
      <Button label={exportando ? 'Preparando informe…' : 'Descargar informe propio (CSV)'} icon="download-outline" onPress={() => { if (!exportando) void descargarInforme(); }} />
      {liqs.length ? liqs.map((l) => <View key={l.id} style={m.card}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Text style={[m.filaTit, { flex: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{sinCortes(l.numero)}</Text><Pill label={ESTADO_LIQ[l.estado] ?? l.estado} tono={TONO[l.estado]} /></View>
        <Text style={m.muted}>{(l.operaciones ?? []).length === 1 ? '1 operación' : `${(l.operaciones ?? []).length} operaciones`}{l.periodo_desde && l.periodo_hasta ? ` · del ${fechaDoc(l.periodo_desde)} al ${fechaDoc(l.periodo_hasta)}` : l.preparada_at ? ` · ${fechaCorta(l.preparada_at)}` : ''}</Text>
        <View style={y.desglose}>
          {Number(l.ajustes_aplicados ?? 0) > 0 ? <>
            <Linea label="Aporte" valor={money(Number(l.aporte_bruto ?? 0))} />
            <Linea label="Crédito a tu favor" valor={`− ${money(Number(l.ajustes_aplicados))}`} tono={T.ok} />
          </> : null}
          <Linea label="Aporte neto" valor={money(l.aporte_neto)} fuerte />
          {l.saldo?.pendiente != null ? <Linea label="Pendiente" valor={money(l.saldo.pendiente)} tono={Number(l.saldo.pendiente) > 0 ? T.terracotta : undefined} separada /> : null}
        </View>
        {(l.declarados ?? []).map((d) => <View key={d.id} style={y.decl}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ flex: 1, minWidth: 0 }}><Text style={y.declTit}>Pago informado</Text><Text style={y.declSub}>{fechaCorta(d.fecha)}</Text></View>
            <Text style={y.declImporte}>{money(d.importe)}</Text>
          </View>
          <View style={{ alignSelf: 'flex-start' }}><Pill label={ESTADO_DECL[d.estado] ?? d.estado} tono={TONO[d.estado]} /></View>
          {d.motivo ? <Text style={m.muted}>Motivo: {d.motivo}</Text> : null}
        </View>)}
        {l.estado === 'confirmada' ? <Mini label={pdfId === l.id ? 'Preparando constancia…' : 'Descargar constancia (PDF)'} onPress={() => void descargarConstancia(l)} /> : null}
        {['validada', 'conciliada_parcial'].includes(l.estado) && pago?.l.id !== l.id ? <Mini label="Informar pago del aporte" onPress={() => setPago({ l, importe: l.saldo?.pendiente ? String(l.saldo.pendiente) : '', fecha: hoy(), ref: '', img: null })} /> : null}
        {pago?.l.id === l.id ? <View style={{ gap: 10 }}>
          <Campo label="Importe pagado" required><EntradaConUnidad prefijo="RD$" value={pago.importe} onChangeText={(x) => setPago({ ...pago, importe: x })} accessibilityLabel="Importe pagado" /></Campo>
          <Campo label="Fecha del pago" required><DateField calendar title="Fecha del pago" value={pago.fecha} onChange={(x) => setPago({ ...pago, fecha: x })} minimumDate={new Date(2024, 0, 1)} maximumDate={new Date()} defaultDate={new Date()} /></Campo>
          <Campo label="Referencia" optional><Entrada value={pago.ref} onChangeText={(x) => setPago({ ...pago, ref: x })} maxLength={200} accessibilityLabel="Referencia" /></Campo>
          <Mini label={pago.img ? 'Cambiar justificante' : pdfDisponible() ? 'Adjuntar justificante (foto o PDF)' : 'Adjuntar foto del justificante'} onPress={() => void elegir()} />
          {pago.img ? <Text style={m.muted}>Justificante listo: {pago.img.nombre}</Text> : null}
          <Button label={busy ? 'Enviando…' : 'Enviar a MCP930'} icon="paper-plane-outline" onPress={() => void enviar()} />
          <Mini label="Cancelar" onPress={() => setPago(null)} />
        </View> : null}
      </View>) : <View style={m.vacio}><Text style={m.vacioTit}>Sin liquidaciones</Text><Text style={[m.muted, { textAlign: 'center' }]}>MCP930 las prepara según la frecuencia de tu acuerdo.</Text></View>}
    </ScrollView>
  );
}

/** Fila del desglose: concepto a la izquierda, importe alineado a la derecha con cifras tabulares. */
function Linea({ label, valor, fuerte, tono, separada }: { label: string; valor: string; fuerte?: boolean; tono?: string; separada?: boolean }) {
  return (
    <View style={[y.linea, separada && y.separada]} accessible accessibilityLabel={`${label}: ${valor}`}>
      <Text style={[y.lineaLabel, fuerte && y.fuerte]}>{label}</Text>
      <Text style={[y.lineaValor, fuerte && y.fuerte, tono ? { color: tono } : null]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{valor}</Text>
    </View>
  );
}

const y = StyleSheet.create({
  desglose: { backgroundColor: T.ivory, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 6 },
  linea: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 7 },
  separada: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: T.line, marginTop: 2, paddingTop: 9 },
  lineaLabel: { flex: 1, fontSize: 15, color: T.muted },
  lineaValor: { fontSize: 15, fontWeight: '600', color: T.charcoal, fontVariant: ['tabular-nums'], textAlign: 'right' },
  fuerte: { fontSize: 16, fontWeight: '700', color: T.charcoal },
  decl: { gap: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: T.line, paddingTop: 10 },
  declTit: { fontSize: 15, fontWeight: '600', color: T.charcoal },
  declSub: { fontSize: 13, color: T.muted, marginTop: 1 },
  declImporte: { fontSize: 15, fontWeight: '700', color: T.charcoal, fontVariant: ['tabular-nums'] },
});
