import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { DescuentoFechas } from '@/components/descuento-fechas';
import { m, Mini, Nota, Pill } from '@/components/mi-tienda-ui';
import { MisPromociones } from '@/components/promociones-colaborador';
import { SheetHeader } from '@/components/sheet-header';
import { SheetModal } from '@/components/sheet-modal';
import { Campo, Entrada, EntradaConUnidad, Fichas, Segmentado, Selector } from '@/components/tienda-form';
import { PressScale } from '@/components/glass';
import { T } from '@/components/tienda-ds';
import { Button } from '@/components/ui';
import { C } from '@/constants/theme';
import { uploadImage } from '@/lib/admin';
import { accionesArticulo, datosArticulo, ESTADO_ARTICULO, promosDelArticulo, tituloPromo, validarArticuloPortal, type ArticuloPortal, type FormArticuloPortal, type PromocionPortal } from '@/lib/mi-tienda';
import { procesarAvisos } from '@/lib/avisos-cola';
import { supabase } from '@/lib/supabase';
import { COLORES, colorHex, combinar, ordenarTallas, pct, SISTEMAS_TALLA, sistemaDe } from '@/lib/tienda-form';
import { validarImagen } from '@/lib/tienda-articulos';
import { calcLine, estadoDescuento, fechaDescuento, money, precioConDescuento, textoVigencia } from '@/lib/tienda-pure';
import { sinCortes } from '@/lib/avisos-tienda';

type Cat = { id: string; nombre: string; activa: boolean; descuento_pct?: number; descuento_desde?: string | null; descuento_hasta?: string | null };
type Var = { key: string; id: string | null; talla: string; color: string; cantidad: string; reservada: number };
type Img = { key: string; url: string | null; localUri: string | null; width: number; height: number };
const k = () => Math.random().toString(36).slice(2);
const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };

