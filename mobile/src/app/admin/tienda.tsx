import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { Button } from '@/components/ui';
import { DateField } from '@/components/date-field';
import { SheetHeader } from '@/components/sheet-header';
import { SheetModal } from '@/components/sheet-modal';
import { C, sans } from '@/constants/theme';
import { canAdmin } from '@/lib/admin';
import { supabase } from '@/lib/supabase';
import { accionesOperacion, accionesOrden, money, restante, shareOrderPdf, textoBusqueda, whatsappUrl } from '@/lib/tienda';
import { disponible, esAgotado, filtrarArticulos } from '@/lib/tienda-articulos';
import { useAdmin } from '@/lib/use-admin';
import { abrirWhatsapp, Avisos, Categorias, Finanzas, Impuestos, Vendedores, useReembolsoMovil } from '@/components/tienda-gestion';
import type { AskField } from '@/components/tienda-gestion';
import { hoyTienda } from '@/lib/tienda-pure';
import { Segmentado } from '@/components/tienda-form';
import { formatoTelefono, pct } from '@/lib/tienda-form';
import { whatsappVendedor } from '@/lib/tienda-gestion';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import type { TiendaConfigPublica, TiendaOrdenPublica } from '@/lib/api';
import { sinCortes } from '@/lib/avisos-tienda';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { SearchField, SegmentRail, StatusBadge, T } from '@/components/tienda-ds';

type Cfg = Pick<TiendaConfigPublica, 'simbolo' | 'contacto_email' | 'contacto_telefono' | 'mensaje_confirmacion'> & TiendaConfigPublica;
type Orden = { id: string; numero: string; nombre: string; apellido: string; telefono: string; whatsapp: boolean; email: string | null; estado: string; estado_pago: string; total: number; aporte_total: number; created_at: string; reserva_vence_at: string | null; expirada_at: string | null; tienda_orden_lineas: { nombre: string; cantidad: number }[]; tienda_orden_vendedores?: { vendedor_nombre: string | null }[] };
// RC6: cada colaborador del pedido es una operación con pago, entrega y cancelación propios.
type Operacion = { id: string; referencia: string; vendedor_id: string | null; vendedor_nombre: string | null; legado: boolean; estado: string; estado_pago: string; total: number; aporte: number; exigible?: number; pago_referencia?: string | null;
  liquidacion?: { numero: string; estado: string } | null; liquidada_rc5?: boolean; reembolsos?: { id: string; fecha: string; total: number; ejecutado_at?: string | null; estado_ejecucion?: string }[];
  vendedor_contacto?: { telefono: string | null; tiene_email: boolean } | null };
type OrdenDetalle = Omit<TiendaOrdenPublica, 'lineas' | 'operaciones'> & { id: string; aporte_total: number; expirada_at?: string | null; prorrogas?: { anterior: string; nueva: string; motivo: string; fecha: string }[];
  lineas: (TiendaOrdenPublica['lineas'][number] & { id?: string; aporte?: number; orden_vendedor_id?: string; reemb_total?: number; cantidad_reembolsada?: number })[]; operaciones?: Operacion[] };
type Articulo = { id: string; sku: string; nombre: string; precio: number; aporte_pct: number | null; estado: string; categoria_id: string | null; revision_estado?: string; aprobado_at?: string | null; creado_por_colaborador?: boolean; contenido_pendiente?: Record<string, unknown> | null; tienda_variantes: { cantidad: number; reservada: number }[]; tienda_imagenes: { id: string; url?: string | null; principal?: boolean | null; orden?: number | null }[]; vendedor?: { nombre_comercial: string | null } | null };
type Dash = { ordenes: Record<string, number>; ventas_pagadas: number; ventas_pendientes_pago: number; total_descuentos: number; total_itbis: number; reembolsos?: number;
  aportes: Partial<Record<'estimado' | 'confirmado' | 'pendiente_entrega' | 'entregado' | 'ajustes_por_reembolso' | 'devengado' | 'exigible' | 'pendiente_liquidacion' | 'en_liquidacion' | 'liquidado' | 'saldo_favor_vendedores' | 'recibido', number>> };

const ESTADO: Record<string, string> = { recibida: 'Recibida', en_proceso: 'En proceso', completada: 'Completada', entregada: 'Entregada', cancelada: 'Cancelada', expirada: 'Expirada' };
const PAGO: Record<string, string> = { pendiente: 'Pago por recibir', parcial: 'Pago parcial', pagado: 'Pagado', reembolsado_parcial: 'Reembolso parcial', reembolsado: 'Reembolsado' };
const ART: Record<string, string> = { borrador: 'Borrador', publicado: 'Publicado', agotado: 'Agotado', desactivado: 'Desactivado' };
const msg = (e: unknown) => (e instanceof Error ? e.message : (e as { message?: string })?.message) || 'No se pudo completar la acción.';
/** "AAAA-MM-DD" → fecha local (sin desfase de zona horaria). */
const fechaLocal = (v: string) => { const [y, m, d] = v.split('-').map(Number); return new Date(y, m - 1, d); };

/** Diálogo con campos (Alert.prompt solo existe en iOS). Devuelve null si se cancela. */
function useAsk() {
  const [dlg, setDlg] = useState<null | { title: string; text?: string; confirm: string; cancel?: string; danger?: boolean; fields: AskField[]; resolve: (v: Record<string, string | boolean> | null) => void }>(null);
  const [vals, setVals] = useState<Record<string, string | boolean>>({});
  const [err, setErr] = useState('');
  const ask = useCallback((o: { title: string; text?: string; confirm: string; cancel?: string; danger?: boolean; fields?: AskField[] }) => new Promise<Record<string, string | boolean> | null>((resolve) => {
    const fields = o.fields ?? [];
    setVals(Object.fromEntries(fields.map((f) => [f.key, f.toggle ? false : f.value ?? (f.date ? hoyTienda() : f.options?.[0]?.[0] ?? '')]))); setErr('');
    setDlg({ ...o, fields, resolve });
  }), []);
  const close = (v: Record<string, string | boolean> | null) => { dlg?.resolve(v); setDlg(null); };
  const node = (
    <Modal visible={!!dlg} transparent animationType="fade" onRequestClose={() => close(null)}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={s.backdrop}><ScrollView style={s.sheetScroll} contentContainerStyle={s.sheet} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" bounces={false}>
        <Text style={s.h2}>{dlg?.title}</Text>
        {dlg?.text ? <Text style={s.muted}>{dlg.text}</Text> : null}
        {dlg?.fields.map((f) => f.date ? (
          <View key={f.key}><Text style={s.label}>{f.label}</Text><DateField calendar title={f.label} value={String(vals[f.key] ?? '')} onChange={(v) => setVals((p) => ({ ...p, [f.key]: v }))}
            minimumDate={new Date(2024, 0, 1)} maximumDate={new Date()} defaultDate={new Date()} /></View>
        ) : f.options ? (
          <View key={f.key} style={{ gap: 6 }}><Text style={s.label}>{f.label}</Text><Segmentado opciones={f.options} value={String(vals[f.key] ?? '')} onChange={(v) => setVals((p) => ({ ...p, [f.key]: v }))} /></View>
        ) : f.toggle ? (
          <View key={f.key} style={s.switchRow}><Text style={[s.muted, { flex: 1 }]}>{f.label}</Text><Switch value={!!vals[f.key]} onValueChange={(v) => setVals((p) => ({ ...p, [f.key]: v }))} trackColor={{ true: C.wine }} /></View>
        ) : (
          <View key={f.key}><Text style={s.label}>{f.label}</Text><TextInput style={[s.input, f.multiline && { height: 80, textAlignVertical: 'top' }]} placeholder={f.label} placeholderTextColor="#a99a97" multiline={f.multiline} value={String(vals[f.key] ?? '')} onChangeText={(v) => setVals((p) => ({ ...p, [f.key]: v }))} accessibilityLabel={f.label}
            keyboardType={f.teclado === 'decimal' ? 'decimal-pad' : f.teclado === 'entero' ? 'number-pad' : 'default'} returnKeyType="done" submitBehavior={f.multiline ? 'blurAndSubmit' : undefined} /></View>))}
        {err ? <Text style={s.err} accessibilityRole="alert">{err}</Text> : null}
        <View style={s.rowEnd}>
          <Pressable accessibilityRole="button" onPress={() => close(null)} style={s.btnGhost}><Text style={s.btnGhostText}>{dlg?.cancel ?? 'Cancelar'}</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={() => {
            const missing = dlg?.fields.find((f) => f.required && !String(vals[f.key] ?? '').trim());
            if (missing) return setErr(`${missing.label}: campo obligatorio.`);
            close(Object.fromEntries(Object.entries(vals).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])));
          }} style={[s.btn, dlg?.danger && { backgroundColor: C.live }]}><Text style={s.btnText}>{dlg?.confirm}</Text></Pressable>
        </View>
      </ScrollView></View>
      </KeyboardAvoidingView>
    </Modal>);
  return { ask, node };
}

