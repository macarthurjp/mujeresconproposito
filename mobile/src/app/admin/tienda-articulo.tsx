import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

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

type Cat = { id: string; nombre: string; activa: boolean };
type Vend = { id: string; codigo: string; nombre: string; activo: boolean };
type ArticuloDB = Omit<ArticuloForm, 'vendedor_id'> & { vendedor_id: string | null; id: string; estado: string; precio: number; descuento_pct: number; itbis_pct: number; aporte_pct: number; tienda_variantes: { id: string; talla: string; color: string; cantidad: number; reservada: number }[]; tienda_imagenes: { id: string; url: string; orden: number; principal: boolean }[] };

const VACIO: ArticuloForm = { nombre: '', sku: '', descripcion: '', categoria_id: '', precio: '', descuento_pct: '0', itbis_pct: '18', aporte_pct: '', usa_variantes: false, vendedor_id: '' };
let seq = 0;
const key = () => `k${Date.now().toString(36)}${(seq += 1)}`;
const uuid = () => globalThis.crypto?.randomUUID?.() ?? 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); });

function Campo({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <View style={{ gap: 4 }}><Text style={s.label}>{label}</Text>{children}{hint ? <Text style={s.hint}>{hint}</Text> : null}</View>;
}

export default function TiendaArticulo() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const { access, ready } = useAdmin();
  const esNuevo = !id;
  const can = useCallback((a: string) => canAdmin(access, 'store_articles', a), [access]);
  const editable = esNuevo ? can('create') : can('edit');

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
  const [fallo, setFallo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [progreso, setProgreso] = useState('');
  const imgsRef = useRef(imgs);
  useEffect(() => { imgsRef.current = imgs; }, [imgs]);

  // Carga de categorías y, si se edita, del artículo.
  useEffect(() => {
    const t = setTimeout(() => { void (async () => {
      const c = await supabase.from('tienda_categorias').select('id,nombre,activa').order('orden').order('nombre');
      setCats((c.data ?? []) as Cat[]);
      const vd = await supabase.rpc('tienda_vendedores_opciones');
      setVends((vd.data ?? []) as Vend[]);
      if (!id) { setBase(snapshot(VACIO, [{ key: 'x', id: null, talla: '', color: '', cantidad: '0', reservada: 0 }].map(({ key: _k, ...r }) => ({ key: 'x', ...r })), [])); return; }
      const { data, error } = await supabase.from('tienda_articulos').select('*,tienda_variantes(id,talla,color,cantidad,reservada),tienda_imagenes(id,url,orden,principal)').eq('id', id).single();
      if (error || !data) { setFallo(error ? mensajeError(error) : 'No se encontró el artículo.'); return; }
      const a = data as unknown as ArticuloDB;
      const form: ArticuloForm = { nombre: a.nombre, sku: a.sku, descripcion: a.descripcion, categoria_id: a.categoria_id, precio: String(a.precio), descuento_pct: String(a.descuento_pct), itbis_pct: String(a.itbis_pct), aporte_pct: String(a.aporte_pct), usa_variantes: a.usa_variantes, vendedor_id: a.vendedor_id ?? '' };
      const v = a.tienda_variantes.map((x): VarianteForm => ({ key: key(), id: x.id, talla: x.talla, color: x.color, cantidad: String(x.cantidad), reservada: x.reservada }));
      const im = asegurarPrincipal(a.tienda_imagenes.slice().sort((p, q) => p.orden - q.orden).map((x): ImagenForm => ({ key: key(), id: x.id, url: x.url, localUri: null, width: 0, height: 0, principal: x.principal })));
      setF(form); setVars(v.length ? v : [{ key: key(), id: null, talla: '', color: '', cantidad: '0', reservada: 0 }]); setImgs(im); setEstado(a.estado);
      setOriginal({ variantes: a.tienda_variantes.map((x) => ({ id: x.id })), imagenes: a.tienda_imagenes.map((x) => ({ id: x.id, url: x.url })) });
      setBase(snapshot(form, v, im)); setCargado(true);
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
    const e = validarArticulo(f, vars, imgs);
    setErrores(e); setFallo('');
    if (e.length) return;
    if (publicar && imgs.length < 1) { setErrores(['Para publicar necesitas al menos una imagen.']); return; }
    setGuardando(true); setProgreso('');
    try {
      const copia = imgs.map((i) => ({ ...i }));
      await guardarArticulo(realDeps, { id: articuloId, esNuevo, form: f, variantes: vars, imagenes: copia, original,
        onProgreso: (h, t) => setProgreso(t ? `Subiendo imágenes ${h} de ${t}…` : ''), onSubida: (k, url) => setImgs((p) => p.map((i) => (i.key === k ? { ...i, url, localUri: null } : i))) });
      if (publicar && can('publish') && estado === 'borrador') { const { error } = await supabase.from('tienda_articulos').update({ estado: 'publicado' }).eq('id', articuloId); if (error) throw error; }
      setPermitirSalir(true);
      Alert.alert(publicar ? 'Artículo guardado y publicado' : 'Artículo guardado');
      setTimeout(() => router.back(), 60);
    } catch (err) { setFallo(mensajeError(err)); }
    finally { setGuardando(false); setProgreso(''); }
  };

  const categorias = useMemo(() => cats.filter((c) => c.activa || c.id === f.categoria_id), [cats, f.categoria_id]);
  const vendedores = useMemo(() => vends.filter((v) => v.activo || v.id === f.vendedor_id), [vends, f.vendedor_id]);
  if (!ready || !cargado) return <View style={s.center}>{fallo ? <Text style={s.err}>{fallo}</Text> : <ActivityIndicator color={C.wine} />}</View>;
  if (!editable && !can('view')) return <View style={s.center}><Text style={s.muted}>Tu rol no tiene acceso a este artículo.</Text></View>;
  const ro = !editable;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
        <Text style={s.h2}>{esNuevo ? 'Nuevo artículo' : f.nombre || 'Artículo'}</Text>
        {ro ? <Text style={s.notice}>Tu rol solo puede consultar este artículo.</Text> : null}

        <View style={s.section}>
          <Text style={s.h3}>Información</Text>
          <Campo label="Nombre"><TextInput style={s.input} value={f.nombre} onChangeText={(v) => set('nombre', v)} editable={!ro} maxLength={160} accessibilityLabel="Nombre del artículo" /></Campo>
          <Campo label="SKU"><TextInput style={s.input} value={f.sku} onChangeText={(v) => set('sku', v)} editable={!ro} autoCapitalize="characters" maxLength={60} accessibilityLabel="SKU" /></Campo>
          <Campo label="Descripción"><TextInput style={[s.input, { height: 96, textAlignVertical: 'top' }]} multiline value={f.descripcion} onChangeText={(v) => set('descripcion', v)} editable={!ro} maxLength={4000} accessibilityLabel="Descripción" /></Campo>
          <Campo label="Categoría">
            <View style={s.chips}>{categorias.map((c) => <Pressable key={c.id} disabled={ro} accessibilityRole="button" accessibilityState={{ selected: f.categoria_id === c.id }} onPress={() => set('categoria_id', c.id)} style={[s.chip, f.categoria_id === c.id && s.chipOn]}><Text style={[s.chipText, f.categoria_id === c.id && { color: '#fff' }]}>{c.nombre}</Text></Pressable>)}</View>
            {!categorias.length ? <Text style={s.hint}>No hay categorías activas. Se crean desde la administración web.</Text> : null}
          </Campo>
          <Campo label="Vendedor">
            <View style={s.chips}>{vendedores.map((v) => <Pressable key={v.id} disabled={ro} accessibilityRole="button" accessibilityLabel={`Vendedor ${v.nombre}`} accessibilityState={{ selected: f.vendedor_id === v.id }} onPress={() => set('vendedor_id', v.id)} style={[s.chip, f.vendedor_id === v.id && s.chipOn]}><Text style={[s.chipText, f.vendedor_id === v.id && { color: '#fff' }]}>{v.nombre}{v.activo ? '' : ' (inactivo)'}</Text></Pressable>)}</View>
            <Text style={s.hint}>{vendedores.length ? 'Obligatorio para publicar: cada artículo pertenece a un vendedor activo.' : 'No hay vendedores activos. Se dan de alta desde la administración web.'}</Text>
          </Campo>
        </View>

        <View style={s.section}>
          <Text style={s.h3}>Precio y aporte</Text>
          <Text style={s.hint}>El precio se registra sin ITBIS; el impuesto se suma encima. El servidor calcula y valida los montos.</Text>
          <View style={s.row2}>
            <View style={{ flex: 1 }}><Campo label="Precio (sin ITBIS)"><TextInput style={s.input} keyboardType="decimal-pad" value={f.precio} onChangeText={(v) => set('precio', v)} editable={!ro} accessibilityLabel="Precio" /></Campo></View>
            <View style={{ flex: 1 }}><Campo label="Descuento (%)"><TextInput style={s.input} keyboardType="decimal-pad" value={f.descuento_pct} onChangeText={(v) => set('descuento_pct', v)} editable={!ro} accessibilityLabel="Descuento" /></Campo></View>
          </View>
          <View style={s.row2}>
            <View style={{ flex: 1 }}><Campo label="ITBIS (%)"><TextInput style={s.input} keyboardType="decimal-pad" value={f.itbis_pct} onChangeText={(v) => set('itbis_pct', v)} editable={!ro} accessibilityLabel="ITBIS" /></Campo></View>
            <View style={{ flex: 1 }}><Campo label="Aporte (%) — obligatorio"><TextInput style={s.input} keyboardType="decimal-pad" value={f.aporte_pct} onChangeText={(v) => set('aporte_pct', v)} editable={!ro} accessibilityLabel="Aporte" /></Campo></View>
          </View>
        </View>

        <View style={s.section}>
          <Text style={s.h3}>Inventario</Text>
          <View style={s.switchRow}><Text style={[s.muted, { flex: 1 }]}>Este artículo tiene tallas o colores</Text>
            <Switch value={f.usa_variantes} disabled={ro} trackColor={{ true: C.wine }} onValueChange={(v) => { set('usa_variantes', v); if (!v) setVars((p) => [{ ...(p[0] ?? { key: key(), id: null, reservada: 0 }), talla: '', color: '', cantidad: p[0]?.cantidad ?? '0' }]); }} accessibilityLabel="Usa variantes" /></View>
          {vars.map((v, i) => (
            <View key={v.key} style={s.varRow}>
              {f.usa_variantes ? <>
                <TextInput style={[s.input, { flex: 1 }]} placeholder="Talla" placeholderTextColor="#a58e88" value={v.talla} onChangeText={(t) => setVar(v.key, { talla: t })} editable={!ro} maxLength={30} accessibilityLabel={`Talla ${i + 1}`} />
                <TextInput style={[s.input, { flex: 1.3 }]} placeholder="Color" placeholderTextColor="#a58e88" value={v.color} onChangeText={(t) => setVar(v.key, { color: t })} editable={!ro} maxLength={40} accessibilityLabel={`Color ${i + 1}`} />
              </> : null}
              <TextInput style={[s.input, { width: 78 }]} placeholder="Cant." placeholderTextColor="#a58e88" keyboardType="number-pad" value={v.cantidad} onChangeText={(t) => setVar(v.key, { cantidad: t.replace(/[^0-9-]/g, '') })} editable={!ro} accessibilityLabel={`Cantidad ${i + 1}`} />
              {f.usa_variantes && !ro && vars.length > 1 ? <Pressable accessibilityRole="button" accessibilityLabel={`Quitar variante ${i + 1}`} onPress={() => setVars((p) => p.filter((x) => x.key !== v.key))} hitSlop={8}><Text style={s.x}>✕</Text></Pressable> : null}
              {v.reservada > 0 ? <Text style={s.hint}>{v.reservada} reservadas</Text> : null}
            </View>))}
          {f.usa_variantes && !ro ? <Button label="Agregar variante" variant="ghost" onPress={() => setVars((p) => [...p, { key: key(), id: null, talla: '', color: '', cantidad: '0', reservada: 0 }])} /> : null}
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
  input: { minHeight: 44, borderRadius: 12, backgroundColor: C.bg, paddingHorizontal: 12, fontFamily: sans, fontSize: 16, color: C.ink },
  row2: { flexDirection: 'row', gap: 10 }, switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  varRow: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }, x: { fontSize: 18, color: C.live, paddingHorizontal: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: C.fill }, chipOn: { backgroundColor: C.wine }, chipText: { fontFamily: sans, color: C.wine, fontWeight: '600', fontSize: 13 },
  imgRow: { flexDirection: 'row', gap: 10, alignItems: 'center' }, thumb: { width: 72, height: 72, borderRadius: 12, backgroundColor: C.blush },
  mini: { backgroundColor: C.fill, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 }, miniText: { fontFamily: sans, fontSize: 12, fontWeight: '700', color: C.wine },
  notice: { fontFamily: sans, fontSize: 13, color: C.wine, backgroundColor: C.blush, padding: 10, borderRadius: 12 },
  errBox: { backgroundColor: '#fbe0e0', borderRadius: 12, padding: 12, gap: 4 }, err: { fontFamily: sans, color: C.live, fontSize: 13 },
});
