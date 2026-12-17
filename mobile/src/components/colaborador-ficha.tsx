// Ficha de consulta de un colaborador en la administración (app): Perfil, Acuerdo solidario, Acceso y permisos, Historial.
// Solo presentación: los datos llegan ya filtrados por el servidor (tienda_vendedor_admin_detalle / _historial).
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { sans } from '@/constants/theme';
import { supabase } from '@/lib/supabase';
import { formatoTelefono, pais, pct } from '@/lib/tienda-form';

// Paleta de la tienda (mismos valores que tienda-ds; sin importar sus componentes animados).
const T = { terracotta: '#A44840', charcoal: '#292524', ink2: '#57534E', muted: '#8A817C' };

type Colab = {
  nombre_comercial: string; nombre_legal?: string | null; descripcion_comercial?: string | null; pais: string | null; direccion?: string | null;
  contacto_nombre: string | null; contacto_email: string | null; contacto_telefono: string | null; telefono_publico: string | null;
  redes?: Record<string, string> | null; instrucciones_pago: string | null; logo_url?: string | null; moneda: string; frecuencia_liquidacion: string;
  aporte_modo?: string; aporte_pct?: number | null; acceso_estado?: string; activo: boolean; codigo: string;
  identificacion_fiscal?: string | null; acuerdo_referencia?: string | null; acuerdo_fecha?: string | null; acuerdo_notas?: string | null; condiciones_liquidacion?: string | null;
};
type Detalle = Record<string, any> | null;
type Evento = Record<string, any>;

const TABS = ['Perfil', 'Acuerdo solidario', 'Acceso y permisos', 'Historial'] as const;
const ACCESO: Record<string, [string, string]> = {
  sin_acceso: ['Sin acceso', T.muted], invitado: ['Invitación enviada', '#9a6a00'], activo: ['Acceso activo', '#2f7a4f'], suspendido: ['Acceso suspendido', '#b3261e'], bloqueado: ['Vinculación bloqueada', '#b3261e'],
};
const ACCION: Record<string, string> = {
  'vendedor.creado': 'Colaborador creado', 'vendedor.modificado': 'Datos modificados', 'portal.perfil_modificado': 'Cambio propuesto por el colaborador',
  'perfil.aprobado': 'Cambios aprobados', 'perfil.rechazado': 'Cambios rechazados',
};
const ICONO_ACCION: Record<string, [keyof typeof Ionicons.glyphMap, string]> = {
  'vendedor.creado': ['sparkles-outline', '#2f7a4f'], 'vendedor.modificado': ['create-outline', '#a44840'],
  'portal.perfil_modificado': ['person-outline', '#2f5f9a'], 'perfil.aprobado': ['checkmark-circle-outline', '#2f7a4f'], 'perfil.rechazado': ['close-circle-outline', '#b3261e'],
};
const CAMPO: Record<string, string> = {
  nombre_comercial: 'Nombre comercial', nombre_legal: 'Nombre legal', descripcion_comercial: 'Descripción', pais: 'País', direccion: 'Dirección',
  contacto_nombre: 'Persona de contacto', contacto_email: 'Correo comercial', contacto_telefono: 'Teléfono de contacto', telefono_publico: 'Teléfono para compradores',
  redes: 'Redes sociales', instrucciones_pago: 'Instrucciones de pago', datos_bancarios: 'Datos bancarios', identificacion_fiscal: 'Identificación fiscal',
  logo_url: 'Logotipo', moneda: 'Moneda', frecuencia_liquidacion: 'Frecuencia de liquidación', condiciones_liquidacion: 'Condiciones de liquidación',
  acuerdo_fecha: 'Fecha del acuerdo', acuerdo_referencia: 'Referencia del acuerdo', acuerdo_notas: 'Notas del acuerdo', aporte_modo: 'Modalidad del aporte',
  aporte_pct: 'Aporte solidario', acceso_estado: 'Acceso', user_id: 'Cuenta vinculada', activo: 'Estado', codigo: 'Código',
};

