/** Evita que la última palabra de un párrafo quede sola en su línea («viuda»): une las dos últimas palabras
 *  con un espacio no separable. Se aplica a cada párrafo; palabras muy largas no se unen para no forzar desbordes. */
export function sinViuda(texto: string) {
  return texto.split('\n').map((p) => p.replace(/ (\S{1,14})(\s*)$/, ' $1$2')).join('\n');
}
