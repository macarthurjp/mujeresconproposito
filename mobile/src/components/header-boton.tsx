import { Pressable, Text } from 'react-native';
import { C, sans } from '@/constants/theme';

/**
 * Botón de texto de la barra superior (Borrar, Cancelar, Guardar…) con el mismo formato que «Atrás»:
 * texto oscuro de 17 pt, 40 pt de alto y margen lateral, para que la cápsula de iOS tenga la misma forma.
 * `fuerte` marca la acción principal (Guardar, Subir) en seminegrita, como en iOS.
 */
export function HeaderBoton({ label, onPress, disabled, fuerte, accessibilityLabel }: {
  label: string; onPress: () => void; disabled?: boolean; fuerte?: boolean; accessibilityLabel?: string;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} accessibilityState={{ disabled: !!disabled }}
      hitSlop={10} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [{ height: 40, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' }, (pressed || disabled) && { opacity: disabled ? 0.45 : 0.6 }]}>
      <Text style={{ fontFamily: sans, fontSize: 17, color: C.ink, fontWeight: fuerte ? '600' : '400' }} maxFontSizeMultiplier={1.2} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}
