// La columna de la derecha de la vista hex: los bytes de cada fila leídos como texto (ASCII) o como
// números enteros o de coma flotante, en el orden de bytes que use la placa. Cada número ocupa siempre
// el mismo ancho, así las tramas iguales quedan en columna.

import { formatoNumero, t } from '../idiomas/index.ts';

export type LeerComo = 'ascii' | 'u8' | 'i8' | 'u16' | 'i16' | 'u32' | 'i32' | 'f32';
export type Orden = 'le' | 'be';

/** Una forma de leer, con su nombre y su ayuda del diccionario (se leen al usarlos: siguen al idioma). */
const opcion = (valor: LeerComo) => ({
  valor,
  get texto() { return t.numeros.lecturas[valor].texto; },
  get titulo() { return t.numeros.lecturas[valor].titulo; },
});

export const LECTURAS: { valor: LeerComo; texto: string; titulo: string }[] = [
  opcion('ascii'),
  opcion('u8'),
  opcion('i8'),
  opcion('u16'),
  opcion('i16'),
  opcion('u32'),
  opcion('i32'),
  opcion('f32'),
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

/** Un número con un decimal en el idioma elegido (0,0 o 0.0): de ahí sale la coma decimal. */
const conDecimal = formatoNumero({ minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false });

/** Un float32 en pocas letras: hasta 6 cifras, y en notación científica si es muy grande o muy chico. */
export function flotante(v: number): string {
  if (Number.isNaN(v)) return 'NaN';
  if (!Number.isFinite(v)) return v > 0 ? '∞' : '-∞';
  if (v === 0) return '0';
  const a = Math.abs(v);
  const s = a >= 0.01 && a < 1e7 ? String(Number(v.toPrecision(6))) : v.toExponential(3).replace(/\.?0+e/, 'e');
  // La coma decimal del idioma: 23,5 en castellano, 23.5 en inglés
  return s.replace('.', conDecimal(0).charAt(1));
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
