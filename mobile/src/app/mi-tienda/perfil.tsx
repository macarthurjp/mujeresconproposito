import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { Image } from 'expo-image';

import { m, Nota } from '@/components/mi-tienda-ui';
import { Campo, Entrada, EntradaCorreo, opcionesPais, Selector, Telefono } from '@/components/tienda-form';
import { Button } from '@/components/ui';
import { C } from '@/constants/theme';
import { cambiosPerfil, ETIQUETA_REVISION } from '@/lib/mi-tienda';
import { supabase } from '@/lib/supabase';
import { analizarTelefono, errorEmail, formatoTelefono, normalizarEmail, paisTexto, pct, telefonoParaEditar } from '@/lib/tienda-form';

type Perfil = Record<string, unknown> & { id: string; nombre_comercial: string; pais: string | null; perfil_pendiente: Record<string, string> | null; perfil_pendiente_at: string | null; perfil_revision_motivo: string | null;
  aporte_modo: string; aporte_pct: number | null; frecuencia_liquidacion: string; moneda: string; correo_acceso: string | null };
const FRECUENCIA: Record<string, string> = { a_demanda: 'A demanda', semanal: 'Semanal', quincenal: 'Quincenal', mensual: 'Mensual', trimestral: 'Trimestral' };
const s = (v: unknown) => (v == null ? '' : String(v));

export default function PerfilColaborador() {
  const [p, setP] = useState<Perfil | null>(null);
  const [editando, setEditando] = useState(false);
  const [f, setF] = useState<Record<string, string>>({});
  const [tels, setTels] = useState({ tp: { pais: 'DO', numero: '' }, ct: { pais: 'DO', numero: '' } });
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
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
  const fila = (k: string, v: string) => <View key={k} style={{ gap: 2 }}><Text style={[m.muted, { fontSize: 12.5 }]}>{k}</Text><Text style={{ color: C.ink, fontSize: 15 }}>{v || '—'}</Text></View>;
  return (
    <ScrollView contentContainerStyle={m.page}>
      {Object.keys(pend).length ? <Nota>En revisión por MCP930: {Object.keys(pend).map((k) => ETIQUETA_REVISION[k] ?? k).join(', ')}. Hasta entonces se mantienen los datos aprobados.</Nota> : null}
      {p.perfil_revision_motivo ? <Nota tono="alerta">MCP930 no aceptó tu último cambio de perfil: {p.perfil_revision_motivo}</Nota> : null}
      <View style={m.card}>{p.logo_url ? <Image source={{uri:s(p.logo_url)}} contentFit="contain" style={{width:96,height:96,alignSelf:'flex-start',marginBottom:8,borderRadius:16,backgroundColor:C.fill}} accessibilityLabel={`Logotipo de ${p.nombre_comercial}`} /> : null}<Text style={m.h3}>Datos comerciales</Text>{fila('Nombre comercial', p.nombre_comercial)}{fila('Descripción', s(p.descripcion_comercial))}{fila('Dirección', s(p.direccion))}
        {fila('Persona de contacto', s(p.contacto_nombre))}{fila('Correo de contacto', s(p.contacto_email))}{fila('Teléfono de contacto', formatoTelefono(s(p.contacto_telefono)))}{fila('Teléfono para compradores', formatoTelefono(s(p.telefono_publico)))}{fila('Redes sociales', Object.entries((p.redes as Record<string,string>|null)||{}).filter(([,v])=>v).map(([k,v])=>`${k}: ${v}`).join(' · '))}</View>
      <View style={m.card}><Text style={m.h3}>Datos legales y de pago</Text>{fila('Nombre legal', s(p.nombre_legal))}{fila('País', paisTexto(p.pais))}{fila('Instrucciones de pago', s(p.instrucciones_pago))}{fila('Datos bancarios', p.datos_bancarios ? 'Registrados' : '')}</View>
      <View style={m.card}><Text style={m.h3}>Acuerdo con MCP930 (solo lectura)</Text>{fila('Aporte solidario', p.aporte_modo === 'general' ? `General del ${pct(p.aporte_pct ?? 0)}` : 'Por artículo')}{fila('Frecuencia de liquidación', FRECUENCIA[p.frecuencia_liquidacion] ?? p.frecuencia_liquidacion)}{fila('Moneda', p.moneda)}</View>
      <View style={m.card}><Text style={m.h3}>Acceso</Text>{fila('Correo de acceso', s(p.correo_acceso))}<Text style={m.muted}>Para cambiar la contraseña o el correo de acceso usa Mi Tienda Solidaria en la web.</Text></View>
      <Button label="Editar perfil" icon="create-outline" onPress={editar} />
    </ScrollView>
  );
}
