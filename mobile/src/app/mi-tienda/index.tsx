import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { CuentaAcceso } from '@/components/acceso-biometrico';
import { FadeIn, PressScale } from '@/components/glass';
import { Fila, m, Nota, Pill } from '@/components/mi-tienda-ui';
import { EmptyState, ESCALA, Metric, R, SectionHeader, Surface, T, type } from '@/components/tienda-ds';
import { Segmentado } from '@/components/tienda-form';
import { Button } from '@/components/ui';
import { C } from '@/constants/theme';
import { AvisoContenido } from '@/components/aviso-tienda';
import { destinoAviso, estructurarAviso, horaAviso, tiendaKind, type DestinoAviso, type DestinoCaso } from '@/lib/avisos-tienda';
import { procesarAvisos } from '@/lib/avisos-cola';
import { supabase } from '@/lib/supabase';
import { paisTexto, pct } from '@/lib/tienda-form';
import { canAdmin } from '@/lib/admin';
import { useAdmin } from '@/lib/use-admin';
import { money } from '@/lib/tienda-pure';

type Perfil = { id: string; codigo: string; nombre_comercial: string; pais: string | null; activo: boolean; aporte_modo: string; aporte_pct: number | null };
type Resumen = Record<string, number> & { acuerdo?: { modo: string; pct: number | null } };
type Invitacion = { id: string; colaborador: string; codigo: string; expira_at: string; vigente: boolean };
type Aviso = { id: string; titulo: string; cuerpo: string; fecha: string; leida: boolean; evento?: string | null; orden_id?: string | null; liquidacion_id?: string | null; destino?: DestinoCaso };

const PERIODOS: [string, string][] = [['mes', 'Mes'], ['trimestre', '3 meses'], ['anio', 'Año'], ['todo', 'Todo']];
function desdeDe(p: string) {
  const h = new Date(); const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  if (p === 'mes') return iso(new Date(h.getFullYear(), h.getMonth(), 1));
  if (p === 'trimestre') return iso(new Date(h.getFullYear(), h.getMonth() - 2, 1));
  if (p === 'anio') return `${h.getFullYear()}-01-01`;
  return null;
}

