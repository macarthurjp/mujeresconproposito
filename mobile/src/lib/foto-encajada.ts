export type Medida = { width: number; height: number };

/** Espacio libre a la izquierda y arriba de una foto mostrada entera («contain») y centrada en su marco. null si falta alguna medida. */
export function margenFoto(marco: Medida | null, foto: Medida | null): { x: number; y: number } | null {
  if (!marco || !foto || !(marco.width > 0 && marco.height > 0 && foto.width > 0 && foto.height > 0)) return null;
  const escala = Math.min(marco.width / foto.width, marco.height / foto.height);
  return { x: (marco.width - foto.width * escala) / 2, y: (marco.height - foto.height * escala) / 2 };
}
