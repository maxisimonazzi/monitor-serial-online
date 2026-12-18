// Cómo se escriben horas, tamaños y bytes en pantalla. Los números siguen al idioma (1.234,5 o 1,234.5).

import { formatoNumero } from '../idiomas/index.ts';

const dos = (n: number) => String(n).padStart(2, '0');
const tres = (n: number) => String(n).padStart(3, '0');

const enteros = formatoNumero({ maximumFractionDigits: 0 });
const unDecimal = formatoNumero({ minimumFractionDigits: 1, maximumFractionDigits: 1 });
const milesimas = formatoNumero({ minimumFractionDigits: 3, maximumFractionDigits: 3, useGrouping: false });

/** Hora local con milésimas: 14:03:21.005 */
export function horaReloj(t: number): string {
  const d = new Date(t);
  return `${dos(d.getHours())}:${dos(d.getMinutes())}:${dos(d.getSeconds())}.${tres(d.getMilliseconds())}`;
}

/** La hora sin milésimas, para cuando no hay lugar (en el celular): 14:03:21 */
export function horaCorta(t: number): string {
  const d = new Date(t);
  return `${dos(d.getHours())}:${dos(d.getMinutes())}:${dos(d.getSeconds())}`;
}

/** "14:03", "14:03:21" o "14:03:21.5" a milisegundos desde la medianoche; NaN si no es una hora. */
export function leerHora(texto: string): number {
  const m = /^\s*(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,3}))?)?\s*$/.exec(texto);
  if (!m) return NaN;
  const [h, min, s] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
  if (h > 23 || min > 59 || s > 59) return NaN;
  return ((h * 60 + min) * 60 + s) * 1000 + Number((m[4] ?? '').padEnd(3, '0'));
}

const DIA = 24 * 60 * 60 * 1000;

/**
 * El momento de una hora del día en lo que se guardó (de `desde` a `hasta`): el día de lo primero que
 * llegó o, si la sesión pasó la medianoche y esa hora ya había pasado, el día siguiente.
 */
export function momentoDeHora(msDelDia: number, desde: number, hasta: number): number {
  const d = new Date(desde);
  let momento = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() + msDelDia;
  while (momento < desde && momento + DIA <= hasta) momento += DIA;
  return momento;
}

/** Tiempo desde la línea anterior, en segundos con milésimas: +0,501 (+0.501 en inglés) */
export function horaDelta(ms: number): string {
  return `+${milesimas(Math.max(0, Math.round(ms)) / 1000)}`;
}

export function entero(n: number): string {
  return enteros(n);
}

const hastaUnDecimal = formatoNumero({ maximumFractionDigits: 1 });

/** Un tiempo para leer de un vistazo: 500 ms, 1,5 s, 2 min 30 s */
export function duracion(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 59_950) return `${hastaUnDecimal(ms / 1000)} s`;
  const segundos = Math.round(ms / 1000);
  const min = Math.floor(segundos / 60);
  const resto = segundos % 60;
  return resto ? `${min} min ${resto} s` : `${min} min`;
}

/** 36 B, 48,2 kB, 1,3 MB (múltiplos de 1000, como los muestra el sistema) */
export function tamano(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1e6) return `${unDecimal(bytes / 1e3)} kB`;
  if (bytes < 1e9) return `${unDecimal(bytes / 1e6)} MB`;
  return `${unDecimal(bytes / 1e9)} GB`;
}

const HEX = Array.from({ length: 256 }, (_, b) => b.toString(16).toUpperCase().padStart(2, '0'));
const BIN = Array.from({ length: 256 }, (_, b) => b.toString(2).padStart(8, '0'));

/** Una fila de la vista hex: los bytes separados por espacio (con un espacio más a la mitad) y su ASCII. */
export function filaHex(bytes: Uint8Array, porFila: number, separar = true): { hex: string; ascii: string } {
  let hex = '';
  let ascii = '';
  for (let i = 0; i < bytes.length; i++) {
    // Un espacio de más en la mitad, salvo que no haya lugar (en un celular)
    if (i > 0) hex += separar && i === porFila / 2 ? '  ' : ' ';
    const b = bytes[i];
    hex += HEX[b];
    ascii += b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '·';
  }
  return { hex, ascii };
}

/** Una fila de la vista binaria: cada byte en sus 8 bits (el más significativo primero) y como letra. */
export function filaBin(bytes: Uint8Array): { bits: string; ascii: string } {
  let bits = '';
  let ascii = '';
  for (let i = 0; i < bytes.length; i++) {
    if (i > 0) bits += ' ';
    const b = bytes[i];
    bits += BIN[b];
    ascii += b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '·';
  }
  return { bits, ascii };
}

/** Posición en el flujo recibido, en hex de al menos 6 cifras */
export function posicionHex(n: number): string {
  return n.toString(16).toUpperCase().padStart(6, '0');
}

/** Nombre de archivo con fecha y hora: monitor-serie-2026-03-16_22-05-41.txt */
export function nombreArchivo(prefijo: string, extension: string, t = Date.now()): string {
  const d = new Date(t);
  const fecha = `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
  const hora = `${dos(d.getHours())}-${dos(d.getMinutes())}-${dos(d.getSeconds())}`;
  return `${prefijo}-${fecha}_${hora}.${extension}`;
}
