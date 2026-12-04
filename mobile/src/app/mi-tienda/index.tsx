import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, RefreshControl, ScrollView, Text, View } from 'react-native';

import { Fila, Kpi, m, Nota, Pill } from '@/components/mi-tienda-ui';
import { Segmentado } from '@/components/tienda-form';
import { Button } from '@/components/ui';
import { C } from '@/constants/theme';
import { supabase } from '@/lib/supabase';
import { paisTexto, pct } from '@/lib/tienda-form';
import { money } from '@/lib/tienda-pure';

type Perfil = { id: string; codigo: string; nombre_comercial: string; pais: string | null; activo: boolean; aporte_modo: string; aporte_pct: number | null };
type Resumen = Record<string, number> & { acuerdo?: { modo: string; pct: number | null } };
type Invitacion = { id: string; colaborador: string; codigo: string; expira_at: string; vigente: boolean };
type Aviso = { id: string; titulo: string; cuerpo: string; fecha: string; leida: boolean };

const PERIODOS: [string, string][] = [['mes', 'Mes'], ['trimestre', '3 meses'], ['anio', 'Año'], ['todo', 'Todo']];
function desdeDe(p: string) {
  const h = new Date(); const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  if (p === 'mes') return iso(new Date(h.getFullYear(), h.getMonth(), 1));
  if (p === 'trimestre') return iso(new Date(h.getFullYear(), h.getMonth() - 2, 1));
  if (p === 'anio') return `${h.getFullYear()}-01-01`;
  return null;
}