export default function TiendaAdmin() {
  const { access, ready } = useAdmin();
  // RC8-03: administración móvil completa (los permisos los decide el servidor; las claves financieras nunca por ser Super Admin).
  const can = useCallback((m: string, a: string) => canAdmin(access, m as Parameters<typeof canAdmin>[1], a), [access]);
  const nav = useRouter();
  const tabs = useMemo(() => [
    can('store_orders', 'view') && 'ordenes',
    (can('store_finance', 'view') || can('store_finance', 'contributions') || can('store_finance', 'prepare') || can('store_finance', 'settle')) && 'aportes',
    can('store_articles', 'view') && 'articulos', (can('store_vendors', 'view') || can('store_vendors', 'manage')) && 'vendedores',
    can('store_settings', 'params') && 'categorias', (can('store_settings', 'params') || can('store_articles', 'view')) && 'impuestos', (can('store_orders', 'view') || can('store_finance', 'view')) && 'avisos',
  ].filter(Boolean) as Tab[], [can]);
  // p. ej. «Ver ficha» desde Roles abre Colaboradores; un aviso abre el caso exacto: ?tab=ordenes&orden=…, ?tab=aportes&liquidacion=…, ?tab=vendedores&vendedor=…
  const { tab: tabInicial, orden: focoOrden, liquidacion: focoLiq, vendedor: focoVend } = useLocalSearchParams<{ tab?: string; orden?: string; liquidacion?: string; vendedor?: string }>();
  const [tab, setTab] = useState<Tab>(() => (tabInicial && tabInicial in TAB_LABEL ? tabInicial as Tab : 'ordenes'));
  const [vistaAportes, setVistaAportes] = useState<'resumen' | 'liquidaciones' | 'saldos'>(() => (focoLiq ? 'liquidaciones' : 'resumen'));
  // Con la pantalla ya abierta, un aviso nuevo cambia los parámetros: se sigue a la pestaña que pide.
  useEffect(() => { const t0 = setTimeout(() => { if (tabInicial && tabInicial in TAB_LABEL) setTab(tabInicial as Tab); if (focoLiq) setVistaAportes('liquidaciones'); }, 0); return () => clearTimeout(t0); }, [tabInicial, focoLiq]);
  const focoUsado = useCallback((k: 'orden' | 'liquidacion' | 'vendedor') => nav.setParams({ [k]: '' }), [nav]);
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [version, setVersion] = useState(0);
  const { ask, node } = useAsk();
  const active = tabs.includes(tab) ? tab : tabs[0];

  useEffect(() => { void supabase.from('tienda_config').select('*').maybeSingle().then(({ data }) => setCfg(data as Cfg | null)); }, []);
  const refresh = async () => { setRefreshing(true); setVersion((v) => v + 1); setTimeout(() => setRefreshing(false), 500); };
  // guard y must deben ser estables: las pestañas los usan en dependencias de efectos (si cambian en cada render,
  // Categorías y Avisos recargan sin fin y «ocupado» queda casi siempre activo, así que los botones no responden).
  const busyRef = useRef(false);
  const guard = useCallback(async (fn: () => Promise<void>) => { if (busyRef.current) return; busyRef.current = true; try { await fn(); } catch (e) { Alert.alert('No se pudo completar', msg(e)); } finally { busyRef.current = false; } }, []);
  const must = useCallback(async <T,>(p: PromiseLike<{ data: T; error: { message: string } | null }>) => { const { data, error } = await p; if (error) throw new Error(error.message); return data; }, []);

  if (!ready) return <View style={s.center}><ActivityIndicator color={C.wine} /></View>;
  if (!tabs.length || !active) return <View style={[s.center, { gap: 14, padding: 24 }]}><Text style={[s.muted, { textAlign: 'center' }]}>Tu rol no tiene acceso a la administración de la tienda.</Text>
    <Button label="Volver a la administración" variant="ghost" icon="chevron-back" onPress={() => nav.replace('/admin')} /></View>;

  return (
    <View style={{ flex: 1 }}>
      <View style={s.tabBar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={s.tabs}>
          {tabs.map((t) => <Pressable key={t} accessibilityRole="tab" accessibilityState={{ selected: active === t }} onPress={() => setTab(t)} style={[s.tab, active === t && s.tabOn]}><Text style={[s.tabText, active === t && s.tabTextOn]}>{TAB_LABEL[t]}</Text></Pressable>)}
        </ScrollView>
      </View>
      <ScrollView contentContainerStyle={s.page} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={C.wine} />} keyboardShouldPersistTaps="handled">
        {active === 'ordenes' ? <Ordenes key={`o${version}`} foco={focoOrden || null} onFoco={() => focoUsado('orden')} cfg={cfg} can={can} ask={ask} guard={guard} must={must} /> : null}
        {active === 'aportes' ? <View style={{ gap: 14 }}>
          <Segmentado opciones={[['resumen', 'Resumen'], ['liquidaciones', 'Liquidaciones'], ['saldos', 'Saldos']]} value={vistaAportes} onChange={(v) => setVistaAportes(v as 'resumen' | 'liquidaciones' | 'saldos')} />
          {vistaAportes === 'resumen' ? <Aportes key={`a${version}`} cfg={cfg} can={can} ask={ask} guard={guard} must={must} /> : <Finanzas key={`f${version}${vistaAportes}`} foco={focoLiq || null} vista={vistaAportes} cfg={cfg} can={can} ask={ask} guard={guard} must={must} s={s} />}
        </View> : null}
        {active === 'articulos' ? <Articulos key={`r${version}`} can={can} ask={ask} guard={guard} must={must} /> : null}
        {active === 'vendedores' ? <Vendedores key={`v${version}`} foco={focoVend || null} onFoco={() => focoUsado('vendedor')} cfg={cfg} can={can} ask={ask} guard={guard} must={must} s={s} /> : null}
        {active === 'categorias' ? <Categorias key={`c${version}`} cfg={cfg} can={can} ask={ask} guard={guard} must={must} s={s} /> : null}
        {active === 'impuestos' ? <Impuestos key={`i${version}`} cfg={cfg} can={can} ask={ask} guard={guard} must={must} s={s} /> : null}
        {active === 'avisos' ? <Avisos key={`n${version}`} cfg={cfg} can={can} ask={ask} guard={guard} must={must} s={s} /> : null}
      </ScrollView>
      {node}
    </View>
  );
}

