// Cómo se cortan y se leen las tramas: lo que elige el usuario (y guardan los perfiles), y lo que eso
// significa para el registro y la vista.
//
// Por silencio, el corte se hace cuando la línea queda callada un rato. Lo automático son 3,5 caracteres
// (lo que pide Modbus), pero por USB los bytes llegan de a tandas: un adaptador puede entregar una trama
// en dos pedazos separados por varios milisegundos. Por eso hay un mínimo, más alto con Modbus, que
// igual corta apenas la trama está entera (el CRC dice dónde termina).

import type { LeerComo, Orden } from './numeros.ts';
import type { Opciones } from './puerto.ts';
import type { Corte } from './registro.ts';
import type { Derecha } from './vista-consola.ts';

export type ModoTramas = 'lineas' | 'terminal' | 'silencio' | 'largo' | 'modbus' | 'nmea';

export const MODOS_TRAMAS: { valor: ModoTramas; texto: string; titulo: string }[] = [
  { valor: 'lineas', texto: 'Líneas', titulo: 'Texto: corta en cada fin de línea (LF, CR LF o CR)' },
  {
    valor: 'terminal',
    texto: 'Terminal',
    titulo: 'Texto como en una terminal: el CR solo vuelve al principio del renglón, así las barras de progreso y los valores que se reescriben quedan en una sola línea',
  },
  { valor: 'silencio', texto: 'Por silencio', titulo: 'Datos binarios: corta cuando la línea queda callada un rato' },
  { valor: 'largo', texto: 'Largo fijo', titulo: 'Datos binarios: corta cada tantos bytes' },
  { valor: 'modbus', texto: 'Modbus RTU', titulo: 'Corta en cada trama, revisa el CRC y dice qué pide o contesta cada una' },
  { valor: 'nmea', texto: 'NMEA (GPS)', titulo: 'Líneas de un GPS: revisa el checksum, resalta el tipo y muestra la posición' },
];

export interface Tramas {
  modo: ModoTramas;
  /** Silencio que corta, en milisegundos; 0 es automático. */
  silencio: number;
  /** Bytes de cada trama, cortando por largo. */
  largo: number;
  /** Qué muestra la columna de la derecha en hex. */
  leer: Derecha;
  /** El orden de los bytes de los números: little endian (Arduino, ESP32, STM32) o big endian (Modbus). */
  orden: Orden;
}

export const TRAMAS_INICIALES: Tramas = { modo: 'lineas', silencio: 0, largo: 16, leer: 'ascii', orden: 'le' };

export const LIMITES_TRAMAS = { silencio: 10_000, largo: 4096 };

/** Lo mínimo del silencio automático: por USB, menos que esto parte las tramas. */
const MINIMO = { silencio: 5, modbus: 20 };

/** Bits de cada carácter en la línea: el de inicio, los de datos, el de paridad y los de parada. */
export function bitsPorCaracter(op: Opciones): number {
  return 1 + op.datos + (op.paridad === 'none' ? 0 : 1) + op.parada;
}

/** Lo que tarda un byte en pasar por la línea, en milisegundos. */
export function msPorByte(op: Opciones): number {
  return (bitsPorCaracter(op) * 1000) / op.baudios;
}

/** 3,5 caracteres a la velocidad del puerto, en milisegundos. */
export function tresYMedio(op: Opciones): number {
  return 3.5 * msPorByte(op);
}

export function silencioAutomatico(modo: ModoTramas, op: Opciones): number {
  return Math.max(modo === 'modbus' ? MINIMO.modbus : MINIMO.silencio, tresYMedio(op));
}

export function silencioDe(t: Tramas, op: Opciones): number {
  return t.silencio > 0 ? t.silencio : silencioAutomatico(t.modo, op);
}

/** Cómo tiene que cortar el registro (en Terminal se corta igual que en líneas: cambia cómo se muestra). */
export function corteDe(t: Tramas, op: Opciones): Corte {
  const tipo = t.modo === 'silencio' || t.modo === 'largo' || t.modo === 'modbus' ? t.modo : 'linea';
  return { tipo, silencio: silencioDe(t, op), largo: t.largo, msPorByte: msPorByte(op) };
}

/** Lo que muestra la columna de la derecha: lo de Modbus solo con Modbus. */
export function derechaDe(t: Tramas): Derecha {
  return t.leer === 'modbus' && t.modo !== 'modbus' ? 'ascii' : t.leer;
}

/** Las opciones de "Leer como" que tienen sentido con este modo. */
export function lecturasDe(modo: ModoTramas, lecturas: { valor: LeerComo; texto: string; titulo: string }[]) {
  const lista: { valor: Derecha; texto: string; titulo: string }[] = [...lecturas];
  if (modo === 'modbus') lista.unshift({ valor: 'modbus', texto: 'Trama Modbus', titulo: 'Qué pide o contesta cada trama, y si el CRC está bien' });
  return lista;
}