export default function MiTienda() {
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [inv, setInv] = useState<Invitacion | null>(null);
  const [sinAcceso, setSinAcceso] = useState(false);
  const [res, setRes] = useState<Resumen | null>(null);
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const [periodo, setPeriodo] = useState('mes');
  const [cargando, setCargando] = useState(true);
  const [aceptando, setAceptando] = useState(false);

  const cargar = useCallback(async (p = periodo) => {
    const pf = await supabase.rpc('tienda_portal_perfil');
    if (pf.error || !pf.data) {
      setPerfil(null);
      const i = await supabase.rpc('tienda_colab_mi_invitacion');
      setInv((i.data as Invitacion | null) ?? null); setSinAcceso(!i.data); setCargando(false); return;
    }
    setPerfil(pf.data as Perfil); setInv(null); setSinAcceso(false);
    const [r, a] = await Promise.all([supabase.rpc('tienda_portal_resumen', { p_desde: desdeDe(p), p_hasta: null }), supabase.rpc('tienda_mis_avisos', { p_limite: 20 })]);
    setRes((r.data as Resumen) ?? null); setAvisos((a.data as Aviso[]) ?? []); setCargando(false);
  }, [periodo]);
  useFocusEffect(useCallback(() => { void cargar(); }, [cargar]));

  const aceptar = async () => {
    if (!inv || aceptando) return; setAceptando(true);
    const { data, error } = await supabase.rpc('tienda_colab_aceptar', { p_invitacion: inv.id });
    setAceptando(false);
    if (error) return Alert.alert('No se pudo aceptar', error.message);
    const r = data as { bloqueada?: boolean; mensaje?: string } | null;
    if (r?.bloqueada) { Alert.alert('Invitación en revisión', r.mensaje ?? 'MCP930 revisará el caso y te avisará.'); return void cargar(); }
    await supabase.auth.refreshSession().catch(() => null);
    Alert.alert('¡Bienvenida!', 'Tu cuenta ya gestiona Mi Tienda Solidaria.'); void cargar();
  };

  if (cargando) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.wine} /></View>;
  if (!perfil) return (
    <ScrollView contentContainerStyle={m.page}>
      {inv ? <View style={m.card}>
        <Text style={m.h2}>Invitación de MCP930</Text>
        <Text style={m.muted}>MCP930 te invita a gestionar <Text style={{ fontWeight: '700', color: C.ink }}>{inv.colaborador}</Text> ({inv.codigo}) en Mi Tienda Solidaria.</Text>
        <Text style={m.muted}>{inv.vigente ? `Válida hasta el ${new Date(inv.expira_at).toLocaleDateString('es-DO', { dateStyle: 'medium' })}. Solo se puede usar una vez.` : 'Esta invitación caducó. Pide a MCP930 una nueva.'}</Text>
        <Nota>Verás solo tus artículos, pedidos, ventas, aportes y perfil. El ITBIS y el aporte solidario los fija MCP930 en tu acuerdo.</Nota>
        {inv.vigente ? <Button label={aceptando ? 'Aceptando…' : 'Aceptar y entrar'} icon="checkmark-circle-outline" onPress={() => void aceptar()} /> : null}
      </View> : null}
      {sinAcceso ? <View style={m.vacio}><Text style={m.vacioTit}>Sin acceso a Mi Tienda Solidaria</Text>
        <Text style={[m.muted, { textAlign: 'center' }]}>Esta cuenta no está vinculada a ningún colaborador con acceso activo. Si MCP930 te invitó, entra con el correo invitado; si tu acceso fue suspendido, contacta con MCP930.</Text></View> : null}
    </ScrollView>
  );

  const r = res ?? {} as Resumen; const ac = r.acuerdo;
  const noLeidos = avisos.filter((a) => !a.leida).length;
  return (
    <ScrollView contentContainerStyle={m.page} refreshControl={<RefreshControl refreshing={false} onRefresh={() => void cargar()} tintColor={C.wine} />}>
      <View style={{ gap: 6 }}>
        <Text style={m.h2}>{perfil.nombre_comercial}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}><Text style={m.muted}>{perfil.codigo} · {paisTexto(perfil.pais)}</Text><Pill label={perfil.activo ? 'Colaborador activo' : 'Inactivo en la tienda'} tono={perfil.activo ? 'ok' : ''} /></View>
      </View>
      <Segmentado opciones={PERIODOS} value={periodo} onChange={(p) => { setPeriodo(p); void cargar(p); }} />
      <Text style={m.h3}>Ventas</Text>
      <View style={m.kpis}><Kpi label="Ventas pagadas" value={money(r.ventas_pagadas ?? 0)} /><Kpi label="Ventas completadas" value={money(r.ventas_completadas ?? 0)} hint="Pagadas y entregadas" /></View>
      <Text style={m.h3}>Pedidos</Text>
      <View style={m.kpis}><Kpi label="Recibidos" value={String(r.pedidos_recibidos ?? 0)} /><Kpi label="Pendientes de pago" value={String(r.pendientes_pago ?? 0)} /><Kpi label="Pendientes de entrega" value={String(r.pendientes_entrega ?? 0)} /><Kpi label="Artículos activos" value={String(r.articulos_activos ?? 0)} /></View>
      <Text style={m.h3}>Aporte solidario</Text>
      <View style={m.kpis}><Kpi label="Generado" value={money(r.aporte_generado ?? 0)} /><Kpi label="Recibido" value={money(r.aporte_recibido ?? 0)} /><Kpi label="Pendiente" value={money(r.aporte_pendiente ?? 0)} fuerte hint="Todas las fechas" /></View>
      <Nota>{ac?.modo === 'general' ? `Tu acuerdo: aporte solidario general del ${pct(ac.pct ?? 0)} sobre la venta neta (sin ITBIS).` : 'Tu acuerdo: aporte solidario definido por MCP930 en cada artículo.'} Lo gestiona MCP930; cualquier cambio se te notifica y solo se aplica a pedidos nuevos.</Nota>
      <View style={m.group}>
        <Fila icon="pricetags-outline" titulo="Mis artículos" sub="Crear, editar, existencias y publicación" onPress={() => router.push('/mi-tienda/articulos' as Href)} />
        <View style={m.sep} /><Fila icon="receipt-outline" titulo="Pedidos y ventas" sub="Tu parte de cada pedido" onPress={() => router.push('/mi-tienda/pedidos' as Href)} />
        <View style={m.sep} /><Fila icon="heart-outline" titulo="Aportes y liquidaciones" sub="Informa pagos con su justificante" onPress={() => router.push('/mi-tienda/aportes' as Href)} />
        <View style={m.sep} /><Fila icon="person-circle-outline" titulo="Perfil" sub="Datos comerciales, de pago y acceso" onPress={() => router.push('/mi-tienda/perfil' as Href)} />
      </View>
      <Text style={m.h3}>Avisos{noLeidos ? ` · ${noLeidos} nuevos` : ''}</Text>
      {avisos.length ? <View style={m.group}>{avisos.slice(0, 6).map((a, i) => (
        <View key={a.id}>{i > 0 ? <View style={m.sep} /> : null}
          <View style={{ padding: 14, gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Text style={[m.filaTit, { flex: 1, fontSize: 15 }]} numberOfLines={2}>{a.titulo}</Text>{!a.leida ? <Pill label="Nuevo" tono="info" /> : null}</View>
            <Text style={m.muted}>{a.cuerpo}</Text>
            <Text style={[m.muted, { fontSize: 12 }]}>{new Date(a.fecha).toLocaleString('es-DO', { dateStyle: 'medium', timeStyle: 'short' })}</Text>
          </View></View>))}</View> : <Text style={m.muted}>Sin avisos por ahora.</Text>}
      {noLeidos ? <Button label="Marcar todo como leído" variant="ghost" onPress={() => { void supabase.rpc('tienda_mis_avisos_leer', { p_id: null }).then(() => cargar()); }} /> : null}
    </ScrollView>
  );
}
