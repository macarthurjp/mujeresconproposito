import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, { interpolate, LinearTransition, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, Extrapolation } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';

import { FadeIn, Material, PressScale } from '@/components/glass';
import { BackButton, CartButton, ESCALA, ShareButton, StoreImage, EmptyState, R, S, StoreButton, T, type } from '@/components/tienda-ds';
import { Muestra } from '@/components/tienda-form';
import { ErrorNote, Loading, tapFeedback, useAsync } from '@/components/ui';
import { api } from '@/lib/api';
import { avisoExistencias, cartStore, fechaDescuento, impuestoNombre, loadCart, money, pistaExistencias, precioConDescuento, useCart } from '@/lib/tienda';
import { ordenarTallas } from '@/lib/tienda-form';
import { useA11yPrefs } from '@/lib/a11y-prefs';
import { sinViuda } from '@/lib/texto';
import { compartirArticulo } from '@/lib/compartir-tienda';

/** Descripción breve (un solo párrafo, ≤ 60 caracteres): se muestra en una sola línea. */
const corta = (t: string) => !t.trim().includes('\n') && t.trim().length <= 60;

const load = async () => ({ config: await api.tiendaConfig(), items: (await api.tiendaCatalogo()) ?? [] });

// Vuelve al catálogo que ya está en la pila de la tienda (sin apilar otro encima); si no está, lo abre en lugar de esta pantalla.
const VOLVER_AL_CATALOGO = { type: 'POP_TO', payload: { name: 'index' } } as const;