type Tab = 'ordenes' | 'aportes' | 'articulos' | 'vendedores' | 'categorias' | 'impuestos' | 'avisos';
const TAB_LABEL: Record<Tab, string> = { ordenes: 'Órdenes', aportes: 'Aportes', articulos: 'Artículos', vendedores: 'Colaboradores', categorias: 'Categorías', impuestos: 'Impuestos', avisos: 'Avisos' };
// Tono de cada estado en las tarjetas de órdenes.
type Tono = 'ok' | 'warn' | 'bad' | 'info' | 'neutral';
const TONO_ESTADO: Record<string, Tono> = { recibida: 'info', en_proceso: 'info', completada: 'ok', entregada: 'ok', cancelada: 'bad', expirada: 'bad' };
const TONO_PAGO: Record<string, Tono> = { pendiente: 'warn', parcial: 'warn', pagado: 'ok', reembolsado_parcial: 'neutral', reembolsado: 'neutral' };
const two = (n: number) => String(n).padStart(2, '0');
const fechaCorta = (iso: string) => new Date(iso).toLocaleDateString('es-DO', { day: 'numeric', month: 'short', year: 'numeric' }).replace('.', '');
const fechaHora = (iso: string) => { const d = new Date(iso); return `${d.toLocaleDateString('es-DO', { day: 'numeric', month: 'short' }).replace('.', '')}, ${two(d.getHours())}:${two(d.getMinutes())}`; };
const o = StyleSheet.create({
  resumen: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(41,37,36,0.10)', paddingVertical: 12 },
  resItem: { flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: 4 },
  resSep: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: 'rgba(41,37,36,0.12)' },
  resNum: { fontFamily: sans, fontSize: 22, fontWeight: '700', color: '#292524', fontVariant: ['tabular-nums'] },
  resLabel: { fontFamily: sans, fontSize: 12, color: '#57534e', textAlign: 'center' },
  fechas: { flexDirection: 'row', gap: 10 },
  fLabel: { fontFamily: sans, fontSize: 12, fontWeight: '600', color: '#57534e', marginLeft: 4 },
  card: { backgroundColor: '#fff', borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(41,37,36,0.08)', padding: 16, gap: 8, boxShadow: '0 1px 2px rgba(41,37,36,0.04), 0 6px 18px rgba(41,37,36,0.05)' },
  cab: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(164,72,64,0.10)', alignItems: 'center', justifyContent: 'center' },
  avatarTxt: { fontFamily: sans, fontSize: 15, fontWeight: '700', color: T.terracotta },
  num: { fontFamily: sans, fontSize: 13.5, fontWeight: '600', color: '#57534e', marginTop: 1, fontVariant: ['tabular-nums'] },
  fecha: { fontFamily: sans, fontSize: 12.5, color: '#a8a29e', marginTop: 1 },
  total: { fontFamily: sans, fontSize: 18, fontWeight: '700', color: '#292524', fontVariant: ['tabular-nums'], maxWidth: '42%', alignSelf: 'flex-start', marginTop: 2 },
  buyer: { fontFamily: sans, fontSize: 17, fontWeight: '700', color: '#292524', letterSpacing: -0.2 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(41,37,36,0.10)', marginVertical: 4 },
  itemFila: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cant: { minWidth: 30, textAlign: 'center', fontFamily: sans, fontSize: 12.5, fontWeight: '700', color: '#57534e', backgroundColor: '#f6f3f0', borderRadius: 8, overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 2, fontVariant: ['tabular-nums'] },
  mas: { fontFamily: sans, fontSize: 13, color: '#78716c', marginLeft: 38 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(164,72,64,0.07)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, maxWidth: '100%' },
  chipTxt: { fontFamily: sans, fontSize: 12.5, fontWeight: '600', color: T.terracotta, flexShrink: 1 },
  pie: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, marginTop: 4, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(41,37,36,0.10)' },
  pieLabel: { fontFamily: sans, fontSize: 11, fontWeight: '600', color: '#78716c', textTransform: 'uppercase', letterSpacing: 0.4 },
  pieValor: { fontFamily: sans, fontSize: 14.5, fontWeight: '700', color: '#292524', fontVariant: ['tabular-nums'] },
  tel: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(31,143,78,0.08)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, flexShrink: 1 },
  telTxt: { fontFamily: sans, fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  meta: { flex: 1, fontFamily: sans, fontSize: 14, lineHeight: 19, color: '#57534e' },
  items: { flex: 1, fontFamily: sans, fontSize: 15, lineHeight: 20, color: '#292524' },
  reserva: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#f6f3f0', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7, marginTop: 2 },
  reservaUrg: { backgroundColor: '#fbf1dc' },
  reservaBad: { backgroundColor: '#fbe9e7' },
  reservaText: { flex: 1, fontFamily: sans, fontSize: 13, lineHeight: 18, color: '#57534e' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
});

type Ctx = { can: (m: string, a: string) => boolean; ask: ReturnType<typeof useAsk>['ask']; guard: (fn: () => Promise<void>) => Promise<void>; must: <T>(p: PromiseLike<{ data: T; error: { message: string } | null }>) => Promise<T> };

// ---------------- Órdenes ----------------
function Ordenes({ cfg, can, guard, must, foco, onFoco }: Ctx & { cfg: Cfg | null; foco?: string | null; onFoco?: () => void }) {
  // iOS no presenta un Modal de la raíz sobre la hoja (pageSheet) del detalle: el diálogo de esta sección se monta
  // DENTRO de la hoja mientras está abierta (antes «Confirmar pago», «Marcar entregada»… no hacían nada en el detalle).
  const { ask, node: dialogo } = useAsk();
  const [rows, setRows] = useState<Orden[] | null>(null);
  const [estado, setEstado] = useState('');
  const [text, setText] = useState('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [fechas, setFechas] = useState(false);
  const [ahora, setAhora] = useState(0); // momento de la última carga (para marcar reservas urgentes)
  const [detail, setDetail] = useState<OrdenDetalle | null>(null);
  const [fail, setFail] = useState('');
  const [resumen, setResumen] = useState<{ reserva_horas: number; activas: number; proximas: number; vencidas_sin_liberar: number; expiradas: number } | null>(null);
  const load = useCallback(async () => {
    try {
      let q = supabase.from('tienda_ordenes').select('id,numero,nombre,apellido,telefono,whatsapp,email,estado,estado_pago,total,aporte_total,created_at,reserva_vence_at,expirada_at,tienda_orden_lineas(nombre,cantidad),tienda_orden_vendedores(vendedor_nombre)').order('created_at', { ascending: false }).limit(100);
      if (estado) q = q.eq('estado', estado);
      const t = textoBusqueda(text).replace(/[%,()*]/g, '');
      if (t) q = q.or(`numero.ilike.%${t}%,nombre.ilike.%${t}%,apellido.ilike.%${t}%,telefono.ilike.%${t}%`);
      if (/^\d{4}-\d{2}-\d{2}$/.test(desde)) q = q.gte('created_at', new Date(`${desde}T00:00:00`).toISOString());
      if (/^\d{4}-\d{2}-\d{2}$/.test(hasta)) q = q.lte('created_at', new Date(`${hasta}T23:59:59.999`).toISOString());
      setRows(await must(q) as Orden[]); setFail(''); setAhora(Date.now());
      try { setResumen(await must(supabase.rpc('tienda_reservas_resumen', { p_alerta_horas: 24 })) as typeof resumen); } catch { setResumen(null); }
    } catch (e) { setFail(msg(e)); }
  }, [estado, text, desde, hasta, must]);
  useEffect(() => { const t = setTimeout(() => { void load(); }, 350); return () => clearTimeout(t); }, [load]);

  const open = useCallback((id: string) => guard(async () => setDetail(await must(supabase.rpc('tienda_orden_admin', { p_orden: id })) as OrdenDetalle)), [guard, must]);
  // Desde un aviso: abre directamente el detalle de esa orden (una sola vez).
  useEffect(() => { if (!foco) return; const t0 = setTimeout(() => { void open(foco); onFoco?.(); }, 0); return () => clearTimeout(t0); }, [foco, open, onFoco]);
  const acc = detail ? accionesOrden(detail, (a) => can('store_orders', a)) : null;
  const ops = detail?.operaciones ?? [];
  // Pedido con varios colaboradores: cancelar todo de una vez (el servidor lo hace en una sola transacción y lo bloquea si alguna parte ya está pagada).
  const cancelarTodo = ops.length > 1 && ops.some((x) => accionesOperacion(x, (y) => can('store_orders', y)).cancelar)
    && !ops.some((x) => !['cancelada', 'expirada'].includes(x.estado) && x.estado_pago !== 'pendiente');
  const call = (fn: string, args: Record<string, unknown>, done = 'Orden actualizada') => guard(async () => { await must(supabase.rpc(fn, args)); setDetail(null); await load(); Alert.alert(done); });
  const { declarar } = useReembolsoMovil({ ask, guard, must }, async () => { setDetail(null); await load(); });

  return (
    <View style={{ gap: 10 }}>
      {resumen ? <View style={o.resumen} accessible accessibilityLiveRegion="polite" accessibilityLabel={`Reservas activas ${resumen.activas}, por vencer en 24 horas ${resumen.proximas}, expiradas ${resumen.expiradas}`}>
        <View style={o.resItem}><Text style={o.resNum}>{resumen.activas}</Text><Text style={o.resLabel}>Reservas activas</Text></View>
        <View style={o.resSep} />
        <View style={o.resItem}><Text style={[o.resNum, resumen.proximas > 0 && { color: T.warn }]}>{resumen.proximas}</Text><Text style={o.resLabel}>Vencen en 24 h</Text></View>
        <View style={o.resSep} />
        <View style={o.resItem}><Text style={[o.resNum, resumen.expiradas > 0 && { color: T.bad }]}>{resumen.expiradas}</Text><Text style={o.resLabel}>Expiradas</Text></View>
      </View> : null}
      <SearchField value={text} onChangeText={setText} placeholder="Número, nombre o teléfono" onFilters={() => setFechas((v) => !v)} filtersActive={fechas || !!desde || !!hasta} />
      {fechas || desde || hasta ? <View style={o.fechas}>
        <View style={{ flex: 1, gap: 4 }}><Text style={o.fLabel}>Desde</Text><DateField calendar compact title="Desde" rangeWith={hasta} placeholder="Elegir" value={desde} onChange={setDesde} onClear={() => setDesde('')} minimumDate={new Date(2024, 0, 1)} maximumDate={hasta ? fechaLocal(hasta) : new Date()} defaultDate={hasta ? fechaLocal(hasta) : new Date()} /></View>
        <View style={{ flex: 1, gap: 4 }}><Text style={o.fLabel}>Hasta</Text><DateField calendar compact title="Hasta" rangeWith={desde} placeholder="Elegir" value={hasta} onChange={setHasta} onClear={() => setHasta('')} minimumDate={desde ? fechaLocal(desde) : new Date(2024, 0, 1)} maximumDate={new Date()} defaultDate={new Date()} /></View>
      </View> : null}
      <SegmentRail style={{ marginHorizontal: -16 }} value={estado || null} onChange={(k) => setEstado(k ?? '')} items={[{ id: null, label: 'Todas' }, ...Object.entries(ESTADO).map(([k, l]) => ({ id: k, label: l }))]} max={8} />
      {fail ? <Text style={s.err}>{fail}</Text> : null}
      {!rows && !fail ? <ActivityIndicator color={C.wine} /> : null}
      {rows?.length === 0 ? <Text style={s.muted}>No hay órdenes con este filtro.</Text> : null}
      {rows?.map((r) => {
        const reserva = r.estado_pago === 'pendiente' && ['recibida', 'en_proceso'].includes(r.estado) && r.reserva_vence_at;
        const urgente = !!reserva && new Date(r.reserva_vence_at!).getTime() - ahora < 24 * 3_600_000;
        const colabs = r.tienda_orden_vendedores ?? [];
        return (
        <Pressable key={r.id} accessibilityRole="button" accessibilityLabel={`Orden ${r.numero}, ${r.nombre} ${r.apellido}, ${money(r.total, cfg)}, ${ESTADO[r.estado]}, ${PAGO[r.estado_pago] ?? r.estado_pago}`}
          onPress={() => void open(r.id)} style={({ pressed }) => [o.card, pressed && { opacity: 0.85 }]}>
          <View style={o.cab}>
            <View style={o.avatar}><Text style={o.avatarTxt}>{`${(r.nombre || '?').trim()[0] ?? ''}${(r.apellido || '').trim()[0] ?? ''}`.toUpperCase()}</Text></View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={o.buyer}>{r.nombre} {r.apellido}</Text>
              <Text style={o.num} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{sinCortes(r.numero)}</Text>
              <Text style={o.fecha} numberOfLines={1}>{fechaCorta(r.created_at)}</Text>
            </View>
            <Text style={o.total} numberOfLines={1}>{money(r.total, cfg)}</Text>
          </View>
          <View style={o.badges}><StatusBadge label={ESTADO[r.estado] ?? r.estado} tone={TONO_ESTADO[r.estado] ?? 'neutral'} /><StatusBadge label={PAGO[r.estado_pago] ?? r.estado_pago} tone={TONO_PAGO[r.estado_pago] ?? 'neutral'} /></View>
          <View style={o.sep} />
          <View style={{ gap: 6 }}>
            {r.tienda_orden_lineas.slice(0, 3).map((l, i) => <View key={i} style={o.itemFila}><Text style={o.cant}>{l.cantidad}×</Text><Text style={o.items} numberOfLines={1}>{l.nombre}</Text></View>)}
            {r.tienda_orden_lineas.length > 3 ? <Text style={o.mas}>+{r.tienda_orden_lineas.length - 3} artículo{r.tienda_orden_lineas.length - 3 === 1 ? '' : 's'} más</Text> : null}
          </View>
          {colabs.length > 1 ? <View style={o.chips}>{colabs.map((v, i) => <View key={i} style={o.chip}><Ionicons name="storefront-outline" size={12} color={T.terracotta} /><Text style={o.chipTxt} numberOfLines={1}>{v.vendedor_nombre || 'Sin asignar'}</Text></View>)}</View> : null}
          <View style={o.pie}>
            <Pressable hitSlop={8} accessibilityRole="link" accessibilityLabel={r.whatsapp ? `Abrir WhatsApp con ${r.nombre}, ${formatoTelefono(r.telefono)}` : `Llamar a ${r.nombre}, ${formatoTelefono(r.telefono)}`}
              onPress={() => { const wa = r.whatsapp ? whatsappUrl(r.nombre, r.numero, r.telefono) : null; void Linking.openURL(wa || `tel:${String(r.telefono).replace(/[^\d+]/g, '')}`).catch(() => Alert.alert('No se pudo abrir', r.whatsapp ? 'Comprueba que WhatsApp esté instalado.' : 'No se pudo iniciar la llamada.')); }}
              style={({ pressed }) => [o.tel, pressed && { opacity: 0.6 }]}>
              <Ionicons name={r.whatsapp ? 'logo-whatsapp' : 'call-outline'} size={15} color={r.whatsapp ? '#1f8f4e' : T.terracotta} /><Text style={[o.telTxt, { color: r.whatsapp ? '#1f8f4e' : T.terracotta }]} numberOfLines={1}>{formatoTelefono(r.telefono)}</Text>
            </Pressable>
            <View style={{ flex: 1 }} />
            <View style={{ alignItems: 'flex-end' }}><Text style={o.pieLabel}>Aporte solidario</Text><Text style={o.pieValor}>{money(r.aporte_total, cfg)}</Text></View>
          </View>
          {reserva ? <View style={[o.reserva, urgente && o.reservaUrg]}><Ionicons name="time-outline" size={14} color={urgente ? T.warn : T.ink2} />
            <Text style={[o.reservaText, urgente && { color: T.warn }]}>{restante(r.reserva_vence_at!) === 'vencida' ? `Reserva vencida el ${fechaHora(r.reserva_vence_at!)}` : `Reserva hasta ${fechaHora(r.reserva_vence_at!)} · quedan ${restante(r.reserva_vence_at!)}`}</Text></View> : null}
          {r.estado === 'expirada' && r.expirada_at ? <View style={[o.reserva, o.reservaBad]}><Ionicons name="alert-circle-outline" size={14} color={T.bad} /><Text style={[o.reservaText, { color: T.bad }]}>Expiró {fechaHora(r.expirada_at)} · inventario liberado</Text></View> : null}
        </Pressable>);
      })}

      {detail ? null : dialogo}
      <SheetModal visible={!!detail} onRequestClose={() => setDetail(null)}>
        {detail ? dialogo : null}
        {detail ? (
          <View style={{ flex: 1, backgroundColor: T.ivory }}>
            <SheetHeader eyebrow="Orden" title={sinCortes(detail.numero)} subtitle={fechaHora(detail.fecha)} onClose={() => setDetail(null)} />
            <ScrollView contentContainerStyle={d.page}>
              <View style={o.badges}><StatusBadge label={ESTADO[detail.estado] ?? detail.estado} tone={TONO_ESTADO[detail.estado] ?? 'neutral'} /><StatusBadge label={PAGO[detail.estado_pago] ?? detail.estado_pago} tone={TONO_PAGO[detail.estado_pago] ?? 'neutral'} /></View>

              <View style={d.card}>
                <Text style={d.cap}>Comprador</Text>
                <Text style={d.nombre}>{detail.comprador.nombre} {detail.comprador.apellido}</Text>
                <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(`tel:${detail.comprador.telefono}`)} style={d.dato}><Ionicons name="call-outline" size={16} color={T.terracotta} /><Text style={d.enlace}>{formatoTelefono(detail.comprador.telefono)}</Text></Pressable>
                {detail.comprador.email ? <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(`mailto:${detail.comprador.email}`)} style={d.dato}><Ionicons name="mail-outline" size={16} color={T.terracotta} /><Text style={d.enlace}>{detail.comprador.email}</Text></Pressable> : null}
                {detail.observaciones ? <View style={d.nota}><Text style={d.notaTxt}>{detail.observaciones}</Text></View> : null}
                {detail.comprador.whatsapp ? (whatsappUrl(detail.comprador.nombre, detail.numero, detail.comprador.telefono) ? <Button label="Contactar por WhatsApp" icon="logo-whatsapp" variant="ghost" onPress={() => void Linking.openURL(whatsappUrl(detail.comprador.nombre, detail.numero, detail.comprador.telefono) as string)} /> : <Text style={s.muted}>El teléfono no tiene un formato válido para WhatsApp.</Text>) : null}
              </View>

              {detail.reserva_vence_at && detail.estado_pago === 'pendiente' && ['recibida', 'en_proceso'].includes(detail.estado) ? <View style={o.reserva}><Ionicons name="time-outline" size={15} color={T.ink2} />
                <Text style={o.reservaText}>Reserva hasta {fechaHora(detail.reserva_vence_at)} · quedan {restante(detail.reserva_vence_at)}</Text></View> : null}
              {detail.estado === 'expirada' ? <View style={[o.reserva, o.reservaBad]}><Ionicons name="alert-circle-outline" size={15} color={T.bad} />
                <Text style={[o.reservaText, { color: T.bad }]}>Expiró {detail.expirada_at ? fechaHora(detail.expirada_at) : ''}: inventario liberado. Si la persona sigue interesada, debe generar una orden nueva.</Text></View> : null}
              {(detail.prorrogas ?? []).map((p, i) => <Text key={i} style={s.muted}>Prórroga {fechaCorta(p.fecha)}: {fechaHora(p.anterior)} → {fechaHora(p.nueva)} · {p.motivo}</Text>)}

              {ops.length ? ops.map((op) => {
                const a = accionesOperacion(op, (x) => can('store_orders', x));
                const nombre = op.vendedor_nombre || 'Sin colaborador (pedido anterior)';
                return (
                  <View key={op.id} style={d.card} accessibilityLabel={`Operación ${op.referencia}`}>
                    <View style={d.opHead}>
                      <View style={{ flex: 1, minWidth: 0 }}><Text style={d.nombre}>{nombre}</Text><Text style={d.ref}>{sinCortes(op.referencia)}</Text></View>
                    </View>
                    <View style={o.badges}><StatusBadge label={ESTADO[op.estado] ?? op.estado} tone={TONO_ESTADO[op.estado] ?? 'neutral'} /><StatusBadge label={PAGO[op.estado_pago] ?? op.estado_pago} tone={TONO_PAGO[op.estado_pago] ?? 'neutral'} /></View>
                    {detail.lineas.filter((l) => l.orden_vendedor_id === op.id).map((l, i) => <View key={i} style={[d.linea, i === 0 && { borderTopWidth: 0 }]}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={d.lineaNom}>{l.cantidad}× {l.nombre}</Text>
                        {[l.talla, l.color].filter(Boolean).length ? <Text style={d.lineaSub}>{[l.talla, l.color].filter(Boolean).join(' · ')}</Text> : null}
                        {Number(l.reemb_total) > 0 ? <Text style={[d.lineaSub, { color: T.bad }]}>Reembolsado {money(Number(l.reemb_total), cfg)}</Text> : null}
                      </View>
                      <Text style={d.valor}>{money(l.total, cfg)}</Text>
                    </View>)}
                    <View style={d.sep} />
                    <Fila label="Total" valor={money(op.total, cfg)} fuerte />
                    <Fila label="Aporte solidario" valor={money(op.aporte, cfg)} />
                    {op.liquidacion ? <Fila label="Liquidación" valor={`${sinCortes(op.liquidacion.numero)} · ${op.liquidacion.estado}`} /> : op.liquidada_rc5 ? <Fila label="Liquidación" valor="Aporte entregado (anterior)" /> : null}
                    {(op.reembolsos ?? []).map((re) => <View key={re.id} style={d.nota}>
                      <Text style={d.notaTxt}>Reembolso {re.fecha} · {money(re.total, cfg)} · {re.ejecutado_at ? 'declarado ejecutado (no verificado)' : 'pendiente de ejecutar por el colaborador'}</Text>
                      {can('store_finance', 'refund') && !re.ejecutado_at ? <Button label="Declarar ejecutado" variant="ghost" onPress={() => void declarar(re)} /> : null}
                    </View>)}
                    <View style={d.acciones}>
                      {a.confirmarPago ? <Button label={`Confirmar pago de ${money(op.total, cfg)}`} onPress={() => void (async () => {
                    const r = await ask({ title: 'Confirmar pago', text: `Confirmas que ${nombre} recibió ${money(op.total, cfg)} (${op.referencia}). El inventario reservado de esta parte queda descontado.`, confirm: 'Confirmar pago', fields: [{ key: 'ref', label: 'Referencia del pago (opcional)' }] });
                    if (r) await call('tienda_op_confirmar_pago', { p_operacion: op.id, p_referencia: (r.ref as string) || null });
                  })()} /> : null}
                      {a.enProceso ? <Button label="Marcar en proceso" variant="ghost" onPress={() => void call('tienda_op_cambiar_estado', { p_operacion: op.id, p_estado: 'en_proceso' })} /> : null}
                      {a.completar ? <Button label="Marcar completada" variant="ghost" onPress={() => void call('tienda_op_cambiar_estado', { p_operacion: op.id, p_estado: 'completada' })} /> : null}
                      {a.entregar ? <Button label="Marcar entregada" variant="ghost" onPress={() => void (async () => { const r = await ask({ title: 'Marcar entregada', text: `${op.referencia} (${nombre}) pasará a «Entregada». Desde ese momento su aporte es exigible.`, confirm: 'Entregada' }); if (r) await call('tienda_op_entregar', { p_operacion: op.id }); })()} /> : null}
                      {whatsappVendedor(op.vendedor_contacto?.telefono, op.referencia) ? <Button label="WhatsApp al colaborador" icon="logo-whatsapp" variant="ghost" onPress={() => abrirWhatsapp(whatsappVendedor(op.vendedor_contacto?.telefono, op.referencia))} /> : null}
                      
                      {a.cancelar ? <Button label={`Cancelar la parte de ${nombre}`} variant="ghost" onPress={() => void (async () => {
                    const r = await ask({ title: `Cancelar la parte de ${nombre}`, cancel: 'Volver', text: `Se cancelan solo los artículos de ${nombre} (${sinCortes(op.referencia)}) y se liberan sus existencias reservadas. Las demás partes del pedido no cambian. No se puede deshacer.`, confirm: 'Cancelar esta parte', danger: true, fields: [{ key: 'motivo', label: 'Motivo', required: true, multiline: true }] });
                    if (r) await call('tienda_op_cancelar', { p_operacion: op.id, p_motivo: r.motivo });
                  })()} /> : null}
                    </View>
                  </View>);
              }) : detail.lineas.map((l, i) => <View key={i} style={d.card}>
                <Text style={d.lineaNom}>{l.cantidad}× {l.nombre}</Text><Text style={d.lineaSub}>{[l.talla, l.color].filter(Boolean).join(' · ') || 'Sin variante'}</Text>
                <Fila label="Total" valor={money(l.total, cfg)} /><Fila label="Aporte solidario" valor={money(l.aporte ?? 0, cfg)} />
              </View>)}

              <View style={d.card}>
                <Fila label="Total del pedido" valor={money(detail.total, cfg)} fuerte />
                <Fila label="Aporte solidario" valor={money(detail.aporte_total, cfg)} />
              </View>
              <View style={d.acciones}>
                {!ops.length && acc?.confirmarPago ? <Button label="Confirmar pago" onPress={() => void (async () => {
                const r = await ask({ title: 'Confirmar pago', text: `Confirmas que recibiste ${money(detail.total, cfg)}. El inventario reservado queda descontado.`, confirm: 'Confirmar pago', fields: [{ key: 'ref', label: 'Referencia del pago (opcional)' }] });
                if (r) await call('tienda_confirmar_pago', { p_orden: detail.id, p_referencia: (r.ref as string) || null });
              })()} /> : null}
                {!ops.length && acc?.enProceso ? <Button label="Marcar en proceso" variant="ghost" onPress={() => void call('tienda_cambiar_estado', { p_orden: detail.id, p_estado: 'en_proceso' })} /> : null}
                {!ops.length && acc?.completar ? <Button label="Marcar completada" variant="ghost" onPress={() => void call('tienda_cambiar_estado', { p_orden: detail.id, p_estado: 'completada' })} /> : null}
                {!ops.length && acc?.entregar ? <Button label="Marcar entregada" variant="ghost" onPress={() => void (async () => { const r = await ask({ title: 'Marcar entregada', text: `La orden ${detail.numero} pasará a «Entregada».`, confirm: 'Entregada' }); if (r) await call('tienda_entregar_orden', { p_orden: detail.id }); })()} /> : null}
                {acc?.prorrogar ? <Button label="Prorrogar reserva" variant="ghost" onPress={() => void (async () => {
                const r = await ask({ title: 'Prorrogar reserva', text: `Orden ${detail.numero} · vence ${new Date(detail.reserva_vence_at as string).toLocaleString('es-DO')} (restan ${restante(detail.reserva_vence_at as string)}). Las horas se suman al vencimiento actual.`, confirm: 'Prorrogar', fields: [{ key: 'horas', label: 'Horas a añadir (1 a 720)', value: '24', required: true, teclado: 'entero' }, { key: 'motivo', label: 'Motivo de la prórroga', multiline: true, required: true }] });
                if (!r) return; const h = Number(r.horas);
                if (!Number.isInteger(h) || h < 1 || h > 720) return Alert.alert('Horas no válidas', 'Escribe un número entero entre 1 y 720.');
                await call('tienda_prorrogar_reserva', { p_orden: detail.id, p_horas: h, p_motivo: r.motivo as string }, 'Reserva prorrogada');
              })()} /> : null}
                <Button label="Compartir PDF" icon="document-outline" variant="ghost" onPress={() => void guard(async () => { await shareOrderPdf(detail, cfg, true); })} />
                {ops.length > 1 && cancelarTodo ? <Button label="Cancelar pedido completo" variant="ghost" onPress={() => void (async () => {
                const r = await ask({ title: 'Cancelar pedido completo', cancel: 'Volver', text: `Se cancelan todas las partes pendientes del pedido ${sinCortes(detail.numero)} (${ops.filter((x) => ['recibida', 'en_proceso'].includes(x.estado)).map((x) => x.vendedor_nombre || x.referencia).join(', ')}) y se liberan sus existencias reservadas. No se puede deshacer.`, confirm: 'Cancelar pedido', danger: true, fields: [{ key: 'motivo', label: 'Motivo', required: true, multiline: true }] });
                if (r) await call('tienda_cancelar_orden', { p_orden: detail.id, p_motivo: r.motivo });
              })()} /> : null}
                {!ops.length && acc?.cancelar ? <Button label="Cancelar orden" variant="ghost" onPress={() => void (async () => {
                const r = await ask({ title: 'Cancelar orden', cancel: 'Volver', text: 'Se liberan las existencias reservadas. No se puede deshacer.', confirm: 'Cancelar orden', danger: true, fields: [{ key: 'motivo', label: 'Motivo', required: true, multiline: true }] });
                if (r) await call('tienda_cancelar_orden', { p_orden: detail.id, p_motivo: r.motivo });
              })()} /> : null}
              </View>
            </ScrollView>
          </View>) : null}
      </SheetModal>
    </View>
  );
}

function Fila({ label, valor, fuerte }: { label: string; valor: string; fuerte?: boolean }) {
  return <View style={d.fila}><Text style={[d.filaLabel, fuerte && d.fuerte]}>{label}</Text><Text style={[d.valor, fuerte && d.fuerte, { flexShrink: 1, textAlign: 'right' }]}>{valor}</Text></View>;
}
const d = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(41,37,36,0.10)', backgroundColor: T.ivory },
  barTit: { fontFamily: sans, fontSize: 18, fontWeight: '700', color: T.charcoal, letterSpacing: -0.2 },
  barSub: { fontFamily: sans, fontSize: 13, color: T.muted, marginTop: 1 },
  cerrar: { fontFamily: sans, fontSize: 17, fontWeight: '600', color: T.terracotta },
  page: { padding: 16, gap: 12, paddingBottom: 48 },
  card: { backgroundColor: '#fff', borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(41,37,36,0.08)', padding: 16, gap: 8 },
  cap: { fontFamily: sans, fontSize: 12, fontWeight: '700', letterSpacing: 0.8, color: T.muted, textTransform: 'uppercase' },
  nombre: { fontFamily: sans, fontSize: 17, fontWeight: '600', color: T.charcoal, letterSpacing: -0.2 },
  ref: { fontFamily: sans, fontSize: 13, color: T.muted, marginTop: 1, fontVariant: ['tabular-nums'] },
  opHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  dato: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 2 },
  enlace: { fontFamily: sans, fontSize: 15.5, color: T.terracotta, fontWeight: '500' },
  nota: { backgroundColor: '#f6f3f0', borderRadius: 12, padding: 10, gap: 6 },
  notaTxt: { fontFamily: sans, fontSize: 14, lineHeight: 19, color: T.ink2 },
  linea: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(41,37,36,0.08)' },
  lineaNom: { fontFamily: sans, fontSize: 15, fontWeight: '500', color: T.charcoal },
  lineaSub: { fontFamily: sans, fontSize: 13, color: T.muted, marginTop: 1 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(41,37,36,0.10)', marginVertical: 2 },
  fila: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  filaLabel: { flex: 1, fontFamily: sans, fontSize: 14.5, color: T.ink2 },
  valor: { fontFamily: sans, fontSize: 15, color: T.charcoal, fontVariant: ['tabular-nums'] },
  fuerte: { fontWeight: '700', fontSize: 16, color: T.charcoal },
  acciones: { gap: 8, marginTop: 4 },
});

