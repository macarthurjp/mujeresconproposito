// RC8-03 · Administración móvil completa de la Tienda Solidaria: finanzas autorizadas (liquidaciones, cobros, ajustes, cierre),
// informes de consulta, vendedores, categorías y avisos. Las reglas las aplica la base de datos; la app solo presenta (mismas
// reglas que la web). Exclusivo de la web: administración de permisos y exportaciones (Excel/PDF).
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, Text, View } from 'react-native';

import { Button } from '@/components/ui';
import { C } from '@/constants/theme';
import { supabase } from '@/lib/supabase';
import { money } from '@/lib/tienda';
import { accionesAjuste, accionesCobro, accionesLiquidacion, ESTADO_AVISO, ESTADO_COBRO, ESTADO_LIQ, importeValido, TIPO_AJUSTE, type Fin, type Liquidacion } from '@/lib/tienda-gestion';
import type { TiendaConfigPublica } from '@/lib/api';

type Ask = (o: { title: string; text?: string; confirm: string; danger?: boolean; fields?: { key: string; label: string; required?: boolean; multiline?: boolean; value?: string; toggle?: boolean }[] }) => Promise<Record<string, string | boolean> | null>;
export type GestionCtx = {
  cfg: (TiendaConfigPublica & { simbolo?: string }) | null; can: (m: string, a: string) => boolean; ask: Ask; guard: (fn: () => Promise<void>) => Promise<void>;
  must: <T>(p: PromiseLike<{ data: T; error: { message: string } | null }>) => Promise<T>; s: Record<string, object>;
};
const msg = (e: unknown) => (e instanceof Error ? e.message : (e as { message?: string })?.message) || 'No se pudo completar la acción.';
const hoy = () => new Date().toISOString().slice(0, 10);

/** Procesa la cola de avisos ya registrados por la base (nunca crea avisos). Un fallo no bloquea la acción. */
export async function procesarAvisos() { try { await supabase.functions.invoke('send-store-notifications', { body: { pendientes: true } }); } catch { /* quedan pendientes */ } }

/** Sube una imagen como justificante privado y la registra (cobros y ajustes). */
async function adjuntarImagen(tipo: 'conciliacion' | 'regularizacion' | 'reembolso', padre: string) {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) throw new Error('Permite el acceso a tus fotos para adjuntar el justificante.');
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
  if (r.canceled || !r.assets?.[0]) return false;
  const a = r.assets[0];
  const mime = a.mimeType === 'image/png' ? 'image/png' : a.mimeType === 'image/webp' ? 'image/webp' : 'image/jpeg';
  const ext = { 'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg' }[mime];
  const carpeta = { conciliacion: 'conciliaciones', regularizacion: 'regularizaciones', reembolso: 'reembolsos' }[tipo];
  const uuid = 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
  const ruta = `${carpeta}/${padre}/${uuid}.${ext}`;
  const buf = await (await fetch(a.uri)).arrayBuffer();
  if (buf.byteLength > 10 * 1024 * 1024) throw new Error('El archivo supera 10 MB.');
  const up = await supabase.storage.from('tienda-justificantes').upload(ruta, buf, { contentType: mime, upsert: false });
  if (up.error) throw new Error(`No se pudo subir el archivo: ${up.error.message}`);
  const reg = await supabase.rpc('tienda_justificante_registrar', { p_tipo: tipo, p_padre: padre, p_ruta: ruta, p_nombre: a.fileName || `justificante.${ext}`, p_excepcion: null });
  if (reg.error) throw new Error(reg.error.message);
  return true;
}

