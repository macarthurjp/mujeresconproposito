import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AdminGestureRow } from '@/components/admin-gesture-row';
import { tapFeedback } from '@/components/ui';
import { SegmentRail } from '@/components/tienda-ds';
import { C, sans } from '@/constants/theme';
import { clearInbox, markAllSeen, removeNotification, useInbox, type InboxItem, type InboxKind } from '@/lib/notification-inbox';
import { AvisoContenido } from '@/components/aviso-tienda';
import { destinoAviso, estructurarAviso, tiendaKind } from '@/lib/avisos-tienda';
import { canAdmin } from '@/lib/admin';
import { useAdmin } from '@/lib/use-admin';
import { supabase } from '@/lib/supabase';

// Avisos de la Tienda Solidaria de la cuenta con sesión (misma cola del servidor que la web: «Mis avisos» / Mi Tienda Solidaria).
type AvisoTienda = { id: string; titulo: string; cuerpo: string; fecha: string; leida: boolean; evento?: string; prioridad?: string; vendedor_id?: string | null; orden_id?: string | null; liquidacion_id?: string | null };

const KIND: Record<InboxKind, { icon: keyof typeof Ionicons.glyphMap; tint: string; label: string }> = {
  broadcast: { icon: 'megaphone', tint: '#a44840', label: 'Aviso' },
  meeting: { icon: 'videocam', tint: '#2f5f9e', label: 'Reunión' },
  content: { icon: 'sparkles', tint: '#b8864a', label: 'Nuevo' },
  birthday: { icon: 'gift', tint: '#b5617a', label: 'Cumpleaños' },
  other: { icon: 'notifications', tint: '#57534e', label: 'Aviso' },
};
// New content: say which kind (book / play / star) instead of a generic "Nuevo".
const CONTENT_KIND: Record<string, { icon: keyof typeof Ionicons.glyphMap; tint: string; label: string }> = {
  devocional: { icon: 'book', tint: '#b8864a', label: 'Devocional' },
  video: { icon: 'play', tint: '#b3261e', label: 'Video' },
  destacada: { icon: 'star', tint: '#c08a3e', label: 'Evento' },
};
const kindOf = (item: InboxItem) => (item.kind === 'content' && typeof item.data.tipo === 'string' && CONTENT_KIND[item.data.tipo]) || KIND[item.kind];

const DAY = 24 * 60 * 60 * 1000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

function sectionOf(date: number, now = new Date()) {
  const today = startOfDay(now);
  if (date >= today) return 'Hoy';
  if (date >= today - DAY) return 'Ayer';
  if (date >= today - 6 * DAY) return 'Esta semana';
  return 'Anteriores';
}

function timeLabel(date: number) {
  const diff = Date.now() - date;
  if (diff < 60_000) return 'ahora';
  if (diff < 60 * 60_000) return `hace ${Math.floor(diff / 60_000)} min`;
  const d = new Date(date);
  const hm = d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
  const section = sectionOf(date);
  if (section === 'Hoy') return hm;
  if (section === 'Ayer') return `ayer ${hm}`;
  if (section === 'Esta semana') return `${d.toLocaleDateString('es', { weekday: 'short' })} ${hm}`;
  return d.toLocaleDateString('es', { day: 'numeric', month: 'short' });
}

/** Where tapping an inbox item goes. Old meeting links are not reopened: the agenda shows the current one. */
function destination(item: InboxItem): (() => void) | null {
  const ruta = typeof item.data.ruta === 'string' ? item.data.ruta : null;
  if (item.kind === 'content' && ruta?.startsWith('/')) return () => router.push(ruta as never);
  if (item.kind === 'meeting') return () => router.push('/(tabs)/eventos');
  if (item.kind === 'birthday') return () => router.push('/(tabs)');
  return null;
}

