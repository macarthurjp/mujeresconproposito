// RC8-03 · Administración móvil completa de la Tienda Solidaria: finanzas autorizadas (liquidaciones, cobros, ajustes, cierre),
// informes de consulta, colaboradores, categorías y avisos. Las reglas las aplica la base de datos; la app solo presenta (mismas
// reglas que la web), incluidas las exportaciones a Excel. Exclusivo de la web: administración de permisos.
import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { DescuentoFechas } from '@/components/descuento-fechas';
import { AccesoColaborador } from '@/components/colaborador-acceso';
import { FichaColaborador } from '@/components/colaborador-ficha';
import { DateField } from '@/components/date-field';
import { ExportarExcel } from '@/components/exportar-excel';
import { PrepararLiquidacion } from '@/components/liquidacion-preparar';
import { SheetHeader } from '@/components/sheet-header';
import { SheetModal } from '@/components/sheet-modal';
import { Campo, Entrada, EntradaConUnidad, EntradaCorreo, opcionesMoneda, opcionesPais, Segmentado, Selector, t, Telefono, type Opcion } from '@/components/tienda-form';
import { Button } from '@/components/ui';
import { C, sans } from '@/constants/theme';
import { procesarAvisos } from '@/lib/avisos-cola';
import { bytesJustificante, elegirJustificante } from '@/lib/justificante';
import { supabase } from '@/lib/supabase';
import { errorFechasDescuento, estadoDescuento, money, textoBusqueda, textoVigencia } from '@/lib/tienda';
import { analizarTelefono, errorEmail, errorPorcentaje, formatoTelefono, normalizarEmail, pais, pct, telefonoParaEditar } from '@/lib/tienda-form';
import { accionesAjuste, accionesCobro, accionesLiquidacion, ESTADO_AJUSTE, ESTADO_AVISO, ESTADO_COBRO, etiquetaLiquidacion, importeValido, TIPO_AJUSTE, type Fin, type Liquidacion } from '@/lib/tienda-gestion';
import type { TiendaConfigPublica } from '@/lib/api';
import { sinCortes } from '@/lib/avisos-tienda';

/** Campo del diálogo `ask`: texto (por defecto), interruptor, fecha (calendario, hoy por defecto, nunca futura) u opciones (control segmentado). */
export type AskField = { key: string; label: string; required?: boolean; multiline?: boolean; value?: string; toggle?: boolean; date?: boolean; options?: [string, string][];
  /** Teclado numérico: «decimal» para importes, «entero» para cantidades u horas. */
  teclado?: 'decimal' | 'entero' };
type Ask = (o: { title: string; text?: string; confirm: string; danger?: boolean; fields?: AskField[] }) => Promise<Record<string, string | boolean> | null>;
export type GestionCtx = {
  cfg: (TiendaConfigPublica & { simbolo?: string }) | null; can: (m: string, a: string) => boolean; ask: Ask; guard: (fn: () => Promise<void>) => Promise<void>;
  must: <T>(p: PromiseLike<{ data: T; error: { message: string } | null }>) => Promise<T>; s: Record<string, object>;
};
const msg = (e: unknown) => (e instanceof Error ? e.message : (e as { message?: string })?.message) || 'No se pudo completar la acción.';
const hoy = () => new Date().toISOString().slice(0, 10);

/** Procesa la cola de avisos ya registrados por la base (nunca crea avisos). Un fallo no bloquea la acción. */
export { procesarAvisos };

/** Sube una imagen como justificante privado y la registra (cobros y ajustes). */
/** Sube un justificante (foto o PDF, ≤ 10 MB) a la carpeta privada y lo registra: el servidor comprueba permisos y lo audita. */
async function adjuntarJustificante(tipo: 'conciliacion' | 'regularizacion' | 'reembolso', padre: string) {
  const j = await elegirJustificante();
  if (!j) return false;
  const carpeta = { conciliacion: 'conciliaciones', regularizacion: 'regularizaciones', reembolso: 'reembolsos' }[tipo];
  const uuid = 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
  const ruta = `${carpeta}/${padre}/${uuid}.${j.ext}`;
  const buf = await bytesJustificante(j);
  const up = await supabase.storage.from('tienda-justificantes').upload(ruta, buf, { contentType: j.mime, upsert: false });
  if (up.error) throw new Error(`No se pudo subir el archivo: ${up.error.message}`);
  const reg = await supabase.rpc('tienda_justificante_registrar', { p_tipo: tipo, p_padre: padre, p_ruta: ruta, p_nombre: j.nombre, p_excepcion: null });
  if (reg.error) throw new Error(reg.error.message);
  return true;
}