/** Normaliza los tres formatos del historial ({antes, despues} · {cambios} · {campo: "modificado"}) en filas legibles. */
type Cambio = { campo: string; antes: string | null; despues: string; protegido?: boolean };
function cambiosDe(detalle: any): Cambio[] {
  if (!detalle || typeof detalle !== 'object') return [];
  const filas: Cambio[] = [];
  const valor = (k: string, x: unknown): string => {
    if (x === null || x === undefined || x === '' || (typeof x === 'object' && !Array.isArray(x) && !Object.keys(x as object).length)) return '—';
    if (k === 'user_id') return 'Vinculada';
    if (k === 'acceso_estado') return (ACCESO[String(x)]?.[0] ?? String(x)).toLowerCase();
    if (k === 'aporte_pct') return pct(Number(x));
    if (k === 'activo') return x ? 'activo' : 'desactivado';
    if (k === 'frecuencia_liquidacion') return ({ a_demanda: 'A demanda', semanal: 'Semanal', quincenal: 'Quincenal', mensual: 'Mensual', trimestral: 'Trimestral', otra: 'Otra' } as Record<string, string>)[String(x)] ?? String(x);
    if (k === 'aporte_modo') return x === 'general' ? 'Porcentaje general' : 'Por artículo';
    if (typeof x === 'object') return Object.entries(x as Record<string, unknown>).filter(([, y]) => y).map(([a, b]) => `${a}: ${b}`).join(' · ') || '—';
    return String(x);
  };
  const add = (k: string, antes: unknown, despues: unknown) => {
    if (!CAMPO[k]) return;
    if (antes === 'modificado' || despues === 'modificado') return filas.push({ campo: CAMPO[k], antes: null, despues: '', protegido: true });
    const a = valor(k, antes), d = valor(k, despues);
    if (a === d) return;
    filas.push({ campo: CAMPO[k], antes: a === '—' ? null : a, despues: d });
  };
  if (detalle.cambios && typeof detalle.cambios === 'object') {
    for (const [k, x] of Object.entries(detalle.cambios as Record<string, any>)) {
      if (x && typeof x === 'object' && 'despues' in x) add(k, x.antes, x.despues); else add(k, null, x);
    }
  } else if (detalle.antes || detalle.despues) {
    const a = detalle.antes ?? {}, d = detalle.despues ?? {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(d)])) add(k, a[k], d[k]);
  } else {
    for (const [k, x] of Object.entries(detalle)) add(k, null, x);
  }
  return filas;
}

/** Iniciales para el avatar cuando el colaborador no tiene logotipo. */
export const iniciales = (nombre: string) => nombre.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();

