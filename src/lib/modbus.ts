// Modbus RTU: dónde termina una trama, si su CRC está bien, qué dice y cómo se arma un pedido.
//
// Una trama RTU es: el esclavo (1 byte), la función (1 byte), los datos y el CRC-16 (2 bytes, primero el
// bajo). Entre trama y trama la línea queda callada 3,5 caracteres, pero por USB los bytes llegan de a
// tandas y ese silencio no siempre se ve: por eso también se usa el largo que corresponde a cada función.
// Solo RTU: Modbus ASCII (el de ':' y LRC) no está.

import { conSuma, valorSuma } from './crc.ts';

/** Ninguna trama RTU mide más que esto. */
export const MAX_TRAMA = 256;

export const FUNCIONES: Record<number, string> = {
  1: 'leer bobinas',
  2: 'leer entradas',
  3: 'leer registros',
  4: 'leer registros de entrada',
  5: 'escribir una bobina',
  6: 'escribir un registro',
  7: 'leer el estado',
  8: 'diagnóstico',
  11: 'contador de eventos',
  12: 'registro de eventos',
  15: 'escribir bobinas',
  16: 'escribir registros',
  17: 'identificarse',
  20: 'leer un archivo',
  21: 'escribir un archivo',
  22: 'escribir con máscara',
  23: 'leer y escribir registros',
  24: 'leer la cola',
};

const EXCEPCIONES: Record<number, string> = {
  1: 'función que no tiene',
  2: 'dirección fuera de rango',
  3: 'valor no válido',
  4: 'falla del esclavo',
  5: 'lo recibió, va a tardar',
  6: 'está ocupado',
  8: 'error de paridad en la memoria',
  10: 'la pasarela no encuentra el camino',
  11: 'el equipo detrás de la pasarela no contesta',
};

/** Lo que mide una trama: fijo, o lo que diga su byte de cantidad (en `cuenta`) más `mas`. */
type Largo = number | { cuenta: number; mas: number } | { cuenta16: number; mas: number };

/** Pedido y respuesta de cada función. */
const LARGOS: Record<number, [Largo, Largo]> = {
  1: [8, { cuenta: 2, mas: 5 }],
  2: [8, { cuenta: 2, mas: 5 }],
  3: [8, { cuenta: 2, mas: 5 }],
  4: [8, { cuenta: 2, mas: 5 }],
  5: [8, 8],
  6: [8, 8],
  7: [4, 5],
  8: [8, 8],
  11: [4, 8],
  12: [4, { cuenta: 2, mas: 5 }],
  15: [{ cuenta: 6, mas: 9 }, 8],
  16: [{ cuenta: 6, mas: 9 }, 8],
  17: [4, { cuenta: 2, mas: 5 }],
  20: [{ cuenta: 2, mas: 5 }, { cuenta: 2, mas: 5 }],
  21: [{ cuenta: 2, mas: 5 }, { cuenta: 2, mas: 5 }],
  22: [10, 10],
  23: [{ cuenta: 10, mas: 13 }, { cuenta: 2, mas: 5 }],
  24: [6, { cuenta16: 2, mas: 6 }],
};

function medir(l: Largo, b: Uint8Array): number {
  if (typeof l === 'number') return l;
  if ('cuenta' in l) return b.length > l.cuenta ? b[l.cuenta] + l.mas : 0;
  return b.length > l.cuenta16 + 1 ? ((b[l.cuenta16] << 8) | b[l.cuenta16 + 1]) + l.mas : 0;
}

/**
 * Cuánto mediría la trama que empieza con estos bytes, como pedido y como respuesta (0 si no puede ser
 * eso o si todavía faltan bytes para saberlo). null si la función no se conoce.
 */
export function largosDe(b: Uint8Array): { pedido: number; respuesta: number } | null {
  if (b.length < 2) return { pedido: 0, respuesta: 0 };
  const f = b[1];
  // Una respuesta de error: la función con el bit alto prendido y el código
  if (f & 0x80) return { pedido: 0, respuesta: 5 };
  const l = LARGOS[f];
  if (!l) return null;
  return { pedido: medir(l[0], b), respuesta: medir(l[1], b) };
}

