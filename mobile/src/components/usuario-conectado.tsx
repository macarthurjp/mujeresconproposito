import { Image } from 'expo-image';
import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { CuentaAcceso } from '@/components/acceso-biometrico';
import { Fila, m } from '@/components/mi-tienda-ui';
import { SheetHeader } from '@/components/sheet-header';
import { SheetModal } from '@/components/sheet-modal';
import { C, sans } from '@/constants/theme';
import type { Access } from '@/lib/admin';
import { supabase } from '@/lib/supabase';

type Tienda = { nombre_comercial?: string; contacto_nombre?: string | null; logo_url?: string | null };

const iniciales = (t: string) => t.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') || '·';

/** Datos de la tienda de esta cuenta; null si no gestiona ninguna o no se pudieron leer. */
async function leerTienda(): Promise<Tienda | null> {
  try { const r = await supabase.rpc('tienda_portal_perfil'); return r.error ? null : ((r.data as Tienda | null) ?? null); } catch { return null; }
}

/** Arriba a la derecha: quién está conectado. 2026-12-15 (petición de la propietaria): solo el círculo —el nombre y el correo no
 *  cabían y salían cortados— y, al tocarlo, la hoja «Tu cuenta» con los datos completos y las acciones de la cuenta.
 *  Colaborador (`tienda`): su tienda, la persona de contacto y el acceso a su perfil. Administración: su nombre y su correo.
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
  const sub = datos ? (datos.contacto_nombre ?? '').trim() || persona : access.roleName ?? '';
  const cerrar = () => setAbierta(false);
  const circulo = (grande?: boolean) => (
    <View style={[s.avatar, grande && s.avatarGrande]}>
      {datos?.logo_url ? <Image source={{ uri: datos.logo_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
        : <Text style={[s.ini, grande && s.iniGrande]} maxFontSizeMultiplier={1.1}>{iniciales(nombre)}</Text>}
    </View>
  );

  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`Tu cuenta: ${nombre}`} accessibilityHint="Muestra tus datos y las opciones de la cuenta" hitSlop={8}
        onPress={() => { setAbierta(true); if (tienda) void leerTienda().then(setDatos); }} style={({ pressed }) => pressed && { opacity: 0.6 }}>
        {circulo()}
      </Pressable>
      <SheetModal visible={abierta} onRequestClose={cerrar}>
        <View style={s.hoja}>
          <SheetHeader title="Tu cuenta" onClose={cerrar} />
          <ScrollView contentContainerStyle={m.page}>
            <View style={s.perfil}>
              {circulo(true)}
              {/* Sin nombre guardado se ve el correo: más pequeño y en una línea, para que quepa entero. */}
              {nombre === access.email ? <Text style={[s.nombre, s.nombreCorreo]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} accessibilityRole="header">{nombre}</Text>
                : <Text style={s.nombre} accessibilityRole="header">{nombre}</Text>}
              {sub && sub !== nombre ? <Text style={s.sub}>{sub}</Text> : null}
              {access.email !== nombre ? <Text style={s.sub} selectable>{access.email}</Text> : null}
            </View>
            {datos ? <View style={m.group}>
              <Fila icon="person-circle-outline" titulo="Perfil y acuerdo" sub="Datos comerciales, de pago y acceso" onPress={() => { cerrar(); router.push('/mi-tienda/perfil' as Href); }} />
            </View> : null}
            <CuentaAcceso email={access.email} modo={!tienda ? 'administracion' : datos ? 'tienda' : 'cambiar'} alSalir={cerrar} />
          </ScrollView>
        </View>
      </SheetModal>
    </>
  );
}

const s = StyleSheet.create({
  avatar: { width: 36, height: 36, borderRadius: 18, overflow: 'hidden', backgroundColor: 'rgba(164,72,64,0.12)', alignItems: 'center', justifyContent: 'center' },
  avatarGrande: { width: 76, height: 76, borderRadius: 38, marginBottom: 10 },
  ini: { fontFamily: sans, fontSize: 13, fontWeight: '700', color: C.wine },
  iniGrande: { fontSize: 26 },
  hoja: { flex: 1, backgroundColor: C.bg },
  perfil: { alignItems: 'center', paddingVertical: 14 },
  nombre: { fontFamily: sans, fontSize: 22, fontWeight: '700', color: C.ink, textAlign: 'center', letterSpacing: -0.2 },
  nombreCorreo: { fontSize: 17, alignSelf: 'stretch' },
  sub: { fontFamily: sans, fontSize: 15, color: C.muted, textAlign: 'center', marginTop: 3 },
});