// ---------------- Finanzas ----------------
export function Finanzas({ cfg, can, ask, guard, must, s, vista = 'liquidaciones', foco = null }: GestionCtx & { vista?: 'liquidaciones' | 'saldos'; foco?: string | null }) {
  // foco: liquidación pedida por un aviso; sale la primera y abierta.
  const [abierta, setAbierta] = useState<string | null>(foco);
  const [liqs, setLiqs] = useState<Liquidacion[] | null>(null);
  const [vendRep, setVendRep] = useState<Record<string, unknown>[] | null>(null);
  const [vendedores, setVendedores] = useState<{ id: string; nombre: string; codigo: string }[]>([]);
  const [yo, setYo] = useState<string | null>(null);
  const [excepcion, setExcepcion] = useState(false);   // cuenta superadministradora con excepción financiera
  const [fail, setFail] = useState('');
  const fin: Fin = (a) => can('store_finance', a);
  const load = useCallback(async () => {
    try {
      const { data } = await supabase.auth.getUser(); setYo(data.user?.id ?? null);
      try { const f = await must(supabase.rpc('tienda_mis_permisos_financieros')) as { excepcion_superadministrador?: boolean } | null; setExcepcion(!!f?.excepcion_superadministrador); } catch { setExcepcion(false); }
      const todas = (await must(supabase.rpc('tienda_liquidaciones_admin', { p_vendedor: null, p_incluir_cerradas: true }))) as Liquidacion[];
      const pedida = foco ? todas.find((l) => l.id === foco) : undefined;
      setLiqs(pedida ? [pedida, ...todas.filter((l) => l !== pedida).slice(0, 29)] : todas.slice(0, 30));
      if (can('store_finance', 'view')) setVendRep(await must(supabase.rpc('tienda_reporte', { p_desde: null, p_hasta: null, p_estado: null, p_pago: null, p_articulo: null, p_categoria: null, p_para_exportar: false, p_vendedor: null, p_tipo: 'vendedores' })) as Record<string, unknown>[]);
      try { setVendedores(await must(supabase.rpc('tienda_vendedores_opciones')) as { id: string; nombre: string; codigo: string }[]); } catch { setVendedores([]); }
      setFail('');
    } catch (e) { setFail(msg(e)); }
  }, [can, must, foco]);
  useEffect(() => { const t = setTimeout(() => { void load(); }, 0); return () => clearTimeout(t); }, [load]);
  const hecho = async (texto: string) => { await load(); void procesarAvisos(); Alert.alert(texto); };
  const rpc = async (fn: string, args: Record<string, unknown>) => { await must(supabase.rpc(fn, args)); };

  const [preparando, setPreparando] = useState<{ id: string; nombre: string } | null>(null);
  const [exportando, setExportando] = useState(false);

  const proponerAjuste = (l: Liquidacion) => guard(async () => {
    const sd = l.saldo;
    // Tipo elegido de una lista (sin texto libre): hoja de acciones nativa.
    const tipo = await new Promise<string | null>((res) => Alert.alert('Tipo de ajuste', `Pendiente ${money(sd?.pendiente ?? 0, cfg)} · crédito a favor disponible ${money(Number(sd?.credito_disponible ?? 0), cfg)}. Lo aprueba otra persona.`, [
      ...(Number(sd?.credito_disponible ?? 0) > 0 ? [{ text: 'Aplicar crédito a favor del colaborador', onPress: () => res('credito_aplicado') }] : []),
      { text: 'Regularizar una diferencia', onPress: () => res('diferencia') }, { text: 'Cancelar', style: 'cancel' as const, onPress: () => res(null) }]));
    if (!tipo) return;
    const r = await ask({ title: tipo === 'credito_aplicado' ? 'Aplicar crédito a favor' : 'Regularizar diferencia', text: tipo === 'diferencia' ? 'Adjunta después la evidencia.' : undefined, confirm: 'Proponer',
      fields: [{ key: 'importe', label: `Importe (${l.moneda ?? cfg?.moneda ?? 'DOP'})`, required: true, teclado: 'decimal' }, { key: 'motivo', label: 'Justificación (mínimo 15 caracteres)', required: true, multiline: true }] });
    if (!r) return; const imp = importeValido(String(r.importe)); if (!imp) return Alert.alert('Importe no válido', 'Escribe un importe positivo con hasta dos decimales.');
    await rpc('tienda_regularizacion_proponer', { p_liquidacion: l.id, p_tipo: tipo, p_importe: imp, p_motivo: r.motivo }); await hecho('Ajuste propuesto');
  });
  const ESTADO_TONO: Record<string, 'ok' | 'bad' | 'warn' | 'info'> = { confirmada: 'ok', devuelta: 'bad', preparada: 'warn', conciliada_parcial: 'warn', validada: 'info' };
  const cifra = (label: string, v: number | null | undefined, fuerte?: boolean) => <View style={g.fig}><Text style={g.figLabel}>{label}</Text><Text style={[g.figValue, fuerte && Number(v) > 0 && { color: C.wine }]} numberOfLines={1} adjustsFontSizeToFit>{v == null ? '—' : money(Number(v), cfg)}</Text></View>;

  if (vista === 'saldos') return (
    <View style={{ gap: 10 }}>
      {fail ? <Text style={s.err}>{fail}</Text> : null}
      {!vendRep && !fail ? <ActivityIndicator color={C.wine} /> : null}
      <Pressable accessibilityRole="button" accessibilityLabel="Informe de aportes por tienda" onPress={() => router.push('/admin/tienda-informe' as Href)} style={({ pressed }) => [g.card, { flexDirection: 'row', alignItems: 'center', gap: 12 }, pressed && { opacity: 0.85 }]}>
        <Ionicons name="document-text-outline" size={24} color={C.wine} />
        <View style={{ flex: 1 }}><Text style={g.title}>Informe de aportes</Text><Text style={s.muted}>Pagado y pendiente de todas las tiendas en un periodo. Envíalo en PDF o imprímelo.</Text></View>
        <Ionicons name="chevron-forward" size={18} color="#c4b3b0" />
      </Pressable>
      {fin('export') ? <Pressable accessibilityRole="button" accessibilityLabel="Exportar informes a Excel" onPress={() => setExportando(true)} style={({ pressed }) => [g.card, { flexDirection: 'row', alignItems: 'center', gap: 12 }, pressed && { opacity: 0.85 }]}>
        <Ionicons name="grid-outline" size={24} color={C.wine} />
        <View style={{ flex: 1 }}><Text style={g.title}>Exportar a Excel</Text><Text style={s.muted}>Pedidos, operaciones, líneas, saldos, reembolsos, liquidaciones y cobros. Compártelo por correo o guárdalo en Archivos.</Text></View>
        <Ionicons name="chevron-forward" size={18} color="#c4b3b0" />
      </Pressable> : null}
      {exportando ? <ExportarExcel vendedores={vendedores} onClose={() => setExportando(false)} /> : null}
      <Text style={s.muted}>Saldos acumulados de cada colaborador.</Text>
      {vendRep?.map((r, i) => <View key={i} style={g.card}>
        <Text style={g.title}>{String(r.vendedor)} <Text style={g.code}>{String(r.codigo)}</Text></Text>
        <View style={g.figs}>{cifra('Exigible', Number(r.aporte_exigible))}{cifra('Por liquidar', Number(r.pendiente_liquidacion), true)}{cifra('Recibido', Number(r.recibido))}</View>
        <View style={g.figs}>{cifra('Liquidado', Number(r.liquidado_neto))}{cifra('Saldo pendiente', Number(r.saldo_pendiente))}{cifra('Crédito a favor', Number(r.saldo_favor_vendedor))}</View>
      </View>)}
    </View>);

  return (
    <View style={{ gap: 10 }}>
      {fail ? <Text style={s.err}>{fail}</Text> : null}
      {fin('prepare') && vendedores.length ? <View style={g.card}>
        <Text style={g.title}>Preparar liquidación</Text>
        <Text style={s.muted}>Elige el colaborador y después las operaciones pagadas y entregadas que entran en la liquidación.</Text>
        <View style={s.rowEnd}>{vendedores.map((v) => <Pressable key={v.id} accessibilityRole="button" accessibilityLabel={`Preparar liquidación de ${v.nombre}`} onPress={() => setPreparando(v)} style={s.btnGhost}><Text style={s.btnGhostText}>{v.nombre}</Text></Pressable>)}</View>
      </View> : null}
      {preparando ? <PrepararLiquidacion vendedor={preparando} cfg={cfg} onClose={() => setPreparando(null)}
        onDone={() => { setPreparando(null); void hecho('Liquidación preparada: pendiente de validación por otra persona'); }} /> : null}
      <Text style={s.muted}>Esperado − recibido − ajustes autorizados = pendiente. Quien prepara no valida ni cierra; quien registra un cobro o propone un ajuste no lo valida.</Text>
      {!liqs && !fail ? <ActivityIndicator color={C.wine} /> : null}
      {liqs?.length === 0 ? <Text style={s.muted}>No hay liquidaciones.</Text> : null}
      {liqs?.map((l) => {
        const a = accionesLiquidacion(l, yo, fin, excepcion); const sd = l.saldo; const abiertaEsta = abierta === l.id;
        const tono = l.estado === 'conciliada_parcial' && l.saldo?.elegible_cierre ? 'info' : ESTADO_TONO[l.estado];
        return (
          <View key={l.id} style={g.card} accessibilityLabel={`Liquidación ${sinCortes(l.numero)}`}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: abiertaEsta }} accessibilityHint="Muestra u oculta el detalle" onPress={() => setAbierta(abiertaEsta ? null : l.id)} style={{ gap: 10 }}>
              <View style={g.head}>
                <View style={{ flex: 1 }}><Text style={g.title}>{l.vendedor}</Text><Text style={g.code} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{sinCortes(l.numero)}</Text></View>
                <Text style={[g.pill, tono && g[tono], { flexShrink: 1, maxWidth: '58%' }]}>{etiquetaLiquidacion(l)}</Text>
              </View>
              <View style={g.figs}>{cifra('Esperado', l.aporte_neto)}{cifra('Recibido', sd ? Number(sd.recibido ?? sd.validado ?? 0) : null)}{cifra('Pendiente', sd ? Number(sd.pendiente) : null, true)}</View>
              {a.esMia ? <Text style={g.note}>La preparaste tú: debe validarla otra persona.</Text> : null}
              {(l.cobros ?? []).some((c) => accionesCobro(l, c, yo, fin, excepcion).faltaJustificante) ? <Text style={g.note}>Falta el justificante de un cobro: ábrela con «Ver detalle» para adjuntarlo.</Text> : null}
              <Text style={g.more}>{abiertaEsta ? 'Ocultar detalle' : 'Ver detalle'}</Text>
            </Pressable>
            {abiertaEsta ? <View style={{ gap: 12 }}>
              <Text style={g.sec}>Desglose</Text>
              {Number(l.ajustes_aplicados ?? 0) > 0 ? <Text style={s.muted}>Aporte {money(Number(l.aporte_bruto ?? 0), cfg)} − crédito a favor descontado {money(Number(l.ajustes_aplicados), cfg)}</Text> : null}
              <View style={g.figs}>{cifra('Ajustes', sd ? Number(sd.ajustes ?? sd.regularizado ?? 0) : null)}{cifra('En validación', sd ? Number(sd.en_validacion ?? 0) : null)}{cifra('Crédito a favor', Number(sd?.credito_disponible ?? 0))}</View>
              <Text style={g.sec}>Cobros</Text>
              {(l.cobros ?? []).length === 0 ? <Text style={s.muted}>Sin cobros registrados.</Text> : null}
              {(l.cobros ?? []).map((c) => { const ac = accionesCobro(l, c, yo, fin, excepcion); return (
                <View key={c.id} style={g.sub}>
                  <Text style={g.subTitle}>{money(Number(c.importe_bruto), cfg)} · {c.fecha}</Text>
                  <Text style={s.muted}>{ESTADO_COBRO[c.estado] ?? c.estado}{c.referencia_bancaria ? ` · ${c.referencia_bancaria}` : ''}{Number(c.comision) > 0 ? ` · comisión ${money(Number(c.comision), cfg)}` : ''}{ac.faltaJustificante ? ' · sin justificante' : ''}</Text>
                  <View style={g.acciones}>
                    {ac.adjuntar ? <Button style={g.accion} label="Adjuntar justificante" variant="ghost" onPress={() => void guard(async () => { if (await adjuntarJustificante('conciliacion', c.id)) await hecho('Justificante adjuntado'); })} /> : null}
                    {ac.validar ? <Button style={g.accion} label="Validar cobro" onPress={() => void guard(async () => {
                      // Paso con dinero: se confirma como el resto de acciones financieras (antes se validaba con un solo toque).
                      const r = await ask({ title: 'Validar cobro', text: `Confirmas que ${money(Number(c.importe_bruto ?? 0), cfg)} llegó a la cuenta de MCP930 y coincide con el justificante.`, confirm: 'Validar cobro' });
                      if (!r) return;
                      await rpc('tienda_cobro_validar', { p_cobro: c.id, p_aprobar: true, p_motivo: null }); await hecho('Cobro validado'); })} /> : null}
                    {ac.rechazar ? <Button style={g.accion} label="Rechazar" variant="ghost" onPress={() => void guard(async () => {
                      const r = await ask({ title: 'Rechazar cobro', confirm: 'Rechazar', danger: true, fields: [{ key: 'm', label: 'Motivo (mínimo 10 caracteres)', required: true, multiline: true }] });
                      if (r) { await rpc('tienda_cobro_validar', { p_cobro: c.id, p_aprobar: false, p_motivo: r.m }); await hecho('Cobro rechazado'); }
                    })} /> : null}
                  </View>
                </View>); })}
              {(l.regularizaciones ?? []).length ? <Text style={g.sec}>Ajustes y créditos</Text> : null}
              {(l.regularizaciones ?? []).map((gg) => { const ag = accionesAjuste(l, gg, yo, fin, excepcion); return (
                <View key={gg.id} style={g.sub}>
                  <Text style={g.subTitle}>{TIPO_AJUSTE[gg.tipo] ?? gg.tipo} · {money(Number(gg.importe), cfg)}</Text>
                  <Text style={s.muted}>{gg.motivo} · {ESTADO_AJUSTE[gg.estado] ?? gg.estado}</Text>
                  <View style={g.acciones}>
                    {ag.adjuntar ? <Button style={g.accion} label="Adjuntar evidencia" variant="ghost" onPress={() => void guard(async () => { if (await adjuntarJustificante('regularizacion', gg.id)) await hecho('Evidencia adjuntada'); })} /> : null}
                    {ag.aprobar ? <Button style={g.accion} label="Aprobar ajuste" onPress={() => void guard(async () => { await rpc('tienda_regularizacion_resolver', { p_regularizacion: gg.id, p_aprobar: true, p_motivo: null }); await hecho('Ajuste aprobado'); })} /> : null}
                    {ag.rechazar ? <Button style={g.accion} label="Rechazar" variant="ghost" onPress={() => void guard(async () => {
                      const r = await ask({ title: 'Rechazar ajuste', confirm: 'Rechazar', danger: true, fields: [{ key: 'm', label: 'Motivo (mínimo 10 caracteres)', required: true, multiline: true }] });
                      if (r) { await rpc('tienda_regularizacion_resolver', { p_regularizacion: gg.id, p_aprobar: false, p_motivo: r.m }); await hecho('Ajuste rechazado'); }
                    })} /> : null}
                    {ag.retirar ? <Button style={g.accion} label="Retirar" variant="ghost" onPress={() => void guard(async () => { await rpc('tienda_regularizacion_resolver', { p_regularizacion: gg.id, p_aprobar: false, p_motivo: 'Retirada por quien la propuso' }); await hecho('Ajuste retirado'); })} /> : null}
                  </View>
                </View>); })}
              <Text style={g.sec}>Historial</Text>
              <Text style={s.muted}>Preparó {l.preparada_por_nombre || '—'}{l.validada_por_nombre ? ` · validó ${l.validada_por_nombre}` : ''}{l.confirmada_por_nombre ? ` · cerró ${l.confirmada_por_nombre}` : ''}</Text>
            </View> : null}
            <View style={g.acciones}>
              {a.validar ? <Button style={g.accion} label="Validar" onPress={() => void guard(async () => { const r = await ask({ title: `Validar ${sinCortes(l.numero)}`, text: `Compruebas operaciones e importe esperado ${money(l.aporte_neto, cfg)}.`, confirm: 'Validar' }); if (r) { await rpc('tienda_liquidacion_validar', { p_liquidacion: l.id, p_aprobar: true, p_motivo: null }); await hecho('Liquidación validada'); } })} /> : null}
              {a.devolver ? <Button style={g.accion} label="Devolver" variant="ghost" onPress={() => void guard(async () => {
                const r = await ask({ title: `Devolver ${sinCortes(l.numero)}`, confirm: 'Devolver', danger: true, fields: [{ key: 'm', label: 'Qué hay que corregir (mínimo 10 caracteres)', required: true, multiline: true }] });
                if (!r) return; if (l.estado === 'preparada') await rpc('tienda_liquidacion_validar', { p_liquidacion: l.id, p_aprobar: false, p_motivo: r.m }); else await rpc('tienda_liquidacion_devolver', { p_liquidacion: l.id, p_motivo: r.m });
                await hecho('Liquidación devuelta');
              })} /> : null}
              {a.reenviar ? <Button style={g.accion} label="Reenviar a validación" variant="ghost" onPress={() => void guard(async () => { await rpc('tienda_liquidacion_reenviar', { p_liquidacion: l.id, p_notas: null }); await hecho('Liquidación reenviada'); })} /> : null}
              {a.registrarCobro ? <Button style={g.accion} label="Registrar cobro" onPress={() => void guard(async () => {
                const r = await ask({ title: `Registrar cobro · ${sinCortes(l.numero)}`, text: `Pendiente ${money(sd?.pendiente ?? l.aporte_neto, cfg)} (${l.moneda ?? cfg?.moneda ?? ''}). Sin tipos de cambio; la comisión va aparte. Después adjunta el justificante.`, confirm: 'Registrar',
                  fields: [{ key: 'fecha', label: 'Fecha de recepción', date: true, required: true }, { key: 'metodo', label: 'Método', options: [['transferencia', 'Transferencia'], ['deposito', 'Depósito'], ['efectivo', 'Efectivo'], ['otro', 'Otro']] },
                    { key: 'importe', label: 'Importe recibido', required: true, teclado: 'decimal' }, { key: 'comision', label: 'Comisión bancaria (opcional)', teclado: 'decimal' }, { key: 'ref', label: 'Referencia bancaria (opcional)' }, { key: 'obs', label: 'Observaciones (opcional)', multiline: true }] });
                if (!r) return; const imp = importeValido(String(r.importe)); if (!imp) return Alert.alert('Importe no válido', 'Escribe un importe positivo con hasta dos decimales.');
                const datos: Record<string, unknown> = { fecha: String(r.fecha || hoy()), metodo: r.metodo || 'transferencia', importe_bruto: imp }; if (r.comision) datos.comision = importeValido(String(r.comision)) ?? r.comision; if (r.ref) datos.referencia_bancaria = r.ref; if (r.obs) datos.observaciones = r.obs;
                const cobroId = await must(supabase.rpc('tienda_conciliacion_registrar', { p_liquidacion: l.id, p_datos: datos, p_excepcion: null })) as string;
                // El justificante se pide en el momento (antes había que buscar «Adjuntar justificante» dentro de «Ver detalle»).
                const ahora = await new Promise<boolean>((res) => Alert.alert('Cobro registrado', 'Adjunta ahora el justificante (foto o PDF). Sin él, el cobro no se puede validar.', [
                  { text: 'Más tarde', style: 'cancel', onPress: () => res(false) }, { text: 'Adjuntar ahora', onPress: () => res(true) }]));
                const adjunto = ahora && cobroId ? await adjuntarJustificante('conciliacion', cobroId).catch((e) => { Alert.alert('Justificante no adjuntado', msg(e)); return false; }) : false;
                setAbierta(l.id);   // deja abierto el detalle: ahí se ve el cobro y, si falta, «Adjuntar justificante»
                await load(); void procesarAvisos();
                if (adjunto) Alert.alert('Justificante adjuntado');
              })} /> : null}
              {a.proponerAjuste ? <Button style={g.accion} label="Proponer ajuste" variant="ghost" onPress={() => void proponerAjuste(l)} /> : null}
              {a.cerrar ? <Button style={g.accion} label="Cerrar liquidación" onPress={() => void guard(async () => { const r = await ask({ title: `Cerrar ${sinCortes(l.numero)}`, text: 'Cubierta: sin pendiente ni exceso sin tratar. Una vez cerrada no se modifica.', confirm: 'Cerrar' }); if (r) { await rpc('tienda_liquidacion_confirmar', { p_liquidacion: l.id, p_fecha: hoy(), p_excepcion: null }); await hecho('Liquidación cerrada'); } })} /> : null}
              {a.descartar ? <Button style={g.accion} label="Descartar" variant="ghost" onPress={() => void guard(async () => {
                const r = await ask({ title: `Descartar ${sinCortes(l.numero)}`, confirm: 'Descartar', danger: true, fields: [{ key: 'm', label: 'Motivo', required: true, multiline: true }] });
                if (r) { await rpc('tienda_liquidacion_descartar', { p_liquidacion: l.id, p_motivo: r.m, p_excepcion: null }); await hecho('Liquidación descartada'); }
              })} /> : null}
            </View>
          </View>);
      })}
    </View>
  );
}