// ---------------- Aportes (solo consulta) ----------------
// RC8-03: resumen del panel y aportes exigibles; la gestión de liquidaciones está debajo (componente Finanzas).
type Exigible = { orden_id: string; numero: string; comprador: string; total: number; aporte: number };
function Aportes({ cfg, can, must }: Ctx & { cfg: Cfg | null }) {
  const [dash, setDash] = useState<Dash | null>(null);
  const [pend, setPend] = useState<Exigible[] | null>(null);
  const [fail, setFail] = useState('');
  const load = useCallback(async () => {
    try {
      if (can('store_finance', 'view')) setDash(await must(supabase.rpc('tienda_dashboard', {})) as Dash);
      setPend(await must(supabase.rpc('tienda_aportes_pendientes')) as Exigible[]); setFail('');
    } catch (e) { setFail(msg(e)); }
  }, [can, must]);
  useEffect(() => { const t = setTimeout(() => { void load(); }, 0); return () => clearTimeout(t); }, [load]);
  const ap = dash?.aportes ?? {};
  const kpi = (l: string, v: number | undefined, nota?: string) => (v === undefined ? null : <View key={l} style={k.kpi} accessible accessibilityLabel={`${l}: ${money(v, cfg)}`}><Text style={k.kLabel}>{l}</Text><Text style={k.kValue} numberOfLines={1} adjustsFontSizeToFit>{money(v, cfg)}</Text>{nota ? <Text style={k.kNote}>{nota}</Text> : null}</View>);

  return (
    <View style={{ gap: 12 }}>
      {fail ? <Text style={s.err}>{fail}</Text> : null}
      {dash ? <>
        <View style={k.hero} accessible accessibilityLabel={`Aportes exigibles: ${money(ap.exigible ?? 0, cfg)}`}>
          <Text style={k.heroLabel}>Aportes exigibles</Text><Text style={k.heroValue} numberOfLines={1} adjustsFontSizeToFit>{money(ap.exigible ?? 0, cfg)}</Text>
          <Text style={k.heroNote}>Operaciones pagadas y entregadas: se liquidan por colaborador con doble validación.</Text>
        </View>
        <View style={k.grid}>
          {kpi('Pendientes de liquidar', ap.pendiente_liquidacion, 'Sin liquidación todavía')}{kpi('En liquidación', ap.en_liquidacion, 'En validación o cobro')}
          {kpi('Liquidados', ap.liquidado, 'Liquidaciones cerradas')}{kpi('Recibidos', ap.recibido, 'Cobros validados')}
          {kpi('Créditos disponibles', ap.saldo_favor_vendedores, 'A favor de colaboradores')}
        </View>
        <Text style={k.section}>Aún no exigibles</Text>
        <View style={k.flow}>
          <View style={k.step}><Text style={k.kLabel}>Estimado</Text><Text style={k.stepValue}>{money(ap.estimado ?? 0, cfg)}</Text><Text style={k.kNote}>Pedidos sin pagar</Text></View>
          <View style={[k.step, k.stepSep]}><Text style={k.kLabel}>Devengado</Text><Text style={k.stepValue}>{money(ap.devengado ?? ap.confirmado ?? 0, cfg)}</Text><Text style={k.kNote}>Pagados, sin entregar</Text></View>
        </View>
      </> : null}
      <Text style={k.section}>Por liquidar</Text>
      {!pend && !fail ? <ActivityIndicator color={C.wine} /> : null}
      {pend?.length === 0 ? <Text style={s.muted}>No hay aportes exigibles pendientes de liquidar.</Text> : null}
      {pend?.length ? <View style={k.list}>{pend.map((p, i) => (
        <View key={p.orden_id} style={[k.item, i > 0 && k.itemSep]} accessible accessibilityLabel={`${p.numero}, ${p.comprador}, aporte exigible ${money(p.aporte, cfg)}`}>
          <View style={{ flex: 1 }}><Text style={k.itemTitle}>{sinCortes(p.numero)}</Text><Text style={k.kNote}>{p.comprador} · total {money(p.total, cfg)}</Text></View>
          <Text style={k.itemValue}>{money(p.aporte, cfg)}</Text>
        </View>))}</View> : null}
    </View>
  );
}

