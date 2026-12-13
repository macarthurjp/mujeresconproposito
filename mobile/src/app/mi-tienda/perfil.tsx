import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';

import { AccesoCuenta, type CambioAcceso } from '@/components/acceso-cuenta';
import { Fila, Grupo, iniciales } from '@/components/colaborador-ficha';
import { m, Nota } from '@/components/mi-tienda-ui';
import { T } from '@/components/tienda-ds';
import { Campo, Entrada, EntradaCorreo, opcionesPais, Selector, Telefono } from '@/components/tienda-form';
import { Button } from '@/components/ui';
import { C } from '@/constants/theme';
import { cambiosPerfil, ETIQUETA_REVISION } from '@/lib/mi-tienda';
import { uploadImage } from '@/lib/admin';
import { procesarAvisos } from '@/lib/avisos-cola';
import { supabase } from '@/lib/supabase';
import { whatsappNumber } from '@/lib/tienda-pure';
import { analizarTelefono, errorEmail, formatoTelefono, normalizarEmail, paisTexto, pct, telefonoParaEditar } from '@/lib/tienda-form';

type Perfil = Record<string, unknown> & { id: string; nombre_comercial: string; pais: string | null; perfil_pendiente: Record<string, string> | null; perfil_pendiente_at: string | null; perfil_revision_motivo: string | null;
  aporte_modo: string; aporte_pct: number | null; frecuencia_liquidacion: string; moneda: string; correo_acceso: string | null };