const g = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, gap: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(41,37,36,0.10)' },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  title: { fontFamily: sans, fontSize: 16, fontWeight: '700', color: C.ink },
  code: { fontFamily: sans, fontSize: 13, fontWeight: '500', color: C.muted },
  pill: { fontFamily: sans, fontSize: 12.5, fontWeight: '600', paddingHorizontal: 11, paddingVertical: 4, borderRadius: 999, overflow: 'hidden', backgroundColor: '#faf9f9', color: C.muted, borderWidth: 1, borderColor: 'rgba(42,29,27,0.14)' },
  ok: { backgroundColor: '#f2faf5', color: '#1f7a4a', borderColor: 'rgba(31,122,74,0.25)' }, bad: { backgroundColor: '#fdf3f2', color: '#b3261e', borderColor: 'rgba(179,38,30,0.25)' }, warn: { backgroundColor: '#fefaf0', color: '#8a5a00', borderColor: 'rgba(138,90,0,0.25)' }, info: { backgroundColor: '#f3f7fd', color: '#2b5fab', borderColor: 'rgba(43,95,171,0.25)' },
  figs: { flexDirection: 'row', gap: 8 },
  // Acciones en cuadrícula de dos columnas iguales (mismo espaciado que las cifras); la última, si queda sola, ocupa el ancho completo.
  acciones: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  accion: { flexGrow: 1, flexBasis: '45%' },
  fig: { flex: 1, alignItems: 'center', backgroundColor: '#f8f5f2', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, gap: 2 },
  figLabel: { fontFamily: sans, fontSize: 11, fontWeight: '600', color: C.muted },
  figValue: { fontFamily: sans, fontSize: 14, fontWeight: '700', color: C.ink, fontVariant: ['tabular-nums'] },
  note: { fontFamily: sans, fontSize: 13, color: '#8a5a00' },
  more: { fontFamily: sans, fontSize: 14, fontWeight: '600', color: C.wine },
  sec: { fontFamily: sans, fontSize: 12, fontWeight: '700', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  sub: { borderWidth: StyleSheet.hairlineWidth, borderColor: C.separator, borderRadius: 12, padding: 12, gap: 4 },
  lista: { backgroundColor: '#fff', borderRadius: 14, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(41,37,36,0.10)' },
  catRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, minHeight: 60 },
  catSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  promoLine: { fontFamily: sans, fontSize: 12.5, fontWeight: '600', marginTop: 2 },
  promoBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 30, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(122,46,40,0.25)', backgroundColor: '#fff' },
  promoBtnOn: { backgroundColor: C.wine, borderColor: C.wine },
  promoBtnText: { fontFamily: sans, fontSize: 13, fontWeight: '700', color: C.wine },
  promoAviso: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', paddingHorizontal: 4 },
  subTitle: { fontFamily: sans, fontSize: 15, fontWeight: '600', color: C.ink },
});

