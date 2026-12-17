import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FadeIn, Material, PressScale } from '@/components/glass';
import { EmptyState, StoreImage, InfoNote, R, S, SectionHeader, StoreButton, Surface, T, type } from '@/components/tienda-ds';

import { HumanCheck } from '@/components/human-check';
import { Campo, Entrada, EntradaCorreo, Telefono } from '@/components/tienda-form';
import { ErrorNote, Loading, useAsync } from '@/components/ui';
import { SITE_URL } from '@/constants/theme';
import { api } from '@/lib/api';
import { agruparPorVendedor, calcLine, cartStore, impuestoNombre, impuestosDeLineas, loadCart, money, newKey, precioConDescuento, saveLastOrder, shareOrderPdf, useCart } from '@/lib/tienda';
import type { TiendaOperacionPublica } from '@/lib/api';
import { analizarTelefono, errorEmail, normalizarEmail } from '@/lib/tienda-form';
import * as Linking from 'expo-linking';
import { sinCortes } from '@/lib/avisos-tienda';

const load = async () => ({ config: await api.tiendaConfig(), items: (await api.tiendaCatalogo()) ?? [] });

// Vuelve al catálogo que ya está en la pila de la tienda (sin apilar otro encima); si no está, lo abre en lugar del carrito.
const VOLVER_AL_CATALOGO = { type: 'POP_TO', payload: { name: 'index' } } as const;