export default function MiTienda() {
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  // Tarjetas de pendientes con el mismo ancho exacto (medido), también en iPhone SE.
  const [filaW, setFilaW] = useState(0);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null); const avisosY = useRef(0);
  // Con tamaños de texto de accesibilidad las tarjetas se apilan (patrón iOS) en lugar de partir palabras.
  const { fontScale } = useWindowDimensions();
  const apilar = fontScale > 1.4;
  const [inv, setInv] = useState<Invitacion | null>(null);
  const [sinAcceso, setSinAcceso] = useState(false);
  const [res, setRes] = useState<Resumen | null>(null);
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const [periodo, setPeriodo] = useState('mes');
  const [cargando, setCargando] = useState(true);
  const [aceptando, setAceptando] = useState(false);
  const { access } = useAdmin();
  // Misma regla que el panel de administración para mostrar «Tienda Solidaria».
  const esAdminTienda = !!access && (canAdmin(access, 'store_articles', 'view') || canAdmin(access, 'store_orders', 'view') || canAdmin(access, 'store_finance', 'view') || canAdmin(access, 'store_finance', 'contributions'));

  const cargar = useCallback(async (p = periodo) => {
    const pf = await supabase.rpc('tienda_portal_perfil');
    if (pf.error || !pf.data) {
      setPerfil(null);
      const i = await supabase.rpc('tienda_colab_mi_invitacion');
      setInv((i.data as Invitacion | null) ?? null); setSinAcceso(!i.data); setCargando(false); return;
    }
    setPerfil(pf.data as Perfil); setInv(null); setSinAcceso(false);
    const [r, a] = await Promise.all([supabase.rpc('tienda_portal_resumen', { p_desde: desdeDe(p), p_hasta: null }), supabase.rpc('tienda_mis_avisos', { p_limite: 20 })]);
    setRes((r.data as Resumen) ?? null); setAvisos((a.data as Aviso[]) ?? []); setCargando(false);
  }, [periodo]);
  useFocusEffect(useCallback(() => { void cargar(); }, [cargar]));
  const abrirAviso = (a: Aviso, dest: DestinoAviso | null) => {
    if (!a.leida) {
      setAvisos((xs) => xs.map((x) => (x.id === a.id ? { ...x, leida: true } : x)));
      void supabase.rpc('tienda_mis_avisos_leer', { p_id: a.id });
    }
    if (dest) router.push(dest.href as Href);
  };

  const aceptar = async () => {
    if (!inv || aceptando) return; setAceptando(true);
    const { data, error } = await supabase.rpc('tienda_colab_aceptar', { p_invitacion: inv.id });
    setAceptando(false);
    if (error) return Alert.alert('No se pudo aceptar', error.message);
    const r = data as { bloqueada?: boolean; mensaje?: string } | null;
    if (r?.bloqueada) { Alert.alert('Invitación en revisión', r.mensaje ?? 'MCP930 revisará el caso y te avisará.'); return void cargar(); }
    await supabase.auth.refreshSession().catch(() => null);
    void procesarAvisos();
    Alert.alert('¡Bienvenida!', 'Tu cuenta ya gestiona Mi Tienda Solidaria.'); void cargar();
  };

  if (cargando) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.wine} /></View>;
  if (!perfil) return (
    <ScrollView contentContainerStyle={m.page}>
      {inv ? <View style={m.card}>
        <Text style={m.h2}>Invitación de MCP930</Text>
        <Text style={m.muted}>MCP930 te invita a gestionar <Text style={{ fontWeight: '700', color: C.ink }}>{inv.colaborador}</Text> ({inv.codigo}) en Mi Tienda Solidaria.</Text>
        <Text style={m.muted}>{inv.vigente ? `Válida hasta el ${new Date(inv.expira_at).toLocaleDateString('es-DO', { dateStyle: 'medium' })}. Solo se puede usar una vez.` : 'Esta invitación caducó. Pide a MCP930 una nueva.'}</Text>
        <Nota>Verás solo tus artículos, pedidos, ventas, aportes y perfil. El impuesto de tu país y el aporte solidario los fija MCP930 en tu acuerdo.</Nota>
        {inv.vigente ? <Button label={aceptando ? 'Aceptando…' : 'Aceptar y entrar'} icon="checkmark-circle-outline" onPress={() => void aceptar()} /> : null}
      </View> : null}
      {/* Sin perfil de colaborador: nunca un callejón sin salida. Cuentas de administración → su panel; resto → volver o cambiar de cuenta. */}
      {sinAcceso ? (esAdminTienda ? <View style={m.vacio}>
          <Text style={m.vacioTit}>Esta es una cuenta de administración</Text>
          <Text style={[m.muted, { textAlign: 'center' }]}>Mi Tienda Solidaria es el espacio de los colaboradores. Tu cuenta gestiona la tienda desde la administración.</Text>
        </View> : <View style={m.vacio}>
          <Text style={m.vacioTit}>Sin acceso a Mi Tienda Solidaria</Text>
          <Text style={[m.muted, { textAlign: 'center' }]}>Esta cuenta no está vinculada a ningún colaborador con acceso activo. Si MCP930 te invitó, entra con el correo invitado; si tu acceso fue suspendido, contacta con MCP930.</Text>
        </View>) : null}
      {sinAcceso ? <View style={{ gap: 10 }}>
        {esAdminTienda ? <Button label="Abrir la administración de la tienda" icon="briefcase-outline" onPress={() => router.push('/admin/tienda' as Href)} /> : null}
        <Button label="Volver a la tienda" icon="bag-handle-outline" variant={esAdminTienda ? 'ghost' : undefined} onPress={() => (router.canGoBack() ? router.back() : router.replace('/tienda' as Href))} />
      </View> : null}
      {access ? <CuentaAcceso email={access.email} conAcceso={!sinAcceso} /> : null}
    </ScrollView>
  );

  const r = res ?? {} as Resumen; const ac = r.acuerdo;
  const noLeidos = avisos.filter((a) => !a.leida).length;
  const iniciales = perfil.nombre_comercial.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');
  const pendPago = r.pendientes_pago ?? 0, pendEntrega = r.pendientes_entrega ?? 0;
  const nTodo = [pendPago, pendEntrega, noLeidos].filter(Boolean).length;
  const celda = apilar ? { width: '100%' as const } : filaW && nTodo ? { width: (filaW - 10 * (nTodo - 1)) / nTodo } : d.todoCell;
  return (
    <ScrollView ref={scrollRef} style={{ backgroundColor: T.ivory }} contentContainerStyle={m.page} refreshControl={<RefreshControl refreshing={false} onRefresh={() => void cargar()} tintColor={T.terracotta} />}>
      <FadeIn style={d.identity}>
        <View style={d.avatar}><Text style={d.avatarText} maxFontSizeMultiplier={ESCALA.barra}>{iniciales || 'MT'}</Text></View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={m.h2} accessibilityRole="header" maxFontSizeMultiplier={ESCALA.titulo}>{perfil.nombre_comercial}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <Text style={type.footnote}>{perfil.codigo} · {paisTexto(perfil.pais)}</Text>
            <Pill label={perfil.activo ? 'Colaborador activo' : 'Inactivo en la tienda'} tono={perfil.activo ? 'ok' : ''} />
          </View>
        </View>
      </FadeIn>

      {pendPago || pendEntrega || noLeidos ? (
        <View style={[d.todo, apilar && { flexDirection: 'column' }]} onLayout={(e) => setFilaW(e.nativeEvent.layout.width)}>
          {pendPago ? <View style={celda}><Pendiente n={pendPago} label={pendPago === 1 ? 'Pago por recibir' : 'Pagos por recibir'} icon="card-outline" tint="#b26a00"
            a11y={`${pendPago} pedidos con el pago por recibir`} onPress={() => router.push('/mi-tienda/pedidos' as Href)} /></View> : null}
          {pendEntrega ? <View style={celda}><Pendiente n={pendEntrega} label="Por entregar" icon="cube-outline" tint="#2f6f9f"
            a11y={`${pendEntrega} pedidos pendientes de entrega`} onPress={() => router.push('/mi-tienda/pedidos' as Href)} /></View> : null}
          {noLeidos ? <View style={celda}><Pendiente n={noLeidos} label={noLeidos === 1 ? 'Aviso nuevo' : 'Avisos nuevos'} icon="notifications" tint={T.terracotta}
            a11y={`${noLeidos} avisos nuevos. Ver avisos`} onPress={() => scrollRef.current?.scrollTo({ y: Math.max(avisosY.current - 12, 0), animated: true })} /></View> : null}
        </View>) : null}

      <SectionHeader title="Actividad" />
      <Segmentado opciones={PERIODOS} value={periodo} onChange={(p) => { setPeriodo(p); void cargar(p); }} />
      <View style={m.kpis}>
        <Metric hero label="Ventas completadas" value={money(r.ventas_completadas ?? 0)} hint="Pagadas y entregadas en el período" />
        <Metric label="Ventas pagadas" value={money(r.ventas_pagadas ?? 0)} />
        <Metric label="Pedidos recibidos" value={String(r.pedidos_recibidos ?? 0)} />
        <Metric label="Artículos activos" value={String(r.articulos_activos ?? 0)} />
        <Metric label="Pendientes de entrega" value={String(pendEntrega)} tone={pendEntrega ? 'warn' : undefined} />
      </View>

      <SectionHeader title="Aporte solidario" action="Ver detalle" onAction={() => router.push('/mi-tienda/aportes' as Href)} />
      <Surface style={{ gap: 12 }}>
        <View style={d.apRow}>
          <View style={{ flex: 1 }}><Text style={type.footnote}>Generado</Text><Text style={d.apVal}>{money(r.aporte_generado ?? 0)}</Text></View>
          <View style={{ flex: 1 }}><Text style={type.footnote}>Recibido por MCP930</Text><Text style={[d.apVal, { color: T.ok }]}>{money(r.aporte_recibido ?? 0)}</Text></View>
        </View>
        <View style={d.apPendCentro} accessible accessibilityLabel={`Aporte pendiente, todas las fechas: ${money(r.aporte_pendiente ?? 0)}`}><Text style={[type.callout, { textAlign: 'center' }]}>Pendiente (todas las fechas)</Text><Text style={[d.apVal, { fontSize: 20, textAlign: 'center' }]}>{money(r.aporte_pendiente ?? 0)}</Text></View>
        <Text style={type.footnote}>{ac?.modo === 'general' ? `Tu acuerdo: aporte solidario general del ${pct(ac.pct ?? 0)} sobre la venta neta (sin impuestos) de todos tus artículos.` : 'Tu acuerdo: aporte solidario definido por MCP930 en cada artículo.'} Los cambios se notifican y solo afectan a pedidos nuevos.</Text>
      </Surface>

      <SectionHeader title="Gestión" />
      <View style={m.group}>
        <Fila icon="pricetags-outline" titulo="Mis artículos" sub="Crear, editar, existencias y publicación" onPress={() => router.push('/mi-tienda/articulos' as Href)} />
        <View style={m.sep} /><Fila icon="receipt-outline" titulo="Pedidos y ventas" sub="Tu parte de cada pedido" onPress={() => router.push('/mi-tienda/pedidos' as Href)} />
        <View style={m.sep} /><Fila icon="heart-outline" titulo="Aportes y liquidaciones" sub="Informa pagos con su justificante" onPress={() => router.push('/mi-tienda/aportes' as Href)} />
        <View style={m.sep} /><Fila icon="person-circle-outline" titulo="Perfil y acuerdo" sub="Datos comerciales, de pago y acceso" onPress={() => router.push('/mi-tienda/perfil' as Href)} />
      </View>

      <View onLayout={(e) => { avisosY.current = e.nativeEvent.layout.y; }} />
      <SectionHeader title={noLeidos ? `Avisos · ${noLeidos} nuevos` : 'Avisos'} action={noLeidos ? 'Marcar leídos' : undefined} onAction={noLeidos ? () => { void supabase.rpc('tienda_mis_avisos_leer', { p_id: null }).then(() => cargar()); } : undefined} />
      {avisos.length ? <View style={m.group}>{avisos.slice(0, 6).map((a, i) => {
        const k = tiendaKind(a); const e = estructurarAviso(a.titulo, a.cuerpo); const dest = destinoAviso(a, e);
        return (
          <View key={a.id}>{i > 0 ? <View style={[m.sep, { marginLeft: 64 }]} /> : null}
            <Pressable accessibilityRole={dest ? 'button' : undefined} accessibilityLabel={`${a.leida ? '' : 'Nuevo. '}${a.titulo}. ${a.cuerpo}. ${horaAviso(a.fecha)}`}
              accessibilityHint={dest ? dest.label : undefined} onPress={() => abrirAviso(a, dest)}
              style={({ pressed }) => [d.aviso, pressed && { backgroundColor: T.ivory }]}>
              <View style={[d.avisoIcon, { backgroundColor: k.tint }]}>
                <Ionicons name={k.icon} size={18} color="#fff" />
                {!a.leida ? <View style={d.unread} /> : null}
              </View>
              <AvisoContenido e={e} fecha={a.fecha} leida={a.leida} accion={dest?.label} />
            </Pressable></View>);
      })}</View> : <EmptyState icon="notifications-outline" title="Sin avisos por ahora" text="Aquí verás aprobaciones, pedidos y cambios de tu acuerdo." />}
      <SectionHeader title="Cuenta" />
      {access ? <CuentaAcceso email={access.email} /> : null}
    </ScrollView>
  );
}