// ---------------- Colaboradores ----------------
type Vendedor = { id: string; codigo: string; nombre_comercial: string; pais: string | null; moneda: string; frecuencia_liquidacion: string; telefono_publico: string | null; instrucciones_pago: string | null; contacto_nombre: string | null; contacto_email: string | null; contacto_telefono: string | null; activo: boolean; aporte_modo?: string; aporte_pct?: number | null; direccion?: string | null; descripcion_comercial?: string | null; logo_url?: string | null; redes?: Record<string,string> | null; nombre_legal?: string | null; acceso_estado?: string; user_id?: string | null;
  identificacion_fiscal?: string | null; acuerdo_referencia?: string | null; acuerdo_fecha?: string | null; acuerdo_notas?: string | null; condiciones_liquidacion?: string | null };
const FRECUENCIAS: Opcion[] = [['a_demanda', 'A demanda'], ['semanal', 'Semanal'], ['quincenal', 'Quincenal'], ['mensual', 'Mensual'], ['trimestral', 'Trimestral'], ['otra', 'Otra']].map(([value, label]) => ({ value, label }));
type VForm = { nombre_comercial: string; pais: string; contacto_nombre: string; contacto_email: string; ct: { pais: string; numero: string }; tp: { pais: string; numero: string }; instrucciones_pago: string; moneda: string; frecuencia_liquidacion: string; aporte_modo: string; aporte_pct: string; motivo: string;
  nombre_legal: string; identificacion_fiscal: string; acuerdo_referencia: string; acuerdo_fecha: string; condiciones_liquidacion: string; acuerdo_notas: string };

function VendedorSheet({ v, cfg, visible, onClose, onSaved, must, canEdit = true, puedeAcuerdo = false }: { v: Vendedor | null; cfg: GestionCtx['cfg']; visible: boolean; onClose: () => void; onSaved: () => void; must: GestionCtx['must']; canEdit?: boolean; puedeAcuerdo?: boolean }) {
  const inicial = (): VForm => ({ nombre_comercial: v?.nombre_comercial ?? '', pais: v?.pais ?? '', contacto_nombre: v?.contacto_nombre ?? '', contacto_email: v?.contacto_email ?? '',
    ct: telefonoParaEditar(v?.contacto_telefono, v?.pais || 'DO'), tp: telefonoParaEditar(v?.telefono_publico, v?.pais || 'DO'), instrucciones_pago: v?.instrucciones_pago ?? '', moneda: v?.moneda ?? cfg?.moneda ?? 'DOP', frecuencia_liquidacion: v?.frecuencia_liquidacion ?? 'a_demanda',
    aporte_modo: v?.aporte_modo ?? 'por_articulo', aporte_pct: v?.aporte_pct != null ? String(Number(v.aporte_pct)) : '', motivo: '',
    nombre_legal: v?.nombre_legal ?? '', identificacion_fiscal: v?.identificacion_fiscal ?? '', acuerdo_referencia: v?.acuerdo_referencia ?? '', acuerdo_fecha: v?.acuerdo_fecha ?? '',
    condiciones_liquidacion: v?.condiciones_liquidacion ?? '', acuerdo_notas: v?.acuerdo_notas ?? '' });
  const [f, setF] = useState<VForm>(inicial);
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [lectura, setLectura] = useState(!!v);   // un colaborador existente se abre en modo consulta
  const [adminDetail, setAdminDetail] = useState<Record<string, any> | null>(null);
  const [history, setHistory] = useState<Record<string, any>[]>([]);
  const [recarga, setRecarga] = useState(0);   // tras invitar / revocar / suspender: estado y historial al día
  const vendedorId = v?.id;
  useEffect(() => {
    let active = true;
    if (visible && vendedorId && lectura) Promise.all([supabase.rpc('tienda_vendedor_admin_detalle',{p_vendedor:vendedorId}),supabase.rpc('tienda_vendedor_admin_historial',{p_vendedor:vendedorId})]).then(([d,h])=>{
      if (!active) return; if (!d.error) setAdminDetail(d.data as Record<string,any>); if (!h.error) setHistory((h.data as Record<string,any>[])||[]);
    });
    return () => { active = false; };
  }, [visible, vendedorId, lectura, recarga]);
  const ro = lectura;
  const set = <K extends keyof VForm>(k: K, val: VForm[K]) => { setF((p) => ({ ...p, [k]: val })); if (err[k as string]) setErr((e) => ({ ...e, [k]: '' })); };
  const acuerdoCambia = !!v && (f.aporte_modo !== (v.aporte_modo ?? 'por_articulo') || (f.aporte_modo === 'general' && String(Number(f.aporte_pct.replace(',', '.'))) !== (v.aporte_pct != null ? String(Number(v.aporte_pct)) : '')));
  const guardar = async () => {
    if (busy) return;
    const email = normalizarEmail(f.contacto_email).toLowerCase(); const ct = analizarTelefono(f.ct.numero, f.ct.pais); const tp = analizarTelefono(f.tp.numero, f.tp.pais);
    // DR-UX04: el acuerdo solo lo cambia quien tiene el permiso de acuerdos, con justificación (solo pedidos nuevos).
    const pctNuevo = f.aporte_modo === 'general' ? String(Number(f.aporte_pct.replace(',', '.'))) : '';
    const tocaAcuerdo = puedeAcuerdo && (!v ? f.aporte_modo === 'general' : acuerdoCambia);
    const pctError = puedeAcuerdo && f.aporte_modo === 'general' ? errorPorcentaje(f.aporte_pct, { min0: true, nombre: 'El porcentaje del acuerdo' }) : '';
    const motivoError = tocaAcuerdo && v && f.motivo.trim().length < 10 ? 'Explica el cambio del acuerdo (mínimo 10 caracteres).' : '';
    const e = { aporte_pct: pctError, motivo: motivoError, nombre_comercial: f.nombre_comercial.trim() ? '' : 'Este campo es obligatorio.', pais: !v && !f.pais ? 'Elige el país del colaborador.' : '', contacto_email: errorEmail(email), ct: ct.empty ? '' : ct.error, tp: tp.empty ? '' : tp.error };
    setErr(e); if (Object.values(e).some(Boolean)) return;
    const val: Record<string, string> = { nombre_comercial: f.nombre_comercial.trim(), pais: f.pais, contacto_nombre: f.contacto_nombre.trim(), contacto_email: email, contacto_telefono: ct.empty ? '' : ct.e164,
      telefono_publico: tp.empty ? '' : tp.e164, instrucciones_pago: f.instrucciones_pago.trim(), moneda: f.moneda, frecuencia_liquidacion: f.frecuencia_liquidacion,
      nombre_legal: f.nombre_legal.trim(), identificacion_fiscal: f.identificacion_fiscal.trim(), acuerdo_referencia: f.acuerdo_referencia.trim(), acuerdo_fecha: f.acuerdo_fecha,
      condiciones_liquidacion: f.condiciones_liquidacion.trim(), acuerdo_notas: f.acuerdo_notas.trim() };
    const antes = v as unknown as Record<string, string | null> | null;
    const datos = Object.fromEntries(Object.entries(val).filter(([k, x]) => (v ? x !== String(antes?.[k] ?? '') : x !== '')));
    if (tocaAcuerdo && f.aporte_modo === 'general') {
      const ok = await new Promise<boolean>((res) => Alert.alert('Aplicar el acuerdo', `Todos sus artículos pasarán a un aporte solidario del ${pct(pctNuevo)}. Los pedidos ya registrados conservan su porcentaje.`, [{ text: 'Cancelar', style: 'cancel', onPress: () => res(false) }, { text: 'Aplicar acuerdo', onPress: () => res(true) }]));
      if (!ok) return;
    }
    if (v && !Object.keys(datos).length && !tocaAcuerdo) return onClose();
    setBusy(true);
    try {
      let id = v?.id ?? null;
      if (!v || Object.keys(datos).length) { const r = await must(supabase.rpc('tienda_vendedor_guardar', { p_id: id, p_datos: datos })); if (!v) id = (r as string) ?? null; }
      if (tocaAcuerdo && id) await must(supabase.rpc('tienda_acuerdo_guardar', { p_vendedor: id, p_modo: f.aporte_modo, p_pct: f.aporte_modo === 'general' ? Number(pctNuevo) : null, p_motivo: v ? f.motivo.trim() : 'Acuerdo inicial al registrar al colaborador' }));
      onSaved();
    }
    catch (x) { Alert.alert('No se pudo guardar', msg(x)); }
    finally { setBusy(false); }
  };
  return (
    <SheetModal visible={visible} onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
      <SheetHeader eyebrow={!v ? 'Colaborador' : lectura ? `Colaborador · ${v.codigo ?? ''}`.replace(/ · $/, '') : 'Editando'}
          title={!v ? 'Nuevo colaborador' : lectura ? v.nombre_comercial : v.nombre_comercial || 'Editar colaborador'}
          left={{ label: lectura ? 'Cerrar' : 'Cancelar', onPress: () => { if (v && !lectura) { setF(inicial()); setErr({}); setLectura(true); } else onClose(); } }}
          right={lectura ? (canEdit ? { label: 'Editar', strong: true, onPress: () => setLectura(false) } : null) : { label: busy ? '…' : 'Guardar', strong: true, disabled: busy, onPress: () => void guardar() }} />
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
            {ro && v ? <FichaColaborador v={v} detalle={adminDetail} historial={history} frecuencia={FRECUENCIAS.find((x) => x.value === v.frecuencia_liquidacion)?.label || v.frecuencia_liquidacion}
              bloqueAcceso={<AccesoColaborador v={v} puedeGestionar={canEdit} onCambio={() => setRecarga((n) => n + 1)} />} /> : null}
            {ro ? null : <>
            {v ? <Text style={t.hint}>Código {v.codigo} · se asigna automáticamente y no cambia.</Text> : null}
            <View style={t.section}>
              <Text style={t.sectionTitle}>Identificación</Text>
              <Campo label="Nombre comercial" required error={err.nombre_comercial} hint="Es el nombre que ve el comprador."><Entrada editable={!ro} value={f.nombre_comercial} error={err.nombre_comercial} onChangeText={(x) => set('nombre_comercial', x)} maxLength={120} accessibilityLabel="Nombre comercial" /></Campo>
              <Campo label="País" required={!v} error={err.pais} hint={f.pais ? 'Define el impuesto de sus artículos nuevos (Tienda → Impuestos); no cambia la moneda ni los pedidos ya hechos.' : 'País donde opera el colaborador. Define el impuesto de sus artículos nuevos.'}>
                <Selector disabled={ro} value={f.pais} options={opcionesPais(!!v && !v.pais)} title="País" placeholder="Elige un país" error={err.pais} onChange={(x) => { set('pais', x); setF((p) => ({ ...p, pais: x, ct: p.ct.numero ? p.ct : { ...p.ct, pais: x || p.ct.pais }, tp: p.tp.numero ? p.tp : { ...p.tp, pais: x || p.tp.pais } })); }} />
              </Campo>
              <Campo label="Nombre legal" optional><Entrada editable={!ro} value={f.nombre_legal} onChangeText={(x) => set('nombre_legal', x)} maxLength={200} accessibilityLabel="Nombre legal" /></Campo>
              <Campo label="Identificación fiscal" optional hint="RNC, NIF u otro identificador del país del colaborador."><Entrada editable={!ro} value={f.identificacion_fiscal} onChangeText={(x) => set('identificacion_fiscal', x)} maxLength={40} autoCapitalize="characters" autoCorrect={false} accessibilityLabel="Identificación fiscal" /></Campo>
            </View>
            <View style={t.section}>
              <Text style={t.sectionTitle}>Aporte solidario (acuerdo)</Text>
              <Segmentado disabled={ro || !puedeAcuerdo} opciones={[['general', 'General del acuerdo'], ['por_articulo', 'Por artículo']]} value={f.aporte_modo} onChange={(x) => set('aporte_modo', x)} />
              <Text style={t.hint}>{f.aporte_modo === 'general' ? 'El porcentaje se aplica a todos sus artículos y queda fijado en el catálogo. Los pedidos ya registrados conservan su porcentaje.' : 'Cada artículo define su propio porcentaje en el catálogo de productos.'}</Text>
              {f.aporte_modo === 'general' ? <Campo label="Porcentaje general del acuerdo" required error={err.aporte_pct}><EntradaConUnidad editable={!ro && puedeAcuerdo} unidad="%" value={f.aporte_pct} error={err.aporte_pct} onChangeText={(x) => set('aporte_pct', x)} accessibilityLabel="Porcentaje general del acuerdo" /></Campo> : null}
              {!ro && puedeAcuerdo && acuerdoCambia ? <Campo label="Justificación del cambio" required error={err.motivo} hint="Queda en el historial del acuerdo y se notifica al colaborador."><Entrada value={f.motivo} error={err.motivo} onChangeText={(x) => set('motivo', x)} multiline maxLength={500} placeholder="Por qué cambia el acuerdo (mínimo 10 caracteres)" accessibilityLabel="Justificación del cambio del acuerdo" /></Campo> : null}
              {!puedeAcuerdo && !ro ? <Text style={t.hint}>Solo quien tiene el permiso «Gestionar acuerdos solidarios» puede cambiar el acuerdo.</Text> : null}
            </View>
            <View style={t.section}>
              <Text style={t.sectionTitle}>Contacto interno</Text>
              <Campo label="Persona de contacto" optional><Entrada editable={!ro} value={f.contacto_nombre} onChangeText={(x) => set('contacto_nombre', x)} autoComplete="name" textContentType="name" maxLength={120} accessibilityLabel="Persona de contacto" /></Campo>
              <Campo label="Correo de contacto" optional error={err.contacto_email} hint="Recibe los avisos de sus operaciones."><EntradaCorreo editable={!ro} value={f.contacto_email} error={err.contacto_email} onChangeText={(x) => set('contacto_email', x)} accessibilityLabel="Correo de contacto" /></Campo>
              <Campo label="Teléfono de contacto (WhatsApp)" optional error={err.ct}><Telefono disabled={ro} pais={f.ct.pais} numero={f.ct.numero} error={err.ct} accessibilityLabel="Teléfono de contacto" onChange={(x) => { setF((p) => ({ ...p, ct: x })); setErr((e) => ({ ...e, ct: '' })); }} /></Campo>
            </View>
            <View style={t.section}>
              <Text style={t.sectionTitle}>Lo que ve el comprador</Text>
              <Campo label="Teléfono para compradores" optional error={err.tp}><Telefono disabled={ro} pais={f.tp.pais} numero={f.tp.numero} error={err.tp} accessibilityLabel="Teléfono para compradores" onChange={(x) => { setF((p) => ({ ...p, tp: x })); setErr((e) => ({ ...e, tp: '' })); }} /></Campo>
              <Campo label="Instrucciones de pago" optional hint="Se muestran al comprador en su orden."><Entrada editable={!ro} value={f.instrucciones_pago} onChangeText={(x) => set('instrucciones_pago', x)} multiline maxLength={1000} accessibilityLabel="Instrucciones de pago" /></Campo>
            </View>
            <View style={t.section}>
              <Text style={t.sectionTitle}>Acuerdo y liquidación</Text>
              <Campo label="Moneda de liquidación" hint="Solo las monedas que admite la tienda."><Selector disabled={ro} value={f.moneda} options={opcionesMoneda(v?.moneda)} title="Moneda" onChange={(x) => set('moneda', x)} /></Campo>
              <Campo label="Frecuencia de liquidación"><Selector disabled={ro} value={f.frecuencia_liquidacion} options={FRECUENCIAS} title="Frecuencia" searchable={false} onChange={(x) => set('frecuencia_liquidacion', x)} /></Campo>
              <Campo label="Referencia del acuerdo" optional><Entrada editable={!ro} value={f.acuerdo_referencia} onChangeText={(x) => set('acuerdo_referencia', x)} maxLength={200} accessibilityLabel="Referencia del acuerdo" /></Campo>
              <Campo label="Fecha del acuerdo" optional><DateField calendar title="Fecha del acuerdo" value={f.acuerdo_fecha} onChange={(x) => set('acuerdo_fecha', x)} minimumDate={new Date(2020, 0, 1)} maximumDate={new Date(new Date().getFullYear() + 1, 11, 31)} defaultDate={new Date()} /></Campo>
              <Campo label="Condiciones de liquidación" optional><Entrada editable={!ro} value={f.condiciones_liquidacion} onChangeText={(x) => set('condiciones_liquidacion', x)} multiline maxLength={2000} accessibilityLabel="Condiciones de liquidación" /></Campo>
              <Campo label="Notas del acuerdo" optional><Entrada editable={!ro} value={f.acuerdo_notas} onChangeText={(x) => set('acuerdo_notas', x)} multiline maxLength={2000} accessibilityLabel="Notas del acuerdo" /></Campo>
            </View>
            </>}
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </SheetModal>
  );
}