/** Los dos bytes de CRC que lleva al final una trama con estos bytes (sin el CRC). */
export function crcDe(b: Uint8Array): [number, number] {
  const c = valorSuma('crc16-modbus', b);
  return [c & 0xff, c >>> 8];
}

/** Los dos últimos bytes son el CRC de los demás. */
export function crcBien(b: Uint8Array): boolean {
  const n = b.length;
  if (n < 3) return false;
  return valorSuma('crc16-modbus', b.subarray(0, n - 2)) === (b[n - 2] | (b[n - 1] << 8));
}

/** Los bytes son una trama entera de una función conocida y con el CRC bien. */
export function esTrama(b: Uint8Array): boolean {
  const l = largosDe(b);
  return !!l && (b.length === l.pedido || b.length === l.respuesta) && crcBien(b);
}

/** Si en la posición `i` empieza una trama válida, cuánto mide; si no, 0. */
function tramaEn(b: Uint8Array, i: number): number {
  const resto = b.subarray(i);
  const l = largosDe(resto);
  if (!l) return 0;
  for (const largo of [l.pedido, l.respuesta]) {
    if (largo >= 4 && largo <= resto.length && crcBien(resto.subarray(0, largo))) return largo;
  }
  return 0;
}

/**
 * Parte en tramas lo que llegó junto: devuelve el largo de cada pedazo, en orden. Los bytes que no
 * forman una trama válida (ruido, una trama con el CRC mal) quedan en un pedazo aparte.
 */
export function partirTramas(b: Uint8Array): number[] {
  const partes: number[] = [];
  let basura = 0;
  let i = 0;
  while (i < b.length) {
    const largo = tramaEn(b, i);
    if (largo) {
      if (basura) partes.push(basura);
      basura = 0;
      partes.push(largo);
      i += largo;
    } else {
      basura++;
      i++;
    }
  }
  if (basura) partes.push(basura);
  return partes;
}

// ---------- Qué dice una trama ----------

export type Clase = 'pedido' | 'respuesta' | 'excepcion';

export interface Trama {
  esclavo: number;
  funcion: number;
  /** null si el largo no corresponde a la función (o la función no se conoce). */
  clase: Clase | null;
  crcBien: boolean;
  /** En los pedidos de lectura y escritura: el primer registro (o bobina) y cuántos. -1 si no va. */
  desde: number;
  cantidad: number;
  texto: string;
}

const hex2 = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');
const palabra = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];

function registros(b: Uint8Array, desde: number, cuantos: number): string {
  const valores: number[] = [];
  for (let i = 0; i < cuantos && desde + 2 * i + 1 < b.length; i++) valores.push(palabra(b, desde + 2 * i));
  return valores.join(' ');
}

