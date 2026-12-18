// Mandar un archivo a la placa: en pedazos (o línea por línea), y cada pedazo recién cuando salió el
// anterior. Así se respeta el control de flujo (con RTS/CTS, si la placa no deja mandar, la escritura
// espera y el envío también) y un archivo grande no se amontona en la memoria del navegador.
// Lo que se manda no se muestra en la consola: se cuenta en TX y se avisa al empezar y al terminar.

import { t } from '../idiomas/index.ts';
import { crc32 } from './crc.ts';

/** De a cuántos bytes se manda, o línea por línea (cada pedazo termina en su \n). */
export type Pedazo = 64 | 256 | 1024 | 4096 | 'linea';

export interface OpcionesArchivo {
  pedazo: Pedazo;
  /** Milisegundos de espera entre un pedazo y el siguiente, para placas lentas (las que graban en flash). */
  pausa: number;
}

// Los textos son getters: se leen al usarlos, ya con el idioma puesto (los tamaños son unidades y van igual)
export const PEDAZOS: { valor: Pedazo; texto: string; titulo: string }[] = [
  { valor: 64, texto: '64 B', get titulo() { return t.archivo.ayuda64; } },
  { valor: 256, texto: '256 B', get titulo() { return t.archivo.ayuda256; } },
  { valor: 1024, texto: '1 kB', get titulo() { return t.archivo.ayuda1024; } },
  { valor: 4096, texto: '4 kB', get titulo() { return t.archivo.ayuda4096; } },
  { valor: 'linea', get texto() { return t.archivo.porLinea; }, get titulo() { return t.archivo.ayudaPorLinea; } },
];

export const PAUSAS = [0, 1, 5, 10, 20, 50, 100, 200, 500, 1000];

export const OPCIONES_ARCHIVO: OpcionesArchivo = { pedazo: 1024, pausa: 0 };

/** Una línea más larga que esto se manda en varios pedazos, para no escribir de una vez un binario entero. */
const LINEA_MAXIMA = 4096;

/** Los pedazos en que se manda el archivo, en orden. */
export function* pedazos(datos: Uint8Array, pedazo: Pedazo): Generator<Uint8Array> {
  let i = 0;
  while (i < datos.length) {
    let fin: number;
    if (pedazo === 'linea') {
      const salto = datos.indexOf(10, i);
      fin = Math.min(salto < 0 ? datos.length : salto + 1, i + LINEA_MAXIMA);
    } else fin = Math.min(datos.length, i + pedazo);
    yield datos.subarray(i, fin);
    i = fin;
  }
}

export type FaseArchivo = 'mandando' | 'listo' | 'cancelado' | 'fallo';

export class EnvioArchivo {
  readonly nombre: string;
  readonly datos: Uint8Array;
  readonly opciones: OpcionesArchivo;
  /** El CRC-32 del archivo entero. */
  readonly crc: number;
  fase: FaseArchivo = 'mandando';
  /** Por qué se cortó (si se cortó). */
  motivo = '';
  enviados = 0;
  inicio = 0;
  fin = 0;
  /** Cuándo salió el último pedazo: si pasa mucho sin avanzar, la placa no está dejando mandar. */
  ultimoAvance = 0;
  private cortar = false;

  constructor(nombre: string, datos: Uint8Array, opciones: OpcionesArchivo) {
    this.nombre = nombre;
    this.datos = datos;
    this.opciones = { ...opciones };
    this.crc = crc32(datos);
  }

  get total(): number {
    return this.datos.length;
  }

  /**
   * Manda todo con `escribir`, que tiene que terminar recién cuando el pedazo salió. Si escribir falla,
   * el envío termina en 'fallo' con el mensaje del error.
   */
  async mandar(escribir: (bytes: Uint8Array) => Promise<void>, esperar: (ms: number) => Promise<void>, ahora: () => number): Promise<void> {
    this.inicio = this.ultimoAvance = ahora();
    for (const pedazo of pedazos(this.datos, this.opciones.pedazo)) {
      if (this.cortar) break;
      try {
        await escribir(pedazo);
      } catch (e) {
        if (!this.cortar) {
          this.fase = 'fallo';
          this.motivo = (e as Error)?.message ?? String(e);
        }
        break;
      }
      this.enviados += pedazo.length;
      this.ultimoAvance = ahora();
      if (this.opciones.pausa > 0 && this.enviados < this.total && !this.cortar) await esperar(this.opciones.pausa);
    }
    if (this.fase === 'mandando') this.fase = this.cortar && this.enviados < this.total ? 'cancelado' : 'listo';
    this.fin = ahora();
  }

  /** Corta el envío después del pedazo que está saliendo. */
  cancelar(motivo = ''): void {
    if (this.fase !== 'mandando') return;
    this.cortar = true;
    this.motivo = motivo;
  }

  /** Bytes por segundo desde que empezó. */
  velocidad(t: number): number {
    const ms = (this.fase === 'mandando' ? t : this.fin) - this.inicio;
    return ms > 0 ? (this.enviados * 1000) / ms : 0;
  }
}

/** El CRC-32 como se lo suele mostrar: 8 cifras hex en mayúscula. */
export function textoCrc(crc: number): string {
  return crc.toString(16).toUpperCase().padStart(8, '0');
}