export function Vendedores({ cfg, can, ask, guard, must, s, foco = null, onFoco }: GestionCtx & { foco?: string | null; onFoco?: () => void }) {
  const [rows, setRows] = useState<Vendedor[] | null>(null);
  const [aportes, setAportes] = useState<Record<string, number[]>>({});
  const [fail, setFail] = useState('');
  const [edit, setEdit] = useState<{ v: Vendedor | null } | null>(null);
  const load = useCallback(async () => {
    try {
      setRows(await must(supabase.from('tienda_vendedores').select('id,codigo,nombre_comercial,nombre_legal,identificacion_fiscal,acuerdo_referencia,acuerdo_fecha,acuerdo_notas,condiciones_liquidacion,descripcion_comercial,direccion,logo_url,redes,pais,moneda,frecuencia_liquidacion,aporte_modo,aporte_pct,telefono_publico,instrucciones_pago,contacto_nombre,contacto_email,contacto_telefono,activo,acceso_estado,user_id').order('nombre_comercial')) as Vendedor[]);
      if (can('store_articles', 'view')) {
        const arts = (await must(supabase.from('tienda_articulos').select('vendedor_id,aporte_pct,estado').neq('estado', 'desactivado'))) as { vendedor_id: string | null; aporte_pct: number }[];
        const m: Record<string, number[]> = {}; arts.forEach((x) => { if (x.vendedor_id) m[x.vendedor_id] = [...new Set([...(m[x.vendedor_id] ?? []), Number(x.aporte_pct)])].sort((p, q) => p - q); });
        setAportes(m);
      }
      setFail('');
    } catch (e) { setFail(msg(e)); }
  }, [must, can]);
  useEffect(() => { const t0 = setTimeout(() => { void load(); }, 0); return () => clearTimeout(t0); }, [load]);
  // Desde un aviso: abre la ficha del colaborador en cuanto la lista está cargada.
  useEffect(() => {
    const v = foco ? rows?.find((x) => x.id === foco) : undefined; if (!v) return;
    const t0 = setTimeout(() => { setEdit({ v }); onFoco?.(); }, 0); return () => clearTimeout(t0);
  }, [foco, rows, onFoco]);
  const activar = (v: Vendedor) => guard(async () => {
    const r = await ask({ title: v.activo ? 'Desactivar colaborador' : 'Reactivar colaborador', text: v.activo ? 'Sus artículos dejan de venderse; el historial se conserva.' : '', confirm: v.activo ? 'Desactivar' : 'Reactivar', danger: v.activo, fields: [{ key: 'm', label: 'Motivo (mínimo 10 caracteres)', required: true, multiline: true }] });
    if (!r) return; await must(supabase.rpc('tienda_vendedor_activar', { p_id: v.id, p_activo: !v.activo, p_motivo: r.m })); await load();
  });
  const aporteTexto = (id: string) => { const vv = rows?.find((x) => x.id === id); if (vv?.aporte_modo === 'general' && vv.aporte_pct != null) return `Aporte general del acuerdo ${pct(vv.aporte_pct)}`; const ps = aportes[id]; if (!ps?.length) return null; return ps.length === 1 ? `Aporte solidario ${pct(ps[0])}` : `Aporte variable ${pct(ps[0])}–${pct(ps[ps.length - 1])}`; };
  return (
    <View style={{ gap: 10 }}>
      {can('store_vendors', 'manage') ? <Button label="Nuevo colaborador" icon="add-circle-outline" onPress={() => setEdit({ v: null })} /> : null}
      {fail ? <Text style={s.err}>{fail}</Text> : null}
      {!rows && !fail ? <ActivityIndicator color={C.wine} /> : null}
      {rows?.map((v) => { const p = pais(v.pais); const ap = aporteTexto(v.id); return (
        <View key={v.id} style={g.card}>
          <View style={g.head}>
            <Text style={{ fontSize: 26 }} accessibilityElementsHidden importantForAccessibility="no">{p ? p.flag : '🏳'}</Text>
            <View style={{ flex: 1 }}><Text style={g.title}>{v.nombre_comercial}</Text><Text style={g.code}>{v.codigo} · {p ? p.name : 'Sin país registrado'}</Text></View>
            <Text style={[g.pill, v.activo ? g.ok : g.bad]}>{v.activo ? 'Activo' : 'Inactivo'}</Text>
          </View>
          <Text style={s.muted}>{[v.contacto_email || 'Sin correo: avisos por WhatsApp', v.telefono_publico && formatoTelefono(v.telefono_publico)].filter(Boolean).join(' · ')}</Text>
          {ap ? <Text style={[g.pill, { alignSelf: 'flex-start', backgroundColor: C.blush, color: '#8f3f38' }]}>{ap}</Text> : null}
          {can('store_vendors', 'manage') || can('store_vendors','view') ? <View style={s.rowEnd}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Ver detalle de ${v.nombre_comercial}`} onPress={() => setEdit({ v })} style={s.btnGhost}><Text style={s.btnGhostText}>Ver detalle</Text></Pressable>
            <Pressable accessibilityRole="button" onPress={() => void activar(v)} style={s.btnGhost}><Text style={s.btnGhostText}>{v.activo ? 'Desactivar' : 'Reactivar'}</Text></Pressable>
          </View> : null}
        </View>); })}
      {edit ? <VendedorSheet key={edit.v?.id ?? 'nuevo'} v={edit.v} cfg={cfg} visible must={must} canEdit={can('store_vendors', 'manage')} puedeAcuerdo={can('store_agreements', 'manage')} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void load(); void procesarAvisos(); Alert.alert('Colaborador guardado'); }} /> : null}
    </View>
  );
}

// ---------------- Categorías ----------------
export function Categorias({ ask, guard, must, s }: GestionCtx) {
  const [rows, setRows] = useState<Cat[] | null>(null);
  const [usos, setUsos] = useState<Record<string, number>>({});
  const [colabs, setColabs] = useState<Record<string, number>>({});
  const [promo, setPromo] = useState<Cat | null>(null);
  const [q, setQ] = useState('');
  const [estado, setEstado] = useState('activas');
  const load = useCallback(async () => {
    setRows(await must(supabase.from('tienda_categorias').select('id,nombre,activa,descuento_pct,descuento_desde,descuento_hasta').order('orden').order('nombre')) as Cat[]);
    try {
      const a = await must(supabase.from('tienda_articulos').select('categoria_id,vendedor_id').neq('estado', 'desactivado')) as { categoria_id: string; vendedor_id: string | null }[];
      const m: Record<string, number> = {}; const v: Record<string, Set<string>> = {};
      a.forEach((x) => { m[x.categoria_id] = (m[x.categoria_id] ?? 0) + 1; if (x.vendedor_id) (v[x.categoria_id] ??= new Set()).add(x.vendedor_id); });
      setUsos(m); setColabs(Object.fromEntries(Object.entries(v).map(([k, set]) => [k, set.size])));
    } catch { setUsos({}); setColabs({}); }
  }, [must]);
  useEffect(() => { const t0 = setTimeout(() => { void guard(load); }, 0); return () => clearTimeout(t0); }, [load, guard]);
  const nombre = (actual?: Cat) => guard(async () => {
    const r = await ask({ title: actual ? 'Renombrar categoría' : 'Nueva categoría', confirm: 'Guardar', fields: [{ key: 'n', label: 'Nombre', required: true, value: actual?.nombre ?? '' }] });
    if (!r) return;
    const n = String(r.n).trim();
    if ((rows ?? []).some((c) => c.id !== actual?.id && c.nombre.trim().toLowerCase() === n.toLowerCase())) return Alert.alert('Nombre repetido', 'Ya existe una categoría con ese nombre.');
    if (actual) await must(supabase.from('tienda_categorias').update({ nombre: n }).eq('id', actual.id)); else await must(supabase.from('tienda_categorias').insert({ nombre: n }));
    await load();
  });
  const t = textoBusqueda(q).toLowerCase();
  const items = (rows ?? []).filter((c) => (estado === 'todas' || (estado === 'activas') === c.activa) && (!t || c.nombre.toLowerCase().includes(t)));
  return (
    <View style={{ gap: 12 }}>
      <Button label="Nueva categoría" icon="add-circle-outline" onPress={() => void nombre()} />
      <Entrada value={q} onChangeText={setQ} placeholder="Buscar categoría" accessibilityLabel="Buscar categorías" autoCorrect={false} returnKeyType="search" clearButtonMode="while-editing" />
      <Segmentado opciones={[['activas', 'Activas'], ['inactivas', 'Inactivas'], ['todas', 'Todas']]} value={estado} onChange={setEstado} />
      {!rows ? <ActivityIndicator color={C.wine} /> : null}
      {rows ? <View style={g.lista}>
        {items.length ? items.map((c, i) => (
          <View key={c.id} style={[g.catRow, i > 0 && g.catSep]}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Renombrar ${c.nombre}`} accessibilityHint="Abre el cambio de nombre" style={{ flex: 1 }} onPress={() => void nombre(c)}>
              <Text style={g.title}>{c.nombre}</Text>
              <Text style={g.code}>{usos[c.id] ?? 0} {(usos[c.id] ?? 0) === 1 ? 'artículo' : 'artículos'} · {c.activa ? 'visible en la tienda' : 'oculta en la tienda'}</Text>
              {Number(c.descuento_pct) > 0 ? <Text style={[g.promoLine, { color: TONO_PROMO[estadoDescuento(c.descuento_pct, c.descuento_desde, c.descuento_hasta)] }]}>{textoPromo(c)}</Text> : null}
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={Number(c.descuento_pct) > 0 ? `Promoción de ${c.nombre}: ${textoPromo(c)}. Cambiar` : `Crear una promoción para ${c.nombre}`} hitSlop={6}
              onPress={() => setPromo(c)} style={({ pressed }) => [g.promoBtn, Number(c.descuento_pct) > 0 && g.promoBtnOn, pressed && { opacity: 0.7 }]}>
              <Ionicons name="pricetag-outline" size={14} color={Number(c.descuento_pct) > 0 ? '#fff' : C.wine} />
              <Text style={[g.promoBtnText, Number(c.descuento_pct) > 0 && { color: '#fff' }]}>{Number(c.descuento_pct) > 0 ? `−${Number(c.descuento_pct)} %` : 'Promoción'}</Text>
            </Pressable>
            <Switch value={c.activa} accessibilityLabel={`${c.nombre}: ${c.activa ? 'activa' : 'inactiva'}`} trackColor={{ true: '#34a853', false: '#e3dedc' }} thumbColor="#fff" ios_backgroundColor="#e3dedc"
              onValueChange={(v) => void guard(async () => { await must(supabase.from('tienda_categorias').update({ activa: v }).eq('id', c.id)); await load(); })} />
          </View>))
          : <Text style={[s.muted, { padding: 16, textAlign: 'center' }]}>{t ? 'Ninguna categoría coincide con la búsqueda.' : estado === 'inactivas' ? 'No hay categorías inactivas.' : 'No hay categorías activas.'}</Text>}
      </View> : null}
      <Text style={s.muted}>Toca una categoría para cambiarle el nombre, o «Promoción» para aplicar un descuento a todos sus artículos.</Text>
      <PromoCategoria cat={promo} colaboradores={promo ? colabs[promo.id] ?? 0 : 0} onClose={() => setPromo(null)} onSaved={() => { setPromo(null); void guard(load); }} guard={guard} must={must} />
    </View>
  );
}