const k = StyleSheet.create({
  hero: { backgroundColor: C.ink, borderRadius: 18, padding: 20, gap: 4, alignItems: 'center' },
  heroLabel: { fontFamily: sans, fontSize: 13, fontWeight: '600', color: 'rgba(255,255,255,0.72)', textAlign: 'center' },
  heroValue: { fontFamily: sans, fontSize: 30, fontWeight: '700', color: '#fff', fontVariant: ['tabular-nums'], textAlign: 'center' },
  heroNote: { fontFamily: sans, fontSize: 13, color: 'rgba(255,255,255,0.72)', lineHeight: 18, textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpi: { flexGrow: 1, flexBasis: '45%', backgroundColor: '#fff', borderRadius: 14, padding: 14, gap: 2, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(41,37,36,0.10)', alignItems: 'center' },
  kLabel: { fontFamily: sans, fontSize: 12, fontWeight: '600', color: C.muted, textAlign: 'center' },
  kValue: { fontFamily: sans, fontSize: 18, fontWeight: '700', color: C.ink, fontVariant: ['tabular-nums'], textAlign: 'center' },
  kNote: { fontFamily: sans, fontSize: 12, color: C.muted, textAlign: 'center' },
  section: { fontFamily: sans, fontSize: 13, fontWeight: '700', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 6 },
  flow: { flexDirection: 'row', backgroundColor: '#fff', borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(41,37,36,0.10)' },
  step: { flex: 1, padding: 14, gap: 2, alignItems: 'center' }, stepSep: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: C.separator },
  stepValue: { fontFamily: sans, fontSize: 16, fontWeight: '700', color: C.ink, fontVariant: ['tabular-nums'], textAlign: 'center' },
  list: { backgroundColor: '#fff', borderRadius: 14, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(41,37,36,0.10)' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 56 },
  itemSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  itemTitle: { fontFamily: sans, fontSize: 15, fontWeight: '600', color: C.ink },
  itemValue: { fontFamily: sans, fontSize: 15, fontWeight: '700', color: C.ink, fontVariant: ['tabular-nums'] },
});

// ---------------- Artículos (listado, filtros, alta/edición, publicar / retirar / desactivar / reactivar) ----------------
function Articulos({ can, ask, guard, must }: Ctx) {
  const router = useRouter();
  const [rows, setRows] = useState<Articulo[] | null>(null);
  const [cats, setCats] = useState<{ id: string; nombre: string }[]>([]);
  const [fail, setFail] = useState('');
  const [texto, setTexto] = useState('');
  const [categoria, setCategoria] = useState('');
  const [estado, setEstadoF] = useState('');
  const [agotados, setAgotados] = useState(false);
  const load = useCallback(async () => {
    try {
      setRows(await must(supabase.from('tienda_articulos').select('id,sku,nombre,precio,aporte_pct,estado,categoria_id,revision_estado,aprobado_at,creado_por_colaborador,contenido_pendiente,tienda_variantes(cantidad,reservada),tienda_imagenes(id,url,principal,orden),vendedor:tienda_vendedores(nombre_comercial)').order('created_at', { ascending: false })) as unknown as Articulo[]);
      setCats(await must(supabase.from('tienda_categorias').select('id,nombre').order('orden').order('nombre')) as { id: string; nombre: string }[]); setFail('');
    } catch (e) { setFail(msg(e)); }
  }, [must]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const setEstado = (a: Articulo, estado: string, confirm?: boolean) => guard(async () => {
    if (confirm) { const r = await ask({ title: 'Desactivar artículo', text: `«${a.nombre}» dejará de mostrarse en la tienda. Las órdenes anteriores se conservan.`, confirm: 'Desactivar', danger: true }); if (!r) return; }
    await must(supabase.from('tienda_articulos').update({ estado }).eq('id', a.id)); await load();
  });
  // DR-UX03: revisión de artículos de colaboradores (publicación inicial con aporte fijado, o cambios de contenido).
  const revisar = (a: Articulo) => guard(async () => {
    const inicial = !a.aprobado_at; const sinAporte = inicial && a.aporte_pct == null;
    const cambios = Object.keys(a.contenido_pendiente ?? {}).map((k) => ({ nombre: 'nombre', descripcion: 'descripción', categoria_id: 'categoría', imagenes: 'imágenes' } as Record<string, string>)[k] ?? k).join(', ');
    const r = await ask({ title: `Revisar · ${a.nombre}`, text: inicial ? 'Publicación inicial solicitada por el colaborador.' : `Cambios propuestos: ${cambios}. La versión aprobada sigue publicada mientras decides.`, confirm: 'Aprobar',
      fields: sinAporte ? [{ key: 'pct', label: can('store_agreements', 'manage') ? 'Aporte solidario (%) · obligatorio' : 'Falta fijar el aporte (permiso de acuerdos)', required: true }] : [] });
    if (!r) return;
    if (sinAporte) await must(supabase.rpc('tienda_articulo_aporte_fijar', { p_articulo: a.id, p_pct: Number(String(r.pct).replace(',', '.')), p_motivo: 'Aporte fijado al aprobar la publicación inicial' }));
    await must(supabase.rpc('tienda_articulo_revisar', { p_id: a.id, p_aprobar: true, p_motivo: null })); await load();
  });
  const rechazar = (a: Articulo) => guard(async () => {
    const r = await ask({ title: `Rechazar · ${a.nombre}`, text: a.aprobado_at ? 'Se descartan los cambios; la versión aprobada sigue publicada.' : 'El artículo vuelve al colaborador para corregirlo.', confirm: 'Rechazar', danger: true,
      fields: [{ key: 'm', label: 'Motivo (lo recibe el colaborador, mínimo 10 caracteres)', required: true, multiline: true }] });
    if (!r) return;
    await must(supabase.rpc('tienda_articulo_revisar', { p_id: a.id, p_aprobar: false, p_motivo: String(r.m) })); await load();
  });
  const visibles = rows ? filtrarArticulos(rows, { texto, categoria, estado, soloAgotados: agotados }) : [];
  const pendientes = (rows ?? []).filter((a) => a.revision_estado === 'pendiente').length;
  return (
    <View style={{ gap: 10 }}>
      {can('store_articles', 'create') ? <Button label="Nuevo artículo" icon="add-circle-outline" onPress={() => router.push('/admin/tienda-articulo')} /> : null}
      <TextInput style={s.input} value={texto} onChangeText={setTexto} placeholder="Buscar por nombre o SKU" placeholderTextColor="#a99a97" accessibilityLabel="Buscar artículos" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {[{ id: '', nombre: 'Todas las categorías' }, ...cats].map((c) => <Pressable key={c.id || 'all'} accessibilityRole="button" accessibilityState={{ selected: categoria === c.id }} onPress={() => setCategoria(c.id)} style={[s.chip, categoria === c.id && s.chipOn]}><Text style={[s.chipText, categoria === c.id && { color: '#fff' }]}>{c.nombre}</Text></Pressable>)}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {[['', 'Todos los estados'], ...Object.entries(ART)].map(([k, l]) => <Pressable key={k || 'all'} accessibilityRole="button" accessibilityState={{ selected: estado === k }} onPress={() => setEstadoF(k)} style={[s.chip, estado === k && s.chipOn]}><Text style={[s.chipText, estado === k && { color: '#fff' }]}>{l}</Text></Pressable>)}
        <Pressable accessibilityRole="button" accessibilityState={{ selected: agotados }} onPress={() => setAgotados((v) => !v)} style={[s.chip, agotados && s.chipOn]}><Text style={[s.chipText, agotados && { color: '#fff' }]}>Solo agotados</Text></Pressable>
      </ScrollView>
      {fail ? <Text style={s.err}>{fail}</Text> : null}
      {pendientes && can('store_articles', 'review') ? <Text style={[s.muted, { color: '#8a5a00' }]}>{pendientes} {pendientes === 1 ? 'artículo de colaborador espera' : 'artículos de colaboradores esperan'} tu revisión.</Text> : null}
      {!rows && !fail ? <ActivityIndicator color={C.wine} /> : null}
      {rows && visibles.length === 0 ? <Text style={s.muted}>No hay artículos con este filtro.</Text> : null}
      {visibles.map((a) => {
        const stock = a.tienda_variantes.reduce((n, v) => n + v.cantidad, 0), res = a.tienda_variantes.reduce((n, v) => n + v.reservada, 0);
        const hayAcciones = (a.revision_estado === 'pendiente' && can('store_articles', 'review'))
          || (can('store_articles', 'publish') && ((a.estado === 'borrador' && !(a.creado_por_colaborador && !a.aprobado_at) && a.aporte_pct != null) || ['publicado', 'agotado'].includes(a.estado)))
          || can('store_articles', 'delete');
        const portada = ([...a.tienda_imagenes].sort((p, q) => Number(!!q.principal) - Number(!!p.principal) || (p.orden ?? 0) - (q.orden ?? 0))[0]?.url) || null;
        return (
          <View key={a.id} style={[s.card, ar.card]}>
            <Pressable accessibilityRole="button" accessibilityLabel={`${a.nombre}, ${ART[a.estado] ?? a.estado}. Ver detalle`} disabled={!(can('store_articles', 'edit') || can('store_articles', 'view'))}
              onPress={() => router.push({ pathname: '/admin/tienda-articulo', params: { id: a.id } })} style={({ pressed }) => [{ gap: 12 }, pressed && { opacity: 0.7 }]}>
              <View style={ar.cab}>
                <View style={ar.foto}>
                  {portada ? <Image source={{ uri: portada }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} /> : <Ionicons name="image-outline" size={24} color={T.muted} />}
                  {a.tienda_imagenes.length > 1 ? <View style={ar.fotoN}><Text style={ar.fotoNTxt}>{a.tienda_imagenes.length}</Text></View> : null}
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text style={ar.nombre} numberOfLines={2}>{a.nombre}</Text>
                  <Text style={ar.sku} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{a.sku}</Text>
                  <Text style={ar.precio}>{money(a.precio)}</Text>
                  {a.vendedor?.nombre_comercial ? <View style={ar.colab}><Ionicons name="storefront-outline" size={13} color={T.muted} /><Text style={ar.colabTxt} numberOfLines={1}>{a.vendedor.nombre_comercial}</Text></View> : null}
                </View>
                <View style={ar.derecha}>
                  <StatusBadge label={ART[a.estado] ?? a.estado} tone={a.estado === 'publicado' ? 'ok' : a.estado === 'desactivado' ? 'bad' : 'neutral'} />
                  <Ionicons name="chevron-forward" size={18} color={T.muted} />
                </View>
              </View>
              {esAgotado(a) || a.revision_estado === 'pendiente' || a.creado_por_colaborador ? <ScrollView horizontal showsHorizontalScrollIndicator={false} style={ar.badgesScroll} contentContainerStyle={ar.badges}>
                {esAgotado(a) ? <StatusBadge label="Agotado" tone="bad" /> : null}
                {a.revision_estado === 'pendiente' ? <StatusBadge label={a.aprobado_at ? 'Cambios en revisión' : 'Pendiente de aprobación'} tone="warn" /> : null}
                {a.creado_por_colaborador ? <StatusBadge label={a.vendedor?.nombre_comercial ? `Subido por ${a.vendedor.nombre_comercial}` : 'Subido por el colaborador'} tone="info" /> : null}
              </ScrollView> : null}
              <View style={ar.cifras}>
                <View style={ar.cifra}><Text style={ar.cifraLabel}>Existencias</Text><Text style={ar.cifraValor}>{stock}</Text>{res ? <Text style={ar.cifraNota}>{res} reservadas</Text> : null}</View>
                <View style={ar.sepV} />
                <View style={ar.cifra}><Text style={ar.cifraLabel}>Disponibles</Text><Text style={ar.cifraValor}>{disponible(a)}</Text></View>
                <View style={ar.sepV} />
                <View style={ar.cifra}><Text style={ar.cifraLabel}>Aporte</Text><Text style={[ar.cifraValor, a.aporte_pct == null && { color: T.warn, fontSize: 14 }]}>{a.aporte_pct != null ? pct(a.aporte_pct) : 'Sin fijar'}</Text></View>
              </View>
            </Pressable>
            {hayAcciones ? <View style={[s.rowEnd, ar.acciones]}>
              {a.revision_estado === 'pendiente' && can('store_articles', 'review') ? <Pressable accessibilityRole="button" onPress={() => void revisar(a)} style={s.btn}><Text style={s.btnText}>Aprobar</Text></Pressable> : null}
              {a.revision_estado === 'pendiente' && can('store_articles', 'review') ? <Pressable accessibilityRole="button" onPress={() => void rechazar(a)} style={s.btnGhost}><Text style={s.btnGhostText}>Rechazar</Text></Pressable> : null}
              {can('store_articles', 'publish') && a.estado === 'borrador' && !(a.creado_por_colaborador && !a.aprobado_at) && a.aporte_pct != null ? <Pressable accessibilityRole="button" onPress={() => void setEstado(a, 'publicado')} style={s.btn}><Text style={s.btnText}>Publicar</Text></Pressable> : null}
              {can('store_articles', 'publish') && ['publicado', 'agotado'].includes(a.estado) ? <Pressable accessibilityRole="button" onPress={() => void setEstado(a, 'borrador')} style={s.btnGhost}><Text style={s.btnGhostText}>Retirar</Text></Pressable> : null}
              {can('store_articles', 'delete') && a.estado !== 'desactivado' ? <Pressable accessibilityRole="button" onPress={() => void setEstado(a, 'desactivado', true)} style={s.btnGhost}><Text style={s.btnGhostText}>Desactivar</Text></Pressable> : null}
              {can('store_articles', 'delete') && a.estado === 'desactivado' ? <Pressable accessibilityRole="button" onPress={() => void setEstado(a, 'borrador')} style={s.btnGhost}><Text style={s.btnGhostText}>Reactivar</Text></Pressable> : null}
            </View> : null}
          </View>);
      })}
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  page: { padding: 16, gap: 14, paddingBottom: 60 },
  tabBar: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(41,37,36,0.12)' },
  tabs: { flexDirection: 'row', gap: 22, paddingHorizontal: 18 },
  tab: { height: 44, justifyContent: 'center', borderBottomWidth: 2.5, borderBottomColor: 'transparent' }, tabOn: { borderBottomColor: C.wine }, tabText: { fontFamily: sans, fontSize: 15.5, color: C.muted, fontWeight: '600' }, tabTextOn: { color: C.ink },
  chip: { paddingHorizontal: 12, height: 32, justifyContent: 'center', borderRadius: 999, backgroundColor: '#fff', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(41,37,36,0.14)' }, chipOn: { backgroundColor: C.ink, borderColor: C.ink }, chipText: { fontFamily: sans, color: C.ink, fontWeight: '500', fontSize: 13 },
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, gap: 4, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(41,37,36,0.10)' },
  h2: { fontFamily: sans, fontSize: 20, fontWeight: '700', color: C.ink }, h3: { fontFamily: sans, fontSize: 15, fontWeight: '700', color: C.ink },
  muted: { fontFamily: sans, fontSize: 13, color: C.muted }, label: { fontFamily: sans, fontSize: 12, fontWeight: '700', color: C.muted, marginTop: 8, marginBottom: 4 },
  err: { fontFamily: sans, color: C.live, fontSize: 13 }, link: { fontFamily: sans, color: C.wine, fontSize: 15, textDecorationLine: 'underline' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }, pill: { fontFamily: sans, fontSize: 12.5, fontWeight: '600', color: C.muted, backgroundColor: '#faf9f9', borderWidth: 1, borderColor: 'rgba(42,29,27,0.14)', paddingHorizontal: 11, paddingVertical: 4, borderRadius: 999, overflow: 'hidden' },
  pillOk: { backgroundColor: '#f2faf5', color: '#1f7a4a', borderColor: 'rgba(31,122,74,0.25)' }, pillBad: { backgroundColor: '#fdf3f2', color: '#b3261e', borderColor: 'rgba(179,38,30,0.25)' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, stat: { width: '48%', flexGrow: 1, backgroundColor: '#fff', borderRadius: 14, padding: 12, gap: 2, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(41,37,36,0.10)' },
  backdrop: { flex: 1, backgroundColor: 'rgba(28,25,23,0.38)', justifyContent: 'center', padding: 20 }, sheetScroll: { flexGrow: 0, maxHeight: '100%', borderRadius: 24, boxShadow: '0 20px 50px rgba(28,25,23,0.25)' }, sheet: { backgroundColor: '#fff', borderRadius: 24, padding: 20, gap: 10 },
  input: { minHeight: 46, borderRadius: 12, backgroundColor: '#fff', paddingHorizontal: 12, fontFamily: sans, fontSize: 16, color: C.ink, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: 'rgba(41,37,36,0.16)' },
  rowEnd2: { flexDirection: 'row', gap: 8 },
  rowEnd: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 8, flexWrap: 'wrap' }, switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  btn: { backgroundColor: C.wine, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10 }, btnText: { color: '#fff', fontWeight: '700', fontFamily: sans },
  btnGhost: { backgroundColor: '#fff', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10, borderWidth: 1, borderColor: 'rgba(41,37,36,0.16)' }, btnGhostText: { color: C.ink, fontWeight: '600', fontFamily: sans },
});

/** Tarjeta de artículo (Administración › Artículos). */
const ar = StyleSheet.create({
  card: { borderRadius: 20, gap: 12, boxShadow: '0 1px 2px rgba(41,37,36,0.04), 0 6px 18px rgba(41,37,36,0.05)' },
  cab: { flexDirection: 'row', alignItems: 'stretch', gap: 12 },
  derecha: { alignItems: 'flex-end', justifyContent: 'space-between', gap: 8 },
  foto: { width: 68, height: 68, borderRadius: 14, backgroundColor: T.ivory, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  fotoN: { position: 'absolute', right: 4, bottom: 4, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: 'rgba(41,37,36,0.72)', alignItems: 'center', justifyContent: 'center' },
  fotoNTxt: { color: '#fff', fontSize: 11, fontWeight: '700', fontFamily: sans },
  nombre: { fontFamily: sans, fontSize: 17, fontWeight: '700', color: '#292524', letterSpacing: -0.2 },
  sku: { fontFamily: sans, fontSize: 12.5, color: '#78716c', fontVariant: ['tabular-nums'] },
  precio: { fontFamily: sans, fontSize: 15, fontWeight: '600', color: T.terracotta, fontVariant: ['tabular-nums'], marginTop: 1 },
  badgesScroll: { marginHorizontal: -16, flexGrow: 0 },
  badges: { flexDirection: 'row', gap: 6, paddingHorizontal: 16 },
  colab: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  colabTxt: { flexShrink: 1, fontFamily: sans, fontSize: 13, fontWeight: '500', color: '#57534e' },
  cifras: { flexDirection: 'row', backgroundColor: T.ivory, borderRadius: 14, paddingVertical: 10 },
  cifra: { flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: 4 },
  cifraLabel: { fontFamily: sans, fontSize: 11.5, fontWeight: '600', color: '#78716c' },
  cifraValor: { fontFamily: sans, fontSize: 17, fontWeight: '700', color: '#292524', fontVariant: ['tabular-nums'] },
  cifraNota: { fontFamily: sans, fontSize: 11, color: T.warn },
  sepV: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: 'rgba(41,37,36,0.12)' },
  acciones: { marginTop: 0, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(41,37,36,0.10)' },
});
