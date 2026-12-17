import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { DescuentoFechas } from '@/components/descuento-fechas';
import { tituloPromo } from '@/lib/mi-tienda';
import { Campo as CampoF, EntradaConUnidad, Fichas, Segmentado, Selector } from '@/components/tienda-form';
import { Button } from '@/components/ui';
import { C, sans } from '@/constants/theme';
import { canAdmin } from '@/lib/admin';
import { supabase } from '@/lib/supabase';
import { realDeps } from '@/lib/tienda-admin-api';
import {
  asegurarPrincipal, MAX_IMAGENES, marcarPrincipal, mensajeError, mover, quitarImagen, snapshot, sustituirImagen, validarArticulo, validarImagen,
  type ArticuloForm, type ImagenForm, type VarianteForm,
} from '@/lib/tienda-articulos';
import { descartarSubidas, guardarArticulo, type Original } from '@/lib/tienda-articulos-save';
import { useAdmin } from '@/lib/use-admin';
import { calcLine, money } from '@/lib/tienda-pure';
import { COLORES, colorHex, combinar, ordenarTallas, pais, pct, SISTEMAS_TALLA, sistemaDe } from '@/lib/tienda-form';

type Cat = { id: string; nombre: string; activa: boolean; descuento_pct?: number; descuento_desde?: string | null; descuento_hasta?: string | null };
type Vend = { id: string; codigo: string; nombre: string; activo: boolean; aporte_modo?: string; aporte_pct?: number | null; pais?: string | null; impuesto?: { nombre: string; pct: number; pais: string } | null };
type ArticuloDB = Omit<ArticuloForm, 'vendedor_id'> & { vendedor_id: string | null; id: string; estado: string; precio: number; descuento_pct: number; itbis_pct: number; aporte_pct: number | null; tienda_variantes: { id: string; talla: string; color: string; cantidad: number; reservada: number }[]; tienda_imagenes: { id: string; url: string; orden: number; principal: boolean }[] };

const VACIO: ArticuloForm = { nombre: '', sku: '', descripcion: '', categoria_id: '', precio: '', descuento_pct: '0', descuento_desde: '', descuento_hasta: '', itbis_pct: '18', aporte_pct: '', usa_variantes: false, vendedor_id: '' };
let seq = 0;
const key = () => `k${Date.now().toString(36)}${(seq += 1)}`;
const uuid = () => globalThis.crypto?.randomUUID?.() ?? 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); });