type Cat = { id: string; nombre: string; activa: boolean; descuento_pct: number; descuento_desde: string | null; descuento_hasta: string | null };
const TONO_PROMO: Record<string, string> = { vigente: '#1f7a4a', programado: '#8a5a00', vencido: '#b3261e', sin: C.muted };
function textoPromo(c: Cat) {
  const e = estadoDescuento(c.descuento_pct, c.descuento_desde, c.descuento_hasta); const v = textoVigencia(c.descuento_desde, c.descuento_hasta).toLowerCase();
  return `Promoción −${Number(c.descuento_pct)} % · ${e === 'programado' ? `programada, ${v}` : e === 'vencido' ? 'terminada' : v || 'sin fecha de fin'}`;
}
const confirmar = (titulo: string, texto: string, accion: string) => new Promise<boolean>((ok) => Alert.alert(titulo, texto, [
  { text: 'Cancelar', style: 'cancel', onPress: () => ok(false) }, { text: accion, onPress: () => ok(true) }], { cancelable: true, onDismiss: () => ok(false) }));

/** Descuento de una categoría: porcentaje y fechas opcionales. Se aplica a todos sus artículos (el mayor con el propio). */
function PromoCategoria({ cat, colaboradores, onClose, onSaved, guard, must }: { cat: Cat | null; colaboradores: number; onClose: () => void; onSaved: () => void } & Pick<GestionCtx, 'guard' | 'must'>) {
  const [pct, setPct] = useState(''); const [desde, setDesde] = useState(''); const [hasta, setHasta] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { if (!cat) return; const t0 = setTimeout(() => { setPct(Number(cat.descuento_pct) > 0 ? String(Number(cat.descuento_pct)) : ''); setDesde(cat.descuento_desde ?? ''); setHasta(cat.descuento_hasta ?? ''); }, 0); return () => clearTimeout(t0); }, [cat]);
  if (!cat) return null;
  const tenia = Number(cat.descuento_pct) > 0;
  const aviso = colaboradores ? `Se avisará a ${colaboradores === 1 ? 'el colaborador' : `los ${colaboradores} colaboradores`} con artículos en «${cat.nombre}», en la app y por correo.` : '';
  const guardar = (quitar: boolean) => void guard(async () => {
    const p = quitar ? 0 : Number(pct.replace(',', '.'));
    if (!quitar && !(p > 0 && p <= 100)) return Alert.alert('Descuento no válido', 'Escribe un descuento mayor que 0 % y hasta 100 %. Para quitar la promoción usa «Quitar promoción».');
    const err = quitar ? null : errorFechasDescuento(desde, hasta); if (err) return Alert.alert('Fechas no válidas', err);
    const ok = await confirmar(quitar ? `Quitar la promoción de «${cat.nombre}»` : `Promoción en «${cat.nombre}»: −${p} %`,
      [quitar ? 'Sus artículos vuelven a su precio, con su propio descuento si lo tienen.' : `${textoVigencia(desde, hasta) || 'Sin fecha de fin'}. Si un artículo tiene un descuento propio mayor, se mantiene el mayor.`, aviso].filter(Boolean).join('\n\n'),
      quitar ? 'Quitar' : 'Aplicar');
    if (!ok) return;
    setBusy(true);
    try { await must(supabase.from('tienda_categorias').update({ descuento_pct: p, descuento_desde: p > 0 ? desde || null : null, descuento_hasta: p > 0 ? hasta || null : null }).eq('id', cat.id)); onSaved(); }
    finally { setBusy(false); }
  });
  return (
    <SheetModal visible onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <SheetHeader eyebrow="Promoción de categoría" title={cat.nombre} left={{ label: 'Cancelar', onPress: onClose }} right={{ label: busy ? '…' : 'Guardar', strong: true, disabled: busy, onPress: () => guardar(false) }} />
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
            <View style={t.section}>
              <Campo label="Descuento" required hint="Para todos los artículos de la categoría, también los de colaboradores. Si un artículo tiene un descuento propio mayor, se mantiene el mayor; nunca se suman.">
                <EntradaConUnidad unidad="%" value={pct} onChangeText={setPct} keyboardType="decimal-pad" placeholder="Ej. 20" accessibilityLabel="Descuento de la categoría en porcentaje" />
              </Campo>
              <DescuentoFechas pct={Number(pct.replace(',', '.')) || 0} desde={desde} hasta={hasta} onChange={(k, v) => (k === 'descuento_desde' ? setDesde(v) : setHasta(v))} />
            </View>
            {aviso ? <View style={g.promoAviso}><Ionicons name="notifications-outline" size={16} color={C.muted} /><Text style={[t.hint, { flex: 1 }]}>{aviso}</Text></View> : null}
            {tenia ? <Button label="Quitar promoción" variant="ghost" onPress={() => guardar(true)} /> : null}
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </SheetModal>
  );
}