// ---------------- Finanzas ----------------
type Liquidable = { id: string; referencia: string; pedido: string; exigible: number };
export function Finanzas({ cfg, can, ask, guard, must, s }: GestionCtx) {
  const [liqs, setLiqs] = useState<Liquidacion[] | null>(null);
  const [vendRep, setVendRep] = useState<Record<string, unknown>[] | null>(null);
  const [vendedores, setVendedores] = useState<{ id: string; nombre: string; codigo: string }[]>([]);
  const [yo, setYo] = useState<string | null>(null);
  const [fail, setFail] = useState('');
  const fin: Fin = (a) => can('store_finance', a);
  const load = useCallback(async () => {
    try {
      const { data } = await supabase.auth.getUser(); setYo(data.user?.id ?? null);
      setLiqs(((await must(supabase.rpc('tienda_liquidaciones_admin', { p_vendedor: null, p_incluir_cerradas: true }))) as Liquidacion[]).slice(0, 30));
      if (can('store_finance', 'view')) setVendRep(await must(supabase.rpc('tienda_reporte', { p_desde: null, p_hasta: null, p_estado: null, p_pago: null, p_articulo: null, p_categoria: null, p_para_exportar: false, p_vendedor: null, p_tipo: 'vendedores' })) as Record<string, unknown>[]);
      try { setVendedores(await must(supabase.rpc('tienda_vendedores_opciones')) as { id: string; nombre: string; codigo: string }[]); } catch { setVendedores([]); }
      setFail('');
    } catch (e) { setFail(msg(e)); }
  }, [can, must]);
  useEffect(() => { const t = setTimeout(() => { void load(); }, 0); return () => clearTimeout(t); }, [load]);
  const hecho = async (texto: string) => { await load(); void procesarAvisos(); Alert.alert(texto); };
  const rpc = async (fn: string, args: Record<string, unknown>) => { await must(supabase.rpc(fn, args)); };

  const preparar = (v: { id: string; nombre: string }) => guard(async () => {
    const ops = await must(supabase.rpc('tienda_liquidables', { p_vendedor: v.id })) as Liquidable[];
    if (!ops.length) return Alert.alert('Sin operaciones', `${v.nombre} no tiene operaciones pagadas y entregadas sin liquidar.`);
    const total = ops.reduce((t, o) => t + Number(o.exigible), 0);
    const r = await ask({ title: `Preparar liquidación · ${v.nombre}`, text: `${ops.length} operaciones · aporte ${money(total, cfg)}. Sin compensaciones automáticas. La valida OTRA persona.`, confirm: 'Preparar' });
    if (!r) return;
    await rpc('tienda_liquidacion_preparar', { p_vendedor: v.id, p_operaciones: ops.map((o) => o.id), p_desde: null, p_hasta: null, p_notas: null, p_excepcion: null });
    await hecho('Liquidación preparada: pendiente de validación por otra persona');
  });

  return (
    <View style={{ gap: 10 }}>
      {fail ? <Text style={s.err}>{fail}</Text> : null}
      {fin('prepare') && vendedores.length ? <View style={s.card}>
        <Text style={s.h3}>Preparar liquidación por vendedor</Text>
        <Text style={s.muted}>Incluye todas sus operaciones pagadas y entregadas sin liquidar. Para elegir operaciones concretas, usa la web.</Text>
        <View style={s.rowEnd}>{vendedores.map((v) => <Pressable key={v.id} accessibilityRole="button" onPress={() => void preparar(v)} style={s.btnGhost}><Text style={s.btnGhostText}>{v.nombre}</Text></Pressable>)}</View>
      </View> : null}
      <Text style={s.h2}>Liquidaciones</Text>
      <Text style={s.muted}>Esperado − recibido − ajustes autorizados = pendiente. Quien prepara no valida ni cierra; quien registra un cobro o propone un ajuste no lo valida.</Text>
      {!liqs && !fail ? <ActivityIndicator color={C.wine} /> : null}
      {liqs?.length === 0 ? <Text style={s.muted}>No hay liquidaciones.</Text> : null}
      {liqs?.map((l) => {
        const a = accionesLiquidacion(l, yo, fin); const sd = l.saldo;
        return (
          <View key={l.id} style={[s.card, { gap: 6 }]} accessibilityLabel={`Liquidación ${l.numero}`}>
            <Text style={s.h3}>{l.numero} · {l.vendedor}</Text>
            <View style={s.pills}><Text style={[s.pill, l.estado === 'confirmada' && s.pillOk, l.estado === 'devuelta' && s.pillBad]}>{ESTADO_LIQ[l.estado] ?? l.estado}</Text>{l.moneda ? <Text style={s.pill}>{l.moneda}</Text> : null}</View>
            {sd ? <Text style={s.muted}>Esperado {money(sd.esperado, cfg)} · recibido {money(sd.recibido ?? sd.validado ?? 0, cfg)} · ajustes {money(sd.ajustes ?? sd.regularizado ?? 0, cfg)} · pendiente {money(sd.pendiente, cfg)}{Number(sd.credito_disponible) > 0 ? ` · crédito a favor ${money(Number(sd.credito_disponible), cfg)}` : ''}{Number(sd.exceso_pendiente) > 0 ? ` · exceso sin tratar ${money(Number(sd.exceso_pendiente), cfg)}` : ''}</Text> : null}
            <Text style={s.muted}>Preparó {l.preparada_por_nombre || '—'}{l.validada_por_nombre ? ` · validó ${l.validada_por_nombre}` : ''}{l.confirmada_por_nombre ? ` · cerró ${l.confirmada_por_nombre}` : ''}</Text>
            {a.esMia ? <Text style={s.muted}>La preparaste tú: debe validarla otra persona.</Text> : null}
            {(l.cobros ?? []).map((c) => { const ac = accionesCobro(l, c, yo, fin); return (
              <View key={c.id} style={{ gap: 4 }}>
                <Text style={s.muted}>Cobro {c.fecha} · {money(Number(c.importe_bruto), cfg)}{Number(c.comision) > 0 ? ` (comisión ${money(Number(c.comision), cfg)})` : ''}{c.referencia_bancaria ? ` · ${c.referencia_bancaria}` : ''} · {ESTADO_COBRO[c.estado] ?? c.estado}{ac.faltaJustificante ? ' · sin justificante' : ''}</Text>
                <View style={s.rowEnd}>
                  {ac.adjuntar ? <Button label="Adjuntar justificante" variant="ghost" onPress={() => void guard(async () => { if (await adjuntarImagen('conciliacion', c.id)) await hecho('Justificante adjuntado'); })} /> : null}
                  {ac.validar ? <Button label="Validar cobro" onPress={() => void guard(async () => { await rpc('tienda_cobro_validar', { p_cobro: c.id, p_aprobar: true, p_motivo: null }); await hecho('Cobro validado'); })} /> : null}
                  {ac.validar ? <Button label="Rechazar" variant="ghost" onPress={() => void guard(async () => {
                    const r = await ask({ title: 'Rechazar cobro', confirm: 'Rechazar', danger: true, fields: [{ key: 'm', label: 'Motivo (mínimo 10 caracteres)', required: true, multiline: true }] });
                    if (r) { await rpc('tienda_cobro_validar', { p_cobro: c.id, p_aprobar: false, p_motivo: r.m }); await hecho('Cobro rechazado'); }
                  })} /> : null}
                </View>
              </View>); })}
            {(l.regularizaciones ?? []).map((g) => { const ag = accionesAjuste(l, g, yo, fin); return (
              <View key={g.id} style={{ gap: 4 }}>
                <Text style={s.muted}>{TIPO_AJUSTE[g.tipo] ?? g.tipo} · {money(Number(g.importe), cfg)} · {g.motivo} · {g.estado}</Text>
                <View style={s.rowEnd}>
                  {ag.adjuntar ? <Button label="Adjuntar evidencia" variant="ghost" onPress={() => void guard(async () => { if (await adjuntarImagen('regularizacion', g.id)) await hecho('Evidencia adjuntada'); })} /> : null}
                  {ag.aprobar ? <Button label="Aprobar ajuste" onPress={() => void guard(async () => { await rpc('tienda_regularizacion_resolver', { p_regularizacion: g.id, p_aprobar: true, p_motivo: null }); await hecho('Ajuste aprobado'); })} /> : null}
                  {ag.retirar ? <Button label="Retirar" variant="ghost" onPress={() => void guard(async () => { await rpc('tienda_regularizacion_resolver', { p_regularizacion: g.id, p_aprobar: false, p_motivo: 'Retirada por quien la propuso' }); await hecho('Ajuste retirado'); })} /> : null}
                </View>
              </View>); })}
            <View style={s.rowEnd}>
              {a.validar ? <Button label="Validar" onPress={() => void guard(async () => { const r = await ask({ title: `Validar ${l.numero}`, text: `Compruebas operaciones e importe esperado ${money(l.aporte_neto, cfg)}.`, confirm: 'Validar' }); if (r) { await rpc('tienda_liquidacion_validar', { p_liquidacion: l.id, p_aprobar: true, p_motivo: null }); await hecho('Liquidación validada'); } })} /> : null}
              {a.devolver ? <Button label="Devolver" variant="ghost" onPress={() => void guard(async () => {
                const r = await ask({ title: `Devolver ${l.numero}`, confirm: 'Devolver', danger: true, fields: [{ key: 'm', label: 'Qué hay que corregir (mínimo 10 caracteres)', required: true, multiline: true }] });
                if (!r) return; if (l.estado === 'preparada') await rpc('tienda_liquidacion_validar', { p_liquidacion: l.id, p_aprobar: false, p_motivo: r.m }); else await rpc('tienda_liquidacion_devolver', { p_liquidacion: l.id, p_motivo: r.m });
                await hecho('Liquidación devuelta');
              })} /> : null}
              {a.reenviar ? <Button label="Reenviar a validación" variant="ghost" onPress={() => void guard(async () => { await rpc('tienda_liquidacion_reenviar', { p_liquidacion: l.id, p_notas: null }); await hecho('Liquidación reenviada'); })} /> : null}
              {a.registrarCobro ? <Button label="Registrar cobro" onPress={() => void guard(async () => {
                const r = await ask({ title: `Registrar cobro · ${l.numero}`, text: `Pendiente ${money(sd?.pendiente ?? l.aporte_neto, cfg)} (${l.moneda ?? cfg?.moneda ?? ''}). Sin tipos de cambio; la comisión va aparte. Después adjunta el justificante.`, confirm: 'Registrar',
                  fields: [{ key: 'importe', label: 'Importe recibido', required: true }, { key: 'comision', label: 'Comisión bancaria (opcional)' }, { key: 'ref', label: 'Referencia bancaria (opcional)' }, { key: 'fecha', label: 'Fecha (AAAA-MM-DD)', value: hoy(), required: true }] });
                if (!r) return; const imp = importeValido(String(r.importe)); if (!imp) return Alert.alert('Importe no válido', 'Escribe un importe positivo con hasta dos decimales.');
                const datos: Record<string, unknown> = { fecha: r.fecha, importe_bruto: imp }; if (r.comision) datos.comision = importeValido(String(r.comision)) ?? r.comision; if (r.ref) datos.referencia_bancaria = r.ref;
                await rpc('tienda_conciliacion_registrar', { p_liquidacion: l.id, p_datos: datos, p_excepcion: null }); await hecho('Cobro registrado: adjunta su justificante');
              })} /> : null}
              {a.proponerAjuste ? <Button label="Proponer ajuste" variant="ghost" onPress={() => void guard(async () => {
                const r = await ask({ title: `Ajuste · ${l.numero}`, text: `Pendiente ${money(sd?.pendiente ?? 0, cfg)} · crédito a favor disponible ${money(Number(sd?.credito_disponible ?? 0), cfg)}. Escribe «credito» para aplicar crédito a favor o «diferencia» para regularizar lo que falta (con evidencia). Lo aprueba otra persona.`, confirm: 'Proponer',
                  fields: [{ key: 'tipo', label: 'Tipo (credito o diferencia)', value: Number(sd?.credito_disponible ?? 0) > 0 ? 'credito' : 'diferencia', required: true }, { key: 'importe', label: 'Importe', required: true }, { key: 'motivo', label: 'Justificación (mínimo 15 caracteres)', required: true, multiline: true }] });
                if (!r) return; const imp = importeValido(String(r.importe)); if (!imp) return Alert.alert('Importe no válido', 'Escribe un importe positivo.');
                const tipo = String(r.tipo).toLowerCase().startsWith('cred') ? 'credito_aplicado' : 'diferencia';
                await rpc('tienda_regularizacion_proponer', { p_liquidacion: l.id, p_tipo: tipo, p_importe: imp, p_motivo: r.motivo }); await hecho('Ajuste propuesto');
              })} /> : null}
              {a.cerrar ? <Button label="Cerrar liquidación" onPress={() => void guard(async () => { const r = await ask({ title: `Cerrar ${l.numero}`, text: 'Cubierta: sin pendiente ni exceso sin tratar. Una vez cerrada no se modifica.', confirm: 'Cerrar' }); if (r) { await rpc('tienda_liquidacion_confirmar', { p_liquidacion: l.id, p_fecha: hoy(), p_excepcion: null }); await hecho('Liquidación cerrada'); } })} /> : null}
              {a.descartar ? <Button label="Descartar" variant="ghost" onPress={() => void guard(async () => {
                const r = await ask({ title: `Descartar ${l.numero}`, confirm: 'Descartar', danger: true, fields: [{ key: 'm', label: 'Motivo', required: true, multiline: true }] });
                if (r) { await rpc('tienda_liquidacion_descartar', { p_liquidacion: l.id, p_motivo: r.m, p_excepcion: null }); await hecho('Liquidación descartada'); }
              })} /> : null}
            </View>
          </View>);
      })}
      {vendRep ? <View style={{ gap: 6 }}>
        <Text style={s.h2}>Saldos por vendedor</Text>
        <Text style={s.muted}>Consulta. Las exportaciones Excel y PDF se hacen desde la web.</Text>
        {vendRep.map((r, i) => <View key={i} style={s.card}><Text style={s.h3}>{String(r.vendedor)} ({String(r.codigo)})</Text>
          <Text style={s.muted}>Ventas pagadas {money(Number(r.ventas_pagadas), cfg)} · exigible {money(Number(r.aporte_exigible), cfg)} · pendiente de liquidar {money(Number(r.pendiente_liquidacion), cfg)}</Text>
          <Text style={s.muted}>Liquidado {money(Number(r.liquidado_neto), cfg)} · recibido {money(Number(r.recibido), cfg)} · saldo pendiente {money(Number(r.saldo_pendiente), cfg)} · a favor del vendedor {money(Number(r.saldo_favor_vendedor), cfg)}</Text></View>)}
      </View> : null}
    </View>
  );
}

