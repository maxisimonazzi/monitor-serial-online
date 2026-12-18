// Buscar en todo lo que llegó. Cada línea se revisa una vez, de a tandas cortas para no trabar la
// página, y las que tienen lo buscado quedan marcadas. La consola usa esas marcas para saltar de una a
// otra y, si se pide, para mostrar solo esas líneas.
//
// Lo buscado es texto, o una expresión regular si va entre barras (/E \(\d+\)/), como en las reglas. Sin
// distinguir mayúsculas, salvo que se pida.
//
// Con el CR que vuelve al principio, se busca en lo que se ve: en cada renglón, lo que quedó escrito; las
// líneas que se pisaron no cuentan.

import { t } from '../idiomas/index.ts';
import { expresionDe } from './reglas.ts';
import { CR_SOLO, type Registro } from './registro.ts';

/** Lo buscado ya armado: si una línea lo tiene, y dónde. */
export interface Buscador {
  prueba(texto: string): boolean;
  /** De a dos números: desde y hasta (sin incluirlo). */
  posiciones(texto: string): number[];
}

/** Arma lo que se busca, o dice qué tiene mal la expresión. */
export function compilarBusqueda(texto: string, distinguir: boolean): Buscador | { error: string } {
  const expresion = expresionDe(texto);
  if (expresion) {
    let banderas = expresion.banderas;
    if (!distinguir && !banderas.includes('i')) banderas += 'i';
    let re: RegExp;
    let todas: RegExp;
    try {
      re = new RegExp(expresion.fuente, banderas);
      todas = new RegExp(expresion.fuente, `${banderas}g`);
    } catch (e) {
      return { error: t.busqueda.expresionNoValida((e as Error).message) };
    }
    return {
      prueba: (linea) => re.test(linea),
      posiciones: (linea) => {
        const r: number[] = [];
        // Las que no tienen largo (como /x*/) no se pueden resaltar
        for (const m of linea.matchAll(todas)) if (m[0].length) r.push(m.index, m.index + m[0].length);
        return r;
      },
    };
  }
  if (distinguir) return { prueba: (linea) => linea.includes(texto), posiciones: (linea) => posiciones(linea, texto, true) };
  const buscado = texto.toLowerCase();
  return { prueba: (linea) => linea.toLowerCase().includes(buscado), posiciones: (linea) => posiciones(linea, buscado) };
}

export class Busqueda {
  /** Lo que se busca, como se escribió. Vacío: no se busca nada. */
  consulta = '';
  distinguir = false;
  /** Qué tiene mal la expresión ('' si nada). */
  error = '';
  /** 1 si la línea tiene lo buscado. */
  coincide = new Uint8Array(4096);
  /** Cuántas líneas lo tienen. */
  total = 0;
  /** Ya se revisó todo lo que hay. */
  alDia = true;

  private readonly registro: Registro;
  private buscador: Buscador | null = null;
  private clave = '0';
  /** Se busca en los renglones de terminal (el CR solo vuelve al principio). */
  private terminal = false;
  private revisadas = 0;
  private recortesVistos = -1;
  private cambioDesde = Number.POSITIVE_INFINITY;

  constructor(registro: Registro) {
    this.registro = registro;
  }

  get activa(): boolean {
    return this.buscador !== null;
  }

  /** Cambia lo que se busca. Devuelve false si es lo mismo (sin distinguir mayúsculas, "Error" y "error" lo son). */
  poner(texto: string, distinguir = false): boolean {
    const clave = distinguir || expresionDe(texto) ? `${+distinguir}${texto}` : `0${texto.toLowerCase()}`;
    if (clave === this.clave) return false;
    this.clave = clave;
    this.consulta = texto;
    this.distinguir = distinguir;
    this.buscador = null;
    this.error = '';
    if (texto) {
      const b = compilarBusqueda(texto, distinguir);
      if ('error' in b) this.error = b.error;
      else this.buscador = b;
    }
    this.reiniciar();
    return true;
  }

  /** Con el CR que vuelve al principio se busca en lo que muestra cada renglón. */
  ponerTerminal(si: boolean): void {
    if (si === this.terminal) return;
    this.terminal = si;
    this.reiniciar();
  }

  /** Dónde está lo buscado en un texto (para resaltarlo). */
  posiciones(texto: string): number[] {
    return this.buscador ? this.buscador.posiciones(texto) : [];
  }

  /** Revisa las líneas que faltan durante `ms` milisegundos como mucho. Devuelve true si quedó al día. */
  avanzar(ms: number): boolean {
    const reg = this.registro;
    if (reg.recortes !== this.recortesVistos) {
      // Se limpió o se descartaron líneas viejas: los números de línea cambiaron
      this.recortesVistos = reg.recortes;
      this.reiniciar();
    }
    const buscador = this.buscador;
    if (!buscador) {
      this.revisadas = reg.n;
      this.alDia = true;
      return true;
    }
    this.asegurar(reg.n);
    const limite = performance.now() + ms;
    let k = this.revisadas;
    while (k < reg.n) {
      const antes = this.coincide[k];
      let ahora = 0;
      if (!this.terminal) ahora = buscador.prueba(reg.textoDe(k)) ? 1 : 0;
      else if (!reg.pisada(k)) ahora = buscador.prueba(reg.renglonDe(k).texto) ? 1 : 0;
      if (antes !== ahora) {
        this.coincide[k] = ahora;
        this.total += ahora - antes;
        if (k < this.cambioDesde) this.cambioDesde = k;
      }
      k++;
      if ((k & 127) === 0 && performance.now() > limite) break;
    }
    // La línea que sigue llegando puede cambiar: se vuelve a revisar la próxima vez. Con el CR que vuelve,
    // también la última si terminó en un CR solo: la que llegue la va a pisar.
    let desde = k;
    const abierta = reg.lineaAbierta;
    if (abierta >= 0 && abierta < desde) desde = abierta;
    const ultima = reg.n - 1;
    if (this.terminal && ultima >= 0 && ultima < desde && reg.tipo[ultima] & CR_SOLO) desde = ultima;
    this.revisadas = desde;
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

/** Dónde aparece lo buscado en un texto: de a dos números, desde y hasta. Sin `distinguir`, `consulta` va en minúsculas. */
export function posiciones(texto: string, consulta: string, distinguir = false): number[] {
  const r: number[] = [];
  if (!consulta) return r;
  const t = distinguir ? texto : texto.toLowerCase();
  let i = t.indexOf(consulta);
  while (i >= 0) {
    r.push(i, i + consulta.length);
    i = t.indexOf(consulta, i + consulta.length);
  }
  return r;
}