const LOGO_BLANCO = require('@/assets/images/mcp-logo-blanco.png');
const FLOR_BLANCA = require('@/assets/images/flor-blanca.png');
const FRECUENCIA: Record<string, string> = { a_demanda: 'A demanda', semanal: 'Semanal', quincenal: 'Quincenal', mensual: 'Mensual', trimestral: 'Trimestral' };
const s = (v: unknown) => (v == null ? '' : String(v));
/** Enlace de red social: acepta usuario («@costura»), dominio o URL completa. */
const urlRed = (v: string, base: string) => (/^https?:\/\//i.test(v) ? v : base + v.replace(/^@/, '').replace(/^(www\.)?(instagram|facebook)\.com\//i, ''));

export default function PerfilColaborador() {
  const [p, setP] = useState<Perfil | null>(null);
  const [editando, setEditando] = useState(false);
  const [f, setF] = useState<Record<string, string>>({});
  const [tels, setTels] = useState({ tp: { pais: 'DO', numero: '' }, ct: { pais: 'DO', numero: '' } });
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [cambio, setCambio] = useState<CambioAcceso | null>(null);
  const cargar = useCallback(async () => { const r = await supabase.rpc('tienda_portal_perfil'); setP((r.data as Perfil) ?? null); }, []);
  useFocusEffect(useCallback(() => { void cargar(); }, [cargar]));

  const editar = () => {
    if (!p) return; const pend = p.perfil_pendiente ?? {};
    const redes = (p.redes as Record<string,string> | null) ?? {};
    setF({ nombre_comercial: s(p.nombre_comercial), descripcion_comercial: s(p.descripcion_comercial), direccion: s(p.direccion), contacto_nombre: s(p.contacto_nombre), contacto_email: s(p.contacto_email),
      instagram: s(redes.instagram), facebook: s(redes.facebook), web: s(redes.web), nombre_legal: s(pend.nombre_legal ?? p.nombre_legal), pais: s(pend.pais ?? p.pais), instrucciones_pago: s(pend.instrucciones_pago ?? p.instrucciones_pago), datos_bancarios: s(pend.datos_bancarios ?? p.datos_bancarios) });
    setTels({ tp: telefonoParaEditar(s(p.telefono_publico), p.pais || 'DO'), ct: telefonoParaEditar(s(p.contacto_telefono), p.pais || 'DO') }); setErr({}); setEditando(true);
  };
  const set = (k: string, v: string) => { setF((x) => ({ ...x, [k]: v })); if (err[k]) setErr((e) => ({ ...e, [k]: '' })); };
  const guardar = async () => {
    if (!p || busy) return;
    const email = normalizarEmail(f.contacto_email).toLowerCase(); const tp = analizarTelefono(tels.tp.numero, tels.tp.pais); const ct = analizarTelefono(tels.ct.numero, tels.ct.pais);
    const e = { nombre_comercial: f.nombre_comercial.trim() ? '' : 'El nombre comercial es obligatorio.', contacto_email: errorEmail(email, true), tp: tp.empty ? '' : tp.error, ct: ct.empty ? 'El teléfono de contacto es obligatorio.' : ct.error };
    setErr(e); if (Object.values(e).some(Boolean)) return;
    const nuevo: Record<string, unknown> = { nombre_comercial: f.nombre_comercial.trim(), descripcion_comercial: f.descripcion_comercial.trim(), direccion: f.direccion.trim(), contacto_nombre: f.contacto_nombre.trim(), contacto_email: email,
      telefono_publico: tp.empty ? '' : tp.e164, contacto_telefono: ct.empty ? '' : ct.e164, redes: { instagram:f.instagram.trim(), facebook:f.facebook.trim(), web:f.web.trim() }, nombre_legal: f.nombre_legal.trim(), pais: f.pais, instrucciones_pago: f.instrucciones_pago.trim(), datos_bancarios: f.datos_bancarios.trim() };
    const datos = cambiosPerfil(p, nuevo);
    if (!Object.keys(datos).length) return setEditando(false);
    setBusy(true);
    const r = await supabase.rpc('tienda_portal_perfil_guardar', { p_datos: datos });
    setBusy(false);
    if (r.error) return Alert.alert('No se pudo guardar', r.error.message);
    void procesarAvisos();
    const enRev = ((r.data as { en_revision?: string[] } | null)?.en_revision ?? []).length;
    Alert.alert(enRev ? 'Guardado' : 'Perfil actualizado', enRev ? 'Los datos legales y de pago quedan en revisión de MCP930.' : undefined);
    setEditando(false); void cargar();
  };

  if (!p) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.wine} /></View>;
  const pend = p.perfil_pendiente ?? {};
  if (editando) return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={m.page} keyboardShouldPersistTaps="handled">
        <View style={m.card}>
          <Text style={m.h3}>Datos comerciales · se aplican al momento</Text>
          <Campo label="Nombre comercial" required error={err.nombre_comercial}><Entrada value={f.nombre_comercial} error={err.nombre_comercial} onChangeText={(x) => set('nombre_comercial', x)} maxLength={120} accessibilityLabel="Nombre comercial" /></Campo>
          <Campo label="Descripción" optional><Entrada value={f.descripcion_comercial} multiline onChangeText={(x) => set('descripcion_comercial', x)} maxLength={1000} accessibilityLabel="Descripción comercial" /></Campo>
          <Campo label="Dirección" optional><Entrada value={f.direccion} onChangeText={(x) => set('direccion', x)} maxLength={300} accessibilityLabel="Dirección" /></Campo>
          <Campo label="Persona de contacto" optional><Entrada value={f.contacto_nombre} onChangeText={(x) => set('contacto_nombre', x)} maxLength={120} accessibilityLabel="Persona de contacto" /></Campo>
          <Campo label="Correo de contacto comercial" required error={err.contacto_email} hint="Es distinto del correo de acceso; puedes usar la misma dirección."><EntradaCorreo value={f.contacto_email} error={err.contacto_email} onChangeText={(x) => set('contacto_email', x)} accessibilityLabel="Correo de contacto comercial" /></Campo>
          <Campo label="Teléfono de contacto (WhatsApp)" required error={err.ct}><Telefono pais={tels.ct.pais} numero={tels.ct.numero} error={err.ct} accessibilityLabel="Teléfono de contacto" onChange={(x) => { setTels((t) => ({ ...t, ct: x })); setErr((e) => ({ ...e, ct: '' })); }} /></Campo>
          <Campo label="Teléfono para compradores" optional error={err.tp}><Telefono pais={tels.tp.pais} numero={tels.tp.numero} error={err.tp} accessibilityLabel="Teléfono para compradores" onChange={(x) => { setTels((t) => ({ ...t, tp: x })); setErr((e) => ({ ...e, tp: '' })); }} /></Campo>
        </View>
        <View style={m.card}><Text style={m.h3}>Redes y sitio web</Text>
          <Campo label="Instagram" optional><Entrada value={f.instagram} onChangeText={(x) => set('instagram', x)} maxLength={200} accessibilityLabel="Instagram" /></Campo>
          <Campo label="Facebook" optional><Entrada value={f.facebook} onChangeText={(x) => set('facebook', x)} maxLength={200} accessibilityLabel="Facebook" /></Campo>
          <Campo label="Sitio web" optional><Entrada value={f.web} onChangeText={(x) => set('web', x)} maxLength={200} autoCapitalize="none" keyboardType="url" accessibilityLabel="Sitio web" /></Campo>
        </View>
        <View style={m.card}>
          <Text style={m.h3}>Datos legales y de pago · revisa MCP930</Text>
          <Campo label="Nombre legal" optional><Entrada value={f.nombre_legal} onChangeText={(x) => set('nombre_legal', x)} maxLength={200} accessibilityLabel="Nombre legal" /></Campo>
          <Campo label="País" optional><Selector value={f.pais} options={opcionesPais(true)} title="País" placeholder="Elige tu país" onChange={(x) => set('pais', x)} /></Campo>
          <Campo label="Instrucciones de pago" optional hint="Se muestran al comprador en su orden."><Entrada value={f.instrucciones_pago} multiline onChangeText={(x) => set('instrucciones_pago', x)} maxLength={1000} accessibilityLabel="Instrucciones de pago" /></Campo>
          <Campo label="Datos bancarios" optional hint="Solo para MCP930 (no se publican)."><Entrada value={f.datos_bancarios} multiline onChangeText={(x) => set('datos_bancarios', x)} maxLength={1000} accessibilityLabel="Datos bancarios" /></Campo>
        </View>
        <Button label={busy ? 'Guardando…' : 'Guardar perfil'} icon="checkmark-circle-outline" onPress={() => void guardar()} />
        <Button label="Cancelar" variant="ghost" onPress={() => setEditando(false)} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
  const redes = (p.redes as Record<string, string> | null) ?? {};
  const enRevision = (k: string) => (k in pend ? 'En revisión por MCP930' : null);
  const wa = whatsappNumber(s(p.contacto_telefono));
  const acciones = [
    wa ? { icon: 'logo-whatsapp' as const, label: 'WhatsApp', url: `https://wa.me/${wa}` } : null,
    p.contacto_email ? { icon: 'mail-outline' as const, label: 'Correo', url: `mailto:${s(p.contacto_email)}` } : null,
    redes.instagram ? { icon: 'logo-instagram' as const, label: 'Instagram', url: urlRed(redes.instagram, 'https://instagram.com/') } : null,
    redes.facebook ? { icon: 'logo-facebook' as const, label: 'Facebook', url: urlRed(redes.facebook, 'https://facebook.com/') } : null,
    redes.web ? { icon: 'globe-outline' as const, label: 'Web', url: urlRed(redes.web, 'https://') } : null,
  ].filter(Boolean) as { icon: keyof typeof Ionicons.glyphMap; label: string; url: string }[];

  // Foto del negocio: se sube a su carpeta (tienda/colaboradores/<id>) y se aplica al momento (campo directo, sin revisión).
  const cambiarFoto = () => {
    const elegir = async () => {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return Alert.alert('Sin acceso a las fotos', 'Permite el acceso a tus fotos en Ajustes para elegir la imagen.');
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1 });
      if (r.canceled || !r.assets?.[0]) return;
      const img = r.assets[0];
      setSubiendo(true);
      try {
        const url = await uploadImage(img.uri, { width: img.width, height: img.height }, 'tienda', `colaboradores/${p.id}`);
        const g = await supabase.rpc('tienda_portal_perfil_guardar', { p_datos: { logo_url: url } });
        if (g.error) throw new Error(g.error.message);
        await cargar();
      } catch (e) { Alert.alert('No se pudo cambiar la foto', e instanceof Error ? e.message : 'Inténtalo de nuevo.'); } finally { setSubiendo(false); }
    };
    const quitar = async () => {
      const g = await supabase.rpc('tienda_portal_perfil_guardar', { p_datos: { logo_url: '' } });
      if (g.error) return Alert.alert('No se pudo quitar la foto', g.error.message);
      await cargar();
    };
    Alert.alert('Foto del negocio', 'Se muestra en tu perfil y junto a tus artículos.', [
      { text: 'Elegir de la fototeca', onPress: () => void elegir() },
      ...(p.logo_url ? [{ text: 'Quitar foto', style: 'destructive' as const, onPress: () => void quitar() }] : []),
      { text: 'Cancelar', style: 'cancel' as const },
    ]);
  };

  return (
    <ScrollView contentContainerStyle={[m.page, { paddingTop: 0 }]}>
      <View style={h.cabecera}>
        <LinearGradient colors={['#c2685d', '#a64b43', '#7f3530']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={h.portada}>
          {/* Marca de Mujeres con Propósito: logotipo blanco y flor de marca de agua (igual que la web) */}
          <Image source={LOGO_BLANCO} style={h.logoMarca} contentFit="contain" accessible={false} />
          <Image source={FLOR_BLANCA} style={h.flor} contentFit="contain" accessible={false} />
        </LinearGradient>
        <Pressable accessibilityRole="button" accessibilityLabel={p.logo_url ? 'Cambiar la foto del negocio' : 'Añadir una foto del negocio'} onPress={cambiarFoto} style={h.logoWrap}>
          {p.logo_url ? <Image source={{ uri: s(p.logo_url) }} contentFit="cover" style={h.logo} accessibilityIgnoresInvertColors />
            : <View style={[h.logo, h.logoVacio]}><Text style={h.iniciales}>{iniciales(p.nombre_comercial)}</Text></View>}
          <View style={h.camara}>{subiendo ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="camera" size={16} color="#fff" />}</View>
        </Pressable>
        <Text style={h.nombre}>{p.nombre_comercial}</Text>
        <View style={h.metaFila}>
          {p.codigo ? <Text style={h.codigo}>{s(p.codigo)}</Text> : null}
          <View style={h.estado}><View style={h.estadoPunto} /><Text style={h.estadoTxt}>Colaborador activo</Text></View>
        </View>
        {p.descripcion_comercial ? <Text style={h.descripcion}>{s(p.descripcion_comercial)}</Text> : null}
        {acciones.length ? <View style={h.acciones}>{acciones.map((x) => (
          <Pressable key={x.label} accessibilityRole="link" accessibilityLabel={x.label} onPress={() => void Linking.openURL(x.url)} style={({ pressed }) => [h.accion, pressed && { opacity: 0.7 }]}>
            <View style={h.accionIcono}><Ionicons name={x.icon} size={19} color={T.terracotta} /></View>
            <Text style={h.accionTxt}>{x.label}</Text>
          </Pressable>))}</View> : null}
      </View>

      {Object.keys(pend).length ? <Nota>En revisión por MCP930: {Object.keys(pend).map((k) => ETIQUETA_REVISION[k] ?? k).join(', ')}. Hasta entonces se mantienen los datos aprobados.</Nota> : null}
      {p.perfil_revision_motivo ? <Nota tono="alerta">MCP930 no aceptó tu último cambio de perfil: {p.perfil_revision_motivo}</Nota> : null}

      <Grupo titulo="Contacto">
        <Fila icon="person-outline" label="Persona de contacto" valor={s(p.contacto_nombre)} />
        <Fila icon="mail-outline" label="Correo de contacto" valor={s(p.contacto_email)} />
        <Fila icon="logo-whatsapp" label="Teléfono de contacto (WhatsApp)" valor={p.contacto_telefono ? formatoTelefono(s(p.contacto_telefono)) : null} />
        <Fila icon="call-outline" label="Teléfono para compradores" valor={p.telefono_publico ? formatoTelefono(s(p.telefono_publico)) : null} />
        <Fila icon="location-outline" label="Dirección" valor={s(p.direccion)} last />
      </Grupo>
      <Grupo titulo="Redes y sitio web">
        <Fila icon="logo-instagram" label="Instagram" valor={redes.instagram} />
        <Fila icon="logo-facebook" label="Facebook" valor={redes.facebook} />
        <Fila icon="globe-outline" label="Sitio web" valor={redes.web} last />
      </Grupo>
      <Grupo titulo="Datos legales y de pago">
        <Fila icon="business-outline" label="Nombre legal" valor={s(p.nombre_legal)} nota={enRevision('nombre_legal')} />
        <Fila icon="flag-outline" label="País" valor={p.pais ? paisTexto(p.pais) : null} nota={enRevision('pais')} />
        <Fila icon="card-outline" label="Instrucciones de pago" valor={s(p.instrucciones_pago)} nota={enRevision('instrucciones_pago')} />
        <Fila icon="lock-closed-outline" label="Datos bancarios" valor={p.datos_bancarios ? 'Registrados (solo los ve MCP930)' : null} nota={enRevision('datos_bancarios')} last />
      </Grupo>
      <Grupo titulo="Acuerdo con MCP930">
        <Fila icon="heart-outline" label="Aporte solidario" valor={p.aporte_modo === 'general' ? `General del ${pct(p.aporte_pct ?? 0)}` : 'Por artículo'} />
        <Fila icon="repeat-outline" label="Frecuencia de liquidación" valor={FRECUENCIA[p.frecuencia_liquidacion] ?? p.frecuencia_liquidacion} />
        <Fila icon="cash-outline" label="Moneda" valor={p.moneda} last />
      </Grupo>
      <Grupo titulo="Acceso">
        <Fila icon="mail-outline" label="Correo de acceso" valor={s(p.correo_acceso)} onPress={() => setCambio('correo')} />
        <Fila icon="key-outline" label="Contraseña" accion="Cambiar contraseña" onPress={() => setCambio('clave')} last />
      </Grupo>
      <Button label="Editar perfil" icon="create-outline" onPress={editar} />
      {cambio ? <AccesoCuenta tipo={cambio} correoActual={s(p.correo_acceso) || null} onClose={() => { setCambio(null); void cargar(); }} /> : null}
    </ScrollView>
  );
}