export default function MisArticulos() {
  const [arts, setArts] = useState<ArticuloPortal[] | null>(null);
  const [cats, setCats] = useState<Cat[]>([]);
  const [promos, setPromos] = useState<PromocionPortal[]>([]);
  const [perfil, setPerfil] = useState<{ id: string; aporte_modo: string; aporte_pct: number | null } | null>(null);
  const [itbis, setItbis] = useState(18);
  const [impNombre, setImpNombre] = useState('ITBIS');   // impuesto del país del colaborador (2026-12-18)
  const [edit, setEdit] = useState<{ a: ArticuloPortal | null } | null>(null);
  const cargar = useCallback(async () => {
    const [a, c, p, cfg] = await Promise.all([supabase.rpc('tienda_portal_articulos'), supabase.from('tienda_categorias').select('id,nombre,activa,descuento_pct,descuento_desde,descuento_hasta').order('orden').order('nombre'),
      supabase.rpc('tienda_portal_perfil'), supabase.rpc('tienda_portal_config')]);
    const pr = await supabase.rpc('tienda_portal_promociones'); setPromos((pr.data as PromocionPortal[]) ?? []);
    setArts((a.data as ArticuloPortal[]) ?? []); setCats((c.data as Cat[]) ?? []); setPerfil(p.data as typeof perfil); const cf = cfg.data as { itbis_pct_default?: number; impuesto?: { nombre?: string; pct?: number } } | null;
    setItbis(Number(cf?.impuesto?.pct ?? cf?.itbis_pct_default ?? 18)); setImpNombre(cf?.impuesto?.nombre || 'ITBIS');
  }, []);
  useFocusEffect(useCallback(() => { void cargar(); }, [cargar]));
  // Desde un aviso: /mi-tienda/articulos?articulo=<id> abre ese artículo.
  const { articulo } = useLocalSearchParams<{ articulo?: string }>();
  useEffect(() => {
    const a = articulo ? arts?.find((x) => x.id === articulo) : undefined; if (!a) return;
    const t0 = setTimeout(() => { setEdit({ a }); router.setParams({ articulo: '' }); }, 0); return () => clearTimeout(t0);
  }, [articulo, arts]);

  const accion = (a: ArticuloPortal, tipo: 'enviar' | 'retirar' | 'publicar') => {
    const textos = { enviar: ['Solicitar publicación', `MCP930 revisará «${a.nombre}» y te avisará.`, 'Solicitar'], retirar: ['Retirar temporalmente', `«${a.nombre}» deja de verse en la tienda. Los pedidos hechos no cambian.`, 'Retirar'],
      publicar: ['Volver a publicar', `«${a.nombre}» vuelve a la tienda con su versión aprobada.`, 'Publicar'] }[tipo];
    Alert.alert(textos[0], textos[1], [{ text: 'Cancelar', style: 'cancel' }, { text: textos[2], onPress: () => { void (async () => {
      const r = tipo === 'enviar' ? await supabase.rpc('tienda_portal_articulo_enviar', { p_id: a.id }) : await supabase.rpc('tienda_portal_articulo_visible', { p_id: a.id, p_visible: tipo === 'publicar' });
      if (r.error) Alert.alert('No se pudo completar', r.error.message); else { void procesarAvisos(); void cargar(); }
    })(); } }]);
  };

  if (!arts) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.wine} /></View>;
  return (
    <>
      <ScrollView contentContainerStyle={m.page} refreshControl={<RefreshControl refreshing={false} onRefresh={() => void cargar()} tintColor={C.wine} />}>
        <Nota>Precio, descuento y existencias se aplican al momento. Nombre, descripción, categoría e imágenes los revisa MCP930.</Nota>
        <Button label="Nuevo artículo" icon="add-circle-outline" onPress={() => setEdit({ a: null })} />
        <MisPromociones promos={promos} cats={cats} categoriasConArticulos={[...new Set(arts.filter((x) => x.estado !== 'desactivado').map((x) => x.categoria_id))]} onChanged={() => void cargar()} />
        {arts.length ? arts.map((a) => {
          const img = a.imagenes.find((i) => i.principal) ?? a.imagenes[0]; const e = ESTADO_ARTICULO[a.estado_visible];
          const stock = a.variantes.reduce((s, v) => s + v.cantidad - v.reservada, 0);
          const acciones = accionesArticulo(a);
          return <View key={a.id} style={l.card}>
            {/* Toda la tarjeta abre el artículo; la acción de publicación, si aplica, va en su propia fila. */}
            <PressScale scale={0.99} accessibilityLabel={`${a.nombre}. ${money(precioConDescuento({ precio: a.precio, descuento_pct: a.descuento_vigente ?? a.descuento_pct }))} sin ${a.impuesto_nombre || impNombre}, ${stock} disponibles, ${e.label}. Ver y editar`} onPress={() => setEdit({ a })} style={l.main}>
              {img ? <Image source={{ uri: img.url }} style={l.thumb} contentFit="cover" accessibilityIgnoresInvertColors /> : <View style={[l.thumb, { backgroundColor: C.sand }]} />}
              <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
                <Text style={l.name}>{a.nombre}</Text>
                {a.sku ? <Text style={l.sku} selectable>Código {sinCortes(a.sku)}</Text> : null}
                <Text style={l.price}>{money(precioConDescuento({ precio: a.precio, descuento_pct: a.descuento_vigente ?? a.descuento_pct }))} <Text style={l.priceNote}>sin {a.impuesto_nombre || impNombre}</Text></Text>
                {(() => { const cd = a.categoria_descuento;
                  const tp = a.descuento_origen === 'colaborador' ? promosDelArticulo(promos, a.categoria_id).filter((x) => Number(x.vigente) > 0).sort((x, y) => Number(y.vigente) - Number(x.vigente))[0] : undefined;
                  if (tp) return <Text style={[l.priceNote, { color: '#1f7a4a' }]}>−{Number(tp.descuento_pct)} % · tu promoción{tp.categoria ? ` en «${tp.categoria}»` : ''}{tp.descuento_hasta ? `, hasta el ${fechaDescuento(tp.descuento_hasta)}` : ''}</Text>;
                  if (a.descuento_origen === 'categoria' && cd) return <Text style={[l.priceNote, { color: '#1f7a4a' }]}>−{Number(cd.pct)} % · promoción de «{cd.nombre}»{cd.hasta ? `, hasta el ${fechaDescuento(cd.hasta)}` : ''}</Text>;
                  const ed = estadoDescuento(a.descuento_pct, a.descuento_desde, a.descuento_hasta); const v = textoVigencia(a.descuento_desde, a.descuento_hasta);
                  return ed === 'sin' ? null : <Text style={[l.priceNote, ed === 'vencido' && { color: '#b3261e' }, ed === 'programado' && { color: '#8a5a00' }]}>−{Number(a.descuento_pct)} % · {ed === 'programado' ? `programado, ${v.toLowerCase()}` : ed === 'vencido' ? 'terminado' : v ? v.toLowerCase() : 'sin fecha de fin'}</Text>; })()}
                <View style={l.metaRow}><Pill label={e.label} tono={e.tono} /><Text style={l.stock}>{stock} disponibles</Text></View>
              </View>
              <Ionicons name="chevron-forward" size={18} color={T.muted} />
            </PressScale>
            {a.revision_estado === 'rechazada' && a.revision_motivo ? <View style={l.motivo}><Ionicons name="alert-circle-outline" size={15} color={T.warn} /><Text style={l.motivoText}>MCP930 pidió cambios: {a.revision_motivo}</Text></View> : null}
            {acciones.length ? <View style={l.actions}>{acciones.map((t) => (
              <Pressable key={t} accessibilityRole="button" onPress={() => accion(a, t)} hitSlop={6} style={({ pressed }) => [l.action, pressed && { opacity: 0.6 }]}>
                <Ionicons name={t === 'enviar' ? 'paper-plane-outline' : t === 'retirar' ? 'eye-off-outline' : 'eye-outline'} size={16} color={t === 'retirar' ? T.ink2 : T.terracotta} />
                <Text style={[l.actionText, t === 'retirar' && { color: T.ink2 }]}>{{ enviar: 'Solicitar publicación', retirar: 'Retirar de la tienda', publicar: 'Volver a publicar' }[t]}</Text>
              </Pressable>))}</View> : null}
          </View>;
        }) : <View style={m.vacio}><Text style={m.vacioTit}>Todavía no tienes artículos</Text><Text style={[m.muted, { textAlign: 'center' }]}>Crea el primero: MCP930 lo revisará antes de publicarlo.</Text></View>}
      </ScrollView>
      {edit && perfil ? <Editor key={edit.a?.id ?? 'nuevo'} a={edit.a} cats={cats} promos={promos} perfil={perfil} itbis={itbis} impNombre={impNombre} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void cargar(); }} /> : null}
    </>
  );
}