export default function Carrito() {
  const navigation = useNavigation();
  const { data, error, loading, reload } = useAsync(load);
  const cart = useCart();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<'cart' | 'form' | 'done'>('cart');
  const [f, setF] = useState({ nombre: '', apellido: '', email: '', telefono: '', pais: 'DO', whatsapp: true, observaciones: '', privacidad: false });
  const [err, setErr] = useState<Record<string, string>>({});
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
  // Impuesto por país: una fila por impuesto (ITBIS, MwSt…).
  const impuestos = impuestosDeLineas(lines.map((l) => ({ itbis: l.calc.itbis, impuesto_nombre: l.a.impuesto_nombre })), totals.itb);
  const cfg = data?.config;
  // RC6 (DR-47): un solo carrito; cada colaborador cobra y entrega su parte por separado.
  const grupos = useMemo(() => agruparPorVendedor(lines), [lines]);

  // Ajusta el carrito guardado si algo cambió (agotado, menos existencias).
  useEffect(() => {
    if (!data) return;
    lines.forEach((l) => { if (l.changed) cartStore.setQty(l.v.id, l.qty); });
    cart.forEach((c) => { if (!lines.some((l) => l.v.id === c.variante_id)) cartStore.setQty(c.variante_id, 0); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => { setF((p) => ({ ...p, [k]: v })); if (err[k as string]) setErr((e) => ({ ...e, [k]: '' })); };
  const tel = analizarTelefono(f.telefono, f.pais);
  const validate = () => {
    const e: Record<string, string> = {
      nombre: f.nombre.trim() ? '' : 'Este campo es obligatorio.',
      apellido: f.apellido.trim() ? '' : 'Este campo es obligatorio.',
      telefono: tel.empty ? 'Este campo es obligatorio.' : tel.error,
      email: errorEmail(f.email),
      privacidad: f.privacidad ? '' : 'Debes aceptar el tratamiento de tus datos para continuar.',
    };
    setErr(e); return !Object.values(e).some(Boolean);
  };
  // Lo que falta para poder enviar (mismas reglas que validate): el botón queda desactivado hasta completarlo.
  const faltan = [
    !f.nombre.trim() && 'nombre', !f.apellido.trim() && 'apellido', tel.empty && 'teléfono', !f.privacidad && 'privacidad',
  ].filter(Boolean) as string[];
  // Escritos pero no válidos: se explican en el propio campo y en la barra («Revisa»), no como «Falta».
  const revisar = [!tel.empty && !!tel.error && 'teléfono', !!errorEmail(f.email) && 'correo'].filter(Boolean) as string[];
  const completo = faltan.length === 0 && revisar.length === 0;
  // Error del teléfono visible en cuanto el número tiene su longitud (sin esperar a pulsar «Enviar»).
  const digitosTel = f.telefono.replace(/\D/g, '').length;
  const errTelVivo = !tel.empty && tel.error && (digitosTel >= 10 || (f.telefono.trim().startsWith('+') && digitosTel >= 8))
    ? `${tel.error}${f.pais === 'DO' && !f.telefono.trim().startsWith('+') ? ' En la República Dominicana empieza por 809, 829 u 849.' : ''}` : '';
  const start = () => { setF((p) => ({ ...p, email: normalizarEmail(p.email) })); if (!validate()) return Alert.alert('Revisa tus datos', 'Corrige los campos marcados.'); setChecking(true); };

  async function submit(turnstileToken: string) {
    setChecking(false); setSending(true);
    const items = lines.map((l) => ({ variante_id: l.v.id, cantidad: l.qty }));
    // La clave se conserva mientras el carrito no cambie: un reintento nunca duplica la orden.
    const sig = JSON.stringify(items.map((i) => [i.variante_id, i.cantidad]).sort());
    if (!idem.current || idem.current.sig !== sig) idem.current = { key: newKey(), sig };
    try {
      const orden = await api.submitStoreOrder({ turnstileToken, idempotencyKey: idem.current.key, items,
        comprador: { nombre: f.nombre.trim(), apellido: f.apellido.trim(), email: normalizarEmail(f.email), telefono: tel.e164, whatsapp: f.whatsapp, observaciones: f.observaciones.trim(), privacidad: f.privacidad } });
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

  if (loading && !data) return <View style={{ padding: S.xl }}><Loading rows={3} /></View>;
  if (error && !data) return <View style={{ padding: S.xl }}><ErrorNote message={error} onRetry={reload} /></View>;

  if (step === 'done' && done) {
    const parts = String(cfg?.mensaje_confirmacion || '').split(/\n\n+/).filter(Boolean);
    return (
      <ScrollView style={{ flex: 1, backgroundColor: T.ivory }} contentContainerStyle={[s.page, { paddingBottom: insets.bottom + 32 }]}>
        <FadeIn style={{ alignItems: 'center', gap: 8, paddingTop: 12 }}>
          <View style={s.okIcon}><Ionicons name="checkmark" size={30} color={T.white} /></View>
          <Text style={[type.display, { textAlign: 'center' }]} accessibilityRole="header">Pedido recibido</Text>
          <Text style={type.callout}>Número de pedido</Text>
          <Text style={s.num} selectable accessibilityLabel={`Número de pedido ${done.numero}`}>{sinCortes(done.numero)}</Text>
        </FadeIn>
        {parts.length ? <Surface>
          <Text style={s.gracias}>{parts[0]}</Text>
          {parts.slice(1).map((p, i) => <Text key={i} style={[type.callout, { marginTop: 8 }]}>{p}</Text>)}
        </Surface> : null}
        <SectionHeader title="Próximos pasos" />
        <Surface padded={false}>
          {([
            ['call-outline', 'Te contactaremos', 'Para coordinar el pago y la entrega.'],
            ['time-outline', `Reservado por ${cfg?.reserva_horas ?? 72} horas`, 'Si el pago no se coordina en ese plazo, la reserva se libera.'],
            ['document-text-outline', 'No es un comprobante de pago', 'La app no procesa pagos.'],
          ] as const).map(([icon, tit, sub], i, arr) => (
            <View key={i} style={[s.step, i < arr.length - 1 && s.stepLine]}>
              <View style={s.stepIcon}><Ionicons name={icon} size={18} color={T.terracotta} /></View>
              <View style={{ flex: 1, gap: 2 }}><Text style={s.stepTit}>{tit}</Text><Text style={type.footnote}>{sub}</Text></View>
            </View>))}
        </Surface>
        {done.operaciones.length ? <Surface>
          <View style={s.sr}><Text style={type.headline}>Total del pedido</Text><Text style={s.total}>{money(done.operaciones.reduce((t, o) => t + Number(o.total), 0), cfg)}</Text></View>
        </Surface> : null}
        <StoreButton label={pdfBusy ? 'Preparando PDF…' : 'Descargar mi orden (PDF)'} icon="download-outline" variant="secondary" onPress={() => { if (!pdfBusy) void pdf(); }} />
        <StoreButton label="Volver a la tienda" onPress={() => navigation.dispatch(VOLVER_AL_CATALOGO)} />
      </ScrollView>);
  }

  if (!lines.length) return (
    <View style={{ flex: 1, backgroundColor: T.ivory, justifyContent: 'center' }}>
      <EmptyState icon="bag-handle-outline" title="Tu carrito está vacío" text={removed > 0 ? 'Algunos artículos ya no están disponibles y se quitaron del carrito.' : 'Descubre las piezas de nuestras colaboradoras.'}
        action={<StoreButton label="Ver la tienda" onPress={() => navigation.dispatch(VOLVER_AL_CATALOGO)} style={{ marginTop: 8, alignSelf: 'stretch' }} />} />
    </View>);

  const resumen = (
    <Surface>
      <View style={s.sr}><Text style={type.callout}>Subtotal</Text><Text style={s.sv}>{money(totals.sub, cfg)}</Text></View>
      {totals.des > 0 ? <View style={s.sr}><Text style={type.callout}>Descuentos</Text><Text style={[s.sv, { color: T.terracotta }]}>− {money(totals.des, cfg)}</Text></View> : null}
      {impuestos.map((i) => <View key={i.nombre} style={s.sr}><Text style={type.callout}>{i.nombre}</Text><Text style={s.sv}>{money(i.importe, cfg)}</Text></View>)}
      <View style={s.totalRow}><Text style={type.headline}>Total a pagar</Text><Text style={s.total}>{money(totals.tot, cfg)}</Text></View>
    </Surface>
  );

  return (
    <View style={{ flex: 1, backgroundColor: T.ivory }}>
      <ScrollView contentContainerStyle={[s.page, { paddingBottom: insets.bottom + 120 }]} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
        {removed > 0 ? <InfoNote tone="warn">Algunos artículos ya no están disponibles y se quitaron del carrito.</InfoNote> : null}
        {grupos.length > 1 ? (
          <View style={s.multi}>
            <View style={s.multiIcon}><Ionicons name="bag-check-outline" size={18} color="#2f5f9e" /></View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.multiTit}>Una sola orden</Text>
              <Text style={s.multiTxt}>Te contactaremos para coordinar el pago y la entrega.</Text>
            </View>
          </View>
        ) : null}
        {grupos.map((g) => (
          <View key={g.id || 'sin'} style={{ gap: 8 }}>
            {grupos.length > 1 ? <View style={s.vhead}><Text style={type.caption}>{g.nombre}</Text><Text style={[type.footnote, { fontWeight: '600' }]}>{money(g.total, cfg)}</Text></View> : null}
            <Surface padded={false}>
              {g.lineas.map((l, i) => {
                const img = l.a.imagenes.find((x) => x.principal) ?? l.a.imagenes[0];
                return (
                  <View key={l.v.id} style={[s.line, i < g.lineas.length - 1 && s.lineSep]}>
                    <StoreImage uri={img?.url} style={s.thumb} iconSize={18} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={type.headline}>{l.a.nombre}</Text>
                      {l.v.talla || l.v.color ? <Text style={type.footnote}>{[l.v.talla, l.v.color].filter(Boolean).join(' · ')}</Text> : null}
                      <Text style={type.footnote}>{money(precioConDescuento(l.a), cfg)} c/u · {Number(l.a.itbis_pct) > 0 ? `${impuestoNombre(l.a)} ${Number(l.a.itbis_pct)} %` : `Exento de ${impuestoNombre(l.a)}`}</Text>
                      {l.changed ? <Text style={[type.footnote, { color: T.warn }]}>Cantidad ajustada por existencias</Text> : null}
                      <View style={s.qtyRow}>
                        {step === 'cart' ? (
                          <View style={s.stepper}>
                            <PressScale accessibilityLabel={l.qty <= 1 ? `Quitar ${l.a.nombre}` : 'Quitar una unidad'} onPress={() => cartStore.setQty(l.v.id, l.qty - 1)} style={s.stepBtn}><Ionicons name={l.qty <= 1 ? 'trash-outline' : 'remove'} size={16} color={T.charcoal} /></PressScale>
                            <Text style={s.qn} accessibilityLabel={`Cantidad ${l.qty}`}>{l.qty}</Text>
                            <PressScale accessibilityLabel="Añadir una unidad" disabled={l.qty >= l.v.disponible} onPress={() => cartStore.setQty(l.v.id, l.qty + 1)} style={s.stepBtn}><Ionicons name="add" size={16} color={T.charcoal} /></PressScale>
                          </View>) : <Text style={type.footnote}>Cantidad: {l.qty}</Text>}
                        <Text style={s.lt}>{money(l.calc.total, cfg)}</Text>
                      </View>
                    </View>
                  </View>);
              })}
            </Surface>
          </View>))}

        {step === 'cart' ? resumen : (
          <View style={{ gap: 12 }}>
            {resumen}
            <SectionHeader title="Tus datos" />
            <Surface style={{ gap: 16 }}>
              <Campo label="Nombre" required error={err.nombre}><Entrada value={f.nombre} error={err.nombre} onChangeText={(v) => set('nombre', v)} autoComplete="given-name" textContentType="givenName" autoCapitalize="words" maxLength={80} accessibilityLabel="Nombre" placeholder="Ej.: María" returnKeyType="next" /></Campo>
              <Campo label="Apellido" required error={err.apellido}><Entrada value={f.apellido} error={err.apellido} onChangeText={(v) => set('apellido', v)} autoComplete="family-name" textContentType="familyName" autoCapitalize="words" maxLength={80} accessibilityLabel="Apellido" placeholder="Ej.: Pérez" returnKeyType="next" /></Campo>
              <Campo label="Teléfono" required error={err.telefono} hint="Elige el país del número. Para otro país también puedes escribirlo con «+».">
                <Telefono pais={f.pais} numero={f.telefono} error={err.telefono || errTelVivo} onChange={(v) => { setF((p) => ({ ...p, pais: v.pais, telefono: v.numero })); if (err.telefono) setErr((e) => ({ ...e, telefono: '' })); }} />
              </Campo>
              <View style={s.switchRow}><Text style={[type.callout, { flex: 1, color: T.charcoal }]}>Puedo recibir WhatsApp en este número</Text><Switch value={f.whatsapp} onValueChange={(v) => set('whatsapp', v)} trackColor={{ true: T.terracotta }} accessibilityLabel="Puedo recibir WhatsApp en este número" /></View>
              <Campo label="Correo electrónico" optional error={err.email} hint="Te enviaremos una copia de la orden."><EntradaCorreo value={f.email} error={err.email} onChangeText={(v) => set('email', v)} onBlur={() => setF((p) => ({ ...p, email: normalizarEmail(p.email) }))} accessibilityLabel="Correo electrónico (opcional)" placeholder="nombre@ejemplo.com" /></Campo>
              <Campo label="Observaciones" optional><Entrada value={f.observaciones} onChangeText={(v) => set('observaciones', v)} multiline maxLength={500} accessibilityLabel="Observaciones (opcional)" /></Campo>
            </Surface>
            <Surface style={[s.switchRow, err.privacidad ? { borderColor: T.bad } : null]}>
              <Text style={[type.callout, { flex: 1, color: T.charcoal }]}>Acepto el tratamiento de mis datos para gestionar esta orden. <Text style={{ color: T.terracotta, textDecorationLine: 'underline' }} onPress={() => void Linking.openURL(`${SITE_URL}/privacidad.html`)}>{'Política\u00A0de\u00A0privacidad'}</Text></Text>
              <Switch value={f.privacidad} onValueChange={(v) => set('privacidad', v)} trackColor={{ true: T.terracotta }} accessibilityLabel="Acepto el tratamiento de mis datos" />
            </Surface>
            {err.privacidad ? <Text style={s.errText} accessibilityRole="alert">{err.privacidad}</Text> : null}
            <InfoNote title="Esta orden no es un pago">Nuestro equipo te contactará para coordinar el pago y la entrega. La app no procesa pagos. Tus artículos quedan reservados {cfg?.reserva_horas ?? 72} horas; sin coordinar el pago en ese plazo, la reserva se libera.</InfoNote>
            <StoreButton label="Volver al carrito" variant="quiet" onPress={() => setStep('cart')} />
          </View>)}
      </ScrollView>
      <Material variant="floating" radius={26} style={[s.bar, { bottom: Math.max(insets.bottom, 12) + 4 }]}>
        <View style={{ flex: 1 }}>
          {step === 'form' && !completo
            ? <Text style={[type.footnote, { color: T.terracotta }]} accessibilityLiveRegion="polite">{[faltan.length ? `Falta: ${faltan.join(', ')}` : '', revisar.length ? `Revisa: ${revisar.join(', ')}` : ''].filter(Boolean).join(' · ')}</Text>
            : <Text style={type.footnote}>{lines.reduce((n, l) => n + l.qty, 0)} {lines.reduce((n, l) => n + l.qty, 0) === 1 ? 'artículo' : 'artículos'} · total</Text>}
          <Text style={s.barTotal}>{money(totals.tot, cfg)}</Text>
        </View>
        {step === 'cart'
          ? <StoreButton label="Continuar" icon="arrow-forward" onPress={() => setStep('form')} style={{ minHeight: 48, borderRadius: 18 }} />
          : <StoreButton label={sending ? 'Enviando…' : 'Enviar mi orden'} icon="paper-plane-outline" disabled={sending || !completo} onPress={() => { if (!sending && completo) start(); }} style={{ minHeight: 48, borderRadius: 18 }} />}
      </Material>
      <HumanCheck visible={checking} action="store-order" onToken={(t) => void submit(t)} onCancel={() => setChecking(false)} onError={() => { setChecking(false); Alert.alert('No pudimos verificar', 'Inténtalo de nuevo en unos segundos.'); }} />
    </View>
  );
}

const s = StyleSheet.create({
  multi: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: T.white, borderRadius: R.md, borderWidth: StyleSheet.hairlineWidth, borderColor: T.line, padding: 14 },
  gracias: { fontSize: 17, lineHeight: 22, fontWeight: '600', color: T.charcoal },
  stepIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#F6E9E6', alignItems: 'center', justifyContent: 'center' },
  stepTit: { fontSize: 15.5, fontWeight: '600', color: T.charcoal },
  multiIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#E8EFF8', alignItems: 'center', justifyContent: 'center' },
  multiTit: { fontSize: 15.5, fontWeight: '700', color: T.charcoal, letterSpacing: -0.2 },
  multiTxt: { flex: 1, fontSize: 14.5, lineHeight: 20, color: T.ink2 },
  page: { paddingHorizontal: S.xl, paddingTop: S.md, gap: 14 },
  num: { fontSize: 22, fontWeight: '700', color: T.charcoal, letterSpacing: 0.4, fontVariant: ['tabular-nums'] },
  okIcon: { width: 60, height: 60, borderRadius: 30, backgroundColor: T.ok, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  step: { flexDirection: 'row', gap: 12, padding: 16, alignItems: 'center' },
  stepLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: T.line },
  line: { flexDirection: 'row', gap: 12, padding: 14 },
  lineSep: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: T.line },
  thumb: { width: 72, height: 90, borderRadius: R.xs, overflow: 'hidden', backgroundColor: T.sand, alignItems: 'center', justifyContent: 'center' },
  qtyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  stepper: { flexDirection: 'row', alignItems: 'center', backgroundColor: T.ivory, borderRadius: R.pill, borderWidth: StyleSheet.hairlineWidth, borderColor: T.lineStrong },
  stepBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  qn: { minWidth: 26, textAlign: 'center', fontSize: 15, fontWeight: '700', color: T.charcoal, fontVariant: ['tabular-nums'] },
  lt: { ...type.money, fontSize: 15 },
  sr: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  sv: { fontSize: 14, color: T.charcoal, fontVariant: ['tabular-nums'] },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 8, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: T.line },
  total: { ...type.money, fontSize: 20 },
  vhead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 4, marginTop: 4 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  errText: { fontSize: 13, fontWeight: '600', color: T.bad, marginTop: -4 },
  bar: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 18, paddingRight: 8, paddingVertical: 8 },
  barTotal: { ...type.money, fontSize: 19 },
});