// ---------------- Vendedores ----------------
type Vendedor = { id: string; codigo: string; nombre_comercial: string; telefono_publico: string | null; instrucciones_pago: string | null; contacto_email: string | null; contacto_telefono: string | null; activo: boolean };
export function Vendedores({ can, ask, guard, must, s }: GestionCtx) {
  const [rows, setRows] = useState<Vendedor[] | null>(null);
  const [fail, setFail] = useState('');
  const load = useCallback(async () => { try { setRows(await must(supabase.from('tienda_vendedores').select('id,codigo,nombre_comercial,telefono_publico,instrucciones_pago,contacto_email,contacto_telefono,activo').order('nombre_comercial')) as Vendedor[]); setFail(''); } catch (e) { setFail(msg(e)); } }, [must]);
  useEffect(() => { const t = setTimeout(() => { void load(); }, 0); return () => clearTimeout(t); }, [load]);
  const editar = (v: Vendedor | null) => guard(async () => {
    const r = await ask({ title: v ? `Editar ${v.codigo}` : 'Nuevo vendedor', text: 'Lo que ve el comprador: nombre, teléfono e instrucciones de pago. El correo de contacto recibe los avisos de sus operaciones.', confirm: 'Guardar',
      fields: [{ key: 'nombre_comercial', label: 'Nombre comercial', required: true, value: v?.nombre_comercial ?? '' }, { key: 'telefono_publico', label: 'Teléfono para compradores', value: v?.telefono_publico ?? '' },
        { key: 'instrucciones_pago', label: 'Instrucciones de pago', multiline: true, value: v?.instrucciones_pago ?? '' }, { key: 'contacto_email', label: 'Correo de contacto (avisos)', value: v?.contacto_email ?? '' },
        { key: 'contacto_telefono', label: 'Teléfono de contacto (WhatsApp)', value: v?.contacto_telefono ?? '' }] });
    if (!r) return;
    const datos = Object.fromEntries(Object.entries(r).filter(([, x]) => typeof x === 'string' && x !== ''));
    await must(supabase.rpc('tienda_vendedor_guardar', { p_id: v?.id ?? null, p_datos: datos })); await load(); Alert.alert('Vendedor guardado');
  });
  const activar = (v: Vendedor) => guard(async () => {
    const r = await ask({ title: v.activo ? 'Desactivar vendedor' : 'Reactivar vendedor', text: v.activo ? 'Sus artículos dejan de venderse; el historial se conserva.' : '', confirm: v.activo ? 'Desactivar' : 'Reactivar', danger: v.activo, fields: [{ key: 'm', label: 'Motivo (mínimo 10 caracteres)', required: true, multiline: true }] });
    if (!r) return; await must(supabase.rpc('tienda_vendedor_activar', { p_id: v.id, p_activo: !v.activo, p_motivo: r.m })); await load();
  });
  return (
    <View style={{ gap: 10 }}>
      {can('store_vendors', 'manage') ? <Button label="Nuevo vendedor" icon="add-circle-outline" onPress={() => void editar(null)} /> : null}
      {fail ? <Text style={s.err}>{fail}</Text> : null}
      {!rows && !fail ? <ActivityIndicator color={C.wine} /> : null}
      {rows?.map((v) => <View key={v.id} style={s.card}>
        <Text style={s.h3}>{v.nombre_comercial} ({v.codigo})</Text>
        <Text style={s.muted}>{v.telefono_publico || 'Sin teléfono público'} · {v.contacto_email || 'sin correo: avisos por WhatsApp'}</Text>
        <View style={s.pills}><Text style={[s.pill, v.activo ? s.pillOk : s.pillBad]}>{v.activo ? 'Activo' : 'Inactivo'}</Text></View>
        {can('store_vendors', 'manage') ? <View style={s.rowEnd}>
          <Pressable accessibilityRole="button" onPress={() => void editar(v)} style={s.btnGhost}><Text style={s.btnGhostText}>Editar</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={() => void activar(v)} style={s.btnGhost}><Text style={s.btnGhostText}>{v.activo ? 'Desactivar' : 'Reactivar'}</Text></Pressable>
        </View> : null}
      </View>)}
    </View>
  );
}

