// Informe de aportes de las tiendas colaboradoras en un periodo: pagado, pendiente (y su detalle), reembolsos.
// Se comparte como PDF desde el teléfono (Mail, WhatsApp, AirDrop, Archivos…) o se imprime. Requiere «store_finance.view».
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { DateField } from '@/components/date-field';
import { InfoNote, Metric, PickerSheet, SegmentRail, StoreButton, Surface, T, type Seg } from '@/components/tienda-ds';
import { C, sans } from '@/constants/theme';
import { canAdmin } from '@/lib/admin';
import { dinero, fechaDoc, informeAportesHtml, PERIODOS, periodoRapido, totalesInforme, type InformeAportes, type PeriodoRapido } from '@/lib/informes-pdf';
import { supabase } from '@/lib/supabase';
import { compartirPdf, imprimirHtml } from '@/lib/tienda';
import { useAdmin } from '@/lib/use-admin';

const aFecha = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };

export default function InformeAportesScreen() {
  const { access, ready } = useAdmin();
  const puede = canAdmin(access, 'store_finance', 'view');
  const [rapido, setRapido] = useState<PeriodoRapido | null>('mes');
  const [desde, setDesde] = useState(() => periodoRapido('mes', new Date()).desde);
  const [hasta, setHasta] = useState(() => periodoRapido('mes', new Date()).hasta);
  const [tienda, setTienda] = useState<string | null>(null);
  const [tiendas, setTiendas] = useState<Seg[]>([]);
  const [elegir, setElegir] = useState(false);
  const [datos, setDatos] = useState<InformeAportes | null>(null);
  const [fallo, setFallo] = useState('');
  const [cargando, setCargando] = useState(false);
  const [ocupado, setOcupado] = useState<'pdf' | 'imprimir' | null>(null);

  useEffect(() => {
    if (!puede) return;
    void supabase.from('tienda_vendedores').select('id,nombre_comercial,codigo').order('nombre_comercial').then(({ data }) =>
      setTiendas([{ id: null, label: 'Todas las tiendas' }, ...((data ?? []) as { id: string; nombre_comercial: string; codigo: string }[]).map((v) => ({ id: v.id, label: v.nombre_comercial }))]));
  }, [puede]);

  const cargar = useCallback(async () => {
    if (!puede) return;
    if (desde > hasta) { setFallo('La fecha «Desde» no puede ser posterior a «Hasta».'); setDatos(null); return; }
    setCargando(true); setFallo('');
    const r = await supabase.rpc('tienda_informe_aportes', { p_desde: desde, p_hasta: hasta, p_vendedor: tienda });
    setCargando(false);
    if (r.error) { setFallo(r.error.message); setDatos(null); return; }
    setDatos(r.data as InformeAportes);
  }, [puede, desde, hasta, tienda]);
  useEffect(() => { const t = setTimeout(() => { void cargar(); }, 0); return () => clearTimeout(t); }, [cargar]);

  const elegirRapido = (id: string | null) => {
    if (!id) return;
    const p = periodoRapido(id as PeriodoRapido, new Date());
    setRapido(id as PeriodoRapido); setDesde(p.desde); setHasta(p.hasta);
  };
  const alcance = useMemo(() => tiendas.find((x) => x.id === tienda)?.label ?? 'Todas las tiendas', [tiendas, tienda]);
  const tot = datos ? totalesInforme(datos) : null;
  const m = (n: number) => dinero(n, datos?.moneda);
  const nombreArchivo = `Informe-aportes-${desde}-a-${hasta}`;

  const compartir = async () => {
    if (!datos || ocupado) return; setOcupado('pdf');
    try { await compartirPdf(informeAportesHtml(datos, alcance), nombreArchivo, 'Informe de aportes', { width: 595, height: 842 }); }
    catch (e) { Alert.alert('No se pudo compartir', e instanceof Error ? e.message : 'Inténtalo de nuevo.'); } finally { setOcupado(null); }
  };
  const imprimir = async () => {
    if (!datos || ocupado) return; setOcupado('imprimir');
    try { await imprimirHtml(informeAportesHtml(datos, alcance)); }
    catch (e) { Alert.alert('No se pudo imprimir', e instanceof Error ? e.message : 'Inténtalo de nuevo.'); } finally { setOcupado(null); }
  };

  if (!ready) return <View style={s.page}><ActivityIndicator color={C.wine} /></View>;
  if (!puede) return <View style={s.page}><InfoNote tone="warn" title="Sin acceso">Necesitas el permiso para consultar las finanzas de la tienda.</InfoNote></View>;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: T.ivory }} contentContainerStyle={s.page} refreshControl={<RefreshControl refreshing={cargando} onRefresh={() => void cargar()} tintColor={C.wine} />}>
      <Text style={s.label}>Periodo</Text>
      <SegmentRail style={{ marginHorizontal: -16 }} items={PERIODOS.map((p) => ({ id: p.id, label: p.label }))} value={rapido} onChange={elegirRapido} />
      <View style={s.fechas}>
        <View style={{ flex: 1 }}><Text style={s.mini}>Desde</Text>
          <DateField calendar compact title="Desde" rangeWith={hasta} value={desde} onChange={(v) => { setDesde(v); setRapido(null); }} minimumDate={new Date(2024, 0, 1)} maximumDate={aFecha(hasta)} defaultDate={aFecha(desde)} /></View>
        <View style={{ flex: 1 }}><Text style={s.mini}>Hasta</Text>
          <DateField calendar compact title="Hasta" rangeWith={desde} value={hasta} onChange={(v) => { setHasta(v); setRapido(null); }} minimumDate={aFecha(desde)} maximumDate={new Date(2100, 0, 1)} defaultDate={aFecha(hasta)} /></View>
      </View>
      <Text style={s.label}>Tiendas</Text>
      <StoreButton variant="secondary" icon="storefront-outline" label={alcance} onPress={() => setElegir(true)} />

      {fallo ? <InfoNote tone="bad">{fallo}</InfoNote> : null}
      {!datos && cargando ? <ActivityIndicator color={C.wine} style={{ marginTop: 20 }} /> : null}

      {datos && tot ? <>
        <View style={s.metricas}>
          <Metric label="Aporte" value={m(tot.aporte)} hint={`${tot.ventas_n} ${tot.ventas_n === 1 ? 'venta entregada' : 'ventas entregadas'}`} />
          <Metric label="Pagado" value={m(tot.pagado)} tone="ok" />
          <Metric label="Pendiente" value={m(tot.pendiente)} tone={tot.pendiente > 0 ? 'warn' : undefined} />
        </View>
        {tot.pendiente > 0 ? <Surface style={{ gap: 6 }}>
          <Text style={s.cardTit}>Detalle de lo pendiente</Text>
          <Linea label="Sin liquidar todavía" valor={m(tot.sin_liquidar)} />
          <Linea label="En liquidación, revisándose" valor={m(tot.en_preparacion)} />
          <Linea label="Liquidado, pendiente de pago" valor={m(tot.por_cobrar)} />
        </Surface> : null}
        {tot.reembolsado > 0 ? <Text style={s.nota}>Reembolsado en el periodo: {m(tot.reembolsado)} (su aporte de {m(tot.aporte_reembolsado)} ya está descontado).</Text> : null}

        <View style={s.acciones}>
          <StoreButton style={{ flex: 1 }} icon="share-outline" label={ocupado === 'pdf' ? 'Preparando…' : 'Enviar PDF'} onPress={() => void compartir()} disabled={!!ocupado} />
          <StoreButton style={{ flex: 1 }} variant="secondary" icon="print-outline" label={ocupado === 'imprimir' ? 'Abriendo…' : 'Imprimir'} onPress={() => void imprimir()} disabled={!!ocupado} />
        </View>
        <Text style={s.nota}>«Enviar PDF» abre las opciones del teléfono: Mail, WhatsApp, AirDrop o guardar en Archivos.</Text>

        <Text style={s.label}>Por tienda · del {fechaDoc(datos.desde)} al {fechaDoc(datos.hasta)}</Text>
        {datos.tiendas.length ? datos.tiendas.map((x) => <Surface key={x.id} style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <Text style={[s.cardTit, { flex: 1 }]} numberOfLines={2}>{x.tienda}</Text><Text style={s.codigo}>{x.codigo}</Text>
          </View>
          <Text style={s.nota}>{x.ventas_n} {x.ventas_n === 1 ? 'venta' : 'ventas'} · {m(x.ventas)}{x.reembolsado > 0 ? ` · reembolsado ${m(x.reembolsado)}` : ''}</Text>
          <View style={s.cifras}>
            <Cifra label="Aporte" valor={m(x.aporte)} />
            <Cifra label="Pagado" valor={m(x.pagado)} color={T.ok} />
            <Cifra label="Pendiente" valor={m(x.pendiente)} color={x.pendiente > 0 ? T.terracotta : undefined} />
          </View>
          {x.credito_hoy > 0 ? <Text style={s.nota}>Crédito a su favor hoy: {m(x.credito_hoy)} (se descuenta en su próxima liquidación).</Text> : null}
        </Surface>) : <InfoNote>No hay ventas entregadas en este periodo.</InfoNote>}
      </> : null}

      <PickerSheet visible={elegir} title="Tiendas" items={tiendas} value={tienda} onChange={setTienda} onClose={() => setElegir(false)} />
    </ScrollView>
  );
}

