// Los números que llegan, para el gráfico.
//
// Se grafica una línea solo si tiene únicamente valores, con o sin nombre:
//   23.5 41 -2          → series 1, 2 y 3
//   temp:23.5 hum:41    → series temp y hum (también sirve temp=23.5 o temp: 23.5)
//   23.5,41;7           → separados por espacios, tabulaciones, comas o punto y coma
// Si la línea tiene otra cosa (un log, un mensaje), no se grafica: así no aparecen series de ruido.
// nan, inf y ovf (los que imprime Arduino) dejan un hueco en la curva.

export interface Valor {
  nombre: string;
  valor: number;
}

const NUMERO = String.raw`[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?`;
const NOMBRE = String.raw`[\p{L}_][\p{L}\p{N}_.°%/-]*`;
const ITEM = new RegExp(String.raw`^(?:(${NOMBRE})[:=])?(?:(${NUMERO})|([-+]?(?:nan|inf|ovf)))$`, 'iu');
const SEPARADORES = /[\s,;]+/;
const ALREDEDOR_DE_NOMBRE = /\s*([:=])\s*/g;

export const MAX_SERIES = 8;

/** Los valores de una línea, o null si la línea no es solo de números. */
export function leerValores(linea: string): Valor[] | null {
  const s = linea.trim();
  if (!s) return null;
  const partes = s.replace(ALREDEDOR_DE_NOMBRE, '$1').split(SEPARADORES);
  if (partes.length > MAX_SERIES * 2) return null;
  const valores: Valor[] = [];
  for (let i = 0; i < partes.length; i++) {
    if (!partes[i]) continue;
    const m = ITEM.exec(partes[i]);
    if (!m) return null;
    valores.push({ nombre: m[1] ?? String(valores.length + 1), valor: m[2] !== undefined ? Number(m[2]) : NaN });
  }
  return valores.length ? valores : null;
}

export interface Serie {
  nombre: string;
  visible: boolean;
  /** Anillo con las últimas muestras: hora y valor. */
  t: Float64Array;
  v: Float64Array;
  primero: number;
  cantidad: number;
}

export class Series {
  readonly capacidad: number;
  lista: Serie[] = [];
  /** Sube con cada muestra nueva. */
  version = 0;

  constructor(capacidad = 2000) {
    this.capacidad = capacidad;
  }

  agregar(t: number, valores: Valor[]): void {
    for (const { nombre, valor } of valores) {
      let serie = this.lista.find((s) => s.nombre === nombre);
      if (!serie) {
        if (this.lista.length >= MAX_SERIES) continue;
        serie = {
          nombre,
          visible: true,
          t: new Float64Array(this.capacidad),
          v: new Float64Array(this.capacidad),
          primero: 0,
          cantidad: 0,
        };
        this.lista.push(serie);
      }
      const i = (serie.primero + serie.cantidad) % this.capacidad;
      serie.t[i] = t;
      serie.v[i] = valor;
      if (serie.cantidad < this.capacidad) serie.cantidad++;
      else serie.primero = (serie.primero + 1) % this.capacidad;
    }
    this.version++;
  }

  /** La muestra número `i` de la serie, contando desde la más vieja. */
  muestra(serie: Serie, i: number): { t: number; v: number } {
    const j = (serie.primero + i) % this.capacidad;
    return { t: serie.t[j], v: serie.v[j] };
  }

  ultimo(serie: Serie): number {
    return serie.cantidad ? serie.v[(serie.primero + serie.cantidad - 1) % this.capacidad] : NaN;
  }

  limpiar(): void {
    this.lista = [];
    this.version++;
  }
}