/** Los bits de las bobinas en orden (la 0 es el bit bajo del primer byte), de a ocho. */
function bits(b: Uint8Array, desde: number, bytes: number, cuantos: number): string {
  let s = '';
  for (let i = 0; i < cuantos && i < bytes * 8; i++) {
    if (i && i % 8 === 0) s += ' ';
    s += (b[desde + (i >> 3)] >> (i & 7)) & 1;
  }
  return s;
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/**
 * Lee una trama. Con `anterior` (la trama de antes), una respuesta dice a qué registros corresponde y
 * se distinguen las que miden lo mismo que su pedido (las de 05 y 06 repiten el pedido).
 */
export function decodificar(b: Uint8Array, anterior: Trama | null = null): Trama {
  const n = b.length;
  const esclavo = b[0] ?? 0;
  const funcion = b[1] ?? 0;
  const t: Trama = { esclavo, funcion, clase: null, crcBien: crcBien(b), desde: -1, cantidad: -1, texto: '' };
  if (n < 4) {
    t.texto = `Muy corta para ser una trama (${plural(n, 'byte', 'bytes')})`;
    return t;
  }
  const quien = esclavo === 0 ? 'A todos' : `Esclavo ${esclavo}`;
  const nombre = FUNCIONES[funcion & 0x7f] ?? `función ${funcion & 0x7f}`;
  const l = largosDe(b);

  if (funcion & 0x80) {
    t.clase = n === 5 ? 'excepcion' : null;
    t.texto = `${quien}: error ${hex2(b[2])}, ${EXCEPCIONES[b[2]] ?? 'código que no conozco'} (${nombre})`;
  } else if (!l) {
    t.texto = `${quien}: función ${funcion}, no la conozco`;
  } else {
    const comoPedido = n === l.pedido;
    const comoRespuesta = n === l.respuesta;
    const esSuRespuesta = anterior?.clase === 'pedido' && anterior.esclavo === esclavo && anterior.funcion === funcion;
    if (comoPedido && comoRespuesta) t.clase = esSuRespuesta ? 'respuesta' : 'pedido';
    else t.clase = comoPedido ? 'pedido' : comoRespuesta ? 'respuesta' : null;
    const previo = esSuRespuesta && t.clase === 'respuesta' ? anterior : null;
    t.texto = `${quien}: ${t.clase ? describir(b, t, previo) : `${nombre}, pero con ${plural(n, 'byte', 'bytes')} no cierra`}`;
  }
  if (!t.crcBien) {
    const [bajo, alto] = crcDe(b.subarray(0, n - 2));
    t.texto += ` · CRC mal, tendría que ser ${hex2(bajo)} ${hex2(alto)}`;
  }
  return t;
}

function describir(b: Uint8Array, t: Trama, previo: Trama | null): string {
  const f = t.funcion;
  const pedido = t.clase === 'pedido';
  const rango = (desde: number, cuantos: number) => (cuantos === 1 ? `${desde}` : `${desde} a ${desde + cuantos - 1}`);
  switch (f) {
    case 1:
    case 2:
    case 3:
    case 4: {
      const que = f === 1 ? ['bobina', 'bobinas'] : f === 2 ? ['entrada', 'entradas'] : f === 3 ? ['registro', 'registros'] : ['registro de entrada', 'registros de entrada'];
      if (pedido) {
        t.desde = palabra(b, 2);
        t.cantidad = palabra(b, 4);
        return `leer ${plural(t.cantidad, que[0], que[1])} desde ${t.desde}`;
      }
      const bytes = b[2];
      if (f <= 2) {
        const cuantos = previo ? previo.cantidad : bytes * 8;
        return `${que[1]}${previo ? ` ${rango(previo.desde, cuantos)}` : ''}: ${bits(b, 3, bytes, cuantos)}`;
      }
      const cuantos = bytes >> 1;
      if (previo) return `${cuantos === 1 ? que[0] : que[1]} ${rango(previo.desde, cuantos)}: ${registros(b, 3, cuantos)}`;
      return `${plural(cuantos, que[0], que[1])}: ${registros(b, 3, cuantos)}`;
    }
    case 5: {
      const v = palabra(b, 4);
      const estado = v === 0xff00 ? 'prendida' : v === 0 ? 'apagada' : `con ${hex2(v >> 8)}${hex2(v & 0xff)}, que no vale`;
      t.desde = palabra(b, 2);
      t.cantidad = 1;
      return `${pedido ? 'poner' : 'puso'} la bobina ${t.desde} ${estado}`;
    }
    case 6:
      t.desde = palabra(b, 2);
      t.cantidad = 1;
      return `${pedido ? 'escribir' : 'escribió'} ${palabra(b, 4)} en el registro ${t.desde}`;
    case 15:
    case 16: {
      t.desde = palabra(b, 2);
      t.cantidad = palabra(b, 4);
      const que = f === 15 ? ['bobina', 'bobinas'] : ['registro', 'registros'];
      if (!pedido) return `escribió ${plural(t.cantidad, que[0], que[1])} desde ${t.desde}`;
      const datos = f === 15 ? bits(b, 7, b[6], t.cantidad) : registros(b, 7, Math.min(t.cantidad, b[6] >> 1));
      return `escribir ${plural(t.cantidad, que[0], que[1])} desde ${t.desde}: ${datos}`;
    }
    case 22:
      return `${pedido ? 'escribir' : 'escribió'} en el registro ${palabra(b, 2)} con máscara Y ${palabra(b, 4)} y O ${palabra(b, 6)}`;
    case 23:
      if (pedido) {
        t.desde = palabra(b, 2);
        t.cantidad = palabra(b, 4);
        return `leer ${plural(t.cantidad, 'registro', 'registros')} desde ${t.desde} y escribir ${palabra(b, 8)} desde ${palabra(b, 6)}: ${registros(b, 11, palabra(b, 8))}`;
      }
      return `${plural(b[2] >> 1, 'registro', 'registros')}: ${registros(b, 3, b[2] >> 1)}`;
    default:
      return `${FUNCIONES[f]}${pedido ? '' : ', respuesta'}`;
  }
}

// ---------- Armar un pedido ----------

export type FuncionPedido = 3 | 4 | 6 | 16;

export interface Pedido {
  esclavo: number;
  funcion: FuncionPedido;
  /** El primer registro, como va en la trama (el 40001 de los manuales es el 0). */
  desde: number;
  /** Cuántos registros leer (03 y 04). */
  cantidad: number;
  /** Lo que se escribe: un valor en la 06, varios en la 16. */
  valores: number[];
}

export const PEDIDO_INICIAL: Pedido = { esclavo: 1, funcion: 3, desde: 0, cantidad: 4, valores: [0] };

/** Un valor de registro escrito por el usuario: decimal (de -32768 a 65535) o hex con 0x. */
export function leerValor(texto: string): number | null {
  const s = texto.trim();
  let v: number;
  if (/^0x[0-9a-f]{1,4}$/i.test(s)) v = parseInt(s.slice(2), 16);
  else if (/^-?\d{1,5}$/.test(s)) v = Number(s);
  else return null;
  if (v < -32768 || v > 65535) return null;
  return v & 0xffff;
}

/** Varios valores separados por espacios, comas o punto y coma. */
export function leerValores(texto: string): number[] | null {
  const partes = texto.split(/[\s,;]+/).filter(Boolean);
  if (!partes.length) return null;
  const valores: number[] = [];
  for (const p of partes) {
    const v = leerValor(p);
    if (v === null) return null;
    valores.push(v);
  }
  return valores;
}

/** La trama del pedido, con su CRC; o qué está mal. */
export function armarPedido(p: Pedido): { bytes: Uint8Array } | { error: string } {
  const entero = (v: number, min: number, max: number) => Number.isInteger(v) && v >= min && v <= max;
  if (!entero(p.esclavo, 0, 247)) return { error: 'El esclavo va de 0 (a todos) a 247' };
  if (!entero(p.desde, 0, 65535)) return { error: 'El registro va de 0 a 65535' };
  const bytes = [p.esclavo, p.funcion, p.desde >> 8, p.desde & 0xff];
  if (p.funcion === 3 || p.funcion === 4) {
    if (!entero(p.cantidad, 1, 125)) return { error: 'Se pueden leer de 1 a 125 registros' };
    if (p.desde + p.cantidad > 65536) return { error: 'Se pasa del último registro (65535)' };
    bytes.push(p.cantidad >> 8, p.cantidad & 0xff);
  } else if (p.funcion === 6) {
    const v = p.valores[0];
    if (!entero(v, 0, 65535)) return { error: 'Escribí un valor de -32768 a 65535' };
    bytes.push(v >> 8, v & 0xff);
  } else {
    const n = p.valores.length;
    if (n < 1 || n > 123) return { error: 'Se pueden escribir de 1 a 123 registros' };
    if (p.desde + n > 65536) return { error: 'Se pasa del último registro (65535)' };
    if (!p.valores.every((v) => entero(v, 0, 65535))) return { error: 'Cada valor va de -32768 a 65535' };
    bytes.push(n >> 8, n & 0xff, n * 2);
    for (const v of p.valores) bytes.push(v >> 8, v & 0xff);
  }
  return { bytes: conSuma('crc16-modbus', Uint8Array.from(bytes)) };
}