const h = StyleSheet.create({
  cabecera: { alignItems: 'center', marginHorizontal: -20, marginBottom: 4 },
  portada: { alignSelf: 'stretch', height: 128, overflow: 'hidden' },
  logoMarca: { position: 'absolute', left: 18, top: 16, width: 112, height: 59, opacity: 0.95 },
  flor: { position: 'absolute', top: -40, right: -26, width: 150, height: 241, opacity: 0.18, transform: [{ rotate: '-14deg' }] },
  brillo: { position: 'absolute', width: 200, height: 200, borderRadius: 100, backgroundColor: 'rgba(255,255,255,0.10)' },
  logoWrap: { marginTop: -56, borderRadius: 32, boxShadow: '0 10px 26px rgba(41,37,36,0.22)' },
  logo: { width: 112, height: 112, borderRadius: 32, borderWidth: 4, borderColor: '#fff', backgroundColor: '#F4ECE6' },
  logoVacio: { alignItems: 'center', justifyContent: 'center', backgroundColor: T.terracotta },
  iniciales: { fontSize: 38, fontWeight: '700', color: '#fff', letterSpacing: 0.5 },
  camara: { position: 'absolute', right: -4, bottom: -4, width: 34, height: 34, borderRadius: 17, backgroundColor: T.charcoal, borderWidth: 3, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  nombre: { fontSize: 25, lineHeight: 30, fontWeight: '700', color: T.charcoal, letterSpacing: -0.5, textAlign: 'center', marginTop: 14, paddingHorizontal: 20 },
  metaFila: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  codigo: { fontSize: 13, fontWeight: '600', color: T.muted, letterSpacing: 0.4 },
  estado: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 11, backgroundColor: 'rgba(47,122,79,0.10)' },
  estadoPunto: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#2f7a4f' },
  estadoTxt: { fontSize: 12.5, fontWeight: '600', color: '#2f7a4f' },
  descripcion: { fontSize: 15, lineHeight: 21, color: T.ink2, textAlign: 'center', marginTop: 10, paddingHorizontal: 28 },
  acciones: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 18, marginTop: 16, paddingHorizontal: 20 },
  accion: { alignItems: 'center', gap: 5, minWidth: 60 },
  accionIcono: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(41,37,36,0.10)', boxShadow: '0 2px 6px rgba(41,37,36,0.06)' },
  accionTxt: { fontSize: 12, fontWeight: '600', color: T.ink2 },
});