// The coloured icon already says what it is: drop a leading emoji from the push title.
const cleanTitle = (title: string) => title.replace(/^(?:\p{Extended_Pictographic}\uFE0F?\s*)+/u, '').trim();
const imageOf = (item: InboxItem) => (typeof item.data.imagen === 'string' && /^https:\/\//.test(item.data.imagen) ? item.data.imagen : null);

function InboxRow({ item, unread }: { item: InboxItem; unread: boolean }) {
  const kind = kindOf(item);
  const go = destination(item);
  const title = cleanTitle(item.title);
  const image = imageOf(item);
  const notice = item.kind === 'broadcast';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${unread ? 'Nueva. ' : ''}${kind.label}: ${title}. ${item.body}`}
      onPress={() => { tapFeedback(); if (go) go(); }}
      style={({ pressed }) => [s.row, unread && s.rowUnread, pressed && { backgroundColor: C.sand }]}>
      <View style={[s.icon, { backgroundColor: kind.tint }]}><Ionicons name={kind.icon} size={18} color="#fff" /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={s.rowTop}>
          {unread ? <View style={s.dot} accessibilityElementsHidden /> : null}
          <Text style={[s.kind, { color: notice ? C.wine : C.muted }]} numberOfLines={1}>{kind.label}</Text>
          <Text style={s.time}>{timeLabel(item.date)}</Text>
        </View>
        <View style={s.content}>
          <View style={{ flex: 1, minWidth: 0 }}>
            {title ? <Text style={[s.title, unread && { fontWeight: '700' }]}>{title}</Text> : null}
            {item.body ? <Text style={[s.body, !unread && s.bodyRead]}>{item.body}</Text> : null}
          </View>
          {image ? <Image source={{ uri: image }} style={s.thumb} contentFit="cover" transition={150} accessibilityIgnoresInvertColors /> : null}
        </View>
      </View>
      {go && !image ? <Ionicons name="chevron-forward" size={16} color="rgba(41,37,36,0.3)" style={{ alignSelf: 'center' }} /> : null}
    </Pressable>
  );
}

export default function Notificaciones() {
  const insets = useSafeAreaInsets();
  const items = useInbox();
  const [refreshing, setRefreshing] = useState(false);
  // Items that were unread when the screen opened keep their dot during this visit.
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [tienda, setTienda] = useState<AvisoTienda[]>([]);
  const { access } = useAdmin();
  const adminTienda = !!access && (canAdmin(access, 'store_orders', 'view') || canAdmin(access, 'store_finance', 'view') || canAdmin(access, 'store_articles', 'view'));
  // Administración → panel de la tienda; colaborador → su pedido, aportes o artículos en Mi Tienda Solidaria.
  const destinoTienda = (a: AvisoTienda) => adminTienda
    ? (a.vendedor_id || a.orden_id || a.liquidacion_id ? { label: 'Abrir en la administración', href: '/admin/tienda' } : null)
    : destinoAviso(a, estructurarAviso(a.titulo, a.cuerpo));
  const [filtro, setFiltro] = useState<'todas'|'tienda'|'comunidad'>('todas');
  const cargarTienda = useCallback(async () => {
    const { data: sess } = await supabase.auth.getSession();
    if (!sess.session) { setTienda([]); return; }
    const r = await supabase.rpc('tienda_mis_avisos', { p_limite: 30 });
    setTienda(r.error ? [] : ((r.data as AvisoTienda[]) ?? []));
  }, []);

  useFocusEffect(useCallback(() => {
    let active = true;
    markAllSeen().then((ids) => { if (active && ids.length) setFresh((prev) => new Set([...prev, ...ids])); }).catch(() => {});
    void cargarTienda();
    return () => { active = false; };
  }, [cargarTienda]));

  const confirmClear = () => {
    if (!items.length) return;
    Alert.alert('Borrar notificaciones', 'Se borrarán todas las notificaciones de este teléfono.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Borrar todo', style: 'destructive', onPress: () => { void clearInbox(); } },
    ]);
  };

  const itemsFiltrados = filtro === 'tienda' ? [] : items;
  const mostrarTienda = filtro !== 'comunidad';
  const sections = ['Hoy', 'Ayer', 'Esta semana', 'Anteriores']
    .map((title) => ({ title, data: itemsFiltrados.filter((i) => sectionOf(i.date) === title) }))
    .filter((section) => section.data.length);

  return (
    <>
      <Stack.Screen options={{
        headerRight: items.length ? () => (
          <Pressable accessibilityRole="button" hitSlop={10} onPress={confirmClear}>
            <Text style={s.headerAction}>Borrar</Text>
          </Pressable>
        ) : undefined,
      }} />
      <ScrollView
        style={{ flex: 1, backgroundColor: C.bg }}
        contentContainerStyle={[s.page, { paddingBottom: insets.bottom + 40 }, !items.length && { flexGrow: 1 }]}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={C.wine} colors={[C.wine]} onRefresh={async () => { setRefreshing(true); const [ids] = await Promise.all([markAllSeen().catch(() => [] as string[]), cargarTienda()]); if (ids.length) setFresh((prev) => new Set([...prev, ...ids])); setRefreshing(false); }} />}>
        <SegmentRail style={{ marginHorizontal: -16, marginBottom: 14 }} value={filtro} onChange={(k) => k && setFiltro(k as typeof filtro)}
          items={[{ id: 'todas', label: 'Todas' }, { id: 'tienda', label: 'Tienda Solidaria' }, { id: 'comunidad', label: 'Comunidad' }]} />
        {mostrarTienda && tienda.length ? (
          <View style={{ marginBottom: 22 }}>
            <Text style={s.sectionTitle}>Tienda Solidaria</Text>
            <View style={s.card}>
              {tienda.slice(0, 10).map((a, i) => (
                <View key={a.id}>
                  {i > 0 ? <View style={s.sep} /> : null}
                  <Pressable accessibilityRole="button" accessibilityLabel={`${a.leida ? '' : 'Nuevo. '}${a.prioridad==='alta'?'Prioridad alta. ':''}Tienda Solidaria: ${a.titulo}. ${a.cuerpo}`}
                    onPress={() => { tapFeedback(); if (!a.leida) void supabase.rpc('tienda_mis_avisos_leer', { p_id: a.id }).then(() => cargarTienda()); const go = destinoTienda(a); if (go) router.push(go.href as never); }}
                    style={({ pressed }) => [s.row, !a.leida && s.rowUnread, pressed && { backgroundColor: C.sand }]}>
                    <View style={[s.icon, { backgroundColor: tiendaKind(a).tint }]}><Ionicons name={tiendaKind(a).icon} size={18} color="#fff" />{!a.leida ? <View style={s.unreadBadge} /> : null}</View>
                    <AvisoContenido e={estructurarAviso(a.titulo, a.cuerpo)} fecha={a.fecha} leida={a.leida} encabezado="Tienda Solidaria" accion={destinoTienda(a)?.label} />
                  </Pressable>
                </View>
              ))}
            </View>
          </View>
        ) : null}
        {itemsFiltrados.length ? sections.map((section) => (
          <View key={section.title} style={{ marginBottom: 22 }}>
            <Text style={s.sectionTitle}>{section.title}</Text>
            <View style={s.card}>
              {section.data.map((item, i) => (
                <View key={item.id}>
                  {i > 0 ? <View style={s.sep} /> : null}
                  <AdminGestureRow onDelete={() => { void removeNotification(item.id); }}>
                    <InboxRow item={item} unread={fresh.has(item.id)} />
                  </AdminGestureRow>
                </View>
              ))}
            </View>
          </View>
        )) : (mostrarTienda && tienda.length) ? null : (
          <View style={s.empty}>
            <View style={s.emptyIcon}><Ionicons name="notifications-outline" size={30} color={C.wine} /></View>
            <Text style={s.emptyTitle}>Sin notificaciones</Text>
            <Text style={s.emptyText}>Aquí verás los avisos de la comunidad, las reuniones y el contenido nuevo que lleguen a este teléfono.</Text>
            <Pressable accessibilityRole="button" onPress={() => { tapFeedback(); router.push('/(tabs)/mas'); }} style={s.emptyLink}>
              <Text style={s.emptyLinkText}>Ajustes de avisos</Text>
              <Ionicons name="chevron-forward" size={14} color={C.wine} />
            </Pressable>
          </View>
        )}
        {items.length ? <Text style={s.footer}>Desliza a la izquierda para borrar una. Se guardan en este teléfono durante 90 días.</Text> : null}
      </ScrollView>
    </>
  );
}

const s = StyleSheet.create({
  page: { padding: 16 },
  headerAction: { fontFamily: sans, fontSize: 17, color: C.wine },
  sectionTitle: { fontFamily: sans, fontSize: 13, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.4, marginLeft: 16, marginBottom: 7 },
  card: { backgroundColor: C.card, borderRadius: 16, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(41,37,36,0.08)' },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: C.separator, marginLeft: 64 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 16, paddingVertical: 14, backgroundColor: C.card },
  rowUnread: { backgroundColor: '#fdfcfb' },
  bodyRead: { color: C.muted },
  bodyTotal: { fontWeight: '700', color: C.ink },
  content: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: 2 },
  thumb: { width: 56, height: 56, borderRadius: 12, backgroundColor: C.sand, marginTop: 2 },
  unreadBadge: { position: 'absolute', top: -3, right: -3, width: 11, height: 11, borderRadius: 6, backgroundColor: C.wine, borderWidth: 2, borderColor: '#fff' },
  icon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  kind: { flex: 1, fontFamily: sans, fontSize: 12, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.3 },
  time: { fontFamily: sans, fontSize: 13, color: C.muted },
  title: { fontFamily: sans, fontSize: 16, fontWeight: '600', color: C.ink, letterSpacing: -0.2, marginTop: 2 },
  body: { fontFamily: sans, fontSize: 15, lineHeight: 20, color: '#57534e', marginTop: 2 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.wine },
  footer: { fontFamily: sans, fontSize: 13, color: C.muted, textAlign: 'center', marginTop: 4, paddingHorizontal: 24 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, paddingBottom: 80 },
  emptyIcon: { width: 68, height: 68, borderRadius: 34, backgroundColor: C.blush, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  emptyTitle: { fontFamily: sans, fontSize: 20, fontWeight: '700', color: C.ink, letterSpacing: -0.4 },
  emptyText: { fontFamily: sans, fontSize: 15, lineHeight: 21, color: C.muted, textAlign: 'center', marginTop: 6 },
  emptyLink: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 16, padding: 6 },
  emptyLinkText: { fontFamily: sans, fontSize: 15, fontWeight: '600', color: C.wine },
});
