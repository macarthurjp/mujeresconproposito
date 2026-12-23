import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { AdminLogin } from '@/components/admin-login';
import { DateField } from '@/components/date-field';
import { FieldRow, Group, InputRow, Row, SwitchRow } from '@/components/form';
import { HeaderBoton } from '@/components/header-boton';
import { tapFeedback } from '@/components/ui';
import { C, sans } from '@/constants/theme';
import { cachedPeriodo, canAdmin, deletePeriodoBloqueado, savePeriodoBloqueado } from '@/lib/admin';
import { loadBloqueos } from '@/lib/bloqueos';
import { diasPeriodo, errorPeriodo, ETIQUETA_ESTADO, estadoPeriodo, rangoPeriodo } from '@/lib/bloqueos-pure';
import { useAdmin } from '@/lib/use-admin';

const aFecha = (v: string) => { const [y, m, d] = v.split('-').map(Number); return new Date(y, m - 1, d); };

/** Create or edit a blocked period (holidays): no meetings are shown or announced on those days. */
export default function AdminPeriodoScreen() {
  const { access, ready } = useAdmin();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const editing = typeof id === 'string' && id.length > 0;
  const [original] = useState(() => (editing ? cachedPeriodo(id) : null));
  const [titulo, setTitulo] = useState(original?.titulo ?? '');
  const [mensaje, setMensaje] = useState(original?.mensaje ?? '');
  const [desde, setDesde] = useState(original?.fecha_inicio ?? '');
  const [hasta, setHasta] = useState(original?.fecha_fin ?? '');
  const [activa, setActiva] = useState(original?.activa ?? true);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const error = errorPeriodo({ titulo, mensaje, desde, hasta });
    if (error) return Alert.alert('Revisa el periodo', error);
    setSaving(true);
    try {
      await savePeriodoBloqueado({ titulo: titulo.trim(), mensaje: mensaje.trim() || null, fecha_inicio: desde, fecha_fin: hasta, activa }, editing ? id : undefined);
      void loadBloqueos(true); // the Reuniones tab and the agenda see it at once
      tapFeedback();
      router.back();
    } catch (e) {
      Alert.alert('No se pudo guardar', e instanceof Error ? e.message : '');
    } finally {
      setSaving(false);
    }
  };

  const remove = () => Alert.alert('Eliminar periodo', `¿Eliminar «${titulo.trim() || 'este periodo'}»? Dejará de verse en la web y la app, y los avisos de reuniones volverán a enviarse esas fechas. Esta acción no se puede deshacer.`, [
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
        <Stack.Screen options={{ title: 'Periodo bloqueado', headerLeft: () => <HeaderBoton label="Cerrar" onPress={() => router.back()} />, headerRight: () => null }} />
        <Ionicons name="alert-circle-outline" size={40} color={C.muted} />
        <Text style={s.errorTitle}>Este periodo ya no está en la lista</Text>
        <Text style={s.errorText}>Cierra y vuelve a abrirlo desde Eventos.</Text>
      </View>
    );
  }

  const dias = diasPeriodo(desde, hasta);
  const rango = rangoPeriodo(desde, hasta);
  const estado = desde && hasta && hasta >= desde ? estadoPeriodo({ fecha_inicio: desde, fecha_fin: hasta, activa }) : null;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: editing ? 'Editar periodo' : 'Nuevo periodo',
          headerLeft: () => <HeaderBoton label="Cancelar" onPress={() => router.back()} />,
          headerRight: () => <HeaderBoton fuerte label={saving ? 'Guardando…' : 'Guardar'} disabled={saving} onPress={() => { void save(); }} />,
        }}
      />
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
        {/* Same card the members see in the Reuniones tab on those days. */}
        <View style={s.previewCard}>
          <Text style={s.previewKicker}>ASÍ LO VERÁN</Text>
          <View style={s.vacation}>
            <Ionicons name="lock-closed-outline" size={18} color={C.wine} />
            <View style={{ flex: 1 }}>
              <Text style={s.vacationTitle}>{titulo.trim() || 'Nombre del periodo'}</Text>
              <Text style={s.vacationMessage}>{mensaje.trim() || 'Periodo bloqueado'}</Text>
            </View>
          </View>
          {rango ? (
            <View style={s.previewMeta}>
              <Text style={s.previewRange}>{rango}{dias ? ` · ${dias} ${dias === 1 ? 'día' : 'días'}` : ''}</Text>
              {estado ? <Text style={[s.badge, estado === 'pausado' || estado === 'terminado' ? s.badgeMuted : s.badgeOn]}>{ETIQUETA_ESTADO[estado]}</Text> : null}
            </View>
          ) : null}
        </View>

        <Group header="Periodo">
          <InputRow label="Nombre" value={titulo} onChangeText={setTitulo} placeholder="Ej. Vacaciones de Navidad" maxLength={120} />
          <FieldRow label="Mensaje (opcional)">
            <TextInput value={mensaje} onChangeText={setMensaje} multiline maxLength={500} placeholder="Ej. Del 24 al 28 de diciembre no hay reuniones. Volvemos el 29." placeholderTextColor="#a99a97" style={s.textarea} />
          </FieldRow>
        </Group>

        <Group header="Fechas" footer="Días completos, ambos incluidos. Esos días no se muestran reuniones en la web ni en la app, y no se envían avisos de reuniones.">
          <FieldRow label="Días bloqueados">
            <View style={s.dates}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={s.dateLabel}>Desde</Text>
                <DateField calendar compact title="Primer día bloqueado" rangeWith={hasta} placeholder="Elegir" value={desde}
                  onChange={(v) => { setDesde(v); if (hasta && hasta < v) setHasta(v); }}
                  minimumDate={new Date(2024, 0, 1)} maximumDate={new Date(2035, 11, 31)} defaultDate={hasta ? aFecha(hasta) : new Date()} />
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={s.dateLabel}>Hasta</Text>
                <DateField calendar compact title="Último día bloqueado" rangeWith={desde} placeholder="Elegir" value={hasta} onChange={setHasta}
                  minimumDate={desde ? aFecha(desde) : new Date(2024, 0, 1)} maximumDate={new Date(2035, 11, 31)} defaultDate={desde ? aFecha(desde) : new Date()} />
              </View>
            </View>
          </FieldRow>
        </Group>

        <Group header="Publicación">
          <SwitchRow icon="eye" label="Activo" sub={activa ? 'Se ve en la web y la app' : 'Pausado: no se ve y las reuniones siguen normales'} value={activa} onValueChange={setActiva} disabled={editing && !canAdmin(access, 'events', 'edit')} />
        </Group>

        {editing && canAdmin(access, 'events', 'delete') ? (
          <Group>
            <Row label="Eliminar periodo" destructive chevron={false} onPress={remove} />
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
  vacation: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 14, borderRadius: 18, backgroundColor: '#faf1ef' },
  vacationTitle: { fontFamily: sans, fontSize: 15, fontWeight: '700', color: C.ink },
  vacationMessage: { fontFamily: sans, fontSize: 13, lineHeight: 18, color: C.muted, marginTop: 3 },
  previewMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  previewRange: { fontFamily: sans, fontSize: 13, fontWeight: '600', color: C.ink, fontVariant: ['tabular-nums'] },
  badge: { fontFamily: sans, fontSize: 11, fontWeight: '700', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, overflow: 'hidden' },
  badgeOn: { color: '#fff', backgroundColor: C.wine },
  badgeMuted: { color: C.muted, backgroundColor: C.fill },
  textarea: { fontFamily: sans, fontSize: 16, lineHeight: 21, color: C.ink, minHeight: 72, textAlignVertical: 'top', paddingVertical: 6 },
  dates: { flexDirection: 'row', gap: 10 },
  dateLabel: { fontFamily: sans, fontSize: 12, fontWeight: '600', color: C.muted },
});
