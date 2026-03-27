// Lo que se manda: el texto con su fin de línea, en hex (con su suma de control) o con escapes, y el
// historial para recorrerlo con ↑ y ↓.

import { conSuma, type Suma } from './crc.ts';

export type Fin = 'nada' | 'lf' | 'cr' | 'crlf';

export const FINES: Record<Fin, { texto: string; bytes: string }> = {
  nada: { texto: 'Nada', bytes: '' },
  lf: { texto: 'LF', bytes: '\n' },
  cr: { texto: 'CR', bytes: '\r' },
  crlf: { texto: 'CRLF', bytes: '\r\n' },
};

/**
 * Cómo se lee lo escrito. En hex no se agrega el fin de línea: va lo que se escribe, byte por byte, y
 * al final la suma de control si se eligió una.
 */
export type Formato = 'texto' | 'escapes' | 'hex';

export const FORMATOS: Record<Formato, { texto: string; titulo: string }> = {
  texto: { texto: 'Texto', titulo: 'Se manda tal cual lo escribís, en UTF-8' },
  escapes: { texto: 'Escapes', titulo: '\\n, \\r, \\t, \\0, \\e y \\xFF se mandan como el byte que nombran; \\\\ para una barra' },
  hex: { texto: 'Hex', titulo: 'Bytes en hexadecimal: 48 6F 6C 61, 486F6C61 o 0x48,0x6F. No se agrega el fin de línea.' },
};

export type Envio = { bytes: Uint8Array; error?: undefined } | { bytes?: undefined; error: string };

const codificador = new TextEncoder();

export function armarEnvio(texto: string, fin: Fin): Uint8Array {
  return codificador.encode(texto + FINES[fin].bytes);
}

/** Arma los bytes según el formato, o dice qué está mal escrito. La suma de control va solo en hex. */
export function prepararEnvio(texto: string, fin: Fin, formato: Formato, suma: Suma = 'ninguna'): Envio {
  if (formato === 'hex') {
    const bytes = leerHex(texto);
    if (typeof bytes === 'string') return { error: bytes };
    return { bytes: bytes.length ? conSuma(suma, bytes) : bytes };
  }
  if (formato === 'escapes') return { bytes: unir(leerEscapes(texto), codificador.encode(FINES[fin].bytes)) };
  return { bytes: armarEnvio(texto, fin) };
}

const HEX = Array.from({ length: 256 }, (_, b) => b.toString(16).toUpperCase().padStart(2, '0'));

/** Los bytes como se escriben en hex: "C5 CD". */
export function textoHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => HEX[b]).join(' ');
}

/** "48 6F", "486F", "0x48, 0x6F" o "48:6F" son lo mismo. Devuelve los bytes o el problema. */
export function leerHex(texto: string): Uint8Array | string {
  const bytes: number[] = [];
  for (const crudo of texto.split(/[\s,;:\-]+/)) {
    if (!crudo) continue;
    const pedazo = crudo.replace(/^0x/i, '');
    if (!/^[0-9a-f]+$/i.test(pedazo)) return `«${crudo}» no es un número hexadecimal`;
    if (pedazo.length % 2 === 1) {
      if (pedazo.length > 1) return `«${crudo}» tiene una cantidad impar de dígitos`;
      bytes.push(Number.parseInt(pedazo, 16));
      continue;
    }
    for (let i = 0; i < pedazo.length; i += 2) bytes.push(Number.parseInt(pedazo.slice(i, i + 2), 16));
  }
  return Uint8Array.from(bytes);
}

const ESCAPES: Record<string, number> = { n: 0x0a, r: 0x0d, t: 0x09, '0': 0x00, a: 0x07, b: 0x08, e: 0x1b, f: 0x0c, v: 0x0b };

/** El texto con sus escapes. \xFF es el byte 0xFF tal cual (no la letra ÿ en UTF-8). Lo desconocido queda como está. */
export function leerEscapes(texto: string): Uint8Array {
  const partes: Uint8Array[] = [];
  let tramo = '';
  const cerrarTramo = () => {
    if (tramo) partes.push(codificador.encode(tramo));
    tramo = '';
  };
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (c !== '\\' || i + 1 >= texto.length) {
      tramo += c;
      continue;
    }
    const sig = texto[i + 1];
    if (sig === '\\') {
      tramo += '\\';
      i++;
    } else if (sig in ESCAPES) {
      cerrarTramo();
      partes.push(Uint8Array.of(ESCAPES[sig]));
      i++;
    } else if ((sig === 'x' || sig === 'X') && /^[0-9a-f]/i.test(texto[i + 2] ?? '')) {
      const digitos = /^[0-9a-f]{1,2}/i.exec(texto.slice(i + 2))![0];
      cerrarTramo();
      partes.push(Uint8Array.of(Number.parseInt(digitos, 16)));
      i += 1 + digitos.length;
    } else {
      tramo += c;
    }
  }
  cerrarTramo();
  return unir(...partes);
}

function unir(...partes: Uint8Array[]): Uint8Array {
  const total = partes.reduce((s, p) => s + p.length, 0);
  const salida = new Uint8Array(total);
  let i = 0;
  for (const p of partes) {
    salida.set(p, i);
    i += p.length;
  }
  return salida;
}

/** Como el de una terminal: ↑ va a lo anterior, ↓ vuelve, y lo que estabas escribiendo no se pierde. */
export class Historial {
  private lista: string[];
  private posicion: number;
  private borrador = '';
  private readonly maximo: number;

  constructor(lista: string[] = [], maximo = 100) {
    this.maximo = maximo;
    this.lista = lista.slice(-maximo);
    this.posicion = this.lista.length;
  }

  agregar(texto: string): void {
    if (texto && this.lista[this.lista.length - 1] !== texto) {
      this.lista.push(texto);
      if (this.lista.length > this.maximo) this.lista.shift();
    }
    this.posicion = this.lista.length;
    this.borrador = '';
  }

  /** Lo anterior, o null si ya no hay. `actual` es lo que está escrito ahora. */
  anterior(actual: string): string | null {
    if (this.posicion === 0) return null;
    if (this.posicion === this.lista.length) this.borrador = actual;
    this.posicion--;
    return this.lista[this.posicion];
  }

  siguiente(): string | null {
    if (this.posicion >= this.lista.length) return null;
    this.posicion++;
    return this.posicion === this.lista.length ? this.borrador : this.lista[this.posicion];
  }

  todos(): string[] {
    return this.lista.slice();
  }
}
