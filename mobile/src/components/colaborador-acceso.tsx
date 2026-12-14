// Acceso del colaborador a Mi Tienda Solidaria desde la ficha de la app (2026-12-13): invitar, ver y revocar invitaciones,
// suspender o reactivar el acceso. Mismas reglas que la web (tienda-admin.js): el servidor valida todo (manage-users
// «invite_collaborator», tienda_colab_invitacion_revocar, tienda_colab_acceso). Sin diálogos superpuestos: dentro de la hoja
// (pageSheet) de iOS un Modal no se presenta, así que los campos van en línea y las confirmaciones usan Alert nativo.
import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Campo, Entrada, EntradaCorreo } from '@/components/tienda-form';
import { Button } from '@/components/ui';
import { sans } from '@/constants/theme';
import { supabase } from '@/lib/supabase';
import { errorEmail, normalizarEmail } from '@/lib/tienda-form';

const T = { terracotta: '#A44840', charcoal: '#292524', muted: '#8A817C' };
const ESTADO_INV: Record<string, [string, string]> = {
  pendiente: ['Pendiente', '#9a6a00'], usada: ['Aceptada', '#2f7a4f'], revocada: ['Revocada', T.muted], expirada: ['Caducada', '#9a6a00'], bloqueada: ['Bloqueada', '#b3261e'],
};
type Invitacion = { id: string; email: string; estado: string; expira_at: string; created_at: string; motivo?: string | null };
type Acceso = { acceso_estado?: string | null; cuenta?: { email: string; nombre?: string | null } | null; invitaciones?: Invitacion[] };
type Colab = { id: string; nombre_comercial: string; contacto_nombre: string | null; contacto_email: string | null; contacto_telefono: string | null; activo: boolean };

const fecha = (v: string) => new Date(v).toLocaleDateString('es-DO', { dateStyle: 'medium' });
const msg = (e: unknown) => (e instanceof Error ? e.message : (e as { message?: string })?.message) || 'No se pudo completar la acción.';
const confirmar = (titulo: string, texto: string, accion: string, destructivo = false) => new Promise<boolean>((res) =>
  Alert.alert(titulo, texto, [{ text: 'Cancelar', style: 'cancel', onPress: () => res(false) }, { text: accion, style: destructivo ? 'destructive' : 'default', onPress: () => res(true) }]));

/** Llama a manage-users conservando el cuerpo de la respuesta de error (needsConfirmation, cuenta). */
async function invitar(body: Record<string, unknown>): Promise<{ ok?: boolean; error?: string; message?: string; needsConfirmation?: boolean; conflicto?: boolean; cuenta?: { nombre?: string; email?: string } }> {
  const { data, error } = await supabase.functions.invoke('manage-users', { body: { action: 'invite_collaborator', ...body } });
  if (!error) return data;
  const ctx = (error as { context?: Response }).context;
  if (ctx) { try { return await ctx.clone().json(); } catch { /* sin cuerpo */ } }
  return { ok: false, error: error.message };
}