export function Fila({ icon, label, valor, last, nota, onPress, accion }: { icon: keyof typeof Ionicons.glyphMap; label: string; valor?: string | null; last?: boolean; nota?: string | null;
  /** Fila pulsable (abre una acción): muestra un chevron y, si se da, el texto de la acción en lugar del valor vacío. */
  onPress?: () => void; accion?: string }) {
  const cuerpo = <>
    <Ionicons name={icon} size={17} color={T.terracotta} style={{ marginTop: 1 }} />
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={f.label}>{label}</Text>
      {onPress && accion ? <Text style={[f.valor, { color: T.terracotta, fontWeight: '600' }]}>{accion}</Text>
        : <Text style={[f.valor, !valor && f.vacio]} selectable={!onPress}>{valor || 'Sin registrar'}</Text>}
      {nota ? <Text style={f.notaFila}>{nota}</Text> : null}
    </View>
  </>;
  if (onPress) return (
    <Pressable accessibilityRole="button" accessibilityLabel={accion ?? `${label}: ${valor || 'sin registrar'}. Cambiar`} onPress={onPress} style={({ pressed }) => [f.fila, !last && f.filaLinea, { alignItems: 'center' }, pressed && { backgroundColor: 'rgba(41,37,36,0.04)' }]}>
      {cuerpo}<Ionicons name="chevron-forward" size={16} color={T.muted} />
    </Pressable>
  );
  return <View style={[f.fila, !last && f.filaLinea]}>{cuerpo}</View>;
}
export function Grupo({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return <View style={{ gap: 6 }}><Text style={f.cap}>{titulo}</Text><View style={f.card}>{children}</View></View>;
}

export function FichaColaborador({ v, detalle, historial, frecuencia, bloqueAcceso }: { v: Colab; detalle: Detalle; historial: Evento[]; frecuencia: string; bloqueAcceso?: React.ReactNode }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Perfil');
  const [etiquetas, setEtiquetas] = useState<Record<string, string>>({});
  useEffect(() => {
    if (tab !== 'Acceso y permisos' || Object.keys(etiquetas).length) return;
    let vivo = true;
    void supabase.from('admin_permission_catalog').select('permission_key,label').then(({ data }) => {
      if (vivo && data) setEtiquetas(Object.fromEntries((data as { permission_key: string; label: string }[]).map((p) => [p.permission_key, p.label])));
    });
    return () => { vivo = false; };
  }, [tab, etiquetas]);

  const redes = Object.entries(v.redes || {}).filter(([, y]) => y).map(([x, y]) => `${x}: ${y}`).join(' · ');
  const acceso = ACCESO[detalle?.acceso?.acceso_estado || v.acceso_estado || 'sin_acceso'] ?? ACCESO.sin_acceso;
  const permisos: string[] = detalle?.cuenta?.permisos || [];

  return (
    <View style={{ gap: 16 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginHorizontal: -16 }} contentContainerStyle={f.tabs} accessibilityRole="tablist">
        {TABS.map((x) => <Pressable key={x} accessibilityRole="tab" accessibilityState={{ selected: tab === x }} onPress={() => setTab(x)} style={[f.tab, tab === x && f.tabOn]}>
          <Text style={[f.tabTxt, tab === x && f.tabTxtOn]}>{x}</Text></Pressable>)}
      </ScrollView>

      {tab === 'Perfil' ? <>
        <View style={f.cabecera}>
          {v.logo_url ? <Image source={{ uri: v.logo_url }} contentFit="cover" style={f.avatar} accessibilityLabel={`Logotipo de ${v.nombre_comercial}`} />
            : <View style={f.avatar}><Text style={f.avatarTxt}>{iniciales(v.nombre_comercial)}</Text></View>}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={f.nombre}>{v.nombre_comercial}</Text>
            <Text style={f.sub}>{v.codigo} · {v.activo ? 'Activo' : 'Desactivado'}</Text>
          </View>
        </View>
        <Grupo titulo="Empresa">
          <Fila icon="business-outline" label="Nombre legal" valor={v.nombre_legal} />
          <Fila icon="id-card-outline" label="Identificación fiscal" valor={v.identificacion_fiscal} />
          <Fila icon="document-text-outline" label="Descripción" valor={v.descripcion_comercial} />
          <Fila icon="flag-outline" label="País" valor={pais(v.pais)?.name} />
          <Fila icon="location-outline" label="Dirección" valor={v.direccion} last />
        </Grupo>
        <Grupo titulo="Contacto">
          <Fila icon="person-outline" label="Persona de contacto" valor={v.contacto_nombre} />
          <Fila icon="mail-outline" label="Correo comercial" valor={v.contacto_email} />
          <Fila icon="logo-whatsapp" label="Teléfono de contacto (WhatsApp)" valor={v.contacto_telefono ? formatoTelefono(v.contacto_telefono) : null} />
          <Fila icon="call-outline" label="Teléfono para compradores" valor={v.telefono_publico ? formatoTelefono(v.telefono_publico) : null} />
          <Fila icon="share-social-outline" label="Redes sociales" valor={redes} last />
        </Grupo>
        <Grupo titulo="Pagos">
          <Fila icon="card-outline" label="Instrucciones de pago" valor={v.instrucciones_pago} />
          <Fila icon="lock-closed-outline" label="Datos bancarios" valor={detalle?.puede_ver_banco ? detalle.perfil?.datos_bancarios : 'Restringidos · requiere permiso financiero'} last />
        </Grupo>
      </> : null}

      {tab === 'Acuerdo solidario' ? <>
        <View style={f.destacado}>
          <Text style={f.destLabel}>{v.aporte_modo === 'general' ? 'Aporte solidario general' : 'Aporte solidario'}</Text>
          <Text style={f.destValor}>{v.aporte_modo === 'general' ? pct(v.aporte_pct || 0) : 'Por artículo'}</Text>
          <Text style={f.destNota}>{v.aporte_modo === 'general' ? 'Sobre la venta neta (sin impuestos) de todos sus artículos.' : 'MCP930 fija el porcentaje en cada artículo.'}</Text>
        </View>
        <Grupo titulo="Liquidación">
          <Fila icon="repeat-outline" label="Frecuencia de liquidación" valor={frecuencia} />
          <Fila icon="cash-outline" label="Moneda operativa" valor={v.moneda} />
          <Fila icon="reader-outline" label="Condiciones de liquidación" valor={v.condiciones_liquidacion} last />
        </Grupo>
        <Grupo titulo="Documento del acuerdo">
          <Fila icon="pricetag-outline" label="Referencia del acuerdo" valor={v.acuerdo_referencia} />
          <Fila icon="calendar-outline" label="Fecha del acuerdo" valor={v.acuerdo_fecha ? new Date(`${v.acuerdo_fecha}T12:00:00`).toLocaleDateString('es-DO', { day: 'numeric', month: 'long', year: 'numeric' }) : null} />
          <Fila icon="document-text-outline" label="Notas del acuerdo" valor={v.acuerdo_notas} last />
        </Grupo>
      </> : null}

      {tab === 'Acceso y permisos' ? <>
        <View style={f.card}>
          <View style={[f.fila, f.filaLinea]}>
            <Ionicons name="shield-checkmark-outline" size={17} color={T.terracotta} style={{ marginTop: 1 }} />
            <View style={{ flex: 1 }}><Text style={f.label}>Estado del acceso</Text>
              <View style={[f.estado, { backgroundColor: `${acceso[1]}1A` }]}><View style={[f.estadoPunto, { backgroundColor: acceso[1] }]} /><Text style={[f.estadoTxt, { color: acceso[1] }]}>{acceso[0]}</Text></View></View>
          </View>
          <Fila icon="person-circle-outline" label="Cuenta MCP930 vinculada" valor={detalle?.cuenta?.email || null} />
          <Fila icon="ribbon-outline" label="Rol central" valor={detalle?.cuenta?.rol || null} last />
        </View>
        <Grupo titulo="Permisos efectivos">
          {permisos.length ? permisos.map((p, i) => <View key={p} style={[f.fila, i < permisos.length - 1 && f.filaLinea]}>
            <Ionicons name="checkmark-circle" size={17} color="#2f7a4f" style={{ marginTop: 1 }} />
            <Text style={[f.valor, { flex: 1 }]}>{etiquetas[p] || p}</Text></View>)
            : <Text style={[f.valor, f.vacio, { padding: 14 }]}>Sin permisos adicionales</Text>}
        </Grupo>
        {bloqueAcceso}
      </> : null}

      {tab === 'Historial' ? (historial.length ? <View>
        {historial.map((h, i) => {
          const filas = cambiosDe(h.detalle);
          const visibles = filas.filter((x) => !x.protegido), protegidos = filas.filter((x) => x.protegido);
          const verbo = h.accion === 'vendedor.creado' ? 'registrado' : 'actualizado';
          const may = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
          const [icono, color] = ICONO_ACCION[h.accion] ?? ['create-outline', T.ink2];
          const ultimo = i === historial.length - 1;
          return (
            <View key={String(h.id)} style={f.tl}>
              <View style={f.tlRiel}>
                <View style={[f.tlPunto, { backgroundColor: `${color}1A` }]}><Ionicons name={icono} size={16} color={color} /></View>
                {!ultimo ? <View style={f.tlLinea} /> : null}
              </View>
              <View style={[f.tlCard, ultimo && { marginBottom: 0 }]}>
                <View style={f.eventoHead}>
                  <Text style={f.eventoTit}>{ACCION[h.accion] ?? 'Modificación'}</Text>
                  <Text style={f.eventoFecha}>{new Date(h.fecha).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' })}</Text>
                </View>
                <View style={f.autor}><Ionicons name={h.usuario === 'Sistema' ? 'cog-outline' : 'person-circle-outline'} size={14} color={T.muted} /><Text style={f.autorTxt}>{h.usuario === 'Sistema' ? 'Automático' : `Por ${h.usuario}`}</Text></View>
                {visibles.length ? <View style={f.cambios}>
                  {visibles.map((x, j) => <View key={j} style={[f.cambioFila, j > 0 && f.cambioSep]}>
                    <Text style={f.cambioCampo}>{x.campo}</Text>
                    <View style={f.cambioValores}>
                      {x.antes ? <><Text style={f.cambioAntes}>{may(x.antes)}</Text><Ionicons name="arrow-forward" size={13} color={T.muted} /></> : null}
                      <Text style={f.cambioDespues}>{may(x.despues)}</Text>
                    </View>
                  </View>)}
                </View> : null}
                {protegidos.length ? <View style={f.protegidos} accessible accessibilityLabel={`Datos protegidos ${verbo}s: ${protegidos.map((x) => x.campo).join(', ')}`}>
                  <View style={f.protTit}><Ionicons name="lock-closed" size={12} color={T.muted} /><Text style={f.protTitTxt}>{protegidos.length === 1 ? `Dato protegido ${verbo}` : `${protegidos.length} datos protegidos ${verbo}s`}</Text></View>
                  <View style={f.chips}>{protegidos.map((x, j) => <Text key={j} style={f.chip}>{x.campo}</Text>)}</View>
                </View> : null}
              </View>
            </View>);
        })}
        <Text style={[f.nota, { marginTop: 10 }]}>Por privacidad, los datos protegidos no muestran su valor anterior ni el nuevo.</Text>
      </View> : <Text style={[f.valor, f.vacio]}>Sin modificaciones registradas.</Text>) : null}
    </View>
  );
}

const f = StyleSheet.create({
  tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 16 },
  tab: { height: 36, paddingHorizontal: 14, borderRadius: 18, justifyContent: 'center', backgroundColor: '#fff', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(41,37,36,0.14)' },
  tabOn: { backgroundColor: T.charcoal, borderColor: T.charcoal },
  tabTxt: { fontFamily: sans, fontSize: 14, fontWeight: '600', color: T.charcoal }, tabTxtOn: { color: '#fff' },
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 52, height: 52, borderRadius: 16, backgroundColor: T.terracotta, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarTxt: { fontFamily: sans, fontSize: 19, fontWeight: '700', color: '#fff' },
  nombre: { fontFamily: sans, fontSize: 19, fontWeight: '700', color: T.charcoal, letterSpacing: -0.3 },
  sub: { fontFamily: sans, fontSize: 13, color: T.muted, marginTop: 1 },
  cap: { fontFamily: sans, fontSize: 12, fontWeight: '700', letterSpacing: 0.8, color: T.muted, textTransform: 'uppercase', marginLeft: 4 },
  card: { backgroundColor: '#fff', borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(41,37,36,0.08)', overflow: 'hidden' },
  fila: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  filaLinea: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(41,37,36,0.08)' },
  label: { fontFamily: sans, fontSize: 12.5, color: T.muted },
  valor: { fontFamily: sans, fontSize: 15, lineHeight: 20, color: T.charcoal, marginTop: 1 },
  notaFila: { fontFamily: sans, fontSize: 12.5, fontWeight: '600', color: '#9a6a00', marginTop: 2 },
  vacio: { color: '#a8a29e', fontStyle: 'italic' },
  destacado: { backgroundColor: T.charcoal, borderRadius: 18, padding: 20, alignItems: 'center', gap: 4 },
  destLabel: { fontFamily: sans, fontSize: 13, fontWeight: '600', color: 'rgba(255,255,255,0.72)' },
  destValor: { fontFamily: sans, fontSize: 32, fontWeight: '700', color: '#fff', fontVariant: ['tabular-nums'] },
  destNota: { fontFamily: sans, fontSize: 13, color: 'rgba(255,255,255,0.72)', textAlign: 'center' },
  estado: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, marginTop: 4 },
  estadoPunto: { width: 7, height: 7, borderRadius: 4 }, estadoTxt: { fontFamily: sans, fontSize: 13.5, fontWeight: '600' },
  nota: { fontFamily: sans, fontSize: 13, color: T.muted, marginHorizontal: 4 },
  tl: { flexDirection: 'row', gap: 12 },
  tlRiel: { width: 32, alignItems: 'center' },
  tlPunto: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  tlLinea: { flex: 1, width: 2, borderRadius: 1, backgroundColor: 'rgba(41,37,36,0.10)', marginTop: 4, marginBottom: -12 },
  tlCard: { flex: 1, backgroundColor: '#fff', borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(41,37,36,0.08)', padding: 14, gap: 8, marginBottom: 12, boxShadow: '0 1px 2px rgba(41,37,36,0.04)' },
  eventoHead: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  eventoTit: { flex: 1, fontFamily: sans, fontSize: 16, fontWeight: '700', color: T.charcoal },
  eventoFecha: { fontFamily: sans, fontSize: 12.5, color: T.muted, fontVariant: ['tabular-nums'] },
  autor: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: -4 },
  autorTxt: { fontFamily: sans, fontSize: 13, color: T.muted },
  cambios: { backgroundColor: '#f8f5f2', borderRadius: 12, paddingHorizontal: 12 },
  cambioFila: { paddingVertical: 9, gap: 3 },
  cambioSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(41,37,36,0.10)' },
  cambioCampo: { fontFamily: sans, fontSize: 11.5, fontWeight: '700', color: T.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  cambioValores: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  cambioAntes: { fontFamily: sans, fontSize: 14.5, color: T.muted, textDecorationLine: 'line-through' },
  cambioDespues: { fontFamily: sans, fontSize: 14.5, fontWeight: '600', color: T.charcoal },
  protegidos: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(41,37,36,0.12)', padding: 10, gap: 8 },
  protTit: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  protTitTxt: { fontFamily: sans, fontSize: 12.5, fontWeight: '600', color: T.muted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { fontFamily: sans, fontSize: 12.5, fontWeight: '500', color: T.ink2, backgroundColor: '#f8f5f2', borderRadius: 999, overflow: 'hidden', paddingHorizontal: 10, paddingVertical: 4 },
});
