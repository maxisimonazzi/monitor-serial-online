// Reglas: "si llega tal cosa, hacé tal otra". Cada línea completa que llega se compara con las reglas
// activas, que pueden pintarla, pausar la consola o contestarle a la placa.
//
// El patrón es texto (sin distinguir mayúsculas), o una expresión regular si va entre barras: /E \(\d+\)/.

import { t } from '../idiomas/index.ts';
import type { Fin, Formato } from './envio.ts';

/**
 * Los colores con que una regla pinta la línea, con su número en la paleta de la consola (c1 a c16).
 * El nombre sale del diccionario cada vez que se lee (sigue al idioma).
 */
export const COLORES_REGLA = {
  rojo: { get nombre() { return t.reglas.colores.rojo; }, numero: 2 },
  amarillo: { get nombre() { return t.reglas.colores.amarillo; }, numero: 4 },
  verde: { get nombre() { return t.reglas.colores.verde; }, numero: 3 },
  azul: { get nombre() { return t.reglas.colores.azul; }, numero: 5 },
  violeta: { get nombre() { return t.reglas.colores.violeta; }, numero: 6 },
  gris: { get nombre() { return t.reglas.colores.gris; }, numero: 9 },
} as const;

export type ColorRegla = keyof typeof COLORES_REGLA | '';

export interface Regla {
  id: string;
  activa: boolean;
  patron: string;
  /** '' si no pinta. */
  color: ColorRegla;
  pausar: boolean;
  /** Qué se le contesta a la placa; '' si no contesta. */
  responder: string;
  formato: Formato;
  fin: Fin;
  /** El id del perfil con el que vale; sin perfil vale siempre. */
  perfil?: string;
}

export type Prueba = (texto: string) => boolean;

/** Si el patrón va entre barras (/E \(\d+\)/i), lo que hay adentro y las letras de después. */
export function expresionDe(patron: string): { fuente: string; banderas: string } | null {
  const expresion = /^\/(.+)\/([a-z]*)$/s.exec(patron);
  // Sin g ni y: test() no tiene que acordarse de dónde quedó
  return expresion ? { fuente: expresion[1], banderas: expresion[2].replace(/[gy]/g, '') } : null;
}

/** Arma la prueba de un patrón, o dice qué tiene mal. */
export function compilarPatron(patron: string): { prueba: Prueba; error?: undefined } | { prueba?: undefined; error: string } {
  const expresion = expresionDe(patron);
  if (expresion) {
    try {
      const re = new RegExp(expresion.fuente, expresion.banderas);
      return { prueba: (linea) => re.test(linea) };
    } catch (e) {
      return { error: t.reglas.expresionNoValida((e as Error).message) };
    }
  }
  const buscado = patron.toLowerCase();
  if (!buscado) return { error: t.reglas.faltaPatron };
  return { prueba: (linea) => linea.toLowerCase().includes(buscado) };
}

interface Lista {
  regla: Regla;
  prueba: Prueba;
}

export class Reglas {
  private activas: Lista[] = [];
  /** Sube cada vez que cambian: la consola vuelve a pintar. */
  version = 0;

  poner(reglas: Regla[]): void {
    this.activas = [];
    for (const regla of reglas) {
      if (!regla.activa) continue;
      const { prueba } = compilarPatron(regla.patron);
      if (prueba) this.activas.push({ regla, prueba });
    }
    this.version++;
  }

  get hayColores(): boolean {
    return this.activas.some((r) => r.regla.color);
  }

  /** El color de la línea: el de la primera regla con color que coincide (1 a 16), o 0. */
  colorDe(texto: string): number {
    for (const { regla, prueba } of this.activas) {
      if (regla.color && prueba(texto)) return COLORES_REGLA[regla.color].numero;
    }
    return 0;
  }

  /** Las reglas que tienen que hacer algo con esta línea (pausar o contestar). */
  disparadas(texto: string): Regla[] {
    const lista: Regla[] = [];
    for (const { regla, prueba } of this.activas) {
      if ((regla.pausar || regla.responder) && prueba(texto)) lista.push(regla);
    }
    return lista;
  }
}

/** Para mostrarla en la lista: "pinta rojo · pausa · contesta «OK»". */
export function resumenRegla(r: Regla): string {
  const partes: string[] = [];
  if (r.color) partes.push(t.reglas.pinta(COLORES_REGLA[r.color].nombre.toLowerCase()));
  if (r.pausar) partes.push(t.reglas.pausa);
  if (r.responder) partes.push(t.reglas.contesta(r.responder));
  return partes.join(' · ') || t.reglas.nada;
}
