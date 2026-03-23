// El modo "Teclas": cada tecla se manda en el momento, como en una terminal. Sirve para el REPL de
// MicroPython (Ctrl+C corta, Ctrl+D reinicia, ↑ trae lo anterior, Tab completa) y para los menús que
// esperan una sola tecla.

import { FINES, type Fin } from './envio.ts';

export interface Tecla {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey?: boolean;
  isComposing?: boolean;
}

const ESPECIALES: Record<string, string> = {
  Backspace: '\b',
  Tab: '\t',
  Escape: '\x1b',
  ArrowUp: '\x1b[A',
  ArrowDown: '\x1b[B',
  ArrowRight: '\x1b[C',
  ArrowLeft: '\x1b[D',
  Home: '\x1b[H',
  End: '\x1b[F',
  Delete: '\x1b[3~',
  PageUp: '\x1b[5~',
  PageDown: '\x1b[6~',
};

const codificador = new TextEncoder();

/**
 * Los bytes de una tecla, o null si la tecla no se manda (Ctrl+V pega, Shift+Tab sale del campo, las
 * F1…F12 quedan para el navegador). Enter manda el fin de línea elegido, o CR si es "Nada".
 */
export function bytesDeTecla(t: Tecla, fin: Fin): Uint8Array | null {
  if (t.isComposing || t.metaKey) return null;
  if (t.key === 'Enter') return codificador.encode(fin === 'nada' ? '\r' : FINES[fin].bytes);
  // Shift+Tab no se manda: es la forma de salir del campo con el teclado
  if (t.key === 'Tab' && t.shiftKey) return null;
  if (t.key in ESPECIALES) return codificador.encode(ESPECIALES[t.key]);
  // AltGr (Ctrl+Alt en Windows) escribe letras como @ o #: va como texto
  const altGr = t.ctrlKey && t.altKey;
  if (t.ctrlKey && !altGr) {
    const letra = t.key.length === 1 ? t.key.toLowerCase() : '';
    if (letra === 'v') return null; // pegar: lo maneja el evento paste
    if (letra >= 'a' && letra <= 'z') return Uint8Array.of(letra.charCodeAt(0) - 0x60);
    if (letra === '[') return Uint8Array.of(0x1b);
    return null;
  }
  if (t.key.length === 1 || (t.key.length === 2 && t.key.codePointAt(0)! > 0xffff)) return codificador.encode(t.key);
  return null;
}

/** Lo pegado en modo Teclas: los saltos de línea se mandan como el fin elegido (o CR). */
export function bytesDePegado(texto: string, fin: Fin): Uint8Array {
  const salto = fin === 'nada' ? '\r' : FINES[fin].bytes;
  return codificador.encode(texto.replace(/\r\n|\r|\n/g, salto));
}
