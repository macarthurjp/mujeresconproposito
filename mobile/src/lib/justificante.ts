// Elegir un justificante (PDF o imagen, ≤ 10 MB) desde la app, como en la web: foto de la galería o documento PDF.
// El PDF usa expo-document-picker, un módulo nativo: solo se ofrece si la build instalada lo incluye. Una actualización OTA
// que llega a una build anterior sigue funcionando (solo foto) en lugar de cerrarse al importar un módulo que no existe.
import { requireOptionalNativeModule } from 'expo';
import * as ImagePicker from 'expo-image-picker';
import { Alert } from 'react-native';

export type Justificante = { uri: string; mime: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp'; ext: 'pdf' | 'jpg' | 'png' | 'webp'; nombre: string; tamano: number | null };
export const MAX_JUSTIFICANTE = 10 * 1024 * 1024;

/** ¿Esta build puede elegir documentos PDF? */
export const pdfDisponible = () => !!requireOptionalNativeModule('ExpoDocumentPicker');

async function foto(): Promise<Justificante | null> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) throw new Error('Permite el acceso a tus fotos para adjuntar el justificante.');
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
  if (r.canceled || !r.assets?.[0]) return null;
  const a = r.assets[0];
  const mime = a.mimeType === 'image/png' ? 'image/png' : a.mimeType === 'image/webp' ? 'image/webp' : 'image/jpeg';
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  return { uri: a.uri, mime, ext, nombre: a.fileName ?? `justificante.${ext}`, tamano: a.fileSize ?? null };
}

async function pdf(): Promise<Justificante | null> {
  // Carga diferida: el módulo solo se evalúa cuando la build lo incluye (ver pdfDisponible).
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const DocumentPicker = require('expo-document-picker') as typeof import('expo-document-picker');
  const r = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true, multiple: false });
  if (r.canceled || !r.assets?.[0]) return null;
  const a = r.assets[0];
  if (a.mimeType && a.mimeType !== 'application/pdf' && !/\.pdf$/i.test(a.name)) throw new Error('El documento debe ser un PDF.');
  return { uri: a.uri, mime: 'application/pdf', ext: 'pdf', nombre: a.name || 'justificante.pdf', tamano: a.size ?? null };
}

/** Pregunta «Foto o PDF» (si la build admite PDF) y devuelve el archivo elegido, o null si se cancela. */
export async function elegirJustificante(): Promise<Justificante | null> {
  const origen = pdfDisponible()
    ? await new Promise<'foto' | 'pdf' | null>((res) => Alert.alert('Adjuntar justificante', 'Una foto o captura, o un documento PDF (máximo 10 MB).', [
      { text: 'Foto o captura', onPress: () => res('foto') }, { text: 'Documento PDF', onPress: () => res('pdf') }, { text: 'Cancelar', style: 'cancel', onPress: () => res(null) }],
    { cancelable: true, onDismiss: () => res(null) }))
    : 'foto';
  if (!origen) return null;
  const j = origen === 'pdf' ? await pdf() : await foto();
  if (j?.tamano != null && j.tamano > MAX_JUSTIFICANTE) throw new Error('El justificante supera los 10 MB.');
  return j;
}

/** Bytes del archivo elegido, comprobando de nuevo el tamaño (algunos orígenes no lo informan). */
export async function bytesJustificante(j: Justificante) {
  const buf = await (await fetch(j.uri)).arrayBuffer();
  if (buf.byteLength > MAX_JUSTIFICANTE) throw new Error('El justificante supera los 10 MB.');
  return buf;
}