// ---------------- Categorías ----------------
export function Categorias({ ask, guard, must, s }: GestionCtx) {
  const [rows, setRows] = useState<{ id: string; nombre: string; activa: boolean }[] | null>(null);
  const load = useCallback(async () => { setRows(await must(supabase.from('tienda_categorias').select('id,nombre,activa').order('orden').order('nombre')) as { id: string; nombre: string; activa: boolean }[]); }, [must]);
  useEffect(() => { const t = setTimeout(() => { void guard(load); }, 0); return () => clearTimeout(t); }, [load, guard]);
  const nombre = (actual?: { id: string; nombre: string }) => guard(async () => {
    const r = await ask({ title: actual ? 'Renombrar categoría' : 'Nueva categoría', confirm: 'Guardar', fields: [{ key: 'n', label: 'Nombre', required: true, value: actual?.nombre ?? '' }] });
    if (!r) return;
    if (actual) await must(supabase.from('tienda_categorias').update({ nombre: r.n }).eq('id', actual.id)); else await must(supabase.from('tienda_categorias').insert({ nombre: r.n }));
    await load();
  });
  return (
    <View style={{ gap: 10 }}>
      <Button label="Nueva categoría" icon="add-circle-outline" onPress={() => void nombre()} />
      {!rows ? <ActivityIndicator color={C.wine} /> : null}
      {rows?.map((c) => <View key={c.id} style={s.card}>
        <Text style={s.h3}>{c.nombre}</Text>
        <View style={s.pills}><Text style={[s.pill, c.activa ? s.pillOk : s.pillBad]}>{c.activa ? 'Activa' : 'Inactiva'}</Text></View>
        <View style={s.rowEnd}>
          <Pressable accessibilityRole="button" onPress={() => void nombre(c)} style={s.btnGhost}><Text style={s.btnGhostText}>Renombrar</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={() => void guard(async () => { await must(supabase.from('tienda_categorias').update({ activa: !c.activa }).eq('id', c.id)); await load(); })} style={s.btnGhost}><Text style={s.btnGhostText}>{c.activa ? 'Desactivar' : 'Activar'}</Text></Pressable>
        </View>
      </View>)}
    </View>
  );
}

