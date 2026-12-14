import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useNavigation } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { type ComponentRef, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { ofrecerBiometria } from '@/components/acceso-biometrico';
import { C, PALIDO, sans } from '@/constants/theme';
import { enabledProviders, sendPasswordReset, signIn, signInWithProvider } from '@/lib/admin';
import {
  biometricLabel, clearBiometricAdminCredentials, getBiometricAdminCredentials,
  getBiometricLoginAvailable, getRememberedAdminEmail, rememberSessionPassword,
  setRememberAdminSession, setRememberedAdminEmail,
} from '@/lib/app-preferences';
import { supabase } from '@/lib/supabase';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

function maskedEmail(value: string) {
  const [name, domain] = value.trim().split('@');
  if (!name || !domain) return value.trim();
  return `${name.slice(0, 1)}${'•'.repeat(Math.min(5, Math.max(2, name.length - 1)))}@${domain}`;
}

/** `titulo`/`texto`: el mismo acceso por invitación con otra presentación (p. ej. Mi Tienda Solidaria).
 *  `tienda`: acceso de colaboradores — tras entrar con contraseña ofrece activar Face ID / Touch ID (no existe la pantalla de
 *  preferencias del panel para ellos). */
export function AdminLogin({ titulo, texto, tienda }: { titulo?: string; texto?: string; tienda?: boolean } = {}) {
  const insets = useSafeAreaInsets();
  // Pantalla oscura a sangre: sin la barra de navegación clara del panel mientras no hay sesión (se restaura al entrar).
  const navigation = useNavigation();
  useLayoutEffect(() => {
    if (tienda) return;   // Mi Tienda ya se muestra sin cabecera
    navigation.setOptions({ headerShown: false });
    return () => navigation.setOptions({ headerShown: true });
  }, [navigation, tienda]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(false);
  const [bioLabel, setBioLabel] = useState('Face ID');
  const [biometricLoginAvailable, setBiometricLoginAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  // Apple/Google only when switched on in the app (OAUTH_PROVIDERS_ENABLED) and enabled in Supabase Auth.
  const [providers, setProviders] = useState<{ apple: boolean; google: boolean }>({ apple: false, google: false });

  useEffect(() => {
    let alive = true;
    void Promise.all([getRememberedAdminEmail(), getBiometricLoginAvailable(), biometricLabel()]).then(([savedEmail, available, label]) => {
      if (!alive) return;
      if (savedEmail) { setEmail(savedEmail); setRemember(true); }
      setBiometricLoginAvailable(available);
      setBioLabel(label);
    }).catch(() => {});
    void enabledProviders().then((p) => { if (alive) setProviders(p); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const run = async (action: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try { await action(); }
    catch (error) { Alert.alert('No se pudo entrar', error instanceof Error ? error.message : 'Inténtalo de nuevo.'); }
    finally { setBusy(false); }
  };

  // Tecla «Siguiente» del correo → contraseña (en iPhone SE el teclado tapa el segundo campo).
  const passRef = useRef<ComponentRef<typeof TextInput>>(null);
  const submit = () => {
    if (!email.trim() || !password) return Alert.alert('Completa los datos', 'Escribe tu correo y tu contraseña.');
    void run(async () => {
      await setRememberAdminSession(remember);
      await signIn(email, password);
      rememberSessionPassword(email, password);
      await setRememberedAdminEmail(remember ? email : null).catch(() => {});
      if (tienda) void ofrecerBiometria(email, password);
    });
  };

  const biometricSignIn = () => void run(async () => {
    let credentials;
    try {
      credentials = await getBiometricAdminCredentials();
    } catch (error) {
      if (error instanceof Error && error.message === 'cancelled') return;
      throw error;
    }
    if (!credentials) {
      await clearBiometricAdminCredentials();
      setBiometricLoginAvailable(false);
      throw new Error(tienda ? `Vuelve a entrar con tu correo: te ofreceremos activar ${bioLabel} de nuevo.` : `Vuelve a entrar con tu correo y activa ${bioLabel} en Administración → Preferencias.`);
    }
    try {
      await signIn(credentials.email, credentials.password);
      rememberSessionPassword(credentials.email, credentials.password);
    } catch (error) {
      if (error instanceof Error && error.message === 'Correo o contraseña incorrectos.') {
        await clearBiometricAdminCredentials();
        setBiometricLoginAvailable(false);
        setEmail(credentials.email);
        throw new Error(tienda ? `Tu contraseña cambió. Escríbela de nuevo y te ofreceremos activar ${bioLabel}.` : `Tu contraseña cambió. Escríbela de nuevo y vuelve a activar ${bioLabel} en Administración → Preferencias.`);
      }
      throw error;
    }
  });

  const providerSignIn = (provider: 'apple' | 'google') => void run(async () => {
    await setRememberAdminSession(remember);
    const completed = await signInWithProvider(provider);
    if (!completed) return;
    const { data } = await supabase.auth.getUser();
    await setRememberedAdminEmail(remember && data.user?.email ? data.user.email : null);
  });

  const forgotPassword = () => {
    const destination = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(destination)) {
      return Alert.alert('Escribe un correo válido', 'Introduce el correo de la cuenta y vuelve a tocar “Olvidé mi contraseña”.');
    }
    Alert.alert('Enviar enlace de recuperación', `Enviaremos el enlace a ${maskedEmail(destination)}.`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Enviar', onPress: () => void run(async () => {
        await sendPasswordReset(destination);
        Alert.alert('Revisa tu correo', `Enviamos el enlace a ${maskedEmail(destination)}. Si no aparece, revisa también la carpeta de spam.`);
      }) },
    ]);
  };

  return (
    <View style={s.root}>
      <StatusBar style="dark" />
      {/* Fondo con los colores de la web: marfil con brillos terracota, rosa y oro, difuminados como un cristal esmerilado. */}
      <LinearGradient colors={['#fbf9f7', '#f8efec', '#f3e4df']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={[s.glow, { top: '10%', left: '4%', backgroundColor: '#a44840', opacity: 0.32 }]} />
      <View style={[s.glow, { bottom: '-8%', right: '-14%', backgroundColor: '#c9a46b', width: 380, height: 380, opacity: 0.4 }]} />
      <View style={[s.glow, { bottom: '6%', left: '-22%', backgroundColor: '#e7a8a0', opacity: 0.5 }]} />
      <BlurView intensity={90} tint="light" style={StyleSheet.absoluteFill} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={[s.page, { paddingTop: insets.top + 10, paddingBottom: insets.bottom + 32 }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tienda ? 'Volver a la tienda' : 'Volver al inicio de la aplicación'}
            onPress={() => (router.canGoBack() ? router.back() : router.replace(tienda ? '/tienda' : '/(tabs)'))}
            style={({ pressed }) => [s.back, pressed && { opacity: 0.7 }]}>
            <Ionicons name="chevron-back" size={17} color={C.ink} />
            <Text style={s.backText}>{tienda ? 'Tienda' : 'Inicio'}</Text>
          </Pressable>

          <View style={s.cardWrap}>
            <BlurView intensity={50} tint="light" style={s.card}>
              <View style={s.avatar} accessible accessibilityLabel={titulo ?? 'Panel privado'}>
                <Ionicons name="person" size={66} color="rgba(164,72,64,0.42)" style={{ marginTop: 16 }} />
              </View>
              <Text style={s.title} accessibilityRole="header">{titulo ?? 'Panel privado'}</Text>

              <View style={s.field}>
                <Ionicons name="mail" size={18} color={C.wine} />
                <TextInput value={email} onChangeText={setEmail} placeholder="Correo electrónico" placeholderTextColor={PALIDO} style={s.input}
                  keyboardType="email-address" autoCapitalize="none" autoCorrect={false} spellCheck={false} autoComplete="email" textContentType="username"
                  returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => passRef.current?.focus()} accessibilityLabel="Correo electrónico" selectionColor={C.wine} />
              </View>
              <View style={s.field}>
                <Ionicons name="lock-closed" size={18} color={C.wine} />
                <TextInput ref={passRef} value={password} onChangeText={setPassword} placeholder="Contraseña" placeholderTextColor={PALIDO} style={s.input}
                  secureTextEntry={!showPassword} autoCapitalize="none" autoCorrect={false} autoComplete="password" textContentType="password"
                  onSubmitEditing={submit} returnKeyType="go" accessibilityLabel="Contraseña" selectionColor={C.wine} />
                <Pressable accessibilityRole="button" accessibilityLabel={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'} hitSlop={10} onPress={() => setShowPassword((v) => !v)}>
                  <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={19} color={C.muted} />
                </Pressable>
              </View>

              <View style={s.options}>
                <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: remember }} accessibilityLabel="Recordarme en este dispositivo" hitSlop={8}
                  onPress={() => setRemember((v) => !v)} style={s.check}>
                  <View style={[s.box, remember && s.boxOn]}>{remember ? <Ionicons name="checkmark" size={13} color="#fff" /> : null}</View>
                  <Text style={s.checkText}>Recordarme</Text>
                </Pressable>
                <Pressable accessibilityRole="button" disabled={busy} onPress={forgotPassword} hitSlop={8}>
                  <Text style={s.forgot}>¿Olvidaste tu contraseña?</Text>
                </Pressable>
              </View>

              <Pressable accessibilityRole="button" accessibilityLabel="Entrar" accessibilityState={{ busy }} disabled={busy} onPress={submit}
                style={({ pressed }) => [s.loginWrap, pressed && { opacity: 0.86, transform: [{ scale: 0.99 }] }]}>
                <LinearGradient colors={['#8f3a33', '#a44840', '#c0625a']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={s.login}>
                  {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.loginText}>ENTRAR</Text>}
                </LinearGradient>
              </Pressable>

              {biometricLoginAvailable ? <Pressable accessibilityRole="button" disabled={busy} onPress={biometricSignIn} style={({ pressed }) => [s.ghost, pressed && { opacity: 0.75 }]}>
                <Ionicons name="finger-print-outline" size={20} color={C.wine} />
                <Text style={s.ghostText}>Entrar con {bioLabel}</Text>
              </Pressable> : null}
              {(providers.apple && Platform.OS === 'ios') || providers.google ? <View style={s.divider}><View style={s.rule} /><Text style={s.or}>o continúa con</Text><View style={s.rule} /></View> : null}
              {providers.apple && Platform.OS === 'ios' ? <Pressable accessibilityRole="button" disabled={busy} onPress={() => providerSignIn('apple')} style={({ pressed }) => [s.ghost, pressed && { opacity: 0.75 }]}>
                <Ionicons name="logo-apple" size={20} color={C.ink} />
                <Text style={s.ghostText}>Continuar con Apple</Text>
              </Pressable> : null}
              {providers.google ? <Pressable accessibilityRole="button" disabled={busy} onPress={() => providerSignIn('google')} style={({ pressed }) => [s.ghost, pressed && { opacity: 0.75 }]}>
                <Ionicons name="logo-google" size={18} color="#4285F4" />
                <Text style={s.ghostText}>Continuar con Google</Text>
              </Pressable> : null}
            </BlurView>
          </View>
          <Text style={s.copy}>{texto ?? 'Acceso solo por invitación. Inicia sesión con el correo en el que recibiste tu invitación.'}</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fbf9f7' },
  glow: { position: 'absolute', width: 300, height: 300, borderRadius: 999 },
  page: { flexGrow: 1, paddingHorizontal: 22 },
  back: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, paddingLeft: 9, paddingRight: 14, paddingVertical: 8, borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.7)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(41,37,36,0.14)' },
  backText: { fontFamily: sans, color: C.ink, fontSize: 14, fontWeight: '600' },
  cardWrap: { flex: 1, justifyContent: 'center', paddingVertical: 28, width: '100%', maxWidth: 420, alignSelf: 'center' },
  card: { borderRadius: 40, overflow: 'hidden', paddingHorizontal: 30, paddingTop: 34, paddingBottom: 30, backgroundColor: 'rgba(255,255,255,0.55)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.9)' },
  avatar: { width: 112, height: 112, borderRadius: 56, alignSelf: 'center', overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(164,72,64,0.10)' },
  title: { fontFamily: sans, color: C.ink, fontSize: 22, fontWeight: '700', letterSpacing: -0.4, textAlign: 'center', marginTop: 16, marginBottom: 14 },
  field: { flexDirection: 'row', alignItems: 'center', gap: 14, borderBottomWidth: 1.2, borderBottomColor: 'rgba(41,37,36,0.28)', marginTop: 22, paddingBottom: 6 },
  input: { flex: 1, fontFamily: sans, color: C.ink, fontSize: 17, paddingVertical: 8 },
  options: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 24, gap: 10 },
  check: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  box: { width: 18, height: 18, borderRadius: 5, borderWidth: 1.4, borderColor: 'rgba(41,37,36,0.45)', backgroundColor: 'rgba(255,255,255,0.6)', alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: C.wine, borderColor: C.wine },
  checkText: { fontFamily: sans, color: C.ink, fontSize: 13.5 },
  forgot: { fontFamily: sans, color: C.wine, fontSize: 13.5, fontStyle: 'italic', fontWeight: '500' },
  loginWrap: { marginTop: 30, borderRadius: 16, overflow: 'hidden', boxShadow: '0 12px 28px rgba(164,72,64,0.28)' },
  login: { minHeight: 54, alignItems: 'center', justifyContent: 'center' },
  loginText: { fontFamily: sans, color: '#fff', fontSize: 15, fontWeight: '700', letterSpacing: 2.6 },
  ghost: { minHeight: 50, marginTop: 12, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9,
    backgroundColor: 'rgba(255,255,255,0.62)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(41,37,36,0.16)' },
  ghostText: { fontFamily: sans, color: C.ink, fontSize: 15, fontWeight: '600' },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 20, marginBottom: 4 },
  rule: { height: StyleSheet.hairlineWidth, flex: 1, backgroundColor: 'rgba(41,37,36,0.2)' },
  or: { fontFamily: sans, fontSize: 13, color: C.muted },
  copy: { fontFamily: sans, fontSize: 13, lineHeight: 19, color: C.muted, textAlign: 'center', paddingHorizontal: 24, maxWidth: 420, alignSelf: 'center' },
});
