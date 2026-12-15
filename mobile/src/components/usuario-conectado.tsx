import { Image } from 'expo-image';
import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { CuentaAcceso } from '@/components/acceso-biometrico';
import { Fila } from '@/components/mi-tienda-ui';
import { C, sans } from '@/constants/theme';
import type { Access } from '@/lib/admin';
import { supabase } from '@/lib/supabase';

type Tienda = { nombre_comercial?: string; contacto_nombre?: string | null; logo_url?: string | null; codigo?: string | null };

const iniciales = (t: string) => t.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') || '·';

/** Datos de la tienda de esta cuenta; null si no gestiona ninguna o no se pudieron leer. */
async function leerTienda(): Promise<Tienda | null> {
  try { const r = await supabase.rpc('tienda_portal_perfil'); return r.error ? null : ((r.data as Tienda | null) ?? null); } catch { return null; }
}

/** Arriba a la derecha: quién está conectado. Solo el círculo con las iniciales (o el logo), para no cortar el título.
 *  Al tocarlo se abre la tarjeta «Tu cuenta» al estilo de iOS (2026-12-18, petición de la propietaria): avatar, nombre, datos
 *  agrupados y las acciones de la cuenta (perfil del colaborador, Face ID, cerrar sesión o entrar con otra cuenta).
 *  El botón sale siempre, aunque fallen los datos de la tienda: es el único sitio del portal para cambiar de cuenta. */
export function UsuarioConectado({ access, tienda }: { access: Access; tienda?: boolean }) {
  const [datos, setDatos] = useState<Tienda | null>(null);
  const [abierta, setAbierta] = useState(false);

  useEffect(() => {
    let vivo = true;
    if (tienda) void leerTienda().then((x) => { if (vivo) setDatos(x); });
    return () => { vivo = false; };
  }, [tienda]);

  const persona = access.nombre.trim();
  const nombre = datos?.nombre_comercial || persona || access.email;
  const contacto = datos ? (datos.contacto_nombre ?? '').trim() || persona : '';
  const cerrar = () => setAbierta(false);
  // El nombre ya es el título: las filas solo añaden lo que falta.
  const filas = (datos
    ? [['Código', datos.codigo ?? ''], ['Contacto', contacto !== nombre ? contacto : ''], ['Correo', access.email]]
    : [['Correo', nombre !== access.email ? access.email : ''], ['Acceso', access.roleName ?? '']]).filter(([, v]) => !!v) as [string, string][];

  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`Tu cuenta: ${nombre}`} accessibilityHint="Muestra tus datos y las opciones de la cuenta" hitSlop={8}
        onPress={() => { setAbierta(true); if (tienda) void leerTienda().then(setDatos); }} style={({ pressed }) => [s.chip, pressed && { opacity: 0.6 }]}>
        <Avatar nombre={nombre} logo={datos?.logo_url} size={34} />
      </Pressable>
      <Modal visible={abierta} transparent animationType="fade" statusBarTranslucent onRequestClose={cerrar}>
        <Pressable style={s.fondo} accessibilityLabel="Cerrar" onPress={cerrar}>
          <Pressable style={s.tarjeta} accessibilityViewIsModal onPress={() => {}}>
            <ScrollView contentContainerStyle={s.contenido} bounces={false} showsVerticalScrollIndicator={false}>
              <Avatar nombre={nombre} logo={datos?.logo_url} size={68} />
              {/* Sin nombre guardado se ve el correo: en una línea y más pequeño, para que quepa entero. */}
              {nombre === access.email ? <Text style={[s.titulo, s.tituloCorreo]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} accessibilityRole="header">{nombre}</Text>
                : <Text style={s.titulo} numberOfLines={2} maxFontSizeMultiplier={1.3} accessibilityRole="header">{nombre}</Text>}
              <Text style={s.subtitulo} numberOfLines={1} maxFontSizeMultiplier={1.3}>{datos ? 'Tu tienda en la Tienda Solidaria' : 'Tu cuenta'}</Text>
              {filas.length ? <View style={s.grupo}>
                {filas.map(([k, v], i) => (
                  <View key={k} style={[s.fila, i > 0 && s.sep]} accessible accessibilityLabel={`${k}: ${v}`}>
                    <Text style={s.clave} maxFontSizeMultiplier={1.3}>{k}</Text>
                    <Text style={s.valor} numberOfLines={1} ellipsizeMode="middle" selectable maxFontSizeMultiplier={1.3}>{v}</Text>
                  </View>))}
              </View> : null}
              <View style={s.acciones}>
                {datos ? <View style={s.grupoAccion}>
                  <Fila icon="person-circle-outline" titulo="Perfil y acuerdo" sub="Datos comerciales, de pago y acceso" onPress={() => { cerrar(); router.push('/mi-tienda/perfil' as Href); }} />
                </View> : null}
                <CuentaAcceso email={access.email} modo={!tienda ? 'administracion' : datos ? 'tienda' : 'cambiar'} alSalir={cerrar} />
              </View>
              <Pressable accessibilityRole="button" onPress={cerrar} style={({ pressed }) => [s.boton, pressed && { opacity: 0.85 }]}>
                <Text style={s.botonTexto} maxFontSizeMultiplier={1.3}>Listo</Text>
              </Pressable>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

function Avatar({ nombre, logo, size }: { nombre: string; logo?: string | null; size: number }) {
  return (
    <View style={[s.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
      {logo ? <Image source={{ uri: logo }} style={StyleSheet.absoluteFill} contentFit="cover" />
        : <Text style={[s.ini, { fontSize: Math.round(size * 0.38) }]} maxFontSizeMultiplier={1.1}>{iniciales(nombre)}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  chip: { height: 40, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center' },
  avatar: { overflow: 'hidden', backgroundColor: 'rgba(164,72,64,0.14)', alignItems: 'center', justifyContent: 'center' },
  ini: { fontFamily: sans, fontWeight: '700', color: C.wine, letterSpacing: 0.3 },
  fondo: { flex: 1, backgroundColor: 'rgba(0,0,0,0.28)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  tarjeta: { width: '100%', maxWidth: 360, maxHeight: '88%', backgroundColor: '#ffffff', borderRadius: 28, overflow: 'hidden',
    shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 30, shadowOffset: { width: 0, height: 14 }, elevation: 12 },
  contenido: { paddingTop: 26, paddingHorizontal: 18, paddingBottom: 18, alignItems: 'center' },
  titulo: { fontFamily: sans, fontSize: 21, fontWeight: '700', color: '#1d1d1f', letterSpacing: -0.3, textAlign: 'center', marginTop: 12 },
  tituloCorreo: { fontSize: 17, alignSelf: 'stretch' },
  subtitulo: { fontFamily: sans, fontSize: 14, color: '#86868b', marginTop: 3, textAlign: 'center' },
  grupo: { alignSelf: 'stretch', backgroundColor: '#f5f5f7', borderRadius: 14, marginTop: 18, overflow: 'hidden' },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, minHeight: 46 },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#d2d2d7' },
  clave: { fontFamily: sans, fontSize: 15, color: '#86868b' },
  valor: { flex: 1, fontFamily: sans, fontSize: 15, color: '#1d1d1f', textAlign: 'right' },
  acciones: { alignSelf: 'stretch', gap: 12, marginTop: 12 },
  grupoAccion: { borderRadius: 14, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: '#d2d2d7' },
  boton: { alignSelf: 'stretch', height: 50, borderRadius: 25, backgroundColor: C.wine, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  botonTexto: { fontFamily: sans, fontSize: 17, fontWeight: '600', color: '#ffffff' },
});
