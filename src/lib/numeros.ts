// La columna de la derecha de la vista hex: los bytes de cada fila leídos como texto (ASCII) o como
// números enteros o de coma flotante, en el orden de bytes que use la placa. Cada número ocupa siempre
// el mismo ancho, así las tramas iguales quedan en columna.

export type LeerComo = 'ascii' | 'u8' | 'i8' | 'u16' | 'i16' | 'u32' | 'i32' | 'f32';
export type Orden = 'le' | 'be';

export const LECTURAS: { valor: LeerComo; texto: string; titulo: string }[] = [
  { valor: 'ascii', texto: 'ASCII', titulo: 'Cada byte como letra; los que no se ven, como un punto' },
  { valor: 'u8', texto: 'uint8', titulo: 'Cada byte como número de 0 a 255' },
  { valor: 'i8', texto: 'int8', titulo: 'Cada byte como número de -128 a 127' },
  { valor: 'u16', texto: 'uint16', titulo: 'De a 2 bytes, de 0 a 65535' },
  { valor: 'i16', texto: 'int16', titulo: 'De a 2 bytes, de -32768 a 32767' },
  { valor: 'u32', texto: 'uint32', titulo: 'De a 4 bytes, sin signo' },
  { valor: 'i32', texto: 'int32', titulo: 'De a 4 bytes, con signo' },
  { valor: 'f32', texto: 'float32', titulo: 'De a 4 bytes, coma flotante (el float de Arduino)' },
];

/** Bytes de cada número. */
export const TAMANO: Record<LeerComo, number> = { ascii: 1, u8: 1, i8: 1, u16: 2, i16: 2, u32: 4, i32: 4, f32: 4 };

/** Letras que ocupa cada número en su columna (el más largo de su tipo). */
const ANCHO: Record<LeerComo, number> = { ascii: 1, u8: 3, i8: 4, u16: 5, i16: 6, u32: 10, i32: 11, f32: 10 };

/** Letras que ocupa la columna con `porFila` bytes por fila. */
export function anchoColumna(como: LeerComo, porFila: number): number {
  if (como === 'ascii') return porFila;
  const cuantos = Math.floor(porFila / TAMANO[como]);
  return cuantos * (ANCHO[como] + 1) - 1;
}

/** Un float32 en pocas letras: hasta 6 cifras, y en notación científica si es muy grande o muy chico. */
export function flotante(v: number): string {
  if (Number.isNaN(v)) return 'NaN';
  if (!Number.isFinite(v)) return v > 0 ? '∞' : '-∞';
  if (v === 0) return '0';
  const a = Math.abs(v);
  const s = a >= 0.01 && a < 1e7 ? String(Number(v.toPrecision(6))) : v.toExponential(3).replace(/\.?0+e/, 'e');
  return s.replace('.', ',');
}

/**
 * Los bytes como números, cada uno alineado a la derecha en su ancho. Si sobran bytes que no llegan a
 * un número entero (3 bytes leídos de a 2), el que sobra no se muestra.
 */
export function numeros(bytes: Uint8Array, como: Exclude<LeerComo, 'ascii'>, orden: Orden): string {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const le = orden === 'le';
  const tam = TAMANO[como];
  const ancho = ANCHO[como];
  let s = '';
  for (let i = 0; i + tam <= bytes.length; i += tam) {
    let texto: string;
    switch (como) {
      case 'u8':
        texto = String(dv.getUint8(i));
        break;
      case 'i8':
        texto = String(dv.getInt8(i));
        break;
      case 'u16':
        texto = String(dv.getUint16(i, le));
        break;
      case 'i16':
        texto = String(dv.getInt16(i, le));
        break;
      case 'u32':
        texto = String(dv.getUint32(i, le));
        break;
      case 'i32':
        texto = String(dv.getInt32(i, le));
        break;
      default:
        texto = flotante(dv.getFloat32(i, le));
    }
    if (i) s += ' ';
    s += texto.padStart(ancho);
  }
  return s;
}