// ---------------- Impuestos por país (2026-12-18) ----------------
type ImpuestoPais = { pais: string; nombre: string | null; pct: number | null; configurado: boolean; colaboradores: number; articulos: number; distintos: number };
/** Impuesto de cada país (ITBIS en RD, MwSt en Alemania…): los artículos nuevos de un colaborador toman el de su país. */
export function Impuestos({ cfg, can, guard, must, s }: GestionCtx) {
  const [rows, setRows] = useState<ImpuestoPais[] | null>(null);
  const [editar, setEditar] = useState<ImpuestoPais | 'nuevo' | null>(null);
  const load = useCallback(async () => { setRows(await must(supabase.rpc('tienda_impuestos_resumen')) as ImpuestoPais[]); }, [must]);
  useEffect(() => { const t0 = setTimeout(() => { void guard(load); }, 0); return () => clearTimeout(t0); }, [load, guard]);
  const defecto = Number((cfg as { itbis_pct_default?: number } | null)?.itbis_pct_default ?? 18);
  const puede = can('store_settings', 'params');
  const quitar = (it: ImpuestoPais) => void guard(async () => {
    const ok = await confirmar(`Quitar el impuesto de ${pais(it.pais)?.name ?? it.pais}`, `Los artículos nuevos de ese país usarán «Impuesto» con el ${pct(defecto)} por defecto. Los artículos y pedidos actuales no cambian.`, 'Quitar');
    if (!ok) return;
    await must(supabase.rpc('tienda_impuesto_pais_quitar', { p_pais: it.pais })); await load();
  });
  return (
    <View style={{ gap: 12 }}>
      <Text style={s.muted}>Cada artículo nuevo toma el impuesto del país de su colaborador (sin país: República Dominicana). Puedes cambiar el porcentaje de un artículo concreto en su ficha, por ejemplo si está exento. El impuesto se calcula después del descuento; el aporte solidario sigue sobre la venta neta.</Text>
      {puede ? <Button label="Añadir país" icon="add-circle-outline" onPress={() => setEditar('nuevo')} /> : null}
      {!rows ? <ActivityIndicator color={C.wine} /> : (
        <View style={g.lista}>
          {rows.map((it, i) => {
            const p = pais(it.pais); const n = Number(it.colaboradores), a = Number(it.articulos), d = Number(it.distintos);
            const det = [`${n} ${n === 1 ? 'colaborador' : 'colaboradores'}`, `${a} ${a === 1 ? 'artículo' : 'artículos'}`, d ? `${d} con otro porcentaje` : ''].filter(Boolean).join(' · ');
            return (
              <View key={it.pais} style={[g.catRow, i > 0 && g.catSep]}>
                <Pressable accessibilityRole="button" disabled={!puede} accessibilityLabel={`${p?.name ?? it.pais}: ${it.configurado ? `${it.nombre} ${pct(it.pct ?? 0)}` : 'sin configurar'}. ${puede ? 'Cambiar' : ''}`}
                  style={{ flex: 1 }} onPress={() => setEditar(it)}>
                  <Text style={g.title}>{p ? `${p.flag} ${p.name}` : it.pais}</Text>
                  <Text style={g.code}>{it.configurado ? `${it.nombre} ${pct(it.pct ?? 0)}` : `Sin configurar: «Impuesto» ${pct(defecto)}`} · {det}</Text>
                </Pressable>
                {puede && it.configurado && it.pais !== 'DO' ? <Pressable accessibilityRole="button" accessibilityLabel={`Quitar el impuesto de ${p?.name ?? it.pais}`} hitSlop={8} onPress={() => quitar(it)}>
                  <Ionicons name="trash-outline" size={20} color={C.muted} /></Pressable> : null}
                {puede ? <Ionicons name="chevron-forward" size={18} color={C.muted} /> : null}
              </View>);
          })}
        </View>)}
      {editar ? <ImpuestoSheet it={editar === 'nuevo' ? null : editar} usados={(rows ?? []).filter((x) => x.configurado).map((x) => x.pais)} onClose={() => setEditar(null)}
        onSaved={() => { setEditar(null); void guard(load); }} guard={guard} must={must} /> : null}
    </View>
  );
}

