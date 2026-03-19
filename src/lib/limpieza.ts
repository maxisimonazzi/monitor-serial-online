// De bytes a texto para la consola: se decodifica en UTF-8 y se sacan las cosas que no se ven.
//
// - Los códigos de color de la terminal (ESC [ … m, los que manda ESP-IDF) se quitan.
//   En la etapa 2 se van a traducir a los colores de la paleta.
// - Las tabulaciones se pasan a espacios, hasta la próxima columna múltiplo de 8.
// - Los demás caracteres de control se muestran con su símbolo (␀, ␇, ␛…), para que se note que llegaron.

const decodificador = new TextDecoder('utf-8');

// Secuencias de escape: CSI completa o cortada al final, OSC completa o cortada, y las de dos o tres bytes.
const ESCAPES = /\x1b(?:\[[0-?]*[ -/]*(?:[@-~]|$)|\][^\x07\x1b]*(?:\x07|\x1b\\|$)|[ -/]*[0-~]|$)/g;
const CONTROLES = /[\x00-\x1f\x7f]/;

/** Cuántos bytes del final son el fin de línea (CR, LF o CR LF). */
export function largoDelFin(bytes: Uint8Array): number {
  const n = bytes.length;
  if (n === 0) return 0;
  if (bytes[n - 1] === 0x0a) return n > 1 && bytes[n - 2] === 0x0d ? 2 : 1;
  return bytes[n - 1] === 0x0d ? 1 : 0;
}

/** El texto que se ve de una línea: sin el fin de línea, sin escapes y con los controles a la vista. */
export function textoVisible(bytes: Uint8Array): string {
  const cuerpo = bytes.subarray(0, bytes.length - largoDelFin(bytes));
  return limpiar(decodificador.decode(cuerpo));
}

export function limpiar(texto: string): string {
  let s = texto.includes('\x1b') ? texto.replace(ESCAPES, '') : texto;
  if (!CONTROLES.test(s)) return s;
  let salida = '';
  let columna = 0;
  let desde = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0x20 && c !== 0x7f) continue;
    salida += s.slice(desde, i);
    columna += i - desde;
    if (c === 0x09) {
      const espacios = 8 - (columna % 8);
      salida += ' '.repeat(espacios);
      columna += espacios;
    } else {
      salida += String.fromCharCode(c === 0x7f ? 0x2421 : 0x2400 + c);
      columna += 1;
    }
    desde = i + 1;
  }
  s = salida + s.slice(desde);
  return s;
}