/** 2026-12-18 · Tarjeta de pendiente (pagos, entregas, avisos): icono en círculo de color, número grande y flecha, sin la franja lateral. */
function Pendiente({ n, label, icon, tint, a11y, onPress }: { n: number; label: string; icon: keyof typeof Ionicons.glyphMap; tint: string; a11y: string; onPress: () => void }) {
  return (
    <PressScale style={d.todoCard} accessibilityLabel={a11y} onPress={onPress}>
      <View style={d.todoTop}>
        <View style={[d.todoIcon, { backgroundColor: tint }]}><Ionicons name={icon} size={17} color="#fff" /></View>
        <Ionicons name="chevron-forward" size={16} color={T.muted} />
      </View>
      <Text style={d.todoNum} maxFontSizeMultiplier={ESCALA.titulo}>{n}</Text>
      <Text style={d.todoLabel} numberOfLines={2} maxFontSizeMultiplier={ESCALA.titulo}>{label}</Text>
    </PressScale>
  );
}

const d = StyleSheet.create({
  identity: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: { width: 56, height: 56, borderRadius: 18, backgroundColor: T.terracotta, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: T.white, fontSize: 20, fontWeight: '700', letterSpacing: 0.5 },
  todo: { flexDirection: 'row', gap: 10 },
  // Celdas del mismo ancho (también en iPhone SE); la tarjeta ocupa toda la celda para que las tres midan igual.
  todoCell: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  todoCard: { flexGrow: 1, minHeight: 112, backgroundColor: T.white, borderRadius: 22, padding: 14, gap: 2,
    shadowColor: '#3a2a26', shadowOpacity: 0.07, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 2 },
  todoTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  todoIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  todoNum: { fontSize: 30, fontWeight: '700', color: T.charcoal, letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
  todoLabel: { fontSize: 13, fontWeight: '600', color: T.muted },
  apRow: { flexDirection: 'row', gap: 12 },
  apVal: { fontSize: 17, fontWeight: '700', color: T.charcoal, fontVariant: ['tabular-nums'], marginTop: 2 },
  // Pendiente del aporte: etiqueta e importe centrados uno sobre otro (con flexWrap en columna se desplazaban a la izquierda).
  apPendCentro: { alignItems: 'center', justifyContent: 'center', gap: 2, backgroundColor: T.ivory, borderRadius: R.sm, paddingVertical: 14, paddingHorizontal: 12 },
  aviso: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  avisoIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  unread: { position: 'absolute', top: -3, right: -3, width: 11, height: 11, borderRadius: 6, backgroundColor: T.terracotta, borderWidth: 2, borderColor: T.white },
});