function ImpuestoSheet({ it, usados, onClose, onSaved, guard, must }: { it: ImpuestoPais | null; usados: string[]; onClose: () => void; onSaved: () => void } & Pick<GestionCtx, 'guard' | 'must'>) {
  const [codigo, setCodigo] = useState(it?.pais ?? ''); const [nombre, setNombre] = useState(it?.nombre ?? ''); const [porc, setPorc] = useState(it?.pct != null ? String(Number(it.pct)) : '');
  const [aplicar, setAplicar] = useState(false); const [busy, setBusy] = useState(false);
  const art = Number(it?.articulos ?? 0);
  const guardar = () => void guard(async () => {
    const p = Number(porc.replace(',', '.'));
    if (!codigo) return Alert.alert('Falta el país', 'Elige el país.');
    if (!nombre.trim()) return Alert.alert('Falta el nombre', 'Escribe el nombre del impuesto, por ejemplo ITBIS, IVA, MwSt, TVA o Sales tax.');
    const e = errorPorcentaje(porc); if (e) return Alert.alert('Porcentaje no válido', e);
    if (aplicar && !(await confirmar('¿Cambiar el porcentaje de los artículos?', 'Todos los artículos activos de colaboradores de este país tendrán este porcentaje, también los que estén exentos (0 %). Los pedidos ya hechos no cambian.', 'Sí, cambiar'))) return;
    setBusy(true);
    try {
      const r = await must(supabase.rpc('tienda_impuesto_pais_guardar', { p_pais: codigo, p_nombre: nombre.trim(), p_pct: p, p_aplicar: aplicar })) as { articulos?: number } | null;
      if (r?.articulos) Alert.alert('Impuesto guardado', `${r.articulos} ${r.articulos === 1 ? 'artículo actualizado' : 'artículos actualizados'}.`);
      onSaved();
    } finally { setBusy(false); }
  });
  return (
    <SheetModal visible onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <SheetHeader eyebrow="Impuesto por país" title={it ? (pais(it.pais)?.name ?? it.pais) : 'Añadir país'} left={{ label: 'Cancelar', onPress: onClose }} right={{ label: busy ? '…' : 'Guardar', strong: true, disabled: busy, onPress: guardar }} />
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
            <View style={t.section}>
              {!it ? <Campo label="País" required><Selector value={codigo} options={opcionesPais().filter((o) => !usados.includes(o.value))} title="País" placeholder="Elige un país" onChange={setCodigo} /></Campo> : null}
              <Campo label="Nombre del impuesto" required hint="Lo ve el comprador en la tienda, el carrito, los correos y los recibos. Por ejemplo: ITBIS, IVA, MwSt, TVA, Sales tax.">
                <Entrada value={nombre} onChangeText={setNombre} maxLength={24} autoCorrect={false} placeholder="Ej. MwSt" accessibilityLabel="Nombre del impuesto" />
              </Campo>
              <Campo label="Porcentaje" required hint="De 0 % a 100 %. Los pedidos ya hechos no cambian.">
                <EntradaConUnidad unidad="%" value={porc} onChangeText={setPorc} keyboardType="decimal-pad" placeholder="Ej. 19" accessibilityLabel="Porcentaje del impuesto" />
              </Campo>
            </View>
            <View style={[t.section, { flexDirection: 'row', alignItems: 'center', gap: 12 }]}>
              <Text style={[t.hint, { flex: 1, color: C.ink, fontSize: 15 }]}>{art ? `Poner también este porcentaje en ${art === 1 ? 'el artículo' : `los ${art} artículos`} de colaboradores de este país` : 'Poner también este porcentaje en los artículos de colaboradores de este país'}</Text>
              <Switch value={aplicar} onValueChange={setAplicar} accessibilityLabel="Aplicar a los artículos del país" trackColor={{ true: '#34a853', false: '#e3dedc' }} thumbColor="#fff" ios_backgroundColor="#e3dedc" />
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </SheetModal>
  );
}

// ---------------- Avisos ----------------
type Aviso = { id: string; created_at: string; tipo: string; evento: string; destinatario: string; estado: string; intentos: number; ultimo_error: string | null; financiero: boolean; datos: { operacion?: string; liquidacion?: string } | null };
const EVENTO: Record<string, string> = { orden_nueva: 'Pedido nuevo', pedido_nuevo: 'Pedido nuevo', pago_registrado: 'Pago registrado', cancelacion: 'Cancelación', expiracion: 'Reserva vencida', prorroga: 'Prórroga',
  reembolso: 'Reembolso', liquidacion_validada: 'Liquidación validada', aporte_recibido: 'Aporte recibido', liquidacion_cerrada: 'Liquidación cerrada', liquidacion_descartada: 'Liquidación descartada', ajuste: 'Ajuste',
  nuevo_pedido: 'Pedido nuevo', pago_confirmado: 'Pago', pedido_entregado: 'Entrega', stock_bajo: 'Stock bajo', articulo_pendiente: 'Artículo por revisar',
  articulo_aprobado: 'Artículo aprobado', articulo_rechazado: 'Artículo rechazado', acuerdo_modificado: 'Acuerdo solidario', aporte_pendiente: 'Aporte pendiente',
  liquidacion_preparada: 'Liquidación preparada', liquidacion_pendiente_validacion: 'Liquidación por validar', liquidacion_confirmada: 'Liquidación confirmada',
  perfil_actualizado: 'Perfil actualizado', colaborador_activado: 'Cuenta de colaborador', articulo_modificado: 'Artículo modificado',
  promocion_modificada: 'Promoción', aporte_registrado: 'Aporte recibido' };
export function Avisos({ can, ask, guard, must, s }: GestionCtx) {
  const [rows, setRows] = useState<Aviso[] | null>(null);
  const load = useCallback(async () => { setRows(await must(supabase.from('tienda_notificaciones').select('id,created_at,tipo,evento,destinatario,estado,intentos,ultimo_error,financiero,datos').neq('tipo', 'push').order('created_at', { ascending: false }).limit(100)) as Aviso[]); }, [must]);
  useEffect(() => { const t = setTimeout(() => { void guard(load); }, 0); return () => clearTimeout(t); }, [load, guard]);
  const puede = (n: Aviso) => (n.financiero ? can('store_finance', 'prepare') || can('store_finance', 'settle') : can('store_orders', 'status'));
  return (
    <View style={{ gap: 10 }}>
      <Text style={s.muted}>«Aceptada por Brevo» no confirma la entrega. Cada colaborador recibe solo los avisos de sus operaciones; sin correo, el aviso queda omitido y se le contacta por WhatsApp.</Text>
      <Button label="Enviar avisos pendientes" variant="ghost" onPress={() => void guard(async () => { await procesarAvisos(); await load(); })} />
      {!rows ? <ActivityIndicator color={C.wine} /> : null}
      {rows?.length === 0 ? <Text style={s.muted}>No hay avisos registrados.</Text> : null}
      {rows?.map((n) => <View key={n.id} style={g.card}>
        <View style={g.head}>
          <View style={{ flex: 1 }}><Text style={g.title}>{n.tipo === 'vendedor' ? 'Colaborador' : n.tipo === 'comprador' ? 'Comprador' : 'Administración'}<Text style={g.code}> · {EVENTO[n.evento] ?? n.evento}</Text></Text>
            <Text style={s.muted}>{n.destinatario || 'Sin correo: contacto manual por WhatsApp'}</Text>
            <Text style={g.code}>{[n.datos?.operacion ?? n.datos?.liquidacion, new Date(n.created_at).toLocaleString('es-DO'), `${n.intentos} ${n.intentos === 1 ? 'intento' : 'intentos'}`].filter(Boolean).join(' · ')}</Text></View>
          <Text style={[g.pill, n.estado === 'enviada' && g.ok, n.estado === 'fallida' && g.bad, n.estado === 'pendiente' && g.warn]}>{ESTADO_AVISO[n.estado] ?? n.estado}</Text>
        </View>
        {n.ultimo_error ? <View style={g.sub}><Text style={s.muted}><Text style={{ fontWeight: '600', color: C.ink }}>Motivo: </Text>{/EMAIL_ALLOWLIST/.test(n.ultimo_error) ? 'No enviado: el entorno de pruebas solo envía a direcciones autorizadas (protección de Staging).' : n.ultimo_error}</Text></View> : null}
        {puede(n) && n.tipo === 'vendedor' ? <View style={s.rowEnd}>
          {n.estado === 'fallida' ? <Pressable accessibilityRole="button" onPress={() => void guard(async () => { await must(supabase.rpc('tienda_notificacion_reintentar', { p_id: n.id })); await procesarAvisos(); await load(); })} style={s.btnGhost}><Text style={s.btnGhostText}>Reintentar</Text></Pressable> : null}
          {['enviada', 'fallida', 'omitida'].includes(n.estado) ? <Pressable accessibilityRole="button" onPress={() => void guard(async () => {
            const r = await ask({ title: 'Reenviar aviso al colaborador', text: 'Se crea un aviso nuevo con el correo vigente del colaborador; queda registrado.', confirm: 'Reenviar', fields: [{ key: 'm', label: 'Motivo (mínimo 10 caracteres)', required: true, multiline: true }] });
            if (r) { await must(supabase.rpc('tienda_notificacion_reenviar', { p_id: n.id, p_motivo: r.m })); await procesarAvisos(); await load(); }
          })} style={s.btnGhost}><Text style={s.btnGhostText}>Reenviar</Text></Pressable> : null}
        </View> : null}
      </View>)}
    </View>
  );
}

/** Declaración de reembolso ejecutado (el reembolso en sí se registra con ReembolsoAdmin). */
export function useReembolsoMovil({ ask, guard, must }: Pick<GestionCtx, 'ask' | 'guard' | 'must'>, despues: () => Promise<void>) {
  const declarar = (re: { id: string }) => guard(async () => {
    const r = await ask({ title: 'Declarar reembolso ejecutado', text: 'Es una declaración: el sistema no verifica transferencias. Después adjunta el justificante (foto o PDF).', confirm: 'Registrar declaración', fields: [{ key: 'ref', label: 'Referencia del pago del reembolso', required: true }] });
    if (!r) return; await must(supabase.rpc('tienda_reembolso_ejecutado', { p_reembolso: re.id, p_referencia: r.ref, p_excepcion: null }));
    await adjuntarJustificante('reembolso', re.id).catch((e) => Alert.alert('Justificante no adjuntado', msg(e)));
    await despues();
  });
  return { declarar };
}

export function abrirWhatsapp(url: string | null) { if (url) void Linking.openURL(url); }
