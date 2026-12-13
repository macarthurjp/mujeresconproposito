import { router, Stack } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccountButton, BrandTitle, ESCALA, ShareButton, CartButton, HomeButton, StoreImage, EmptyState, PickerSheet, R, S, SearchField, SegmentRail, StoreButton, T, type, type Seg } from '@/components/tienda-ds';
import { ErrorNote, Loading, tapFeedback, useAsync } from '@/components/ui';
import { api, type TiendaArticulo, type TiendaConfigPublica } from '@/lib/api';
import { fechaDescuento, loadCart, money, precioConDescuento, textoBusqueda, useCart } from '@/lib/tienda';
import { useAdmin } from '@/lib/use-admin';
import { compartirTienda } from '@/lib/compartir-tienda';

const load = async () => {
  const config = await api.tiendaConfig();
  if (!config || !config.activa) return { config, items: [] as TiendaArticulo[] };
  return { config, items: (await api.tiendaCatalogo()) ?? [] };
};
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function ProductCard({ a, config, width }: { a: TiendaArticulo; config: TiendaConfigPublica; width: number }) {
  const img = a.imagenes.find((i) => i.principal) ?? a.imagenes[0];
  const final = precioConDescuento(a);
  const desc = Number(a.descuento_pct) > 0;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${a.nombre}${a.vendedor?.nombre ? `, de ${a.vendedor.nombre}` : ''}, ${money(final, config)}${desc ? `, antes ${money(a.precio, config)}${a.descuento_hasta ? `, oferta hasta el ${fechaDescuento(a.descuento_hasta)}` : ''}` : ''}${a.agotado ? ', agotado' : ''}`}
      onPress={() => { tapFeedback(); router.push({ pathname: '/tienda/[id]', params: { id: a.id } }); }} style={({ pressed }) => [{ width }, pressed && { opacity: 0.86 }]}>
      <View style={s.imgBox}>
        <StoreImage uri={img?.url} style={StyleSheet.absoluteFill} />
        {desc && !a.agotado ? <View style={s.tag}><Text style={s.tagText}>−{Number(a.descuento_pct)} %</Text></View> : null}
        {a.agotado ? <View style={[s.tag, s.tagSold]}><Text style={s.tagText}>Agotado</Text></View> : null}
      </View>
      <View style={s.info}>
        {a.vendedor?.nombre ? <Text style={s.vendor}>{a.vendedor.nombre}</Text> : null}
        <Text style={s.name}>{a.nombre}</Text>
        <View style={s.priceRow}>
          <Text style={[s.price, desc && { color: T.terracotta }]}>{money(final, config)}</Text>
          {desc ? <Text style={s.old}>{money(a.precio, config)}</Text> : null}
        </View>
        {desc && a.descuento_hasta && !a.agotado ? <Text style={s.until}>Oferta hasta el {fechaDescuento(a.descuento_hasta)}</Text> : null}
      </View>
    </Pressable>
  );
}

export default function Tienda() {
  const { data, error, loading, reload } = useAsync(load);
  const cart = useCart();
  const { access } = useAdmin();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => { void loadCart(); }, []);

  const items = useMemo(() => {
    const text = norm(textoBusqueda(q));
    return (data?.items ?? []).filter((a) => (!cat || a.categoria_id === cat) && (!text || norm(`${a.nombre} ${a.descripcion} ${a.vendedor?.nombre ?? ''}`).includes(text)));
  }, [data, q, cat]);
  // Categorías con su número real de artículos: la fila muestra las que tienen artículos (las más pobladas primero) y
  // «Ver todas» abre la lista completa con búsqueda. Escala igual con 5, 50 o 200 categorías.
  const cats = useMemo<Seg[]>(() => {
    const n = new Map<string, number>();
    (data?.items ?? []).forEach((a) => { if (a.categoria_id) n.set(a.categoria_id, (n.get(a.categoria_id) ?? 0) + 1); });
    return (data?.config?.categorias ?? []).map((c) => ({ id: c.id, label: c.nombre, count: n.get(c.id) ?? 0 }));
  }, [data]);
  const railCats = useMemo<Seg[]>(() => [{ id: null, label: 'Todo' }, ...[...cats].filter((c) => (c.count ?? 0) > 0).sort((x, y) => (y.count ?? 0) - (x.count ?? 0))], [cats]);
  const count = cart.reduce((n, l) => n + l.cantidad, 0);
  const gap = 12, pad = S.xl;
  const colW = Math.floor((width - pad * 2 - gap) / 2);
  const catName = cats.find((c) => c.id === cat)?.label;
  const activa = !!data?.config?.activa;

  const header = (
    <View style={{ gap: S.md, paddingBottom: S.md }}>
      <View style={{ paddingHorizontal: pad, paddingTop: S.xs, gap: 2 }}>
        <Text style={type.display} maxFontSizeMultiplier={ESCALA.titulo}>Compra con propósito</Text>
        <Text style={type.callout}>Piezas hechas por colaboradoras de la comunidad. Cada compra impulsa su crecimiento.</Text>
      </View>
      <View style={{ paddingHorizontal: pad }}>
        <SearchField value={q} onChangeText={setQ} placeholder="Buscar artículos o colaboradoras" onFilters={() => setSheet(true)} filtersActive={!!cat} />
      </View>
      {railCats.length > 1 ? <SegmentRail items={railCats} value={cat} onChange={setCat} max={8} onSeeAll={() => setSheet(true)} /> : null}
      {activa ? (
        <View style={s.resultRow}>
          <Text style={type.footnote}>{items.length} {items.length === 1 ? 'artículo' : 'artículos'}{catName ? ` en ${catName}` : ''}{q.trim() ? ` para «${q.trim()}»` : ''}</Text>
          {cat || q ? <Pressable hitSlop={8} accessibilityRole="button" onPress={() => { setCat(null); setQ(''); }}><Text style={s.clear}>Limpiar</Text></Pressable> : null}
        </View>) : null}
    </View>
  );

  return (
    <>
      <Stack.Screen options={{ headerTitle: () => <BrandTitle title="Tienda Solidaria" subtitle="MCP930" compact={width < 430} maxWidth={width < 400 ? Math.max(90, width - 280) : undefined} />,
        headerLeft: () => <HomeButton onPress={() => router.navigate('/(tabs)')} />, headerRight: () => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          <ShareButton label="Compartir la tienda" onPress={() => void compartirTienda()} />
          <AccountButton signedIn={!!access} onPress={() => router.push('/mi-tienda')} />
          <CartButton count={count} onPress={() => router.push('/tienda/carrito')} />
        </View>) }} />
      {loading && !data ? <View style={{ padding: pad }}><Loading rows={4} /></View> : null}
      {error && !data ? <View style={{ padding: pad }}><ErrorNote message={error} onRetry={reload} /></View> : null}
      {data && !activa ? <EmptyState icon="storefront-outline" title="La tienda no está disponible por ahora" text="Vuelve pronto: cada compra apoya a la comunidad." /> : null}
      {data && activa ? (
        <FlatList
          data={items}
          keyExtractor={(a) => a.id}
          numColumns={2}
          columnWrapperStyle={{ gap, paddingHorizontal: pad, marginBottom: 22 }}
          // Separación solo entre filas de artículos (no entre la cabecera y la primera fila).
          contentContainerStyle={{ paddingBottom: insets.bottom + 18 }}
          ListHeaderComponent={header}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          initialNumToRender={6}
          windowSize={7}
          refreshControl={<RefreshControl refreshing={refreshing} tintColor={T.terracotta} onRefresh={async () => { setRefreshing(true); await reload(); setRefreshing(false); }} />}
          renderItem={({ item }) => <ProductCard a={item} config={data.config!} width={colW} />}
          ListEmptyComponent={<EmptyState icon={data.items.length ? 'search-outline' : 'bag-outline'} title={data.items.length ? 'Sin resultados' : 'Pronto tendremos artículos'}
            text={data.items.length ? 'Prueba con otra palabra o elige otra categoría.' : undefined}
            action={data.items.length ? <StoreButton variant="secondary" label="Ver todo el catálogo" onPress={() => { setCat(null); setQ(''); }} /> : undefined} />}
        />) : null}
      <PickerSheet visible={sheet} title="Categorías" items={[{ id: null, label: 'Todo el catálogo', count: data?.items.length }, ...cats]} value={cat} onChange={setCat} onClose={() => setSheet(false)} />
    </>
  );
}

const s = StyleSheet.create({
  resultRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: S.xl },
  clear: { fontSize: 14, fontWeight: '600', color: T.terracotta },
  imgBox: { aspectRatio: 4 / 5, borderRadius: R.sm, overflow: 'hidden', backgroundColor: T.sand },
  img: { width: '100%', height: '100%' },
  noImg: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  tag: { position: 'absolute', top: 8, left: 8, backgroundColor: T.terracotta, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3 },
  tagSold: { backgroundColor: T.charcoal },
  tagText: { color: T.white, fontSize: 11.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  info: { paddingTop: 8, gap: 2 },
  vendor: { ...type.caption, fontSize: 10.5 },
  name: { ...type.body, fontSize: 14.5, lineHeight: 19 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6, flexWrap: 'wrap', marginTop: 2 },
  price: { ...type.money, fontSize: 15 },
  old: { fontSize: 12.5, color: T.muted, textDecorationLine: 'line-through', fontVariant: ['tabular-nums'] },
  until: { fontSize: 12, fontWeight: '600', color: T.terracotta, marginTop: 1 },
});
