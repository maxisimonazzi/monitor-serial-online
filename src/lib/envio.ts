// Lo que se manda: el texto en UTF-8 con su fin de línea, y el historial para recorrerlo con ↑ y ↓.

export type Fin = 'nada' | 'lf' | 'cr' | 'crlf';

export const FINES: Record<Fin, { texto: string; bytes: string }> = {
  nada: { texto: 'Nada', bytes: '' },
  lf: { texto: 'LF', bytes: '\n' },
  cr: { texto: 'CR', bytes: '\r' },
  crlf: { texto: 'CRLF', bytes: '\r\n' },
};

const codificador = new TextEncoder();

export function armarEnvio(texto: string, fin: Fin): Uint8Array {
  return codificador.encode(texto + FINES[fin].bytes);
}

/** Como el de una terminal: ↑ va a lo anterior, ↓ vuelve, y lo que estabas escribiendo no se pierde. */
export class Historial {
  private lista: string[];
  private posicion: number;
  private borrador = '';
  private readonly maximo: number;

  constructor(lista: string[] = [], maximo = 100) {
    this.maximo = maximo;
    this.lista = lista.slice(-maximo);
    this.posicion = this.lista.length;
  }

  agregar(texto: string): void {
    if (texto && this.lista[this.lista.length - 1] !== texto) {
      this.lista.push(texto);
      if (this.lista.length > this.maximo) this.lista.shift();
    }
    this.posicion = this.lista.length;
    this.borrador = '';
  }

  /** Lo anterior, o null si ya no hay. `actual` es lo que está escrito ahora. */
  anterior(actual: string): string | null {
    if (this.posicion === 0) return null;
    if (this.posicion === this.lista.length) this.borrador = actual;
    this.posicion--;
    return this.lista[this.posicion];
  }

  siguiente(): string | null {
    if (this.posicion >= this.lista.length) return null;
    this.posicion++;
    return this.posicion === this.lista.length ? this.borrador : this.lista[this.posicion];
  }

  todos(): string[] {
    return this.lista.slice();
  }
}