function Editor({ a, cats, promos, perfil, itbis, impNombre, onClose, onSaved }: { a: ArticuloPortal | null; cats: Cat[]; promos: PromocionPortal[]; perfil: { id: string; aporte_modo: string; aporte_pct: number | null }; itbis: number; impNombre: string; onClose: () => void; onSaved: () => void }) {
  const p = (a?.contenido_pendiente ?? {}) as Partial<Record<'nombre' | 'descripcion' | 'categoria_id', string>> & { imagenes?: { url: string; principal: boolean }[] };
  const [f, setF] = useState<FormArticuloPortal>({ nombre: p.nombre ?? a?.nombre ?? '', descripcion: p.descripcion ?? a?.descripcion ?? '', categoria_id: p.categoria_id ?? a?.categoria_id ?? '',
    precio: a ? String(a.precio) : '', descuento_pct: a ? String(Number(a.descuento_pct)) : '0', descuento_desde: a?.descuento_desde ?? '', descuento_hasta: a?.descuento_hasta ?? '' });
  const [usa, setUsa] = useState(!!a?.usa_variantes);
  const [vars, setVars] = useState<Var[]>(() => (a?.variantes.length ? a.variantes.map((v) => ({ key: k(), id: v.id, talla: v.talla, color: v.color, cantidad: String(v.cantidad), reservada: v.reservada })) : [{ key: k(), id: null, talla: '', color: '', cantidad: '0', reservada: 0 }]));
  const [imgs, setImgs] = useState<Img[]>(() => (p.imagenes ?? a?.imagenes ?? []).map((i) => ({ key: k(), url: i.url, localUri: null, width: 0, height: 0 })));
  const [sistema, setSistema] = useState('');
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const bloqueado = a?.estado_visible === 'desactivado';
  const impN = a?.impuesto_nombre || impNombre;
  const aprobado = !!a?.aprobado_at;
  const aporte = a ? a.aporte_pct : (perfil.aporte_modo === 'general' ? perfil.aporte_pct : null);
  const set = <K extends keyof FormArticuloPortal>(key: K, v: string) => { setF((x) => ({ ...x, [key]: v })); if (err[key]) setErr((e) => ({ ...e, [key]: '' })); };
  const calc = useMemo(() => { const pr = Number(f.precio.replace(',', '.')); if (!f.precio || !(pr >= 0)) return null; return calcLine({ precio: pr, descuento_pct: Number(f.descuento_pct.replace(',', '.')) || 0, itbis_pct: a?.itbis_pct ?? itbis }, 1); }, [f.precio, f.descuento_pct, a, itbis]);

  const elegir = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted && perm.accessPrivileges !== 'limited') return Alert.alert('Permiso necesario', 'Activa el acceso a tus fotos para subir imágenes.');
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: Math.max(1, 10 - imgs.length), quality: 1 });
    if (r.canceled) return;
    const nuevas: Img[] = []; const malas: string[] = [];
    for (const x of r.assets) { const mot = validarImagen({ mimeType: x.mimeType, fileSize: x.fileSize, width: x.width, height: x.height, uri: x.uri }); if (mot) malas.push(mot); else nuevas.push({ key: k(), url: null, localUri: x.uri, width: x.width, height: x.height }); }
    if (malas.length) Alert.alert('Algunas imágenes no se agregaron', [...new Set(malas)].join('\n'));
    setImgs((x) => [...x, ...nuevas].slice(0, 10));
  };

  const guardar = async (solicitar: boolean) => {
    if (busy) return;
    const e = validarArticuloPortal(f, vars, usa); setErr(e); if (Object.values(e).some(Boolean)) return;
    setBusy(true);
    try {
      const subidas: Img[] = [];
      for (const im of imgs) subidas.push(im.url ? im : { ...im, url: await uploadImage(im.localUri as string, { width: im.width, height: im.height }, 'tienda', `colaboradores/${perfil.id}`), localUri: null });
      setImgs(subidas);
      const variantes = (usa ? vars.filter((v) => v.talla || v.color) : vars.slice(0, 1)).map((v) => ({ id: v.id, talla: usa ? v.talla : '', color: usa ? v.color : '', cantidad: Number(v.cantidad) }));
      const imagenes = subidas.map((im, i) => ({ url: im.url, orden: i, principal: i === 0 }));
      const r = await supabase.rpc('tienda_portal_articulo_guardar', { p_id: a?.id ?? null, p_datos: datosArticulo(f), p_variantes: variantes, p_imagenes: imagenes }); fail(r.error);
      if (solicitar) fail((await supabase.rpc('tienda_portal_articulo_enviar', { p_id: r.data as string })).error);
      void procesarAvisos();
      Alert.alert(solicitar ? 'Enviado a revisión' : aprobado ? 'Guardado' : 'Borrador guardado', aprobado ? 'Precio y existencias ya están aplicados. Los cambios de contenido, si los hay, quedan en revisión.' : undefined);
      onSaved();
    } catch (x) { Alert.alert('No se pudo guardar', (x as Error).message); }
    finally { setBusy(false); }
  };

  const tallas = ordenarTallas([...new Set(vars.map((v) => v.talla).filter(Boolean))]); const colores = [...new Set(vars.map((v) => v.color).filter(Boolean))];
  const sis = sistema || (tallas.length ? sistemaDe(tallas) : 'ropa'); const cat = SISTEMAS_TALLA[sis];
  const bloqT = vars.filter((v) => v.reservada > 0).map((v) => v.talla); const bloqC = vars.filter((v) => v.reservada > 0).map((v) => v.color);
  const nuevo = (tt: string, cc: string): Var => ({ key: k(), id: null, talla: tt, color: cc, cantidad: '0', reservada: 0 });
  const toggle = (lista: string[], val: string) => (lista.includes(val) ? lista.filter((x) => x !== val) : [...lista, val]);
  const e = a ? ESTADO_ARTICULO[a.estado_visible] : null;

  return (
    <SheetModal visible onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <SheetHeader eyebrow={a ? 'Artículo' : 'Mi tienda'} title={a ? a.nombre : 'Nuevo artículo'}
          left={{ label: 'Cancelar', onPress: onClose }} right={!bloqueado ? { label: busy ? '…' : 'Guardar', strong: true, disabled: busy, onPress: () => void guardar(false) } : null} />
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={m.page} keyboardShouldPersistTaps="handled">
            {e ? <View style={l.estadoRow}><Pill label={e.label} tono={e.tono} />{a?.sku ? <Text style={l.sku} selectable>Código {sinCortes(a.sku)}</Text> : null}</View> : <Nota>Se guarda como borrador. Con al menos una imagen y existencias, solicita la publicación: MCP930 lo revisa.</Nota>}
            {a?.contenido_pendiente ? <Nota>Hay cambios de contenido en revisión. La tienda muestra la versión aprobada; aquí ves tu propuesta.</Nota> : null}
            {a?.revision_estado === 'rechazada' && a.revision_motivo ? <Nota tono="alerta">MCP930 pidió cambios: {a.revision_motivo}</Nota> : null}
            {bloqueado ? <Nota tono="alerta">MCP930 desactivó este artículo: no se puede modificar.</Nota> : null}
            <View style={m.card}>
              <Text style={m.h3}>Información general</Text>
              <Campo label="Nombre" required error={err.nombre} hint={aprobado ? 'Un cambio pasa a revisión de MCP930.' : undefined}><Entrada editable={!bloqueado} value={f.nombre} error={err.nombre} onChangeText={(x) => set('nombre', x)} maxLength={160} accessibilityLabel="Nombre del artículo" /></Campo>
              <Campo label="Categoría" required error={err.categoria_id}><Selector disabled={bloqueado} value={f.categoria_id} title="Categoría" placeholder="Elige una categoría" options={cats.filter((c) => c.activa).map((c) => ({ value: c.id, label: c.nombre }))} error={err.categoria_id} onChange={(x) => set('categoria_id', x)} /></Campo>
              <Campo label="Descripción" required error={err.descripcion}><Entrada editable={!bloqueado} multiline value={f.descripcion} error={err.descripcion} onChangeText={(x) => set('descripcion', x)} maxLength={4000} accessibilityLabel="Descripción" /></Campo>
            </View>
            <View style={m.card}>
              <Text style={m.h3}>Precio</Text>
              <View style={l.priceRow}>
                <View style={{ flex: 3 }}><Campo label={`Precio sin ${impN}`} required error={err.precio}><EntradaConUnidad prefijo="RD$" editable={!bloqueado} value={f.precio} error={err.precio} onChangeText={(x) => set('precio', x)} accessibilityLabel="Precio unitario sin ITBIS" /></Campo></View>
                <View style={{ flex: 2 }}><Campo label="Descuento" error={err.descuento_pct}><EntradaConUnidad unidad="%" editable={!bloqueado} value={f.descuento_pct} error={err.descuento_pct} onChangeText={(x) => set('descuento_pct', x)} accessibilityLabel="Descuento en porcentaje" /></Campo></View>
              </View>
              <DescuentoFechas pct={Number(String(f.descuento_pct).replace(',', '.')) || 0} desde={f.descuento_desde ?? ''} hasta={f.descuento_hasta ?? ''} readOnly={bloqueado} otras={promosDelArticulo(promos, f.categoria_id).map((x) => ({ titulo: tituloPromo(x), descuento_pct: x.descuento_pct, descuento_desde: x.descuento_desde, descuento_hasta: x.descuento_hasta }))} categoria={(() => { const c = cats.find((x) => x.id === f.categoria_id); return c ? { nombre: c.nombre, descuento_pct: Number(c.descuento_pct ?? 0), descuento_desde: c.descuento_desde ?? null, descuento_hasta: c.descuento_hasta ?? null } : null; })()} onChange={(k, v) => set(k, v)} />
              {calc ? <View style={l.breakdown} accessible accessibilityLabel={`Precio al comprador ${money(calc.total)}`}>
                {calc.descuento > 0 ? <View style={l.bRow}><Text style={l.bLabel}>Precio con descuento</Text><Text style={l.bVal}>{money(calc.neta)}</Text></View> : null}
                <View style={l.bRow}><Text style={l.bLabel}>{impN} {pct(a?.itbis_pct ?? itbis)} <Text style={l.bNote}>· lo fija MCP930</Text></Text><Text style={l.bVal}>{money(calc.itbis)}</Text></View>
                <View style={[l.bRow, l.bTotalRow]}><Text style={l.bTotalLabel}>Precio al comprador</Text><Text style={l.bTotal}>{money(calc.total)}</Text></View>
                <View style={l.bRow}><Text style={l.bLabel}>Aporte solidario{aporte != null ? ` ${pct(aporte)}` : ''}</Text><Text style={l.bVal}>{aporte != null ? money(Math.round(Math.round(calc.neta * 100) * Number(aporte) / 100) / 100) : 'lo fija MCP930'}</Text></View>
              </View> : <Text style={m.muted}>Introduce el precio para ver el desglose.</Text>}
              <Text style={l.hint}>El precio y el descuento se aplican al momento. Sin fechas, el descuento dura hasta que lo quites.</Text>
            </View>
            <View style={m.card}>
              <Text style={m.h3}>Imágenes ({imgs.length}/10)</Text>
              <Text style={m.muted}>{aprobado ? 'Los cambios de imágenes pasan a revisión. ' : ''}La primera es la portada.</Text>
              {imgs.map((im, i) => <View key={im.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Image source={{ uri: im.url ?? im.localUri ?? undefined }} style={{ width: 56, height: 56, borderRadius: 8 }} contentFit="cover" />
                <Text style={[m.muted, { flex: 1 }]}>{i === 0 ? '★ Portada' : `Imagen ${i + 1}`}{!im.url ? ' · se sube al guardar' : ''}</Text>
                {!bloqueado ? <><Mini label="↑" disabled={i === 0} onPress={() => setImgs((x) => { const y = [...x]; y.splice(i - 1, 0, y.splice(i, 1)[0]); return y; })} /><Mini label="Quitar" peligro onPress={() => setImgs((x) => x.filter((z) => z.key !== im.key))} /></> : null}
              </View>)}
              {!bloqueado && imgs.length < 10 ? <Button label="Agregar imágenes" icon="images-outline" variant="ghost" onPress={() => void elegir()} /> : null}
            </View>
            <View style={m.card}>
              <Text style={m.h3}>Inventario</Text>
              <Segmentado disabled={bloqueado} opciones={[['unico', 'Inventario único'], ['variantes', 'Por talla y color']]} value={usa ? 'variantes' : 'unico'} onChange={(x) => { const v = x === 'variantes'; setUsa(v); if (!v) setVars((pv) => [{ ...(pv[0] ?? nuevo('', '')), talla: '', color: '' }, ...pv.slice(1).filter((z) => z.reservada > 0)]); }} />
              {!usa ? <Campo label="Cantidad disponible" hint={vars[0]?.reservada ? `${vars[0].reservada} unidades reservadas.` : 'Se aplica al momento.'}>
                <EntradaConUnidad unidad="u." placeholder="0" keyboardType="number-pad" editable={!bloqueado} value={vars[0]?.cantidad ?? '0'} onChangeText={(t) => setVars((pv) => pv.map((v, i) => (i === 0 ? { ...v, cantidad: t.replace(/[^0-9]/g, '') } : v)))} accessibilityLabel="Cantidad disponible" /></Campo>
                : <View style={{ gap: 12 }}>
                  <Campo label="Tipo de talla"><Selector disabled={bloqueado} value={sis} title="Tipo de talla" searchable={false} options={[...Object.entries(SISTEMAS_TALLA).map(([k2, x]) => ({ value: k2, label: x.label })), { value: 'ninguna', label: 'Sin talla (solo color)' }]} onChange={setSistema} /></Campo>
                  {sis !== 'ninguna' ? <Campo label="Tallas"><Fichas disabled={bloqueado} opciones={cat?.tallas ?? []} extras={tallas} seleccion={tallas} bloqueadas={bloqT} onToggle={(x) => setVars((pv) => combinar(ordenarTallas(toggle(tallas, x)), colores, pv, nuevo))} /></Campo> : null}
                  <Campo label="Colores"><Fichas scroll disabled={bloqueado} conMuestra opciones={COLORES.map(([n]) => n)} extras={colores.filter((c) => !colorHex(c))} seleccion={colores} bloqueadas={bloqC} onToggle={(x) => setVars((pv) => combinar(tallas, toggle(colores, x), pv, nuevo))} /></Campo>
                  {vars.filter((v) => v.talla || v.color).map((v) => <View key={v.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Text style={[m.muted, { flex: 1 }]}>{[v.talla && `Talla ${v.talla}`, v.color].filter(Boolean).join(' · ')}{v.reservada ? ` (${v.reservada} reserv.)` : ''}</Text>
                    <View style={{ width: 116 }}><EntradaConUnidad unidad="u." placeholder="0" keyboardType="number-pad" editable={!bloqueado} value={v.cantidad} onChangeText={(t) => setVars((pv) => pv.map((z) => (z.key === v.key ? { ...z, cantidad: t.replace(/[^0-9]/g, '') } : z)))} accessibilityLabel={`Existencias de ${[v.talla, v.color].filter(Boolean).join(' ')}`} /></View>
                  </View>)}
                </View>}
              {err.otros ? <Text style={{ color: C.live }} accessibilityRole="alert">{err.otros}</Text> : null}
            </View>
            {!bloqueado && (!a || (!a.aprobado_at && a.revision_estado !== 'pendiente')) ? <Button label={busy ? 'Guardando…' : 'Guardar y solicitar publicación'} icon="paper-plane-outline" onPress={() => void guardar(true)} /> : null}
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </SheetModal>
  );
}

const l = StyleSheet.create({
  card: { backgroundColor: T.white, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, borderColor: T.line, overflow: 'hidden' },
  main: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14 },
  thumb: { width: 72, height: 72, borderRadius: 12 },
  sku: { fontSize: 12.5, fontWeight: '600', color: T.muted, letterSpacing: 0.3, fontVariant: ['tabular-nums'] },
  estadoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
  name: { fontSize: 17, lineHeight: 22, fontWeight: '600', color: T.charcoal, letterSpacing: -0.2 },
  price: { fontSize: 16, fontWeight: '700', color: T.charcoal, fontVariant: ['tabular-nums'] },
  priceNote: { fontSize: 13, fontWeight: '400', color: T.muted },
  metaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  stock: { fontSize: 13, color: T.ink2, fontVariant: ['tabular-nums'] },
  motivo: { flexDirection: 'row', gap: 6, alignItems: 'flex-start', marginHorizontal: 14, marginBottom: 10, padding: 10, borderRadius: 10, backgroundColor: T.warnSoft },
  motivoText: { flex: 1, fontSize: 13.5, lineHeight: 19, color: T.warn },
  actions: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: T.line, flexDirection: 'row', flexWrap: 'wrap' },
  action: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 12, minHeight: 44 },
  actionText: { fontSize: 15, fontWeight: '600', color: T.terracotta },
  priceRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  breakdown: { backgroundColor: T.ivory, borderRadius: 12, padding: 12, gap: 8 },
  bRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 },
  bLabel: { flex: 1, fontSize: 14, color: T.ink2 },
  bNote: { fontSize: 12.5, color: T.muted },
  bVal: { fontSize: 14.5, color: T.charcoal, fontVariant: ['tabular-nums'] },
  bTotalRow: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: T.lineStrong, paddingTop: 8 },
  bTotalLabel: { flex: 1, fontSize: 15, fontWeight: '700', color: T.charcoal },
  bTotal: { fontSize: 17, fontWeight: '700', color: T.charcoal, fontVariant: ['tabular-nums'] },
  hint: { fontSize: 12.5, color: T.muted },
});
