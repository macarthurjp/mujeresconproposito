import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, Stack } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { usePullToRefresh } from '@/components/pull-refresh';
import { ErrorNote, Loading, Screen, tapFeedback, useAsync } from '@/components/ui';
import { C, sans } from '@/constants/theme';
import { api, type TiendaArticulo } from '@/lib/api';
import { loadCart, money, precioConDescuento, useCart } from '@/lib/tienda';

const load = async () => {
  const config = await api.tiendaConfig();
  if (!config || !config.activa) return { config, items: [] as TiendaArticulo[] };
  return { config, items: (await api.tiendaCatalogo()) ?? [] };
};

export default function Tienda() {
  const { data, error, loading, reload } = useAsync(load);
  const pull = usePullToRefresh(reload);
  const cart = useCart();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  useEffect(() => { void loadCart(); }, []);

  const items = useMemo(() => {
    const text = q.trim().toLowerCase();
    return (data?.items ?? []).filter((a) => (!cat || a.categoria_id === cat) && (!text || a.nombre.toLowerCase().includes(text) || a.descripcion.toLowerCase().includes(text)));
  }, [data, q, cat]);
  const count = cart.reduce((n, l) => n + l.cantidad, 0);

  return (
    <>
      <Stack.Screen options={{ headerRight: () => (
        <Pressable accessibilityRole="button" accessibilityLabel={`Carrito, ${count} artículos`} onPress={() => { tapFeedback(); router.push('/tienda/carrito'); }} hitSlop={8}>
          <Ionicons name="bag-outline" size={24} color={C.wine} />
          {count > 0 ? <View style={s.badge}><Text style={s.badgeText}>{count}</Text></View> : null}
        </Pressable>) }} />
      <Screen topInset={false} onRefresh={pull.onRefresh} refreshing={pull.refreshing}>
        <View style={s.page}>
          {loading && !data ? <Loading rows={4} /> : null}
          {error && !data ? <ErrorNote message={error} onRetry={reload} /> : null}
          {data && (!data.config || !data.config.activa) ? (
            <View style={s.empty}><Ionicons name="storefront-outline" size={40} color={C.muted} /><Text style={s.emptyTitle}>La tienda no está disponible por ahora</Text><Text style={s.emptyText}>Vuelve pronto: cada compra apoya a la comunidad.</Text></View>
          ) : null}
          {data?.config?.activa ? (
            <>
              <Text style={s.intro}>Cada compra contribuye al crecimiento de nuestra comunidad.</Text>
              <TextInput value={q} onChangeText={setQ} placeholder="Buscar artículos" placeholderTextColor="#a58e88" style={s.search} accessibilityLabel="Buscar artículos" returnKeyType="search" />
              {data.config.categorias.length ? (
                <View style={s.chips}>
                  {[{ id: null as string | null, nombre: 'Todo' }, ...data.config.categorias].map((c) => (
                    <Pressable key={c.id ?? 'all'} accessibilityRole="button" accessibilityState={{ selected: cat === c.id }} onPress={() => { tapFeedback(); setCat(c.id); }} style={[s.chip, cat === c.id && s.chipOn]}>
                      <Text style={[s.chipText, cat === c.id && { color: '#fff' }]}>{c.nombre}</Text>
                    </Pressable>))}
                </View>) : null}
              {!items.length ? <View style={s.empty}><Text style={s.emptyTitle}>{data.items.length ? 'Sin resultados' : 'Pronto tendremos artículos'}</Text></View> : null}
              <View style={s.grid}>
                {items.map((a) => {
                  const img = a.imagenes.find((i) => i.principal) ?? a.imagenes[0];
                  const final = precioConDescuento(a);
                  return (
                    <Pressable key={a.id} accessibilityRole="button" accessibilityLabel={`${a.nombre}, ${money(final, data.config)}${a.agotado ? ', agotado' : ''}`} onPress={() => { tapFeedback(); router.push({ pathname: '/tienda/[id]', params: { id: a.id } }); }} style={({ pressed }) => [s.card, pressed && { opacity: 0.85 }]}>
                      <View style={s.imgBox}>
                        {img ? <Image source={{ uri: img.url }} style={s.img} contentFit="cover" accessibilityLabel={a.nombre} /> : null}
                        {a.agotado ? <View style={s.sold}><Text style={s.soldText}>Agotado</Text></View> : null}
                      </View>
                      <Text style={s.name} numberOfLines={2}>{a.nombre}</Text>
                      <Text style={s.price}>{money(final, data.config)}{Number(a.descuento_pct) > 0 ? <Text style={s.old}>  {money(a.precio, data.config)}</Text> : null}</Text>
                      <Text style={s.tax}>{Number(a.itbis_pct) > 0 ? '+ ITBIS' : 'Exento de ITBIS'}</Text>
                    </Pressable>);
                })}
              </View>
            </>) : null}
        </View>
      </Screen>
    </>
  );
}

const s = StyleSheet.create({
  page: { paddingHorizontal: 16, gap: 12 },
  intro: { fontFamily: sans, color: C.muted, fontSize: 14, marginHorizontal: 4 },
  search: { height: 46, borderRadius: 14, backgroundColor: '#fff', paddingHorizontal: 14, fontFamily: sans, fontSize: 16, color: C.ink, borderWidth: 1, borderColor: 'rgba(63,38,35,0.08)' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: C.fill },
  chipOn: { backgroundColor: C.wine },
  chipText: { fontFamily: sans, color: C.wine, fontWeight: '600', fontSize: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  card: { width: '48%', flexGrow: 1, backgroundColor: '#fff', borderRadius: 18, padding: 10, gap: 4, boxShadow: '0 1px 2px rgba(63,38,35,0.04), 0 8px 24px rgba(63,38,35,0.06)' },
  imgBox: { aspectRatio: 1, borderRadius: 12, overflow: 'hidden', backgroundColor: C.sand },
  img: { width: '100%', height: '100%' },
  sold: { position: 'absolute', top: 8, left: 8, backgroundColor: C.ink, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  soldText: { color: '#fff', fontFamily: sans, fontSize: 12, fontWeight: '700' },
  name: { fontFamily: sans, fontSize: 15, fontWeight: '600', color: C.ink, marginTop: 4 },
  price: { fontFamily: sans, fontSize: 15, fontWeight: '700', color: C.wine },
  old: { fontWeight: '400', color: C.muted, textDecorationLine: 'line-through', fontSize: 12 },
  tax: { fontFamily: sans, fontSize: 11, color: C.muted },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 40 },
  emptyTitle: { fontFamily: sans, fontSize: 17, fontWeight: '600', color: C.ink, textAlign: 'center' },
  emptyText: { fontFamily: sans, color: C.muted, textAlign: 'center' },
  badge: { position: 'absolute', top: -6, right: -8, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.wine, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
});