export function AccesoColaborador({ v, puedeGestionar, onCambio }: { v: Colab; puedeGestionar: boolean; onCambio?: () => void }) {
  const [acc, setAcc] = useState<Acceso | null>(null);
  const [fallo, setFallo] = useState('');
  const [form, setForm] = useState<null | { email: string; error: string }>(null);
  const [motivo, setMotivo] = useState<null | { texto: string; error: string }>(null);
  const [busy, setBusy] = useState(false);

  const cargar = useCallback(async () => {
    const { data, error } = await supabase.rpc('tienda_colab_acceso_admin', { p_vendedor: v.id });
    if (error) setFallo(error.message); else { setAcc(data as Acceso); setFallo(''); }
  }, [v.id]);
  useEffect(() => { const t0 = setTimeout(() => { void cargar(); }, 0); return () => clearTimeout(t0); }, [cargar]);
  const tras = async () => { await cargar(); onCambio?.(); };
  const correr = async (fn: () => Promise<void>) => { if (busy) return; setBusy(true); try { await fn(); } catch (e) { Alert.alert('No se pudo completar', msg(e)); } finally { setBusy(false); } };

  const invs = acc?.invitaciones ?? [];
  const pendiente = invs.some((i) => i.estado === 'pendiente');
  const fichaLista = !errorEmail(normalizarEmail(v.contacto_email || ''), true) && /^\+[1-9][0-9]{7,14}$/.test(String(v.contacto_telefono || ''));
  const puedeInvitar = puedeGestionar && !!acc && !acc.cuenta && v.activo && !pendiente;
  const conCuenta = puedeGestionar && !!acc?.cuenta && ['activo', 'suspendido'].includes(acc?.acceso_estado || '');
  const activo = acc?.acceso_estado === 'activo';

  const mandar = async (email: string) => {
    let r = await invitar({ vendedorId: v.id, email, nombre: v.contacto_nombre || v.nombre_comercial });
    if (r.needsConfirmation) {
      const ok = await confirmar('Ese correo ya tiene cuenta', `${r.error ?? ''}\n\nCuenta: ${r.cuenta?.nombre || r.cuenta?.email || email}`, 'Invitar esa cuenta');
      if (!ok) return;
      r = await invitar({ vendedorId: v.id, email, confirmExisting: true });
    }
    if (r.conflicto) { Alert.alert('No se puede invitar a esa cuenta', r.error || ''); return; }
    if (!r.ok) throw new Error(r.error || 'No se pudo crear la invitación.');
    setForm(null); await tras();
    Alert.alert('Invitación enviada', r.message || `Le llegará un correo a ${email} para crear su contraseña y entrar en Mi Tienda Solidaria.`);
  };
  const enviar = () => correr(async () => {
    const email = normalizarEmail(form?.email || '').toLowerCase();
    const e = errorEmail(email, true);
    if (e) { setForm((p) => (p ? { ...p, error: e } : p)); return; }
    await mandar(email);
  });
  // Reenvío: una invitación nueva sustituye a la pendiente (la base la revoca) y llega un correo con un enlace nuevo.
  const reenviar = (i: Invitacion) => correr(async () => {
    if (!(await confirmar('Reenviar invitación', `Se enviará un correo nuevo a ${i.email} con un enlace nuevo. El enlace anterior dejará de funcionar.`, 'Reenviar'))) return;
    await mandar(i.email);
  });

  const revocar = (i: Invitacion) => correr(async () => {
    if (!(await confirmar('Revocar invitación', `${i.email}\n\nEl enlace del correo dejará de funcionar. Después podrás enviar una nueva.`, 'Revocar', true))) return;
    const { error } = await supabase.rpc('tienda_colab_invitacion_revocar', { p_id: i.id, p_motivo: null });
    if (error) throw error;
    await tras();
  });

  const cambiarAcceso = () => correr(async () => {
    const texto = (motivo?.texto || '').trim();
    if (texto.length < 10) { setMotivo((p) => (p ? { ...p, error: 'Indica el motivo (mínimo 10 caracteres).' } : p)); return; }
    const { error } = await supabase.rpc('tienda_colab_acceso', { p_vendedor: v.id, p_activo: !activo, p_motivo: texto });
    if (error) throw error;
    setMotivo(null); await tras();
    Alert.alert(activo ? 'Acceso suspendido' : 'Acceso reactivado');
  });

  if (fallo) return <Text style={a.error}>{fallo}</Text>;
  if (!acc) return <ActivityIndicator color={T.terracotta} style={{ marginVertical: 12 }} />;
  const bloqueo = acc.acceso_estado === 'bloqueado' ? invs.find((i) => i.estado === 'bloqueada') : undefined;
  return (
    <View style={{ gap: 12 }}>
      {bloqueo ? <View style={a.bloqueo} accessibilityRole="alert">
        <Text style={a.bloqueoTit}>No se pudo vincular la cuenta</Text>
        <Text style={a.bloqueoTxt}>{bloqueo.email}: {bloqueo.motivo || 'la cuenta no puede ser colaborador'}. Envía una invitación nueva a otro correo, o quita antes a esa cuenta su rol o permisos en Usuarios y roles y vuelve a invitarla.</Text>
      </View> : null}
      {invs.length ? <View style={{ gap: 6 }}>
        <Text style={a.cap}>Invitaciones</Text>
        <View style={a.card}>
          {invs.slice(0, 5).map((i, n) => { const e = ESTADO_INV[i.estado] ?? [i.estado, T.muted]; return (
            <View key={i.id} style={[a.fila, n < Math.min(invs.length, 5) - 1 && a.linea]}>
              <Ionicons name="mail-outline" size={17} color={T.terracotta} style={{ marginTop: 2 }} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={a.valor} selectable numberOfLines={1}>{i.email}</Text>
                <Text style={a.sub}>{[`Enviada el ${fecha(i.created_at)}`, i.estado === 'pendiente' ? `caduca el ${fecha(i.expira_at)}` : null, i.motivo].filter(Boolean).join(' · ')}</Text>
                <Text style={[a.estado, { color: e[1] }]}>{e[0]}</Text>
              </View>
              {puedeGestionar && i.estado === 'pendiente' ? <View style={{ alignItems: 'flex-end', gap: 10 }}>
                <Pressable accessibilityRole="button" accessibilityLabel={`Reenviar la invitación a ${i.email}`} disabled={busy} onPress={() => void reenviar(i)} hitSlop={8}><Text style={a.link}>Reenviar</Text></Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={`Revocar la invitación de ${i.email}`} disabled={busy} onPress={() => void revocar(i)} hitSlop={8}><Text style={[a.link, { color: T.muted }]}>Revocar</Text></Pressable>
              </View> : null}
            </View>); })}
        </View>
      </View> : null}

      {puedeInvitar && !form ? (fichaLista
        ? <Button label={invs.length ? 'Enviar una invitación nueva' : 'Invitar a Mi Tienda Solidaria'} icon="paper-plane-outline" onPress={() => setForm({ email: v.contacto_email || '', error: '' })} />
        : <Text style={a.nota}>Para invitar, completa en la ficha (Editar) un correo de contacto válido y un teléfono de contacto con prefijo internacional.</Text>) : null}

      {form ? <View style={[a.card, { padding: 14, gap: 10 }]}>
        <Text style={a.titulo}>Invitar a {v.nombre_comercial}</Text>
        <Campo label="Correo de acceso" required error={form.error} hint="Recibirá el correo para crear su contraseña. Puede ser el mismo correo de contacto u otro.">
          <EntradaCorreo placeholder="nombre@ejemplo.com" value={form.email} error={form.error} onChangeText={(x) => setForm({ email: x, error: '' })} accessibilityLabel="Correo de acceso" autoFocus />
        </Campo>
        <Button label={busy ? 'Enviando…' : 'Enviar invitación'} icon="paper-plane-outline" onPress={() => void enviar()} />
        <Button label="Cancelar" variant="ghost" onPress={() => setForm(null)} />
      </View> : null}

      {conCuenta && !motivo ? <Button label={activo ? 'Suspender acceso' : 'Reactivar acceso'} variant="ghost" icon={activo ? 'pause-circle-outline' : 'play-circle-outline'} onPress={() => setMotivo({ texto: '', error: '' })} /> : null}
      {motivo ? <View style={[a.card, { padding: 14, gap: 10 }]}>
        <Text style={a.titulo}>{activo ? 'Suspender acceso' : 'Reactivar acceso'}</Text>
        <Text style={a.sub}>{activo ? 'La cuenta deja de entrar en Mi Tienda Solidaria. Sus artículos, pedidos e historial se conservan.' : 'La cuenta recupera el acceso de colaborador.'}</Text>
        <Campo label="Motivo" required error={motivo.error}><Entrada value={motivo.texto} error={motivo.error} onChangeText={(x) => setMotivo({ texto: x, error: '' })} multiline maxLength={500} accessibilityLabel="Motivo" /></Campo>
        <Button label={busy ? '…' : activo ? 'Suspender' : 'Reactivar'} onPress={() => void cambiarAcceso()} />
        <Button label="Cancelar" variant="ghost" onPress={() => setMotivo(null)} />
      </View> : null}
    </View>
  );
}