// ---------------- Avisos ----------------
type Aviso = { id: string; created_at: string; tipo: string; evento: string; destinatario: string; estado: string; intentos: number; ultimo_error: string | null; financiero: boolean; datos: { operacion?: string; liquidacion?: string } | null };
const EVENTO: Record<string, string> = { orden_nueva: 'Pedido nuevo', pedido_nuevo: 'Pedido nuevo', pago_registrado: 'Pago registrado', cancelacion: 'Cancelación', expiracion: 'Reserva vencida', prorroga: 'Prórroga',
  reembolso: 'Reembolso', liquidacion_validada: 'Liquidación validada', aporte_recibido: 'Aporte recibido', liquidacion_cerrada: 'Liquidación cerrada', ajuste: 'Ajuste' };
export function Avisos({ can, ask, guard, must, s }: GestionCtx) {
  const [rows, setRows] = useState<Aviso[] | null>(null);
  const load = useCallback(async () => { setRows(await must(supabase.from('tienda_notificaciones').select('id,created_at,tipo,evento,destinatario,estado,intentos,ultimo_error,financiero,datos').order('created_at', { ascending: false }).limit(100)) as Aviso[]); }, [must]);
  useEffect(() => { const t = setTimeout(() => { void guard(load); }, 0); return () => clearTimeout(t); }, [load, guard]);
  const puede = (n: Aviso) => (n.financiero ? can('store_finance', 'prepare') || can('store_finance', 'settle') : can('store_orders', 'status'));
  return (
    <View style={{ gap: 10 }}>
      <Text style={s.muted}>«Aceptada por Brevo» no confirma la entrega. Cada vendedor recibe solo los avisos de sus operaciones; sin correo, el aviso queda omitido y se le contacta por WhatsApp.</Text>
      <Button label="Enviar avisos pendientes" variant="ghost" onPress={() => void guard(async () => { await procesarAvisos(); await load(); })} />
      {!rows ? <ActivityIndicator color={C.wine} /> : null}
      {rows?.length === 0 ? <Text style={s.muted}>No hay avisos registrados.</Text> : null}
      {rows?.map((n) => <View key={n.id} style={s.card}>
        <Text style={s.h3}>{EVENTO[n.evento] ?? n.evento} · {n.tipo === 'vendedor' ? 'Vendedor' : n.tipo === 'comprador' ? 'Comprador' : 'Administración'}{n.datos?.operacion || n.datos?.liquidacion ? ` · ${n.datos.operacion ?? n.datos.liquidacion}` : ''}</Text>
        <Text style={s.muted}>{new Date(n.created_at).toLocaleString('es-DO')} · {n.destinatario || 'sin correo'} · intentos {n.intentos}{n.ultimo_error ? ` · ${n.ultimo_error}` : ''}</Text>
        <View style={s.pills}><Text style={[s.pill, n.estado === 'enviada' && s.pillOk, n.estado === 'fallida' && s.pillBad]}>{ESTADO_AVISO[n.estado] ?? n.estado}</Text></View>
        {puede(n) && n.tipo === 'vendedor' ? <View style={s.rowEnd}>
          {n.estado === 'fallida' ? <Pressable accessibilityRole="button" onPress={() => void guard(async () => { await must(supabase.rpc('tienda_notificacion_reintentar', { p_id: n.id })); await procesarAvisos(); await load(); })} style={s.btnGhost}><Text style={s.btnGhostText}>Reintentar</Text></Pressable> : null}
          {['enviada', 'fallida', 'omitida'].includes(n.estado) ? <Pressable accessibilityRole="button" onPress={() => void guard(async () => {
            const r = await ask({ title: 'Reenviar aviso al vendedor', text: 'Se crea un aviso nuevo con el correo vigente del vendedor; queda registrado.', confirm: 'Reenviar', fields: [{ key: 'm', label: 'Motivo (mínimo 10 caracteres)', required: true, multiline: true }] });
            if (r) { await must(supabase.rpc('tienda_notificacion_reenviar', { p_id: n.id, p_motivo: r.m })); await procesarAvisos(); await load(); }
          })} style={s.btnGhost}><Text style={s.btnGhostText}>Reenviar</Text></Pressable> : null}
        </View> : null}
      </View>)}
    </View>
  );
}