export default function Articulo() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const navigation = useNavigation();
  const { data, error, loading, reload } = useAsync(load);
  const cart = useCart();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [talla, setTalla] = useState('');
  const [color, setColor] = useState('');
  const [qty, setQty] = useState(1);
  const [page, setPage] = useState(0);
  useEffect(() => { void loadCart(); }, []);
  // Efectos: imagen con parallax al subir y «estiramiento» al tirar hacia abajo (respetan «Reducir movimiento»).
  const { reduceMotion: rm } = useA11yPrefs();
  const y = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => { y.value = e.contentOffset.y; });
  const heroH = width * 5 / 4;
  const hero = useAnimatedStyle(() => rm ? {} : ({
    transform: [
      { translateY: y.value < 0 ? y.value / 2 : y.value * 0.45 },
      { scale: interpolate(y.value, [-heroH, 0], [2, 1], Extrapolation.CLAMP) },
    ],
  }));
  const heroShade = useAnimatedStyle(() => ({ opacity: rm ? 0 : interpolate(y.value, [0, heroH * 0.8], [0, 0.35], Extrapolation.CLAMP) }));

  const a = data?.items.find((x) => x.id === id);
  const sizes = useMemo(() => ordenarTallas([...new Set((a?.variantes ?? []).map((v) => v.talla).filter(Boolean))]), [a]);
  const colors = useMemo(() => [...new Set((a?.variantes ?? []).filter((v) => !talla || v.talla === talla).map((v) => v.color).filter(Boolean))], [a, talla]);
  const variante = a?.variantes.find((v) => (!a.usa_variantes || ((!sizes.length || v.talla === talla) && (!colors.length || v.color === color))));
  const inCart = cart.find((l) => l.variante_id === variante?.id)?.cantidad ?? 0;
  const left = variante ? Math.max(0, variante.disponible - inCart) : 0;
  const count = cart.reduce((n, l) => n + l.cantidad, 0);
  const primeraPantalla = navigation.getState()?.index === 0;   // abierto desde Apóyanos u otro módulo: el sistema no muestra «Atrás»
  const cartBtn = {
    headerLeft: primeraPantalla ? () => <BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/tienda'))} /> : undefined,
    headerRight: () => (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
        {a ? <ShareButton label="Compartir este artículo" onPress={() => void compartirArticulo(a, money(precioConDescuento(a), data?.config))} /> : null}
        <CartButton count={count} onPress={() => router.push('/tienda/carrito')} />
      </View>),
  };

  if (loading && !data) return <View style={{ padding: S.xl }}><Loading rows={3} /></View>;
  if (error && !data) return <View style={{ padding: S.xl }}><ErrorNote message={error} onRetry={reload} /></View>;
  if (!a || !data?.config) return <EmptyState icon="pricetag-outline" title="Este artículo ya no está disponible" action={<StoreButton label="Volver a la tienda" onPress={() => navigation.dispatch(VOLVER_AL_CATALOGO)} />} />;

  const cfg = data.config;
  const missing = a.usa_variantes && (!variante || (sizes.length > 0 && !talla) || (colors.length > 0 && !color));
  const final = precioConDescuento(a);
  const desc = Number(a.descuento_pct) > 0;
  const itbis = Number(a.itbis_pct);
  const imp = impuestoNombre(a);
  const imgs = a.imagenes.length ? a.imagenes : [{ url: '', principal: true }];
  const add = () => {
    if (!variante || missing) return Alert.alert('Elige una opción', sizes.length && !talla ? 'Selecciona una talla.' : 'Selecciona un color.');
    const aviso = avisoExistencias(variante.disponible, inCart, qty);
    if (aviso) return Alert.alert(aviso.titulo, aviso.texto, aviso.enCarrito
      ? [{ text: 'Seguir mirando', style: 'cancel' }, { text: 'Ver carrito', onPress: () => router.push('/tienda/carrito') }]
      : [{ text: 'Entendido' }]);
    cartStore.add({ variante_id: variante.id, articulo_id: a.id, cantidad: qty }, variante.disponible);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    Alert.alert('Añadido al carrito', `${a.nombre}${variante.talla || variante.color ? ` · ${[variante.talla, variante.color].filter(Boolean).join(' · ')}` : ''}`,
      [{ text: 'Seguir comprando', onPress: () => router.back() }, { text: 'Ver carrito', style: 'default', onPress: () => router.push('/tienda/carrito') }]);
  };
  const choose = missing ? (sizes.length && !talla ? 'Elige una talla' : 'Elige un color') : null;

  return (
    <View style={{ flex: 1, backgroundColor: T.ivory }}>
      <Stack.Screen options={cartBtn} />
      <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16} contentContainerStyle={{ flexGrow: 1 }} showsVerticalScrollIndicator={false}>
        <Animated.View style={[{ zIndex: 0 }, hero]}>
          <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={(e) => { const n = Math.round(e.nativeEvent.contentOffset.x / width); if (n !== page) { tapFeedback(); setPage(n); } }} accessibilityLabel={`Galería de ${imgs.length} ${imgs.length === 1 ? 'imagen' : 'imágenes'}`}>
            {imgs.map((im, i) => (
              <View key={i} style={{ width, aspectRatio: 4 / 5, backgroundColor: T.sand }}>
                <StoreImage uri={im.url} style={StyleSheet.absoluteFill} iconSize={44} label={`${a.nombre}, imagen ${i + 1} de ${imgs.length}`} />
              </View>))}
          </ScrollView>
          {imgs.length > 1 ? (
            <>
              <Material variant="light" radius={14} style={s.counter}><Text style={s.counterText} accessibilityLiveRegion="polite">{page + 1} / {imgs.length}</Text></Material>
              <View style={s.dots}>{imgs.map((_, i) => <Animated.View key={i} layout={rm ? undefined : LinearTransition.springify().damping(18)} style={[s.dot, i === page && s.dotOn]} />)}</View>
            </>) : null}
          {desc && !a.agotado ? <View style={s.tag}><Text style={s.tagText}>−{Number(a.descuento_pct)} %</Text></View> : null}
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#1c1917' }, heroShade]} />
        </Animated.View>

        <View style={[s.sheet, { paddingBottom: insets.bottom + 120 }]}>
        <FadeIn style={s.body}>
          {a.vendedor?.nombre ? <Text style={type.caption}>{a.vendedor.nombre}</Text> : null}
          <Text style={[type.display, { fontSize: 26, lineHeight: 31 }]} accessibilityRole="header">{a.nombre}</Text>
          <View style={s.priceRow}>
            <Text style={[s.price, desc && { color: T.terracotta }]}>{money(final, cfg)}</Text>
            {desc ? <Text style={s.old}>{money(a.precio, cfg)}</Text> : null}
          </View>
          <Text style={type.footnote}>{itbis > 0 ? `Precio sin ${imp} · se añade ${imp} ${itbis} % en el carrito` : `Exento de ${imp}`}{desc ? ` · ${Number(a.descuento_pct)} % de descuento aplicado${a.descuento_hasta ? ` (oferta hasta el ${fechaDescuento(a.descuento_hasta)})` : ''}` : ''}</Text>

          {a.descripcion ? (corta(a.descripcion)
            // Descripción breve: en una sola línea, reduciendo un poco la letra si hace falta (máx. 20 %, para que quepa también en el iPhone SE).
            ? <Text style={[type.body, { marginTop: S.md, color: T.ink2 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{a.descripcion.trim()}</Text>
            : <Text style={[type.body, { marginTop: S.md, color: T.ink2 }]} lineBreakStrategyIOS="standard">{sinViuda(a.descripcion)}</Text>) : null}

          {a.agotado ? <View style={{ marginTop: S.lg }}><Text style={s.soldText}>Agotado</Text><Text style={type.footnote}>Vuelve más tarde: la colaboradora puede reponer existencias.</Text></View> : (
            <>
              {sizes.length ? (
                <View style={s.group}>
                  <View style={s.groupHead}><Text style={type.caption}>Talla</Text>{talla ? <Text style={type.footnote}>{talla}</Text> : null}</View>
                  <View style={s.opts} accessibilityRole="radiogroup">
                    {sizes.map((t) => {
                      const on = talla === t;
                      const agot = !(a.variantes.some((v) => v.talla === t && v.disponible > 0));
                      return (
                        <PressScale key={t} accessibilityRole="button" accessibilityLabel={`Talla ${t}${agot ? ', agotada' : ''}${on ? ', seleccionada' : ''}`} disabled={agot}
                          onPress={() => { tapFeedback(); setTalla(t); setColor(''); setQty(1); }} style={[s.size, on && s.sizeOn, agot && s.sizeOff]}>
                          <Text style={[s.sizeText, on && { color: T.white }]}>{t}</Text>
                        </PressScale>);
                    })}
                  </View>
                </View>) : null}
              {colors.length ? (
                <View style={s.group}>
                  <View style={s.groupHead}><Text style={type.caption}>Color</Text>{color ? <Text style={type.footnote}>{color}</Text> : null}</View>
                  <View style={s.opts} accessibilityRole="radiogroup">
                    {colors.map((c) => {
                      const on = color === c;
                      return (
                        <PressScale key={c} accessibilityLabel={`Color ${c}${on ? ', seleccionado' : ''}`} onPress={() => { tapFeedback(); setColor(c); setQty(1); }} style={[s.color, on && s.colorOn]}>
                          <Muestra color={c} size={22} /><Text style={[s.colorText, on && { fontWeight: '600' }]}>{c}</Text>
                        </PressScale>);
                    })}
                  </View>
                </View>) : null}
              <View style={[s.group, { alignItems: 'center' }]}>
                <Text style={[type.caption, { textAlign: 'center' }]}>Cantidad</Text>
                <View style={s.qtyRow}>
                  <View style={s.stepper}>
                    <PressScale accessibilityLabel="Quitar una unidad" disabled={qty <= 1} onPress={() => { tapFeedback(); setQty(qty - 1); }} style={s.stepBtn}><Ionicons name="remove" size={18} color={T.charcoal} /></PressScale>
                    <Text style={s.qtyNum} accessibilityLiveRegion="polite" accessibilityLabel={`Cantidad ${qty}`}>{qty}</Text>
                    <PressScale accessibilityLabel="Añadir una unidad" disabled={!variante || qty >= left} onPress={() => { tapFeedback(); setQty(qty + 1); }} style={s.stepBtn}><Ionicons name="add" size={18} color={T.charcoal} /></PressScale>
                  </View>
                  {variante && !missing ? <Text style={[type.footnote, left <= 3 && left > 0 && { color: T.warn, fontWeight: '600' }]}>{pistaExistencias(variante.disponible, inCart)}</Text> : null}
                </View>
              </View>
            </>)}
        </FadeIn>
        </View>
      </Animated.ScrollView>

      {!a.agotado ? (
        <Material variant="floating" radius={26} style={[s.buyBar, { bottom: Math.max(insets.bottom, 12) + 4 }]}>
          <View style={{ flex: 1 }}>
            <Text style={type.footnote} numberOfLines={1} maxFontSizeMultiplier={ESCALA.compacto}>{choose ?? (qty > 1 ? `${qty} × ${money(final, cfg)}` : `Total sin ${imp}`)}</Text>
            <Text style={s.barPrice} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={ESCALA.compacto}>{money(final * qty, cfg)}</Text>
          </View>
          {!choose && variante && left === 0 && inCart > 0
            ? <StoreButton label="Ver carrito" icon="bag-check-outline" onPress={() => router.push('/tienda/carrito')} style={{ minHeight: 48, borderRadius: 18 }} />
            : <StoreButton label={choose ? 'Elegir' : 'Añadir al carrito'} icon="bag-add-outline" onPress={add} style={{ minHeight: 48, borderRadius: 18 }} />}
        </Material>) : null}
    </View>
  );
}

const s = StyleSheet.create({
  noImg: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6 },
  counter: { position: 'absolute', top: 14, right: 14, paddingHorizontal: 10, paddingVertical: 5 },
  counterText: { fontSize: 12.5, fontWeight: '600', color: T.charcoal, fontVariant: ['tabular-nums'] },
  dots: { position: 'absolute', bottom: 36, alignSelf: 'center', flexDirection: 'row', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.55)' },
  dotOn: { backgroundColor: T.white, width: 18 },
  tag: { position: 'absolute', top: 14, left: 14, backgroundColor: T.terracotta, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 4 },
  tagText: { color: T.white, fontSize: 13, fontWeight: '700' },
  sheet: { flexGrow: 1, zIndex: 1, marginTop: -22, backgroundColor: T.ivory, borderTopLeftRadius: 26, borderTopRightRadius: 26, boxShadow: '0 -8px 24px rgba(41,37,36,0.08)' },
  body: { paddingHorizontal: S.xl, paddingTop: S.xl, gap: 4 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 10, marginTop: 6 },
  price: { ...type.money, fontSize: 24 },
  old: { fontSize: 16, color: T.muted, textDecorationLine: 'line-through', fontVariant: ['tabular-nums'] },
  soldText: { fontSize: 17, fontWeight: '700', color: T.bad },
  group: { marginTop: S.xl, gap: S.sm },
  groupHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  opts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  size: { minWidth: 52, height: 46, paddingHorizontal: 12, borderRadius: R.sm, backgroundColor: T.white, borderWidth: 1, borderColor: T.lineStrong, alignItems: 'center', justifyContent: 'center' },
  sizeOn: { backgroundColor: T.charcoal, borderColor: T.charcoal },
  sizeOff: { backgroundColor: T.sand, borderStyle: 'dashed' },
  sizeText: { fontSize: 15, fontWeight: '600', color: T.charcoal },
  color: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 46, paddingLeft: 10, paddingRight: 14, borderRadius: R.pill, backgroundColor: T.white, borderWidth: 1, borderColor: T.lineStrong },
  colorOn: { borderColor: T.charcoal, borderWidth: 2 },
  colorText: { fontSize: 14.5, color: T.charcoal },
  qtyRow: { alignItems: 'center', gap: 8 },
  stepper: { flexDirection: 'row', alignItems: 'center', backgroundColor: T.white, borderRadius: R.pill, borderWidth: 1, borderColor: T.lineStrong, padding: 3 },
  stepBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  qtyNum: { minWidth: 34, textAlign: 'center', fontSize: 16, fontWeight: '700', color: T.charcoal, fontVariant: ['tabular-nums'] },
  buyBar: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 18, paddingRight: 8, paddingVertical: 8 },
  barPrice: { ...type.money, fontSize: 19 },
});