function Linea({ label, valor }: { label: string; valor: string }) {
  return <View style={s.linea}><Text style={s.lineaLabel}>{label}</Text><Text style={s.lineaValor}>{valor}</Text></View>;
}
function Cifra({ label, valor, color }: { label: string; valor: string; color?: string }) {
  return <View style={{ flex: 1, minWidth: 0 }}><Text style={s.mini}>{label}</Text><Text style={[s.cifra, color ? { color } : null]} numberOfLines={1} adjustsFontSizeToFit>{valor}</Text></View>;
}

const s = StyleSheet.create({
  page: { padding: 16, gap: 12, paddingBottom: 40 },
  label: { fontFamily: sans, fontSize: 13, fontWeight: '600', color: T.ink2, textTransform: 'uppercase', letterSpacing: 0.4, marginTop: 6 },
  mini: { fontFamily: sans, fontSize: 12, color: T.muted, marginBottom: 4 },
  fechas: { flexDirection: 'row', gap: 12 },
  metricas: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  acciones: { flexDirection: 'row', gap: 10 },
  cardTit: { fontFamily: sans, fontSize: 16, fontWeight: '700', color: T.charcoal },
  codigo: { fontFamily: sans, fontSize: 12, color: T.muted },
  nota: { fontFamily: sans, fontSize: 13, lineHeight: 18, color: T.ink2 },
  cifras: { flexDirection: 'row', gap: 10 },
  cifra: { fontFamily: sans, fontSize: 16, fontWeight: '700', color: T.charcoal },
  linea: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  lineaLabel: { fontFamily: sans, fontSize: 14, color: T.ink2, flexShrink: 1 },
  lineaValor: { fontFamily: sans, fontSize: 14, fontWeight: '600', color: T.charcoal },
});
