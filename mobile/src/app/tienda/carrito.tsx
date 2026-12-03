import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { HumanCheck } from '@/components/human-check';
import { Button, ErrorNote, Loading, Screen, tapFeedback, useAsync } from '@/components/ui';
import { C, SITE_URL, sans } from '@/constants/theme';
import { api } from '@/lib/api';
import { agruparPorVendedor, calcLine, cartStore, loadCart, money, newKey, precioConDescuento, saveLastOrder, shareOrderPdf, useCart } from '@/lib/tienda';
import type { TiendaOperacionPublica } from '@/lib/api';
import * as Linking from 'expo-linking';

const load = async () => ({ config: await api.tiendaConfig(), items: (await api.tiendaCatalogo()) ?? [] });

export default function Carrito() {
  const { data, error, loading, reload } = useAsync(load);
  const cart = useCart();
  const [step, setStep] = useState<'cart' | 'form' | 'done'>('cart');
  const [f, setF] = useState({ nombre: '', apellido: '', email: '', telefono: '', whatsapp: true, observaciones: '', privacidad: false });
  const [checking, setChecking] = useState(false);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<{ numero: string; token: string; operaciones: TiendaOperacionPublica[] } | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const idem = useRef<{ key: string; sig: string } | null>(null);
  useEffect(() => { void loadCart(); }, []);

  // Une el carrito con el catálogo actual: precios y existencias siempre vienen del servidor.
  const lines = useMemo(() => {
    if (!data) return [];
    return cart.flatMap((l) => {
      const a = data.items.find((x) => x.id === l.articulo_id);
      const v = a?.variantes.find((x) => x.id === l.variante_id);
      if (!a || !v || a.agotado) return [];
      const qty = Math.min(l.cantidad, v.disponible);
      return qty > 0 ? [{ a, v, qty, calc: calcLine(a, qty), changed: qty !== l.cantidad }] : [];
    });
  }, [cart, data]);
  const removed = data ? cart.length - lines.length : 0;
  const totals = lines.reduce((t, l) => ({ sub: t.sub + l.calc.subtotal, des: t.des + l.calc.descuento, itb: t.itb + l.calc.itbis, tot: t.tot + l.calc.total }), { sub: 0, des: 0, itb: 0, tot: 0 });
  const cfg = data?.config;
  // RC6 (DR-47): un solo carrito; cada vendedor cobra y entrega su parte por separado.
  const grupos = useMemo(() => agruparPorVendedor(lines), [lines]);

  // Ajusta el carrito guardado si algo cambió (agotado, menos existencias).
  useEffect(() => {
    if (!data) return;
    lines.forEach((l) => { if (l.changed) cartStore.setQty(l.v.id, l.qty); });
    cart.forEach((c) => { if (!lines.some((l) => l.v.id === c.variante_id)) cartStore.setQty(c.variante_id, 0); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const validate = () => {
    if (f.nombre.trim().length < 2) return 'Escribe tu nombre.';
    if (f.apellido.trim().length < 2) return 'Escribe tu apellido.';
    if (f.telefono.replace(/\D/g, '').length < 7) return 'Escribe un teléfono válido.';
    if (f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) return 'El correo no es válido.';
    if (!f.privacidad) return 'Debes aceptar el tratamiento de tus datos para continuar.';
    return '';
  };
  const start = () => { const problem = validate(); if (problem) return Alert.alert('Revisa tus datos', problem); setChecking(true); };

  async function submit(turnstileToken: string) {
    setChecking(false); setSending(true);
    const items = lines.map((l) => ({ variante_id: l.v.id, cantidad: l.qty }));
    // La clave se conserva mientras el carrito no cambie: un reintento nunca duplica la orden.
    const sig = JSON.stringify(items.map((i) => [i.variante_id, i.cantidad]).sort());
    if (!idem.current || idem.current.sig !== sig) idem.current = { key: newKey(), sig };
    try {
      const orden = await api.submitStoreOrder({ turnstileToken, idempotencyKey: idem.current.key, items,
        comprador: { nombre: f.nombre.trim(), apellido: f.apellido.trim(), email: f.email.trim(), telefono: f.telefono.trim(), whatsapp: f.whatsapp, observaciones: f.observaciones.trim(), privacidad: f.privacidad } });
      await saveLastOrder(orden.numero, orden.token);
      setDone({ numero: orden.numero, token: orden.token, operaciones: orden.operaciones }); cartStore.clear(); idem.current = null; setStep('done');
    } catch (e) {
      Alert.alert('No pudimos registrar tu orden', e instanceof Error ? e.message : 'Inténtalo de nuevo.');
      void reload();
    } finally { setSending(false); }
  }

  async function pdf() {
    if (!done) return;
    setPdfBusy(true);
    try {
      const order = await api.tiendaOrden(done.numero, done.token);
      if (!order) throw new Error('No encontramos la orden.');
      await shareOrderPdf(order, cfg ?? null);
    } catch (e) { Alert.alert('No se pudo generar el PDF', e instanceof Error ? e.message : 'Inténtalo de nuevo.'); }
    finally { setPdfBusy(false); }
  }

  if (loading && !data) return <Screen topInset={false}><Loading rows={3} /></Screen>;
  if (error && !data) return <Screen topInset={false}><ErrorNote message={error} onRetry={reload} /></Screen>;

  if (step === 'done' && done) {
    const parts = String(cfg?.mensaje_confirmacion || '').split(/\n\n+/).filter(Boolean);
    return (
      <Screen topInset={false}>
        <View style={s.page}>
          <View style={s.okIcon}><Ionicons name="checkmark" size={34} color="#fff" /></View>
          <Text style={s.h1}>¡Orden recibida!</Text>
          <Text style={s.num}>{done.numero}</Text>
          {parts.map((p, i) => <Text key={i} style={s.p}>{p}</Text>)}
          {done.operaciones.length > 1 ? (
            <View style={s.notice}>
              <Text style={s.noticeText}>Tu orden incluye {done.operaciones.length} vendedores. Cada uno te contactará para su pago y su entrega:</Text>
              {done.operaciones.map((o) => <Text key={o.referencia} style={s.noticeText}><Text style={{ fontWeight: '700' }}>{o.vendedor || 'Tienda Solidaria'}</Text> · {o.referencia} · {money(o.total, cfg)}</Text>)}
            </View>) : null}
          <Text style={s.p}>Tus artículos quedan reservados por {cfg?.reserva_horas ?? 72} horas. Si no se coordina el pago en ese plazo, la reserva se libera y deberás hacer una nueva orden.</Text>
          <Button label={pdfBusy ? 'Preparando PDF…' : 'Descargar mi orden (PDF)'} icon="download-outline" onPress={() => { if (!pdfBusy) void pdf(); }} />
          <Button label="Volver a la tienda" variant="ghost" onPress={() => router.replace('/tienda')} />
        </View>
      </Screen>);
  }

  if (!lines.length) return (
    <Screen topInset={false}><View style={[s.page, { alignItems: 'center' }]}>
      <Ionicons name="bag-outline" size={44} color={C.muted} /><Text style={s.h1}>Tu carrito está vacío</Text>
      {removed > 0 ? <Text style={s.p}>Algunos artículos ya no están disponibles y se quitaron del carrito.</Text> : null}
      <Button label="Ver la tienda" onPress={() => router.replace('/tienda')} />
    </View></Screen>);

  return (
    <Screen topInset={false}>
      <View style={s.page}>
        {removed > 0 ? <Text style={s.warn}>Algunos artículos ya no están disponibles y se quitaron del carrito.</Text> : null}
        {grupos.length > 1 ? <View style={s.notice}><Text style={s.noticeText}><Text style={{ fontWeight: '700' }}>Tu compra incluye {grupos.length} vendedores. </Text>Harás una sola orden, pero cada vendedor coordinará contigo su pago y su entrega por separado.</Text></View> : null}
        {grupos.map((g) => (<View key={g.id || 'sin'}>
        {grupos.length > 1 ? <View style={s.vhead}><Text style={s.vname}>{g.nombre}</Text><Text style={s.vname}>{money(g.total, cfg)}</Text></View> : null}
        {g.lineas.map((l) => (
          <View key={l.v.id} style={s.line}>
            <View style={{ flex: 1 }}>
              <Text style={s.name}>{l.a.nombre}</Text>
              {l.v.talla || l.v.color ? <Text style={s.meta}>{[l.v.talla, l.v.color].filter(Boolean).join(' · ')}</Text> : null}
              <Text style={s.meta}>{money(precioConDescuento(l.a), cfg)} c/u · ITBIS {Number(l.a.itbis_pct)}%{l.changed ? ' · cantidad ajustada por existencias' : ''}</Text>
              {step === 'cart' ? (
                <View style={s.qty}>
                  <Pressable accessibilityRole="button" accessibilityLabel="Quitar una unidad" onPress={() => { tapFeedback(); cartStore.setQty(l.v.id, l.qty - 1); }} style={s.qbtn}><Text style={s.qtxt}>−</Text></Pressable>
                  <Text style={s.qn}>{l.qty}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel="Agregar una unidad" disabled={l.qty >= l.v.disponible} onPress={() => { tapFeedback(); cartStore.setQty(l.v.id, l.qty + 1); }} style={[s.qbtn, l.qty >= l.v.disponible && { opacity: 0.35 }]}><Text style={s.qtxt}>+</Text></Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Quitar ${l.a.nombre}`} onPress={() => cartStore.setQty(l.v.id, 0)} style={{ marginLeft: 'auto' }}><Text style={s.rm}>Quitar</Text></Pressable>
                </View>) : <Text style={s.meta}>Cantidad: {l.qty}</Text>}
            </View>
            <Text style={s.lt}>{money(l.calc.total, cfg)}</Text>
          </View>))}
        </View>))}

        <View style={s.sum}>
          <View style={s.sr}><Text style={s.sl}>Subtotal</Text><Text style={s.sv}>{money(totals.sub, cfg)}</Text></View>
          {totals.des > 0 ? <View style={s.sr}><Text style={s.sl}>Descuentos</Text><Text style={s.sv}>- {money(totals.des, cfg)}</Text></View> : null}
          <View style={s.sr}><Text style={s.sl}>ITBIS</Text><Text style={s.sv}>{money(totals.itb, cfg)}</Text></View>
          <View style={s.sr}><Text style={s.total}>Total a pagar</Text><Text style={s.total}>{money(totals.tot, cfg)}</Text></View>
        </View>

        {step === 'cart' ? <Button label="Continuar con mis datos" onPress={() => setStep('form')} /> : (
          <View style={{ gap: 10 }}>
            <Text style={s.h2}>Tus datos</Text>
            <TextInput style={s.input} placeholder="Nombre" value={f.nombre} onChangeText={(v) => set('nombre', v)} autoComplete="given-name" textContentType="givenName" maxLength={80} accessibilityLabel="Nombre" />
            <TextInput style={s.input} placeholder="Apellido" value={f.apellido} onChangeText={(v) => set('apellido', v)} autoComplete="family-name" textContentType="familyName" maxLength={80} accessibilityLabel="Apellido" />
            <TextInput style={s.input} placeholder="Teléfono" value={f.telefono} onChangeText={(v) => set('telefono', v)} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" maxLength={30} accessibilityLabel="Teléfono" />
            <View style={s.switchRow}><Text style={s.sl}>Puedo recibir WhatsApp en este número</Text><Switch value={f.whatsapp} onValueChange={(v) => set('whatsapp', v)} trackColor={{ true: C.wine }} /></View>
            <TextInput style={s.input} placeholder="Correo (opcional)" value={f.email} onChangeText={(v) => set('email', v)} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" maxLength={160} accessibilityLabel="Correo electrónico, opcional" />
            <TextInput style={[s.input, { height: 90, textAlignVertical: 'top', paddingTop: 12 }]} placeholder="Observaciones (opcional)" value={f.observaciones} onChangeText={(v) => set('observaciones', v)} multiline maxLength={500} accessibilityLabel="Observaciones" />
            <View style={s.switchRow}>
              <Text style={[s.sl, { flex: 1 }]}>Acepto el tratamiento de mis datos para gestionar esta orden. <Text style={{ color: C.wine, textDecorationLine: 'underline' }} onPress={() => void Linking.openURL(`${SITE_URL}/privacidad.html`)}>Política de privacidad</Text></Text>
              <Switch value={f.privacidad} onValueChange={(v) => set('privacidad', v)} trackColor={{ true: C.wine }} accessibilityLabel="Acepto el tratamiento de mis datos" />
            </View>
            <View style={s.notice} accessibilityRole="summary"><Text style={s.noticeText}><Text style={{ fontWeight: '700' }}>Importante: </Text>esta orden no constituye una confirmación de pago. Nuestro equipo te contactará para coordinar el pago y la entrega. La app no procesa pagos. Tus artículos quedan reservados por {cfg?.reserva_horas ?? 72} horas; pasado ese plazo sin coordinar el pago, la reserva se libera.</Text></View>
            <Button label={sending ? 'Enviando…' : 'Enviar mi orden'} onPress={() => { if (!sending) start(); }} />
            <Button label="Volver al carrito" variant="ghost" onPress={() => setStep('cart')} />
          </View>)}
      </View>
      <HumanCheck visible={checking} action="store-order" onToken={(t) => void submit(t)} onCancel={() => setChecking(false)} onError={() => { setChecking(false); Alert.alert('No pudimos verificar', 'Inténtalo de nuevo en unos segundos.'); }} />
    </Screen>
  );
}

const s = StyleSheet.create({
  page: { paddingHorizontal: 20, paddingTop: 8, gap: 14 },
  h1: { fontFamily: sans, fontSize: 24, fontWeight: '700', color: C.ink, textAlign: 'center' },
  h2: { fontFamily: sans, fontSize: 20, fontWeight: '700', color: C.ink },
  num: { fontFamily: sans, fontSize: 16, fontWeight: '700', color: C.wine, textAlign: 'center' },
  p: { fontFamily: sans, fontSize: 15, lineHeight: 22, color: C.ink },
  warn: { fontFamily: sans, color: C.wine, backgroundColor: C.blush, padding: 12, borderRadius: 12, overflow: 'hidden' },
  okIcon: { alignSelf: 'center', width: 64, height: 64, borderRadius: 32, backgroundColor: '#2f7d4f', alignItems: 'center', justifyContent: 'center' },
  line: { flexDirection: 'row', gap: 12, backgroundColor: '#fff', borderRadius: 16, padding: 14 },
  name: { fontFamily: sans, fontSize: 16, fontWeight: '600', color: C.ink },
  meta: { fontFamily: sans, fontSize: 13, color: C.muted, marginTop: 2 },
  lt: { fontFamily: sans, fontSize: 15, fontWeight: '700', color: C.ink },
  qty: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  qbtn: { width: 36, height: 36, borderRadius: 10, backgroundColor: C.fill, alignItems: 'center', justifyContent: 'center' },
  qtxt: { fontSize: 20, color: C.wine, fontWeight: '700' },
  qn: { fontFamily: sans, fontSize: 16, fontWeight: '700', minWidth: 24, textAlign: 'center', color: C.ink },
  rm: { fontFamily: sans, color: C.wine, fontWeight: '600' },
  sum: { backgroundColor: '#fff', borderRadius: 16, padding: 14, gap: 6 },
  sr: { flexDirection: 'row', justifyContent: 'space-between' },
  sl: { fontFamily: sans, color: C.muted, fontSize: 14 }, sv: { fontFamily: sans, color: C.ink, fontSize: 14 },
  total: { fontFamily: sans, fontSize: 17, fontWeight: '700', color: C.wine },
  vhead: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginTop: 14, paddingBottom: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(63,38,35,0.15)' },
  vname: { fontFamily: sans, fontSize: 15, fontWeight: '700', color: C.wine },
  input: { minHeight: 48, borderRadius: 14, backgroundColor: '#fff', paddingHorizontal: 14, fontFamily: sans, fontSize: 16, color: C.ink, borderWidth: 1, borderColor: 'rgba(63,38,35,0.08)' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  notice: { backgroundColor: C.blush, borderRadius: 12, padding: 12 },
  noticeText: { fontFamily: sans, fontSize: 14, color: C.ink, lineHeight: 20 },
  note: { fontFamily: sans, fontSize: 13, color: C.muted },
});
