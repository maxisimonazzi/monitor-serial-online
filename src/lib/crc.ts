// Sumas de control para agregar al final de lo que se manda en hex: las simples (suma y XOR), las de
// sensores (CRC-8) y las de protocolos (Modbus, CCITT, XMODEM).
//
// Cada CRC se describe con sus parámetros de siempre (ancho, polinomio, valor inicial, si va reflejado)
// y se calcula con una tabla de 256 valores que se arma la primera vez que se usa.

export type Suma = 'ninguna' | 'suma8' | 'xor8' | 'crc8' | 'crc8-maxim' | 'crc16-modbus' | 'crc16-ccitt' | 'crc16-xmodem';

export const SUMAS: Record<Suma, { texto: string; titulo: string }> = {
  ninguna: { texto: 'Nada', titulo: 'No se agrega nada al final' },
  suma8: { texto: 'Suma', titulo: 'La suma de todos los bytes, quedándose con el byte bajo (1 byte)' },
  xor8: { texto: 'XOR', titulo: 'El XOR de todos los bytes (1 byte)' },
  crc8: { texto: 'CRC-8', titulo: 'CRC-8 con polinomio 07, el de SMBus (1 byte)' },
  'crc8-maxim': { texto: 'CRC-8 Maxim', titulo: 'El CRC-8 de 1-Wire, el de los DS18B20 (1 byte)' },
  'crc16-modbus': { texto: 'CRC-16 Modbus', titulo: 'El de Modbus RTU: 2 bytes, primero el bajo' },
  'crc16-ccitt': { texto: 'CRC-16 CCITT', titulo: 'CCITT-FALSE, que arranca en FFFF: 2 bytes, primero el alto' },
  'crc16-xmodem': { texto: 'CRC-16 XMODEM', titulo: 'El de XMODEM, que arranca en 0000: 2 bytes, primero el alto' },
};

interface Modelo {
  ancho: 8 | 16;
  polinomio: number;
  inicio: number;
  /** Los bits de cada byte entran del menos significativo al más (como en Modbus y 1-Wire). */
  reflejado: boolean;
  /** En los de 16 bits, el orden en que se mandan los dos bytes. */
  bajoPrimero: boolean;
}

const MODELOS: Partial<Record<Suma, Modelo>> = {
  crc8: { ancho: 8, polinomio: 0x07, inicio: 0, reflejado: false, bajoPrimero: false },
  'crc8-maxim': { ancho: 8, polinomio: 0x31, inicio: 0, reflejado: true, bajoPrimero: false },
  'crc16-modbus': { ancho: 16, polinomio: 0x8005, inicio: 0xffff, reflejado: true, bajoPrimero: true },
  'crc16-ccitt': { ancho: 16, polinomio: 0x1021, inicio: 0xffff, reflejado: false, bajoPrimero: false },
  'crc16-xmodem': { ancho: 16, polinomio: 0x1021, inicio: 0, reflejado: false, bajoPrimero: false },
};

const tablas = new Map<Suma, Uint16Array>();

/** El número con sus `ancho` bits dados vuelta. */
function reflejar(n: number, ancho: number): number {
  let r = 0;
  for (let i = 0; i < ancho; i++) if (n & (1 << i)) r |= 1 << (ancho - 1 - i);
  return r;
}

function tablaDe(tipo: Suma, m: Modelo): Uint16Array {
  let tabla = tablas.get(tipo);
  if (tabla) return tabla;
  tabla = new Uint16Array(256);
  const mascara = (1 << m.ancho) - 1;
  const alto = 1 << (m.ancho - 1);
  const polinomio = m.reflejado ? reflejar(m.polinomio, m.ancho) : m.polinomio;
  for (let n = 0; n < 256; n++) {
    let c: number;
    if (m.reflejado) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ polinomio : c >>> 1;
    } else {
      c = n << (m.ancho - 8);
      for (let k = 0; k < 8; k++) c = (c & alto ? (c << 1) ^ polinomio : c << 1) & mascara;
    }
    tabla[n] = c;
  }
  tablas.set(tipo, tabla);
  return tabla;
}

/** El valor del CRC (o de la suma) de los bytes, como número. */
export function valorSuma(tipo: Suma, bytes: Uint8Array): number {
  if (tipo === 'ninguna') return 0;
  if (tipo === 'suma8') {
    let s = 0;
    for (const b of bytes) s = (s + b) & 0xff;
    return s;
  }
  if (tipo === 'xor8') {
    let x = 0;
    for (const b of bytes) x ^= b;
    return x;
  }
  const m = MODELOS[tipo]!;
  const tabla = tablaDe(tipo, m);
  const mascara = (1 << m.ancho) - 1;
  let c = m.inicio;
  if (m.reflejado) for (const b of bytes) c = (c >>> 8) ^ tabla[(c ^ b) & 0xff];
  else for (const b of bytes) c = ((c << 8) & mascara) ^ tabla[((c >>> (m.ancho - 8)) ^ b) & 0xff];
  return c & mascara;
}

/** Los bytes que se agregan al final, en el orden en que se mandan. */
export function bytesDeSuma(tipo: Suma, bytes: Uint8Array): Uint8Array {
  if (tipo === 'ninguna') return new Uint8Array(0);
  const valor = valorSuma(tipo, bytes);
  const m = MODELOS[tipo];
  if (!m || m.ancho === 8) return Uint8Array.of(valor);
  return m.bajoPrimero ? Uint8Array.of(valor & 0xff, valor >>> 8) : Uint8Array.of(valor >>> 8, valor & 0xff);
}

/** Los bytes con su suma de control al final. */
export function conSuma(tipo: Suma, bytes: Uint8Array): Uint8Array {
  const suma = bytesDeSuma(tipo, bytes);
  if (!suma.length) return bytes;
  const salida = new Uint8Array(bytes.length + suma.length);
  salida.set(bytes);
  salida.set(suma, bytes.length);
  return salida;
}

let tablaCrc32: Uint32Array | null = null;

/**
 * El CRC-32 de zip y Ethernet, para comparar un archivo mandado con lo que dice la placa que recibió.
 * Se puede sacar de a pedazos: crc32(b, crc32(a)) da lo mismo que el de a y b juntos.
 */
export function crc32(bytes: Uint8Array, anterior = 0): number {
  if (!tablaCrc32) {
    tablaCrc32 = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      tablaCrc32[n] = c >>> 0;
    }
  }
  const tabla = tablaCrc32;
  let c = ~anterior;
  for (let i = 0; i < bytes.length; i++) c = tabla[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}