function Campo({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <CampoF label={label} required={['Nombre', 'SKU', 'Descripción'].includes(label)} hint={hint}>{children}</CampoF>;
}

export default function TiendaArticulo() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const { access, ready } = useAdmin();
  const esNuevo = !id;
  const can = useCallback((a: string) => canAdmin(access, 'store_articles', a), [access]);
  const editable = esNuevo ? can('create') : can('edit');
  // DR-UX04: el aporte por artículo solo lo fija quien tiene el permiso de acuerdos; un cambio exige justificación.
  const puedeAcuerdo = canAdmin(access, 'store_agreements', 'manage');
  const [motivoAporte, setMotivoAporte] = useState('');

  const [articuloId] = useState(() => id ?? uuid());
  const [cats, setCats] = useState<Cat[]>([]);
  const [vends, setVends] = useState<Vend[]>([]);
  const [cargado, setCargado] = useState(esNuevo);
  const [estado, setEstado] = useState('borrador');
  const [f, setF] = useState<ArticuloForm>(VACIO);
  const [vars, setVars] = useState<VarianteForm[]>([{ key: key(), id: null, talla: '', color: '', cantidad: '0', reservada: 0 }]);
  const [imgs, setImgs] = useState<ImagenForm[]>([]);
  const [original, setOriginal] = useState<Original>({ variantes: [], imagenes: [] });
  const [base, setBase] = useState(() => snapshot(VACIO, [], []));
  const [errores, setErrores] = useState<string[]>([]);
  const [sistema, setSistema] = useState('');
  // Un artículo existente se abre en modo consulta; el formulario se habilita con «Editar».
  const [lectura, setLectura] = useState(!!id);
  const [inicial, setInicial] = useState<{ f: ArticuloForm; vars: VarianteForm[]; imgs: ImagenForm[] } | null>(null);
  const [fallo, setFallo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [progreso, setProgreso] = useState('');
  const imgsRef = useRef(imgs);
  useEffect(() => { imgsRef.current = imgs; }, [imgs]);
  // Promociones que el colaborador del artículo definió en su portal (solo lectura aquí): se informan en el precio.
  const [promosCol, setPromosCol] = useState<{ categoria_id: string | null; descuento_pct: number; descuento_desde: string | null; descuento_hasta: string | null }[]>([]);
  useEffect(() => {
    let vivo = true;
    if (!f.vendedor_id) { const t0 = setTimeout(() => { if (vivo) setPromosCol([]); }, 0); return () => { vivo = false; clearTimeout(t0); }; }
    void supabase.from('tienda_promociones_colaborador').select('categoria_id,descuento_pct,descuento_desde,descuento_hasta').eq('vendedor_id', f.vendedor_id)
      .then((r) => { if (vivo) setPromosCol((r.data as typeof promosCol | null) ?? []); });
    return () => { vivo = false; };
  }, [f.vendedor_id]);

  // Carga de categorías y, si se edita, del artículo.
  useEffect(() => {
    const t = setTimeout(() => { void (async () => {
      const c = await supabase.from('tienda_categorias').select('id,nombre,activa,descuento_pct,descuento_desde,descuento_hasta').order('orden').order('nombre');
      setCats((c.data ?? []) as Cat[]);
      const vd = await supabase.rpc('tienda_vendedores_opciones');
      setVends((vd.data ?? []) as Vend[]);
      if (!id) { setBase(snapshot(VACIO, [{ key: 'x', id: null, talla: '', color: '', cantidad: '0', reservada: 0 }].map(({ key: _k, ...r }) => ({ key: 'x', ...r })), [])); return; }
      const { data, error } = await supabase.from('tienda_articulos').select('*,tienda_variantes(id,talla,color,cantidad,reservada),tienda_imagenes(id,url,orden,principal)').eq('id', id).single();
      if (error || !data) { setFallo(error ? mensajeError(error) : 'No se encontró el artículo.'); return; }
      const a = data as unknown as ArticuloDB;
      const form: ArticuloForm = { nombre: a.nombre, sku: a.sku, descripcion: a.descripcion, categoria_id: a.categoria_id, precio: String(a.precio), descuento_pct: String(a.descuento_pct), descuento_desde: (a as { descuento_desde?: string | null }).descuento_desde ?? '', descuento_hasta: (a as { descuento_hasta?: string | null }).descuento_hasta ?? '', itbis_pct: String(a.itbis_pct), aporte_pct: a.aporte_pct != null ? String(Number(a.aporte_pct)) : '', usa_variantes: a.usa_variantes, vendedor_id: a.vendedor_id ?? '' };
      const v = a.tienda_variantes.map((x): VarianteForm => ({ key: key(), id: x.id, talla: x.talla, color: x.color, cantidad: String(x.cantidad), reservada: x.reservada }));
      const im = asegurarPrincipal(a.tienda_imagenes.slice().sort((p, q) => p.orden - q.orden).map((x): ImagenForm => ({ key: key(), id: x.id, url: x.url, localUri: null, width: 0, height: 0, principal: x.principal })));
      setF(form); setVars(v.length ? v : [{ key: key(), id: null, talla: '', color: '', cantidad: '0', reservada: 0 }]); setImgs(im); setEstado(a.estado);
      setOriginal({ variantes: a.tienda_variantes.map((x) => ({ id: x.id })), imagenes: a.tienda_imagenes.map((x) => ({ id: x.id, url: x.url })) });
      setBase(snapshot(form, v, im)); setInicial({ f: form, vars: v, imgs: im }); setCargado(true);
    })(); }, 0);
    return () => clearTimeout(t);
  }, [id]);

  const sucio = cargado && snapshot(f, vars, imgs) !== base;

  // Protección contra pérdida accidental de cambios (y limpieza de subidas que nunca se guardaron).
  const [permitirSalir, setPermitirSalir] = useState(false);
  const hayPendiente = editable && cargado && (sucio || imgs.some((i) => i.url && !i.id));
  usePreventRemove(hayPendiente && !permitirSalir, ({ repeat }) => {
    Alert.alert('¿Descartar los cambios?', 'Tienes cambios sin guardar.', [
      { text: 'Seguir editando', style: 'cancel' },
      { text: 'Descartar', style: 'destructive', onPress: () => { void descartarSubidas(realDeps, imgsRef.current).finally(() => { setPermitirSalir(true); setTimeout(repeat, 60); }); } },
    ]);
  });

  const set = <K extends keyof ArticuloForm>(k: K, v: ArticuloForm[K]) => setF((p) => ({ ...p, [k]: v }));
  // Impuesto por país (2026-12-18): el del colaborador; en un artículo nuevo se propone su porcentaje mientras no se toque a mano.
  const impTocado = useRef(!!id);
  const impVend = vends.find((y) => y.id === f.vendedor_id)?.impuesto ?? null;
  const impN = impVend?.nombre || 'ITBIS';
  const setVar = (k: string, patch: Partial<VarianteForm>) => setVars((p) => p.map((v) => (v.key === k ? { ...v, ...patch } : v)));

  const elegir = async () => {
    const libres = MAX_IMAGENES - imgs.length;
    if (libres <= 0) return Alert.alert('Límite alcanzado', `Máximo ${MAX_IMAGENES} imágenes por artículo.`);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted && perm.accessPrivileges !== 'limited') return Alert.alert('Permiso necesario', 'Activa el acceso a tus fotos en los ajustes del teléfono para subir imágenes.');
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: libres, quality: 1 });
    if (r.canceled) return;
    const rechazadas: string[] = []; const nuevas: ImagenForm[] = [];
    for (const a of r.assets.slice(0, libres)) {
      const motivo = validarImagen({ mimeType: a.mimeType, fileSize: a.fileSize, width: a.width, height: a.height, uri: a.uri });
      if (motivo) rechazadas.push(motivo); else nuevas.push({ key: key(), id: null, url: null, localUri: a.uri, width: a.width, height: a.height, principal: false });
    }
    if (rechazadas.length) Alert.alert('Algunas imágenes no se agregaron', [...new Set(rechazadas)].join('\n'));
    if (nuevas.length) setImgs((p) => asegurarPrincipal([...p, ...nuevas]));
  };
  const sustituir = async (k: string) => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (r.canceled) return;
    const a = r.assets[0]; const motivo = validarImagen({ mimeType: a.mimeType, fileSize: a.fileSize, width: a.width, height: a.height, uri: a.uri });
    if (motivo) return Alert.alert('Imagen no válida', motivo);
    setImgs((p) => sustituirImagen(p, k, { localUri: a.uri, width: a.width, height: a.height }));
  };
  const quitar = (k: string) => Alert.alert('Quitar imagen', 'La imagen se elimina del artículo al guardar.', [{ text: 'Cancelar', style: 'cancel' }, { text: 'Quitar', style: 'destructive', onPress: () => setImgs((p) => quitarImagen(p, k)) }]);

  const guardar = async (publicar: boolean) => {
    if (guardando) return;
    const e = validarArticulo(f, vars, imgs, { aporteOpcional: !puedeAcuerdo });
    if (modoAporte === 'fijar' && !esNuevo && motivoAporte.trim().length < 10) e.push('Explica el cambio de aporte solidario (mínimo 10 caracteres).');
    setErrores(e); setFallo('');
    if (e.length) return;
    if (publicar && imgs.length < 1) { setErrores(['Para publicar necesitas al menos una imagen.']); return; }
    setGuardando(true); setProgreso('');
    try {
      const copia = imgs.map((i) => ({ ...i }));
      await guardarArticulo(realDeps, { id: articuloId, esNuevo, form: f, variantes: vars, imagenes: copia, original, aporte: { modo: modoAporte, motivo: motivoAporte },
        onProgreso: (h, t) => setProgreso(t ? `Subiendo imágenes ${h} de ${t}…` : ''), onSubida: (k, url) => setImgs((p) => p.map((i) => (i.key === k ? { ...i, url, localUri: null } : i))) });
      if (publicar && can('publish') && estado === 'borrador') { const { error } = await supabase.from('tienda_articulos').update({ estado: 'publicado' }).eq('id', articuloId); if (error) throw error; }
      setPermitirSalir(true);
      Alert.alert(publicar ? 'Artículo guardado y publicado' : 'Artículo guardado');
      setTimeout(() => router.back(), 60);
    } catch (err) { setFallo(mensajeError(err)); }
    finally { setGuardando(false); setProgreso(''); }
  };

  const acuerdoGeneral = vends.find((y) => y.id === f.vendedor_id && y.aporte_modo === 'general' && y.aporte_pct != null);
  const aporteOriginal = inicial?.f.aporte_pct ?? '';
  const aporteCambia = !acuerdoGeneral && String(f.aporte_pct).trim() !== '' && String(Number(String(f.aporte_pct).replace(',', '.'))) !== aporteOriginal;
  const modoAporte: 'acuerdo' | 'fijar' | 'ninguno' = acuerdoGeneral ? 'acuerdo' : (puedeAcuerdo && aporteCambia ? 'fijar' : 'ninguno');
  const categorias = useMemo(() => cats.filter((c) => c.activa || c.id === f.categoria_id), [cats, f.categoria_id]);
  const vendedores = useMemo(() => vends.filter((v) => v.activo || v.id === f.vendedor_id), [vends, f.vendedor_id]);
  if (!ready || !cargado) return <View style={s.center}>{fallo ? <Text style={s.err}>{fallo}</Text> : <ActivityIndicator color={C.wine} />}</View>;
  if (!editable && !can('view')) return <View style={s.center}><Text style={s.muted}>Tu rol no tiene acceso a este artículo.</Text></View>;
  const ro = !editable || lectura;
  const cancelarEdicion = () => {
    const volver = () => { if (inicial) { setF(inicial.f); setVars(inicial.vars.length ? inicial.vars : vars); setImgs(inicial.imgs); } setErrores([]); setFallo(''); setLectura(true); };
    if (!sucio) return volver();
    Alert.alert('¿Descartar los cambios?', 'Volverás a la ficha sin guardar.', [{ text: 'Seguir editando', style: 'cancel' }, { text: 'Descartar', style: 'destructive', onPress: () => { void descartarSubidas(realDeps, imgsRef.current.filter((i) => i.url && !i.id)).finally(volver); } }]);
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Text style={[s.h2, { flex: 1 }]}>{esNuevo ? 'Nuevo artículo' : f.nombre || 'Artículo'}</Text>
          {!esNuevo && editable ? (lectura
            ? <Pressable accessibilityRole="button" accessibilityLabel="Editar artículo" onPress={() => setLectura(false)} style={s.editBtn}><Text style={s.editText}>Editar</Text></Pressable>
            : <Pressable accessibilityRole="button" accessibilityLabel="Cancelar edición" onPress={cancelarEdicion} style={s.editBtn}><Text style={s.editText}>Cancelar</Text></Pressable>) : null}
        </View>
        {lectura && editable ? <Text style={s.hint}>Modo consulta. Pulsa «Editar» para modificar el artículo.</Text> : null}
        {!editable ? <Text style={s.notice}>Tu rol solo puede consultar este artículo.</Text> : null}

        <View style={s.section}>
          <Text style={s.h3}>Información general</Text>
          <Campo label="Nombre"><TextInput style={[s.input, ro && s.inputRo]} value={f.nombre} onChangeText={(v) => set('nombre', v)} editable={!ro} maxLength={160} accessibilityLabel="Nombre del artículo" /></Campo>
          <Campo label="SKU"><TextInput style={[s.input, ro && s.inputRo]} value={f.sku} onChangeText={(v) => set('sku', v)} editable={!ro} autoCapitalize="characters" maxLength={60} accessibilityLabel="SKU" /></Campo>
          <Campo label="Descripción"><TextInput style={[s.input, { height: 96, textAlignVertical: 'top' }, ro && s.inputRo]} multiline value={f.descripcion} onChangeText={(v) => set('descripcion', v)} editable={!ro} maxLength={4000} accessibilityLabel="Descripción" /></Campo>
          <CampoF label="Categoría" required><Selector disabled={ro} value={f.categoria_id} title="Categoría" placeholder={categorias.length ? 'Elige una categoría' : 'No hay categorías activas'} options={categorias.map((c) => ({ value: c.id, label: c.nombre }))} onChange={(x) => set('categoria_id', x)} /></CampoF>
          <CampoF label="Colaborador" required hint={vendedores.length ? 'Obligatorio para publicar: cada artículo pertenece a un colaborador activo.' : 'No hay colaboradores activos.'}><Selector disabled={ro} value={f.vendedor_id} title="Colaborador" placeholder="Elige el colaborador" options={vendedores.map((v) => ({ value: v.id, label: v.nombre, sub: `${v.codigo}${v.activo ? '' : ' · inactivo'}` }))} onChange={(x) => { set('vendedor_id', x); const vv = vends.find((y) => y.id === x); if (!impTocado.current && vv?.impuesto) set('itbis_pct', String(Number(vv.impuesto.pct))); if (vv?.aporte_modo === 'general' && vv.aporte_pct != null) set('aporte_pct', String(Number(vv.aporte_pct))); }} /></CampoF>
        </View>

        <View style={s.section}>
          <Text style={s.h3}>Precio y aporte solidario</Text>
          {(() => { const acuerdo = acuerdoGeneral;
            const hint = acuerdo ? `Fijado por el acuerdo general con ${acuerdo.nombre}: ${pct(Number(acuerdo.aporte_pct))}. Se cambia en la ficha del colaborador.`
              : !puedeAcuerdo ? (aporteOriginal ? 'Lo modifica quien tiene el permiso «Gestionar acuerdos solidarios».' : 'Pendiente: lo fija quien tiene el permiso «Gestionar acuerdos solidarios» antes de publicar.')
              : 'Porcentaje de la venta neta (sin impuestos) que el colaborador aporta a la comunidad. Mayor que 0 % y hasta 100 %.';
            return <>
              <View style={s.row2}>
                <View style={{ flex: 1.3 }}><CampoF label={`Precio sin ${impN}`} required><EntradaConUnidad prefijo="RD$" value={f.precio} onChangeText={(v) => set('precio', v)} editable={!ro} accessibilityLabel="Precio unitario sin ITBIS" /></CampoF></View>
                <View style={{ flex: 1 }}><CampoF label="Descuento"><EntradaConUnidad unidad="%" value={f.descuento_pct} onChangeText={(v) => set('descuento_pct', v)} editable={!ro} accessibilityLabel="Descuento en porcentaje" /></CampoF></View>
              </View>
              <DescuentoFechas pct={Number(String(f.descuento_pct).replace(',', '.')) || 0} desde={f.descuento_desde ?? ''} hasta={f.descuento_hasta ?? ''} readOnly={ro} otras={promosCol.filter((x) => !x.categoria_id || x.categoria_id === f.categoria_id).map((x) => ({ titulo: tituloPromo({ categoria: x.categoria_id ? cats.find((c) => c.id === x.categoria_id)?.nombre ?? 'su categoría' : null }, 'colaborador'), descuento_pct: x.descuento_pct, descuento_desde: x.descuento_desde, descuento_hasta: x.descuento_hasta }))} categoria={(() => { const c = cats.find((x) => x.id === f.categoria_id); return c ? { nombre: c.nombre, descuento_pct: Number(c.descuento_pct ?? 0), descuento_desde: c.descuento_desde ?? null, descuento_hasta: c.descuento_hasta ?? null } : null; })()} onChange={(k, v) => set(k, v)} />
              <View style={s.row2}>
                <View style={{ flex: 1 }}><CampoF label={impN} hint={impVend ? `${impVend.nombre} ${pct(impVend.pct)} en ${pais(impVend.pais)?.name ?? impVend.pais}; cámbialo si el artículo está exento.` : undefined}><EntradaConUnidad unidad="%" value={f.itbis_pct} onChangeText={(v) => { impTocado.current = true; set('itbis_pct', v); }} editable={!ro} accessibilityLabel={`${impN} en porcentaje`} /></CampoF></View>
                <View style={{ flex: 1 }}><CampoF label="Aporte solidario" required={puedeAcuerdo}>
                  <EntradaConUnidad unidad="%" value={acuerdo ? String(Number(acuerdo.aporte_pct)) : f.aporte_pct} onChangeText={(v) => set('aporte_pct', v)} editable={!ro && !acuerdo && puedeAcuerdo} accessibilityLabel="Aporte solidario en porcentaje" /></CampoF></View>
              </View>
              <View style={s.hintRow}><Ionicons name="information-circle-outline" size={15} color="#8c817e" /><Text style={[s.hint, { flex: 1 }]}>{hint}</Text></View>
            </>; })()}
          {!ro && !esNuevo && modoAporte === 'fijar' ? <CampoF label="Justificación del cambio de aporte" required hint="Se aplica a pedidos nuevos, queda en el historial del acuerdo y se notifica al colaborador.">
            <TextInput style={[s.input, { height: 72, textAlignVertical: 'top' }]} multiline value={motivoAporte} onChangeText={setMotivoAporte} maxLength={500} placeholder="Por qué cambia el aporte (mínimo 10 caracteres)" accessibilityLabel="Justificación del cambio de aporte" /></CampoF> : null}
          {(() => {
            const p = Number(String(f.precio).replace(',', '.')); if (!f.precio || !(p >= 0)) return <Text style={s.hint}>Introduce el precio para ver el desglose por unidad.</Text>;
            const d = Number(String(f.descuento_pct).replace(',', '.')) || 0; const i = Number(String(f.itbis_pct).replace(',', '.')) || 0; const ap = Number(String(f.aporte_pct).replace(',', '.'));
            const c = calcLine({ precio: p, descuento_pct: d, itbis_pct: i }, 1); const apImp = ap > 0 ? Math.round(Math.round(c.neta * 100) * ap / 100) / 100 : null;
            const fila = (l: string, v: string, fuerte?: boolean) => <View style={s.calcRow}><Text style={[s.calcL, fuerte && s.calcHl]}>{l}</Text><Text style={[s.calcV, fuerte && s.calcHl]}>{v}</Text></View>;
            return <View style={s.calc} accessible accessibilityLabel={`Desglose por unidad: neto ${money(c.neta)}, aporte solidario ${apImp != null ? money(apImp) : 'sin definir'}`}>
              {fila('Precio', money(c.subtotal))}{d > 0 ? fila(`Descuento ${pct(d)}`, `− ${money(c.descuento)}`) : null}{fila('Neto (base del aporte)', money(c.neta))}{fila(`${impN} ${pct(i)}`, money(c.itbis))}{fila('Precio al comprador', money(c.total))}
              {fila(ap > 0 ? `Aporte solidario ${pct(ap)}` : 'Aporte solidario —', apImp != null ? money(apImp) : '—', true)}
              <Text style={s.hint}>Informativo por unidad. El servidor recalcula cada pedido con las mismas reglas.</Text></View>;
          })()}
        </View>

        <View style={s.section}>
          <Text style={s.h3}>Inventario</Text>
          <Segmentado disabled={ro} opciones={[['unico', 'Inventario único'], ['variantes', 'Por talla y color']]} value={f.usa_variantes ? 'variantes' : 'unico'} onChange={(m) => {
            const v = m === 'variantes'; set('usa_variantes', v);
            if (!v) setVars((p) => [{ ...(p[0] ?? { key: key(), id: null, reservada: 0, cantidad: '0' }), talla: '', color: '' }, ...p.slice(1).filter((x) => x.reservada > 0)]);
          }} />
          {!f.usa_variantes ? (
            <CampoF label="Cantidad disponible" hint={vars[0]?.reservada ? `${vars[0].reservada} unidades reservadas por pedidos sin pagar.` : 'Unidades en existencia.'}>
              <EntradaConUnidad unidad="u." placeholder="0" keyboardType="number-pad" value={vars[0]?.cantidad ?? '0'} onChangeText={(t) => setVar(vars[0].key, { cantidad: t.replace(/[^0-9]/g, '') })} editable={!ro} accessibilityLabel="Cantidad disponible" />
            </CampoF>) : (() => {
            const tallas = ordenarTallas([...new Set(vars.map((v) => v.talla).filter(Boolean))]); const colores = [...new Set(vars.map((v) => v.color).filter(Boolean))];
            const sis = sistema || (tallas.length ? sistemaDe(tallas) : 'ropa'); const cat = SISTEMAS_TALLA[sis];
            const bloqT = vars.filter((v) => v.reservada > 0).map((v) => v.talla); const bloqC = vars.filter((v) => v.reservada > 0).map((v) => v.color);
            const nuevo = (tt: string, cc: string): VarianteForm => ({ key: key(), id: null, talla: tt, color: cc, cantidad: '0', reservada: 0 });
            const toggle = (lista: string[], val: string) => (lista.includes(val) ? lista.filter((x) => x !== val) : [...lista, val]);
            const combos = vars.filter((v) => v.talla || v.color);
            return <View style={{ gap: 14 }}>
              <CampoF label="Tipo de talla"><Selector disabled={ro} value={sis} title="Tipo de talla" searchable={false} options={[...Object.entries(SISTEMAS_TALLA).map(([k2, x]) => ({ value: k2, label: x.label })), { value: 'ninguna', label: 'Sin talla (solo color)' }]}
                onChange={(x) => { setSistema(x); if (x === 'ninguna') setVars((p) => combinar(tallas.filter((tt) => bloqT.includes(tt)), colores, p, nuevo)); }} /></CampoF>
              {sis !== 'ninguna' ? <CampoF label="Tallas disponibles" hint={tallas.some((tt) => !cat?.tallas.includes(tt)) ? 'Las tallas con borde discontinuo ya existían y se conservan.' : undefined}>
                <Fichas disabled={ro} opciones={cat?.tallas ?? []} extras={tallas} seleccion={tallas} bloqueadas={bloqT} onToggle={(x) => setVars((p) => combinar(ordenarTallas(toggle(tallas, x)), colores, p, nuevo))} />
              </CampoF> : null}
              <CampoF label="Colores disponibles">
                <Fichas scroll disabled={ro} conMuestra opciones={COLORES.map(([n]) => n)} extras={colores.filter((c) => !colorHex(c))} seleccion={colores} bloqueadas={bloqC} onToggle={(x) => setVars((p) => combinar(tallas, toggle(colores, x), p, nuevo))} />
              </CampoF>
              {combos.length ? <View style={s.matrix}>{combos.map((v, i) => (
                <View key={v.key} style={[s.mRow, i > 0 && s.mSep]}>
                  <Text style={s.mLabel}>{[v.talla && `Talla ${v.talla}`, v.color].filter(Boolean).join(' · ')}{v.reservada > 0 ? `  (${v.reservada} reserv.)` : ''}</Text>
                  <View style={{ width: 116 }}><EntradaConUnidad unidad="u." placeholder="0" keyboardType="number-pad" value={v.cantidad} onChangeText={(t) => setVar(v.key, { cantidad: t.replace(/[^0-9]/g, '') })} editable={!ro} accessibilityLabel={`Existencias de ${[v.talla, v.color].filter(Boolean).join(' ')}`} /></View>
                </View>))}</View> : <Text style={s.hint}>Elige al menos una talla o un color.</Text>}
            </View>;
          })()}
        </View>

        <View style={s.section}>
          <Text style={s.h3}>Imágenes ({imgs.length}/{MAX_IMAGENES})</Text>
          <Text style={s.hint}>La primera marcada como principal es la portada. Se optimizan antes de subirse. Se eligen desde la galería del teléfono.</Text>
          {imgs.map((im, i) => (
            <View key={im.key} style={s.imgRow}>
              <Image source={{ uri: im.url ?? im.localUri ?? undefined }} style={s.thumb} contentFit="cover" accessibilityLabel={`Imagen ${i + 1}`} />
              <View style={{ flex: 1, gap: 6 }}>
                <Text style={s.muted}>{im.principal ? '★ Principal' : `Imagen ${i + 1}`}{!im.url ? ' · pendiente de subir' : ''}</Text>
                {!ro ? <View style={s.chips}>
                  {!im.principal ? <Pressable accessibilityRole="button" onPress={() => setImgs((p) => marcarPrincipal(p, im.key))} style={s.mini}><Text style={s.miniText}>Principal</Text></Pressable> : null}
                  <Pressable accessibilityRole="button" accessibilityLabel={`Subir imagen ${i + 1}`} disabled={i === 0} onPress={() => setImgs((p) => mover(p, i, i - 1))} style={[s.mini, i === 0 && { opacity: 0.4 }]}><Text style={s.miniText}>↑</Text></Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Bajar imagen ${i + 1}`} disabled={i === imgs.length - 1} onPress={() => setImgs((p) => mover(p, i, i + 1))} style={[s.mini, i === imgs.length - 1 && { opacity: 0.4 }]}><Text style={s.miniText}>↓</Text></Pressable>
                  <Pressable accessibilityRole="button" onPress={() => void sustituir(im.key)} style={s.mini}><Text style={s.miniText}>Cambiar</Text></Pressable>
                  <Pressable accessibilityRole="button" onPress={() => quitar(im.key)} style={s.mini}><Text style={[s.miniText, { color: C.live }]}>Quitar</Text></Pressable>
                </View> : null}
              </View>
            </View>))}
          {!ro && imgs.length < MAX_IMAGENES ? <Button label="Agregar imágenes" icon="images-outline" variant="ghost" onPress={() => void elegir()} /> : null}
        </View>

        {!esNuevo ? <Text style={s.hint}>Estado actual: {{ borrador: 'Borrador', publicado: 'Publicado', agotado: 'Agotado', desactivado: 'Desactivado' }[estado] ?? estado}. Publicar, retirar y desactivar se hacen desde la lista.</Text> : null}
        {errores.length ? <View style={s.errBox} accessibilityRole="alert">{errores.map((e) => <Text key={e} style={s.err}>• {e}</Text>)}</View> : null}
        {fallo ? <Text style={s.err} accessibilityRole="alert">{fallo}</Text> : null}
        {progreso ? <Text style={s.muted} accessibilityLiveRegion="polite">{progreso}</Text> : null}
        {!ro ? <View style={{ gap: 8 }}>
          <Button label={guardando ? 'Guardando…' : fallo ? 'Reintentar guardado' : 'Guardar'} style={guardando || (!sucio && !esNuevo) ? { opacity: 0.5 } : undefined} onPress={() => { if (sucio || esNuevo) void guardar(false); }} />
          {can('publish') && estado === 'borrador' ? <Button label="Guardar y publicar" variant="ghost" style={guardando ? { opacity: 0.5 } : undefined} onPress={() => void guardar(true)} /> : null}
        </View> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  page: { padding: 16, gap: 14, paddingBottom: 80 },
  section: { backgroundColor: '#fff', borderRadius: 16, padding: 14, gap: 10, borderWidth: 1, borderColor: 'rgba(63,38,35,0.06)' },
  h2: { fontFamily: sans, fontSize: 22, fontWeight: '700', color: C.ink }, h3: { fontFamily: sans, fontSize: 16, fontWeight: '700', color: C.ink },
  label: { fontFamily: sans, fontSize: 12, fontWeight: '700', color: C.muted }, hint: { fontFamily: sans, fontSize: 12, color: C.muted }, muted: { fontFamily: sans, fontSize: 13, color: C.muted },
  input: { minHeight: 48, borderRadius: 12, backgroundColor: '#fff', borderWidth: StyleSheet.hairlineWidth * 2, borderColor: 'rgba(42,29,27,0.18)', paddingHorizontal: 12, fontFamily: sans, fontSize: 16, color: C.ink },
  row2: { flexDirection: 'row', gap: 10 }, hintRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 5, marginTop: -2 }, switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  varRow: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }, x: { fontSize: 18, color: C.live, paddingHorizontal: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: C.fill }, chipOn: { backgroundColor: C.wine }, chipText: { fontFamily: sans, color: C.wine, fontWeight: '600', fontSize: 13 },
  imgRow: { flexDirection: 'row', gap: 10, alignItems: 'center' }, thumb: { width: 72, height: 72, borderRadius: 12, backgroundColor: C.blush },
  mini: { backgroundColor: C.fill, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 }, miniText: { fontFamily: sans, fontSize: 12, fontWeight: '700', color: C.wine },
  notice: { fontFamily: sans, fontSize: 13, color: C.wine, backgroundColor: C.blush, padding: 10, borderRadius: 12 },
  calc: { backgroundColor: '#f7f6f5', borderRadius: 12, padding: 12, gap: 4 }, calcRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  calcL: { fontFamily: sans, fontSize: 14, color: C.muted }, calcV: { fontFamily: sans, fontSize: 14, color: C.ink, fontVariant: ['tabular-nums'] }, calcHl: { color: '#8f3f38', fontWeight: '700' },
  matrix: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: C.separator, overflow: 'hidden' }, mRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8 }, mSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator }, mLabel: { flex: 1, fontFamily: sans, fontSize: 15, fontWeight: '600', color: C.ink },
  inputRo: { backgroundColor: '#f7f6f5', borderColor: 'transparent' },
  editBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, backgroundColor: C.fill }, editText: { fontFamily: sans, fontSize: 15, fontWeight: '600', color: C.wine },
  errBox: { backgroundColor: '#fbe0e0', borderRadius: 12, padding: 12, gap: 4 }, err: { fontFamily: sans, color: C.live, fontSize: 13 },
});
