import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { GiveHeader } from '@/components/prayer-card';
import { StoreImage } from '@/components/tienda-ds';
import { Screen, tapFeedback, useAsync } from '@/components/ui';
import { C, sans, serif } from '@/constants/theme';
import { api, type CuentaAporte } from '@/lib/api';
import { esCompilacionPruebas } from '@/lib/entorno';
import { money, precioConDescuento } from '@/lib/tienda';
import { usePullToRefresh } from '@/components/pull-refresh';

// Same PayPal donate button the website uses.
const PAYPAL_DONATE = 'https://www.paypal.com/donate/?hosted_button_id=ZVN8VQZ622B7W';
const PAYPAL_QR = 'https://mcp930.org/assets/images/paypal-qr.png';
const AMOUNTS = [10, 20, 50, 100];

/** Tienda Solidaria destacada: solo si la tienda está activa Y visible en menús (tienda_config.visible). Mientras está oculta
 *  (prueba en vivo con enlace directo, 2026-12-13) solo la ve la compilación de pruebas (TestFlight). */
const FLOR_BLANCA = require('@/assets/images/flor-blanca.png');

const cargarTienda = async () => {
  const [cfg, items] = await Promise.all([api.tiendaConfig(), api.tiendaCatalogo()]);
  if (!cfg?.activa || !(cfg.visible || esCompilacionPruebas)) return null;
  const lista = items ?? [];
  const destacados = lista.filter((a) => !a.agotado && a.imagenes.length).slice(0, 6).map((a) => ({
    id: a.id, nombre: a.nombre, precio: money(precioConDescuento(a), cfg), antes: Number(a.descuento_pct) > 0 ? money(a.precio, cfg) : null, descuento: Number(a.descuento_pct) || 0,
    foto: (a.imagenes.find((i) => i.principal) ?? a.imagenes[0]).url,
  }));
  return { destacados, total: lista.length };
};
type Destacado = { id: string; nombre: string; precio: string; antes: string | null; descuento: number; foto: string };
const leer = (p: Destacado) => `${p.nombre}, ${p.precio}${p.antes ? `, antes ${p.antes}, ${p.descuento} % de descuento` : ''}`;
function Precio({ p }: { p: Destacado }) {
  return <View style={s.prodPrecios}><Text style={s.prodPrecio}>{p.precio}</Text>{p.antes ? <Text style={s.prodAntes}>{p.antes}</Text> : null}</View>;
}
function Ficha({ p, style, onPress }: { p: Destacado; style?: object; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={leer(p)} onPress={onPress} style={({ pressed }) => [s.prod, style, pressed && { transform: [{ scale: 0.97 }] }]}>
      <StoreImage uri={p.foto} style={s.prodFoto} iconSize={22} descuento={p.descuento} />
      <View style={s.prodInfo}><Text style={s.prodNombre} numberOfLines={2}>{p.nombre}</Text><Precio p={p} /></View>
    </Pressable>
  );
}
function TiendaDestacada() {
  const { data } = useAsync(cargarTienda);
  if (!data) return null;
  const { destacados, total } = data;
  const abrir = (ruta: string) => { tapFeedback(); router.push(ruta as never); };
  return (
    <View style={s.store}>
      <LinearGradient colors={['#b85c52', '#93403a', '#5f2723']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      {/* Marca de Mujeres con Propósito: flor blanca de marca de agua (igual que la web) */}
      <Image source={FLOR_BLANCA} style={s.storeFlor} contentFit="contain" accessible={false} />
      <View style={s.storeTop}>
        <View style={s.storeIcon}><Ionicons name="bag-handle" size={20} color="#fff" /></View>
        <Text style={s.storeEyebrow}>OTRA FORMA DE APOYAR</Text>
        {total ? <View style={s.storeCount}><Text style={s.storeCountText}>{total} {total === 1 ? 'pieza' : 'piezas'}</Text></View> : null}
      </View>
      <Text style={s.storeTitle}>Tienda Solidaria</Text>
      <Text style={s.storeCopy}>Piezas hechas por colaboradoras de la comunidad. Cada compra impulsa su crecimiento.</Text>
      {/* Uno: ficha a todo el ancho. Dos: a medias. Desde tres: carrusel con «Ver todo». Nunca queda un hueco vacío a la derecha. */}
      {destacados.length === 1 ? (() => { const p = destacados[0]; return (
        <Pressable accessibilityRole="button" accessibilityLabel={leer(p)} onPress={() => abrir(`/tienda/${p.id}`)} style={({ pressed }) => [s.prod, s.prodSolo, pressed && { transform: [{ scale: 0.98 }] }]}>
          <StoreImage uri={p.foto} style={s.prodSoloFoto} iconSize={22} descuento={p.descuento} />
          <View style={s.prodSoloInfo}>
            <Text style={s.prodSoloNombre} numberOfLines={3}>{p.nombre}</Text>
            <Precio p={p} />
            <View style={s.prodVer}><Text style={s.prodVerText}>Ver artículo</Text><Ionicons name="chevron-forward" size={14} color={C.wine} /></View>
          </View>
        </Pressable>); })()
        : destacados.length === 2 ? <View style={s.storePar}>{destacados.map((p) => <Ficha key={p.id} p={p} style={s.prodMedia} onPress={() => abrir(`/tienda/${p.id}`)} />)}</View>
        : destacados.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.storeRail} contentContainerStyle={s.storeRailIn}>
            {destacados.map((p) => <Ficha key={p.id} p={p} style={s.prodCarrusel} onPress={() => abrir(`/tienda/${p.id}`)} />)}
            <Pressable accessibilityRole="button" accessibilityLabel="Ver toda la tienda" onPress={() => abrir('/tienda')} style={({ pressed }) => [s.prodMas, pressed && { opacity: 0.8 }]}>
              <View style={s.prodMasIcon}><Ionicons name="arrow-forward" size={20} color="#fff" /></View>
              <Text style={s.prodMasText}>Ver todo</Text>
            </Pressable>
          </ScrollView>
        ) : null}
      <View style={s.storeValores}>
        <View style={s.valor}><Ionicons name="heart" size={14} color="#fff" /><Text style={s.valorText}>Aporte solidario en cada compra</Text></View>
        <View style={s.valor}><Ionicons name="people" size={14} color="#fff" /><Text style={s.valorText}>Hecho por la comunidad</Text></View>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Visitar la Tienda Solidaria" onPress={() => abrir('/tienda')} style={({ pressed }) => [s.storeCta, pressed && { opacity: 0.9 }]}>
        <Text style={s.storeCtaText}>Visitar la tienda</Text><Ionicons name="arrow-forward" size={17} color="#93403a" />
      </Pressable>
    </View>
  );
}