const a = StyleSheet.create({
  cap: { fontFamily: sans, fontSize: 12, fontWeight: '700', letterSpacing: 0.8, color: T.muted, textTransform: 'uppercase', marginLeft: 4 },
  card: { backgroundColor: '#fff', borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(41,37,36,0.08)', overflow: 'hidden' },
  fila: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  linea: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(41,37,36,0.08)' },
  valor: { fontFamily: sans, fontSize: 15, color: T.charcoal },
  sub: { fontFamily: sans, fontSize: 13, color: T.muted, marginTop: 2 },
  estado: { fontFamily: sans, fontSize: 13, fontWeight: '600', marginTop: 3 },
  link: { fontFamily: sans, fontSize: 15, fontWeight: '600', color: T.terracotta },
  titulo: { fontFamily: sans, fontSize: 17, fontWeight: '700', color: T.charcoal },
  nota: { fontFamily: sans, fontSize: 13, color: T.muted, marginHorizontal: 4 },
  error: { fontFamily: sans, fontSize: 14, color: '#b3261e' },
  bloqueo: { backgroundColor: '#fdf0ee', borderRadius: 14, padding: 14, gap: 4 },
  bloqueoTit: { fontFamily: sans, fontSize: 15, fontWeight: '700', color: '#7a2a22' },
  bloqueoTxt: { fontFamily: sans, fontSize: 14, lineHeight: 20, color: '#7a2a22' },
});
