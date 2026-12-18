// Cuántas filas de pantalla ocupa cada línea, sumadas, para encontrar qué línea cae en una fila
// sin recorrer todo el registro. Con un millón de líneas, ubicar una fila son unas 20 comparaciones.

export class IndiceFilas {
  /** acumuladas[i] = filas antes de la línea i; acumuladas[n] = total */
  private acumuladas = new Float64Array(1025);
  private n = 0;
  private readonly filasDe: (linea: number) => number;

  constructor(filasDe: (linea: number) => number) {
    this.filasDe = filasDe;
  }

  get lineas(): number {
    return this.n;
  }

  get total(): number {
    return this.acumuladas[this.n];
  }

  /** Recalcula desde la línea `desde` hasta tener `hasta` líneas. */
  actualizar(desde: number, hasta: number): void {
    if (this.acumuladas.length < hasta + 1) {
      let capacidad = this.acumuladas.length;
      while (capacidad < hasta + 1) capacidad *= 2;
      const nuevas = new Float64Array(capacidad);
      nuevas.set(this.acumuladas.subarray(0, this.n + 1));
      this.acumuladas = nuevas;
    }
    const inicio = Math.max(0, Math.min(desde, this.n, hasta));
    for (let i = inicio; i < hasta; i++) this.acumuladas[i + 1] = this.acumuladas[i] + this.filasDe(i);
    this.n = hasta;
  }

  /** Primera fila de la línea. */
  inicio(linea: number): number {
    return this.acumuladas[Math.max(0, Math.min(linea, this.n))];
  }

  /** La línea que se ve justo antes de esta, salteando las que ocupan cero filas (-1 si es la primera). */
  anterior(linea: number): number {
    const fila = this.inicio(linea);
    return fila > 0 ? this.lineaDeFila(fila - 1) : -1;
  }

  /** La línea que ocupa la fila: la última cuyo inicio es menor o igual a la fila. */
  lineaDeFila(fila: number): number {
    let bajo = 0;
    let alto = this.n - 1;
    if (alto < 0) return -1;
    while (bajo < alto) {
      const medio = (bajo + alto + 1) >> 1;
      if (this.acumuladas[medio] <= fila) bajo = medio;
      else alto = medio - 1;
    }
    return bajo;
  }
}