/** Reembolso total de una operación y declaración de ejecución (operaciones financieras autorizadas desde la app). */
export function useReembolsoMovil({ ask, guard, must }: Pick<GestionCtx, 'ask' | 'guard' | 'must'>, despues: () => Promise<void>) {
  const reembolsar = (op: { id: string; referencia: string }) => guard(async () => {
    const r = await ask({ title: `Reembolso total · ${op.referencia}`, text: 'Reembolsa todo lo pendiente de esta parte. Los reembolsos parciales por línea se hacen desde la web.', confirm: 'Reembolsar', danger: true,
      fields: [{ key: 'motivo', label: 'Motivo (mínimo 5 caracteres)', required: true, multiline: true }, { key: 'reponer', label: 'Los artículos vuelven al inventario', toggle: true }] });
    if (!r) return;
    await must(supabase.rpc('tienda_reembolsar_total', { p_operacion: op.id, p_motivo: r.motivo, p_tratamiento: r.reponer ? 'devolucion_reponer' : 'sin_devolucion', p_referencia: null, p_fecha: null, p_excepcion: null }));
    await despues(); void procesarAvisos(); Alert.alert('Reembolso registrado');
  });
  const declarar = (re: { id: string }) => guard(async () => {
    const r = await ask({ title: 'Declarar reembolso ejecutado', text: 'Es una declaración: el sistema no verifica transferencias. Adjunta el justificante desde la web o la galería.', confirm: 'Registrar declaración', fields: [{ key: 'ref', label: 'Referencia del pago del reembolso', required: true }] });
    if (!r) return; await must(supabase.rpc('tienda_reembolso_ejecutado', { p_reembolso: re.id, p_referencia: r.ref, p_excepcion: null }));
    await adjuntarImagen('reembolso', re.id).catch((e) => Alert.alert('Justificante no adjuntado', msg(e)));
    await despues();
  });
  return { reembolsar, declarar };
}

export function abrirWhatsapp(url: string | null) { if (url) void Linking.openURL(url); }
