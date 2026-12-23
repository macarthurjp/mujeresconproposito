import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { AdminLogin } from '@/components/admin-login';
import { DiasPicker } from '@/components/dias-picker';
import { FieldRow, Group, InputRow, Row, SwitchRow } from '@/components/form';
import { HeaderBoton } from '@/components/header-boton';
import { tapFeedback } from '@/components/ui';
import { VacationCard } from '@/components/vacation-card';
import { C, sans } from '@/constants/theme';
import { cachedPeriodo, canAdmin, deletePeriodoBloqueado, listEventos, savePeriodoBloqueado, type AdminEvento } from '@/lib/admin';
import { loadBloqueos } from '@/lib/bloqueos';
import { avisoAutomatico, diasDe, errorBloqueo, ETIQUETA_ESTADO, estadoPeriodo, resumenDias } from '@/lib/bloqueos-pure';
import { useAdmin } from '@/lib/use-admin';

const aFecha = (v: string) => { const [y, m, d] = v.split('-').map(Number); return new Date(y, m - 1, d); };

/**
 * Create or edit days without meetings: holidays (every meeting) or only some meetings (e.g. the evening prayer).
 * Days are loose: tap each one in the calendar. Those meetings are not shown or announced on those days.
 */
export default function AdminPeriodoScreen() {
  const { access, ready } = useAdmin();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const editing = typeof id === 'string' && id.length > 0;
  const [original] = useState(() => (editing ? cachedPeriodo(id) : null));
  const [titulo, setTitulo] = useState(original?.titulo ?? '');
  const [mensaje, setMensaje] = useState(original?.mensaje ?? '');
  const [dias, setDias] = useState<string[]>(() => (original ? diasDe(original) : []));
  const [todas, setTodas] = useState(() => !original?.eventos?.length);
  const [eventos, setEventos] = useState<string[]>(() => (original?.eventos ?? []).map(String));
  const [reuniones, setReuniones] = useState<AdminEvento[] | null>(null);
  useEffect(() => { listEventos().then(setReuniones).catch(() => setReuniones([])); }, []);
  const [activa, setActiva] = useState(original?.activa ?? true);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const error = errorBloqueo({ titulo, mensaje, dias, todas, eventos });
    if (error) return Alert.alert('Revisa los datos', error);
    setSaving(true);
    try {
      // fecha_inicio/fecha_fin: the database recalculates them from the days.
      await savePeriodoBloqueado({
        titulo: titulo.trim(), mensaje: mensaje.trim() || null, fecha_inicio: dias[0], fecha_fin: dias[dias.length - 1],
        dias, eventos: todas ? null : eventos.map(Number), activa,
      }, editing ? id : undefined);
      void loadBloqueos(true); // the Reuniones tab and the agenda see it at once
      tapFeedback();
      router.back();
    } catch (e) {
      Alert.alert('No se pudo guardar', e instanceof Error ? e.message : '');
    } finally {
      setSaving(false);
    }
  };

  const remove = () => Alert.alert('Eliminar', `¿Eliminar «${titulo.trim() || 'estos días sin reunión'}»? Esas reuniones volverán a mostrarse en la web y la app y a avisarse esos días. Esta acción no se puede deshacer.`, [
    { text: 'Cancelar', style: 'cancel' },
    { text: 'Eliminar', style: 'destructive', onPress: async () => {
      try { await deletePeriodoBloqueado(id!); void loadBloqueos(true); router.back(); }
      catch (e) { Alert.alert('No se pudo eliminar', e instanceof Error ? e.message : ''); }
    } },
  ]);

  if (!ready) return <ActivityIndicator color={C.wine} style={{ marginTop: 40 }} />;
  if (!access) return <AdminLogin />;
  if (!canAdmin(access, 'events', editing ? 'edit' : 'create')) return <View style={{ flex: 1, padding: 18 }}><Text style={s.note}>No tienes permiso para esta acción de eventos y reuniones.</Text></View>;
  if (editing && !original) {
    return (
      <View style={s.errorBox}>
        <Stack.Screen options={{ title: 'Días sin reunión', headerLeft: () => <HeaderBoton label="Cerrar" onPress={() => router.back()} />, headerRight: () => null }} />
        <Ionicons name="alert-circle-outline" size={40} color={C.muted} />
        <Text style={s.errorTitle}>Ya no está en la lista</Text>
        <Text style={s.errorText}>Cierra y vuelve a abrirlo desde Eventos.</Text>
      </View>
    );
  }

  const total = dias.length;
  const resumen = resumenDias(dias);
  const estado = total ? estadoPeriodo({ fecha_inicio: dias[0], fecha_fin: dias[total - 1], activa }) : null;
  const nombres = todas ? [] : (reuniones ?? []).filter((e) => eventos.includes(String(e.id))).map((e) => e.titulo.trim());
  const toggleEvento = (eid: string) => { tapFeedback(); setEventos((list) => (list.includes(eid) ? list.filter((x) => x !== eid) : [...list, eid])); };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: editing ? 'Editar' : 'Días sin reunión',
          headerLeft: () => <HeaderBoton label="Cancelar" onPress={() => router.back()} />,
          headerRight: () => <HeaderBoton fuerte label={saving ? 'Guardando…' : 'Guardar'} disabled={saving} onPress={() => { void save(); }} />,
        }}
      />
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
        {/* Same card the members see in the Reuniones tab on those days. */}
        <View style={s.previewCard}>
          <Text style={s.previewKicker}>ASÍ LO VERÁN</Text>
          {total ? (
            <VacationCard
              bloqueo={{ id: 'vista', titulo: titulo.trim() || 'Nombre', mensaje: mensaje.trim() || null, fecha_inicio: dias[0], fecha_fin: dias[total - 1], dias, eventos: todas ? null : eventos.map(Number) }}
              selected={aFecha(dias[0])} onSelect={() => {}} resumes={null} reuniones={nombres} />
          ) : <Text style={s.previewEmpty}>Elige los días en el calendario para ver la tarjeta.</Text>}
          {resumen ? (
            <View style={s.previewMeta}>
              <Text style={s.previewRange} numberOfLines={2}>{resumen} · {total} {total === 1 ? 'día' : 'días'}</Text>
              {estado ? <Text style={[s.badge, estado === 'pausado' || estado === 'terminado' ? s.badgeMuted : s.badgeOn]}>{ETIQUETA_ESTADO[estado]}</Text> : null}
            </View>
          ) : null}
        </View>

        <Group header="Aviso" footer={mensaje.trim() ? 'Se muestra tu mensaje.' : 'Si dejas el mensaje vacío, el aviso se escribe solo con los días y las reuniones elegidas (como en la vista previa).'}>
          <InputRow label="Nombre" value={titulo} onChangeText={setTitulo} placeholder="Ej. Vacaciones de Navidad · Oración Vespertina" maxLength={120} />
          <FieldRow label="Mensaje (opcional)">
            <TextInput value={mensaje} onChangeText={setMensaje} multiline maxLength={500} placeholder={dias.length ? avisoAutomatico(dias, nombres, titulo) : 'Se escribe solo al elegir los días'} placeholderTextColor="#a99a97" style={s.textarea} />
          </FieldRow>
        </Group>

        {/* The day picker stands on its own (dark wine card), like the Reuniones calendar. */}
        <View style={s.daysSection}>
          <Text style={s.sectionHeader}>Días</Text>
          <DiasPicker value={dias} onChange={setDias} />
          <Text style={s.sectionFooter}>Toca cada día sin reunión; vuelve a tocarlo para quitarlo. Puedes elegir días sueltos de varios meses.</Text>
        </View>

        <Group header="Reuniones" footer={todas ? 'Esos días no habrá ninguna reunión (vacaciones).' : 'Solo se cancelan las reuniones marcadas; las demás siguen normales.'}>
          <SwitchRow icon="people" label="Todas las reuniones" sub={todas ? 'Vacaciones: ninguna reunión esos días' : 'Elige abajo cuáles se cancelan'} value={todas} onValueChange={setTodas} />
          {!todas ? (reuniones === null ? <ActivityIndicator color={C.wine} style={{ marginVertical: 14 }} /> : (
            <View>
              {reuniones.map((e, i) => {
                const on = eventos.includes(String(e.id));
                return (
                  <Pressable key={e.id} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={e.titulo}
                    onPress={() => toggleEvento(String(e.id))} style={({ pressed }) => [s.meetingRow, i > 0 && s.meetingSep, pressed && { backgroundColor: C.fill }]}>
                    <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={on ? C.wine : '#cbbdba'} />
                    <View style={{ flex: 1 }}>
                      <Text style={s.meetingTitle} numberOfLines={1}>{e.titulo.trim()}</Text>
                      <Text style={s.meetingSub} numberOfLines={1}>{e.horario}{e.activa ? '' : ' · oculta'}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )) : null}
        </Group>

        <Group header="Publicación">
          <SwitchRow icon="eye" label="Activo" sub={activa ? 'Se ve en la web y la app' : 'Pausado: no se ve y las reuniones siguen normales'} value={activa} onValueChange={setActiva} disabled={editing && !canAdmin(access, 'events', 'edit')} />
        </Group>

        {editing && canAdmin(access, 'events', 'delete') ? (
          <Group>
            <Row label="Eliminar" destructive chevron={false} onPress={remove} />
          </Group>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  page: { padding: 16, paddingBottom: 80 },
  note: { fontFamily: sans, fontSize: 15, color: C.muted },
  errorBox: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, paddingBottom: 60, backgroundColor: C.bg },
  errorTitle: { fontFamily: sans, fontSize: 19, fontWeight: '700', color: C.ink, marginTop: 14, textAlign: 'center' },
  errorText: { fontFamily: sans, fontSize: 15, lineHeight: 21, color: C.muted, marginTop: 6, textAlign: 'center' },
  previewCard: { borderRadius: 20, padding: 16, backgroundColor: C.card, boxShadow: '0 1px 2px rgba(63,38,35,0.04), 0 10px 26px rgba(63,38,35,0.07)', gap: 10, marginBottom: 22 },
  previewKicker: { fontFamily: sans, fontSize: 11, fontWeight: '800', letterSpacing: 1.2, color: C.wine },
  previewMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  previewRange: { fontFamily: sans, fontSize: 13, fontWeight: '600', color: C.ink, fontVariant: ['tabular-nums'] },
  badge: { fontFamily: sans, fontSize: 11, fontWeight: '700', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, overflow: 'hidden' },
  badgeOn: { color: '#fff', backgroundColor: C.wine },
  badgeMuted: { color: C.muted, backgroundColor: C.fill },
  textarea: { fontFamily: sans, fontSize: 16, lineHeight: 21, color: C.ink, minHeight: 72, textAlignVertical: 'top', paddingVertical: 6 },
  previewEmpty: { fontFamily: sans, fontSize: 14, color: C.muted, paddingVertical: 8 },
  daysSection: { marginTop: 26 },
  sectionHeader: { fontFamily: sans, fontSize: 13, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.4, marginLeft: 16, marginBottom: 7 },
  sectionFooter: { fontFamily: sans, fontSize: 13, color: C.muted, lineHeight: 18, marginHorizontal: 16, marginTop: 8 },
  meetingRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  meetingSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(60,40,38,0.12)' },
  meetingTitle: { fontFamily: sans, fontSize: 16, fontWeight: '600', color: C.ink },
  meetingSub: { fontFamily: sans, fontSize: 13, color: C.muted, marginTop: 1 },
});
