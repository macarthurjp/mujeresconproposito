import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { Button, ErrorNote, Loading, Screen, tapFeedback, useAsync } from '@/components/ui';
import { Muestra } from '@/components/tienda-form';
import { ordenarTallas } from '@/lib/tienda-form';
import { C, sans } from '@/constants/theme';
import { api } from '@/lib/api';
import { cartStore, loadCart, money, precioConDescuento, useCart } from '@/lib/tienda';

const load = async () => ({ config: await api.tiendaConfig(), items: (await api.tiendaCatalogo()) ?? [] });

function Opt({ label, on, off, onPress, muestra }: { label: string; on: boolean; off?: boolean; onPress: () => void; muestra?: boolean }) {
  return (
    <Pressable accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: on, disabled: off }} disabled={off} onPress={() => { tapFeedback(); onPress(); }} style={[s.opt, { flexDirection: 'row', alignItems: 'center', gap: 8 }, on && s.optOn, off && { opacity: 0.35 }]}>{muestra ? <Muestra color={label} /> : null}<Text style={[s.optText, on && { color: '#fff' }]}>{label}</Text></Pressable>
  );
}

export default function Articulo() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, loading, reload } = useAsync(load);
  const cart = useCart();
  const { width } = useWindowDimensions();
  const [talla, setTalla] = useState('');
  const [color, setColor] = useState('');
  const [qty, setQty] = useState(1);
  useEffect(() => { void loadCart(); }, []);

  const a = data?.items.find((x) => x.id === id);
  const sizes = useMemo(() => ordenarTallas([...new Set((a?.variantes ?? []).map((v) => v.talla).filter(Boolean))]), [a]);
  const colors = useMemo(() => [...new Set((a?.variantes ?? []).filter((v) => !talla || v.talla === talla).map((v) => v.color).filter(Boolean))], [a, talla]);
  const variante = a?.variantes.find((v) => (!a.usa_variantes || ((!sizes.length || v.talla === talla) && (!colors.length || v.color === color))));
  const inCart = cart.find((l) => l.variante_id === variante?.id)?.cantidad ?? 0;
  const left = variante ? Math.max(0, variante.disponible - inCart) : 0;

  if (loading && !data) return <Screen topInset={false}><Loading rows={3} /></Screen>;
  if (error && !data) return <Screen topInset={false}><ErrorNote message={error} onRetry={reload} /></Screen>;
  if (!a || !data?.config) return <Screen topInset={false}><View style={s.page}><Text style={s.title}>Este artículo ya no está disponible</Text><Button label="Volver a la tienda" onPress={() => router.replace('/tienda')} /></View></Screen>;

  const missing = a.usa_variantes && (!variante || (sizes.length > 0 && !talla) || (colors.length > 0 && !color));
  const final = precioConDescuento(a);
  const add = () => {
    if (!variante || missing) return Alert.alert('Elige una opción', sizes.length && !talla ? 'Selecciona una talla.' : 'Selecciona un color.');
    if (left < qty) return Alert.alert('Sin existencias suficientes', left ? `Solo quedan ${left} disponibles.` : 'Ya tienes todas las unidades disponibles en tu carrito.');
    cartStore.add({ variante_id: variante.id, articulo_id: a.id, cantidad: qty }, variante.disponible);
    Alert.alert('Agregado al carrito', a.nombre, [{ text: 'Seguir comprando', onPress: () => router.back() }, { text: 'Ver carrito', onPress: () => router.push('/tienda/carrito') }]);
  };

  return (
    <Screen topInset={false}>
      <View>
        <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
          {(a.imagenes.length ? a.imagenes : [{ url: '', principal: true }]).map((im, i) => (
            <View key={i} style={{ width, aspectRatio: 1, backgroundColor: C.sand }}>{im.url ? <Image source={{ uri: im.url }} style={{ width: '100%', height: '100%' }} contentFit="cover" accessibilityLabel={`${a.nombre}, imagen ${i + 1}`} /> : null}</View>))}
        </ScrollView>
      </View>
      <View style={s.page}>
        <Text style={s.title}>{a.nombre}</Text>
        {a.vendedor?.nombre ? <Text style={s.vendor}>Ofrecido por {a.vendedor.nombre}</Text> : null}
        <Text style={s.price}>{money(final, data.config)} <Text style={s.tax}>{Number(a.itbis_pct) > 0 ? `+ ITBIS ${Number(a.itbis_pct)} %` : 'Exento de ITBIS'}</Text></Text>
        {Number(a.descuento_pct) > 0 ? <Text style={s.disc}>{Number(a.descuento_pct)}% de descuento · antes {money(a.precio, data.config)}</Text> : null}
        <Text style={s.desc}>{a.descripcion}</Text>
        {a.agotado ? <Text style={s.sold}>Agotado</Text> : (
          <>
            {sizes.length ? <><Text style={s.label}>Talla</Text><View style={s.opts}>{sizes.map((t) => <Opt key={t} label={t} on={talla === t} onPress={() => { setTalla(t); setColor(''); setQty(1); }} />)}</View></> : null}
            {colors.length ? <><Text style={s.label}>Color</Text><View style={s.opts}>{colors.map((c) => <Opt key={c} muestra label={c} on={color === c} onPress={() => { setColor(c); setQty(1); }} />)}</View></> : null}
            <Text style={s.label}>Cantidad</Text>
            <View style={s.qty}>
              <Opt label="−" on={false} off={qty <= 1} onPress={() => setQty(qty - 1)} />
              <Text style={s.qtyNum} accessibilityLiveRegion="polite">{qty}</Text>
              <Opt label="+" on={false} off={!variante || qty >= left} onPress={() => setQty(qty + 1)} />
              {variante ? <Text style={s.left}>{left > 0 ? `${left} disponibles` : 'Sin más existencias'}</Text> : null}
            </View>
            <Button label="Agregar al carrito" icon="bag-add-outline" onPress={add} style={{ marginTop: 18 }} />
          </>)}
      </View>
    </Screen>
  );
}

const s = StyleSheet.create({
  vendor: { fontFamily: sans, fontSize: 14, color: C.muted, marginTop: -2 },
  page: { paddingHorizontal: 20, paddingTop: 16, gap: 6 },
  title: { fontFamily: sans, fontSize: 24, fontWeight: '700', color: C.ink },
  price: { fontFamily: sans, fontSize: 20, fontWeight: '700', color: C.wine },
  tax: { fontSize: 13, fontWeight: '400', color: C.muted },
  disc: { fontFamily: sans, color: C.muted, fontSize: 13 },
  desc: { fontFamily: sans, color: C.ink, fontSize: 15, lineHeight: 22, marginTop: 8 },
  sold: { fontFamily: sans, color: C.live, fontWeight: '700', fontSize: 16, marginTop: 12 },
  label: { fontFamily: sans, fontSize: 12, fontWeight: '700', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.8, marginTop: 14 },
  opts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  opt: { minWidth: 44, minHeight: 44, paddingHorizontal: 14, borderRadius: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(63,38,35,0.12)', alignItems: 'center', justifyContent: 'center' },
  optOn: { backgroundColor: C.wine, borderColor: C.wine },
  optText: { fontFamily: sans, fontSize: 16, fontWeight: '600', color: C.ink },
  qty: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  qtyNum: { fontFamily: sans, fontSize: 18, fontWeight: '700', minWidth: 28, textAlign: 'center', color: C.ink },
  left: { fontFamily: sans, color: C.muted, fontSize: 13 },
});