const isPayPal = (c: CuentaAporte) => /paypal/i.test(`${c.metodo} ${c.link ?? ''}`);

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Copiar ${label}`}
      onPress={async () => {
        tapFeedback();
        await Clipboard.setStringAsync(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }}
      style={({ pressed }) => [s.copyRow, pressed && { opacity: 0.7 }]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.copyLabel}>{label}</Text>
        <Text style={s.copyValue} selectable>{value}</Text>
      </View>
      <View style={[s.copyBtn, copied && { backgroundColor: C.wine }]}>
        <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={15} color={copied ? '#fff' : C.wine} />
        <Text style={[s.copyBtnText, copied && { color: '#fff' }]}>{copied ? 'Copiado' : 'Copiar'}</Text>
      </View>
    </Pressable>
  );
}

/** Bank transfer / other non-PayPal methods configured in cuentas_aporte. */
function OtherMethod({ cuenta }: { cuenta: CuentaAporte }) {
  const link = cuenta.link && /^https:\/\//i.test(cuenta.link) ? cuenta.link : null;
  return (
    <View style={s.card}>
      <View style={s.cardHead}>
        <View style={s.methodIcon}><Ionicons name="business-outline" size={18} color={C.wine} /></View>
        <Text style={s.cardTitle}>{cuenta.metodo}</Text>
      </View>
      {cuenta.titular ? <CopyRow label="Titular" value={cuenta.titular} /> : null}
      {cuenta.detalle ? <CopyRow label="Cuenta" value={cuenta.detalle} /> : null}
      {cuenta.nota ? <CopyRow label="Referencia" value={cuenta.nota} /> : null}
      {link ? (
        <Pressable onPress={() => Linking.openURL(link)} style={({ pressed }) => [s.secondaryBtn, pressed && { opacity: 0.8 }]}>
          <Ionicons name="open-outline" size={16} color={C.wine} /><Text style={s.secondaryBtnText}>Abrir {cuenta.metodo}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export default function Aportar() {
  const { data, reload } = useAsync(api.cuentasAporte);
  const pull = usePullToRefresh(reload);
  const paypal = data?.find(isPayPal);
  const others = (data ?? []).filter((c) => !isPayPal(c));
  const paypalLink = paypal?.link && /^https:\/\//i.test(paypal.link) ? paypal.link : PAYPAL_DONATE;
  const qrUrl = paypal?.qr_url || PAYPAL_QR;

  const [preset, setPreset] = useState<number | null>(20);
  const [custom, setCustom] = useState('');
  const [showQr, setShowQr] = useState(false);
  const [qrLoaded, setQrLoaded] = useState(false);

  const customValue = Number.parseFloat(custom.replace(',', '.'));
  const amount = custom ? (Number.isFinite(customValue) && customValue > 0 ? customValue : null) : preset;
  const amountLabel = amount ? `€${Number.isInteger(amount) ? amount : amount.toFixed(2)}` : '';

  const donate = () => {
    tapFeedback();
    const sep = paypalLink.includes('?') ? '&' : '?';
    const url = amount ? `${paypalLink}${sep}amount=${amount.toFixed(2)}&currency_code=EUR` : paypalLink;
    void Linking.openURL(url);
  };

  return (
    <Screen topInset={false} onRefresh={pull.onRefresh} refreshing={pull.refreshing}>
      <View style={s.page}>
        <GiveHeader />

        <View style={s.giveCard}>
          <Text style={s.giveLabel}>Tu aporte</Text>
          <View style={s.display} accessible accessibilityLiveRegion="polite" accessibilityLabel={amountLabel ? `Aporte de ${amountLabel}` : 'Elige un monto'}>
            <Text style={s.displayCur}>€</Text>
            <Text style={[s.displayNum, !amount && { color: '#c9bfba' }]} numberOfLines={1} adjustsFontSizeToFit>{amount ? (Number.isInteger(amount) ? amount : amount.toFixed(2)) : '0'}</Text>
          </View>
          <Text style={s.displaySub}>Aporte único · en euros</Text>
          <View style={s.amounts} accessibilityRole="radiogroup">
            {AMOUNTS.map((value) => {
              const on = !custom && preset === value;
              return (
                <Pressable
                  key={value}
                  accessibilityRole="radio"
                  accessibilityLabel={`€${value}`}
                  accessibilityState={{ checked: on }}
                  onPress={() => { tapFeedback(); setPreset(value); setCustom(''); }}
                  style={({ pressed }) => [s.amount, on && s.amountOn, pressed && { transform: [{ scale: 0.96 }] }]}>
                  <Text style={[s.amountText, on && { color: '#fff' }]}>€{value}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={[s.customWrap, !!custom && s.customOn]}>
            <Ionicons name="create-outline" size={18} color={custom ? C.wine : C.muted} />
            <TextInput
              value={custom}
              onChangeText={(v) => setCustom(v.replace(/[^\d.,]/g, ''))}
              placeholder="Otro monto"
              placeholderTextColor="#a99a97"
              keyboardType="decimal-pad"
              inputMode="decimal"
              style={s.customInput}
              accessibilityLabel="Otro monto en euros"
            />
            {custom ? <Text style={s.euro}>€</Text> : null}
          </View>
          <Pressable accessibilityRole="button" onPress={donate} style={({ pressed }) => [s.donateBtn, pressed && { transform: [{ scale: 0.98 }], opacity: 0.95 }]}>
            <Ionicons name="logo-paypal" size={20} color="#fff" />
            <Text style={s.donateText}>{amountLabel ? `Donar ${amountLabel} con PayPal` : 'Donar con PayPal'}</Text>
          </Pressable>
          <View style={s.secureRow}>
            <Ionicons name="lock-closed" size={13} color={C.muted} />
            <Text style={s.secure}>Pago seguro en PayPal. La app no procesa pagos.</Text>
          </View>
        </View>

        <View style={s.card}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: showQr }} onPress={() => { tapFeedback(); setShowQr((v) => !v); }} style={s.qrToggle}>
            <View style={s.methodIcon}><Ionicons name="qr-code-outline" size={18} color={C.wine} /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.cardTitle}>Código QR de PayPal</Text>
              <Text style={s.cardSub}>Escanéalo desde otro teléfono</Text>
            </View>
            <Ionicons name={showQr ? 'chevron-up' : 'chevron-down'} size={18} color={C.muted} />
          </Pressable>
          {showQr ? (
            <View style={s.qrBox}>
              {!qrLoaded ? <ActivityIndicator color={C.wine} style={StyleSheet.absoluteFill} /> : null}
              <Image source={{ uri: qrUrl }} style={s.qr} contentFit="contain" onLoad={() => setQrLoaded(true)} accessibilityLabel="Código QR de PayPal" />
            </View>
          ) : null}
        </View>

        {others.map((cuenta) => <OtherMethod key={cuenta.id} cuenta={cuenta} />)}

        <TiendaDestacada />
      </View>
    </Screen>
  );
}

const s = StyleSheet.create({
  page: { paddingHorizontal: 20, paddingTop: 4, gap: 0 },
  sectionLabel: { fontFamily: sans, fontSize: 13, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.4, marginTop: 26, marginBottom: 10, marginLeft: 4 },
  giveCard: { marginTop: 16, borderRadius: 28, backgroundColor: '#fff', padding: 20, boxShadow: '0 1px 2px rgba(41,37,36,0.04), 0 12px 32px rgba(41,37,36,0.08)' },
  giveLabel: { fontFamily: sans, fontSize: 12, fontWeight: '700', color: C.muted, textTransform: 'uppercase', letterSpacing: 1, textAlign: 'center' },
  display: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'center', marginTop: 6 },
  displayCur: { fontFamily: serif, fontSize: 28, lineHeight: 40, color: C.wine, marginRight: 4 },
  displayNum: { fontFamily: serif, fontSize: 60, lineHeight: 68, color: C.ink, letterSpacing: -1, fontVariant: ['tabular-nums'] },
  displaySub: { fontFamily: sans, fontSize: 13, color: C.muted, textAlign: 'center', marginTop: 2, marginBottom: 18 },
  amounts: { flexDirection: 'row', gap: 8, padding: 4, borderRadius: 18, backgroundColor: C.bg },
  amount: { flex: 1, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  amountOn: { backgroundColor: C.wine, boxShadow: '0 6px 14px rgba(164,72,64,0.28)' },
  amountText: { fontFamily: sans, fontSize: 17, fontWeight: '700', color: C.ink, letterSpacing: -0.3 },
  customWrap: { marginTop: 10, height: 52, borderRadius: 16, backgroundColor: C.bg, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, borderWidth: 1.5, borderColor: 'transparent' },
  customOn: { borderColor: C.wine, backgroundColor: '#fff' },
  euro: { fontFamily: sans, fontSize: 17, fontWeight: '600', color: C.muted },
  customInput: { flex: 1, fontFamily: sans, fontSize: 17, color: C.ink, paddingVertical: 0, outlineStyle: 'none' } as object,
  donateBtn: { marginTop: 18, minHeight: 56, borderRadius: 16, backgroundColor: C.wine, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, boxShadow: '0 10px 22px rgba(164,72,64,0.24)' },
  donateText: { fontFamily: sans, fontSize: 17, fontWeight: '700', color: '#fff', letterSpacing: -0.2 },
  secureRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 10 },
  secure: { fontFamily: sans, fontSize: 13, color: C.muted },
  card: { marginTop: 22, borderRadius: 20, backgroundColor: '#fff', padding: 16, gap: 12, boxShadow: '0 1px 2px rgba(41,37,36,0.04), 0 8px 24px rgba(41,37,36,0.06)' },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  store: { marginTop: 26, borderRadius: 28, overflow: 'hidden', paddingVertical: 20, gap: 8, boxShadow: '0 18px 40px rgba(95,39,35,0.30)' },
  // Abajo a la derecha, junto a las insignias: arriba cruzaba el título y el contador.
  storeFlor: { position: 'absolute', bottom: 8, right: -30, width: 150, height: 241, opacity: 0.14, transform: [{ rotate: '-14deg' }] },
  storeGlow: { position: 'absolute', width: 230, height: 230, borderRadius: 115, backgroundColor: 'rgba(255,255,255,0.09)' },
  storeTop: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20 },
  storeIcon: { width: 36, height: 36, borderRadius: 11, backgroundColor: 'rgba(255,255,255,0.18)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.35)', alignItems: 'center', justifyContent: 'center' },
  storeEyebrow: { flex: 1, fontFamily: sans, fontSize: 11.5, fontWeight: '700', letterSpacing: 1.1, color: 'rgba(255,255,255,0.85)' },
  storeCount: { paddingHorizontal: 10, height: 26, borderRadius: 13, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.16)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.3)' },
  storeCountText: { fontFamily: sans, fontSize: 12.5, fontWeight: '600', color: '#fff' },
  storeTitle: { fontFamily: serif, fontSize: 30, lineHeight: 35, color: '#fff', letterSpacing: -0.4, marginTop: 8, paddingHorizontal: 20 },
  storeCopy: { fontFamily: sans, fontSize: 15, lineHeight: 21, color: 'rgba(255,255,255,0.88)', paddingHorizontal: 20 },
  storeRail: { flexGrow: 0, marginTop: 8 },
  storeRailIn: { paddingHorizontal: 20, gap: 10 },
  prod: { borderRadius: 18, backgroundColor: '#fff', overflow: 'hidden', boxShadow: '0 8px 20px rgba(40,12,10,0.25)' },
  prodFoto: { width: '100%', aspectRatio: 1, backgroundColor: '#F4ECE6' },
  prodInfo: { padding: 10, gap: 3, flex: 1 },
  prodNombre: { fontFamily: sans, fontSize: 13.5, lineHeight: 17, fontWeight: '600', color: C.ink },
  prodPrecios: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 6, marginTop: 'auto' },
  prodAntes: { fontFamily: sans, fontSize: 12, color: C.muted, textDecorationLine: 'line-through', fontVariant: ['tabular-nums'] },
  storePar: { flexDirection: 'row', gap: 10, marginTop: 8, paddingHorizontal: 20 },
  prodCarrusel: { width: 138 },
  prodMedia: { flex: 1 },
  prodSolo: { flexDirection: 'row', marginTop: 8, marginHorizontal: 20 },
  prodSoloFoto: { width: 128, height: 128 },
  prodSoloInfo: { flex: 1, minWidth: 0, padding: 14, gap: 5, justifyContent: 'center' },
  prodSoloNombre: { fontFamily: sans, fontSize: 16, lineHeight: 21, fontWeight: '600', color: C.ink },
  prodVer: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 4 },
  prodVerText: { fontFamily: sans, fontSize: 14, fontWeight: '600', color: C.wine },
  prodPrecio: { fontFamily: sans, fontSize: 14, fontWeight: '700', color: C.wine, fontVariant: ['tabular-nums'] },
  prodMas: { width: 104, borderRadius: 18, alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.35)' },
  prodMasIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.2)' },
  prodMasText: { fontFamily: sans, fontSize: 14, fontWeight: '600', color: '#fff' },
  storeValores: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 20, marginTop: 10 },
  valor: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.13)' },
  valorText: { fontFamily: sans, fontSize: 12.5, fontWeight: '600', color: '#fff' },
  storeCta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 10, marginHorizontal: 20, height: 50, borderRadius: 25, backgroundColor: '#fff' },
  storeCtaText: { fontFamily: sans, fontSize: 16, fontWeight: '700', color: '#93403a' },
  qrToggle: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  methodIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: C.blush, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontFamily: sans, fontSize: 16, fontWeight: '600', color: C.ink },
  cardSub: { fontFamily: sans, fontSize: 13, color: C.muted, marginTop: 1 },
  qrBox: { alignSelf: 'center', width: 220, height: 220, borderRadius: 18, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(41,37,36,0.08)', padding: 12, alignItems: 'center', justifyContent: 'center' },
  qr: { width: 196, height: 196 },
  copyRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14, backgroundColor: C.bg },
  copyLabel: { fontFamily: sans, color: C.muted, fontSize: 11, fontWeight: '700', letterSpacing: 1.1, textTransform: 'uppercase' },
  copyValue: { fontFamily: sans, color: C.ink, fontSize: 15, fontWeight: '600', marginTop: 2 },
  copyBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999, backgroundColor: C.blush },
  copyBtnText: { fontFamily: sans, color: C.wine, fontWeight: '700', fontSize: 13 },
  secondaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 46, borderRadius: 14, backgroundColor: C.fill },
  secondaryBtnText: { fontFamily: sans, fontSize: 15, fontWeight: '600', color: C.wine },
});
