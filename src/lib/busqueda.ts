// Buscar en todo lo que llegó. Cada línea se revisa una vez, de a tandas cortas para no trabar la
// página, y las que tienen lo buscado quedan marcadas. La consola usa esas marcas para saltar de una a
// otra y, si se pide, para mostrar solo esas líneas.

import type { Registro } from './registro.ts';

export class Busqueda {
  /** Lo que se busca, en minúsculas. Vacío: no se busca nada. */
  consulta = '';
  /** 1 si la línea tiene lo buscado. */
  coincide = new Uint8Array(4096);
  /** Cuántas líneas lo tienen. */
  total = 0;
  /** Ya se revisó todo lo que hay. */
  alDia = true;

  private readonly registro: Registro;
  private revisadas = 0;
  private recortesVistos = -1;
  private cambioDesde = Number.POSITIVE_INFINITY;

  constructor(registro: Registro) {
    this.registro = registro;
  }

  get activa(): boolean {
    return this.consulta !== '';
  }

  /** Cambia lo que se busca. Devuelve false si era lo mismo. */
  poner(texto: string): boolean {
    const consulta = texto.toLowerCase();
    if (consulta === this.consulta) return false;
    this.consulta = consulta;
    this.reiniciar();
    return true;
  }

  /** Revisa las líneas que faltan durante `ms` milisegundos como mucho. Devuelve true si quedó al día. */
  avanzar(ms: number): boolean {
    const reg = this.registro;
    if (reg.recortes !== this.recortesVistos) {
      // Se limpió o se descartaron líneas viejas: los números de línea cambiaron
      this.recortesVistos = reg.recortes;
      this.reiniciar();
    }
    if (!this.activa) {
      this.revisadas = reg.n;
      this.alDia = true;
      return true;
    }
    this.asegurar(reg.n);
    const limite = performance.now() + ms;
    let k = this.revisadas;
    while (k < reg.n) {
      const antes = this.coincide[k];
      const ahora = reg.textoDe(k).toLowerCase().includes(this.consulta) ? 1 : 0;
      if (antes !== ahora) {
        this.coincide[k] = ahora;
        this.total += ahora - antes;
        if (k < this.cambioDesde) this.cambioDesde = k;
      }
      k++;
      if ((k & 127) === 0 && performance.now() > limite) break;
    }
    // La línea que sigue llegando puede cambiar: se vuelve a revisar la próxima vez
    const abierta = reg.lineaAbierta;
    this.revisadas = abierta >= 0 && abierta < k ? abierta : k;
    this.alDia = k >= reg.n;
    return this.alDia;
  }

  /** Desde qué línea cambiaron las marcas desde la última vez que se preguntó (Infinity si ninguna). */
  tomarCambio(): number {
    const desde = this.cambioDesde;
    this.cambioDesde = Number.POSITIVE_INFINITY;
    return desde;
  }

  /** La próxima línea con lo buscado después de `desde`; al llegar al final vuelve al principio. -1 si no hay. */
  siguiente(desde: number): number {
    const n = this.registro.n;
    for (let k = Math.max(0, desde + 1); k < n; k++) if (this.coincide[k]) return k;
    for (let k = 0; k <= Math.min(desde, n - 1); k++) if (this.coincide[k]) return k;
    return -1;
  }

  /** La anterior línea con lo buscado antes de `desde`; al llegar al principio sigue desde el final. */
  anterior(desde: number): number {
    const n = this.registro.n;
    for (let k = Math.min(desde - 1, n - 1); k >= 0; k--) if (this.coincide[k]) return k;
    for (let k = n - 1; k >= Math.max(0, desde); k--) if (this.coincide[k]) return k;
    return -1;
  }

  /** Qué número de coincidencia es la línea `k`, contando desde 1. */
  numero(k: number): number {
    let cuenta = 0;
    for (let i = 0; i <= k && i < this.registro.n; i++) cuenta += this.coincide[i];
    return cuenta;
  }

  private reiniciar(): void {
    this.coincide.fill(0);
    this.total = 0;
    this.revisadas = 0;
    this.alDia = !this.activa;
    this.cambioDesde = 0;
  }

  private asegurar(n: number): void {
    if (n <= this.coincide.length) return;
    let capacidad = this.coincide.length;
    while (capacidad < n) capacidad *= 2;
    const nuevo = new Uint8Array(capacidad);
    nuevo.set(this.coincide);
    this.coincide = nuevo;
  }
}

/** Dónde aparece lo buscado en un texto: de a dos números, desde y hasta. */
export function posiciones(texto: string, consulta: string): number[] {
  const r: number[] = [];
  if (!consulta) return r;
  const t = texto.toLowerCase();
  let i = t.indexOf(consulta);
  while (i >= 0) {
    r.push(i, i + consulta.length);
    i = t.indexOf(consulta, i + consulta.length);
  }
  return r;
}
