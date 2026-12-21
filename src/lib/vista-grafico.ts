// El gráfico en un canvas, dibujado a mano: grilla en serigrafía y una curva por serie con los
// colores de los materiales de la placa. El eje X es el tiempo hasta ahora; el Y se ajusta solo.

import { formatoNumero, t } from '../idiomas/index.ts';
import type { Serie, Series } from './series.ts';

/** Muestras que entran en el ancho del gráfico: definen cuánto tiempo se ve. */
const MUESTRAS_A_LA_VISTA = 400;

/** El margen de la izquierda, donde van los números del eje Y: con números cortos mide siempre esto. */
const IZQ_MINIMO = 56;
/** Por más largos que sean los números, no pasa de esta parte del ancho: el resto es de las curvas. */
const IZQ_PARTE_MAXIMA = 0.4;
/** Lo que queda libre a los costados del número más largo: 4 px hasta el borde y 10 hasta la grilla. */
const AIRE = 14;
/** El margen se achica recién cuando hace este rato que alcanza con uno más angosto. */
const ESPERA_ACHICAR = 30_000;

/** Los renglones que puede tener la grilla, pase lo que pase. Lo normal son entre tres y siete. */
const MAX_RENGLONES = 10;
/** Lo más grande que se dibuja, positivo o negativo: con números mayores, las cuentas del eje dan infinito. */
const VALOR_MAXIMO = 1e307;

/** El valor, sin pasarse de lo más grande que se dibuja. */
function conTope(v: number): number {
  return Math.max(-VALOR_MAXIMO, Math.min(VALOR_MAXIMO, v));
}

/** Los formatos de los números del eje Y, uno por cantidad de decimales: se arma cada uno la primera vez. */
const formatosEje = new Map<number, (n: number) => string>();

function formatoEje(decimales: number): (n: number) => string {
  let formato = formatosEje.get(decimales);
  if (!formato) formatosEje.set(decimales, (formato = formatoNumero({ minimumFractionDigits: decimales, maximumFractionDigits: decimales })));
  return formato;
}

/** Colores de las series, en un orden que se distingue: oro, estaño, cobre, serigrafía. Después se repiten punteados. */
const COLORES = ['--gold', '--estano', '--cu-lit', '--silk-2'];

export function estiloDeSerie(i: number): { variable: string; punteada: boolean } {
  return { variable: COLORES[i % COLORES.length], punteada: i >= COLORES.length };
}

/** Un paso "redondo" (1, 2 o 5 por una potencia de 10) para tener unas `cuantas` marcas en `rango`. */
export function pasoRedondo(rango: number, cuantas: number): number {
  if (!(rango > 0)) return 1;
  const crudo = rango / cuantas;
  const potencia = 10 ** Math.floor(Math.log10(crudo));
  const n = crudo / potencia;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * potencia;
}

const PASOS_TIEMPO = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];

/**
 * Cuánto mide el margen de la izquierda, según el número más largo del eje Y. Crece en el momento, para que
 * no se corte ninguno, pero espera antes de achicarse: si no, el dibujo cambiaría de ancho cada vez que los
 * valores van y vienen entre un largo y otro.
 */
export class MargenEje {
  private numero = 0;
  private vence = 0;

  /** `numero` es lo que mide el número más largo que se va a escribir, y `ancho`, el gráfico entero. */
  medir(numero: number, ancho: number, ahora: number): number {
    if (numero >= this.numero || ahora >= this.vence) {
      this.numero = numero;
      this.vence = ahora + ESPERA_ACHICAR;
    }
    return Math.round(Math.max(IZQ_MINIMO, Math.min(this.numero + AIRE, ancho * IZQ_PARTE_MAXIMA)));
  }

  /** La próxima vez se mide de cero, sin esperar para achicarse. */
  soltar(): void {
    this.vence = 0;
  }
}

export class VistaGrafico {
  private readonly lienzo: HTMLCanvasElement;
  private readonly series: Series;
  private readonly margen = new MargenEje();

  constructor(lienzo: HTMLCanvasElement, series: Series) {
    this.lienzo = lienzo;
    this.series = series;
  }

  /** Desde cuándo se dibuja: lo que ocupan las últimas 400 muestras de la serie visible más larga. */
  private desde(ahora: number): number {
    let desde = ahora - 10_000;
    for (const s of this.series.lista) {
      if (!s.visible || !s.cantidad) continue;
      const i = Math.max(0, s.cantidad - MUESTRAS_A_LA_VISTA);
      desde = Math.min(desde, this.series.muestra(s, i).t);
    }
    return desde;
  }

  /**
   * Dibuja lo que hay hasta `ahora`. Con `deCero`, el margen se acomoda en el momento: es para cuando el
   * gráfico cambia por algo que tocó el usuario (otra vista, una serie menos) y no porque llegaron datos.
   */
  dibujar(ahora: number, deCero = false): void {
    const lienzo = this.lienzo;
    const caja = lienzo.getBoundingClientRect();
    if (caja.width < 10 || caja.height < 10) return;
    const dpr = window.devicePixelRatio || 1;
    const ancho = Math.round(caja.width * dpr);
    const alto = Math.round(caja.height * dpr);
    if (lienzo.width !== ancho || lienzo.height !== alto) {
      lienzo.width = ancho;
      lienzo.height = alto;
    }
    const c = lienzo.getContext('2d');
    if (!c) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, caja.width, caja.height);

    const css = getComputedStyle(lienzo);
    const color = (v: string) => css.getPropertyValue(v).trim();
    const W = caja.width;
    const H = caja.height;
    const der = 14;
    const arriba = 12;
    const abajo = 28;

    // Rango de tiempo y de valores
    const desde = this.desde(ahora);
    let min = Infinity;
    let max = -Infinity;
    for (const s of this.series.lista) {
      if (!s.visible) continue;
      for (let i = 0; i < s.cantidad; i++) {
        const m = this.series.muestra(s, i);
        if (m.t < desde || !Number.isFinite(m.v)) continue;
        const v = conTope(m.v);
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    if (!Number.isFinite(min)) {
      min = 0;
      max = 1;
    } else if (max - min < 1e-9) {
      const margen = Math.abs(max) > 1 ? Math.abs(max) * 0.1 : 1;
      min -= margen;
      max += margen;
    } else {
      // Un número guarda unas 16 cifras: el que le sigue a 10.000.000.000.000.000 termina en 2, y no hay
      // ninguno en el medio. El margen mide por lo menos varias veces esa distancia: si no, con dos números
      // enormes casi iguales el paso saldría más chico que ella y habría renglones con el mismo número
      const distancia = Math.max(Math.abs(min), Math.abs(max)) * Number.EPSILON;
      const margen = Math.max((max - min) * 0.08, distancia * 8);
      min -= margen;
      max += margen;
    }
    // La grilla va de un múltiplo del paso a otro
    const paso = pasoRedondo(max - min, 5);
    const primero = Math.floor(min / paso);
    const ultimo = Math.ceil(max / paso);
    const yDesde = primero * paso;
    const yHasta = ultimo * paso;

    // Los números del eje Y dicen cuánto lugar hace falta a la izquierda. Como todos llevan los mismos
    // decimales, el más largo está en una de las dos puntas
    const numero = formatoEje(Math.max(0, -Math.floor(Math.log10(paso))));
    const textoY = (v: number) => numero(Math.abs(v) < paso / 1e6 ? 0 : v);
    c.font = `500 12px ${css.getPropertyValue('--mono')}`;
    const mide = (texto: string) => c.measureText(texto).width;
    if (deCero) this.margen.soltar();
    const izq = this.margen.medir(Math.max(mide(textoY(yDesde)), mide(textoY(yHasta))), W, ahora);

    const x = (t: number) => izq + ((t - desde) / (ahora - desde)) * (W - izq - der);
    const y = (v: number) => arriba + (1 - (v - yDesde) / (yHasta - yDesde)) * (H - arriba - abajo);

    // Grilla y números del eje Y
    c.lineWidth = 1;
    c.strokeStyle = 'rgba(236, 235, 228, 0.10)';
    c.fillStyle = color('--silk-3');
    c.textAlign = 'right';
    c.textBaseline = 'middle';
    // Los renglones se cuentan antes de empezar. Sumando el paso hasta llegar a `yHasta` podía no terminar
    // nunca: a un número enorme, sumarle uno muy chico lo deja igual
    const renglones = Math.min(ultimo - primero, MAX_RENGLONES);
    for (let i = 0; i <= renglones; i++) {
      const v = (primero + i) * paso;
      const py = Math.round(y(v)) + 0.5;
      c.beginPath();
      c.moveTo(izq, py);
      c.lineTo(W - der, py);
      c.stroke();
      // Si ni con el margen más ancho entra, el número se aprieta en lugar de salirse por el borde
      c.fillText(textoY(v), izq - 10, py, izq - 12);
    }

    // Marcas del eje X: segundos (o minutos) hasta ahora. Hasta seis, y menos si la más nueva no entra al
    // lado de «ahora», con un espacio en el medio
    const segundos = (ahora - desde) / 1000;
    const textoT = (s: number) => (s >= 120 && s % 60 === 0 ? `−${s / 60} min` : `−${s} s`);
    const entra = (p: number) => (p / segundos) * (W - izq - der) >= mide(`${t.vistaGrafico.ahora} `) + mide(textoT(p)) / 2;
    const pasoT = PASOS_TIEMPO.find((p) => segundos / p <= 6 && entra(p)) ?? 3600;
    c.textAlign = 'center';
    c.textBaseline = 'top';
    for (let s = pasoT; s < segundos; s += pasoT) {
      const px = x(ahora - s * 1000);
      // La primera va siempre: con el margen ancho en un celular puede ser la única
      if (px < izq + 24 && s > pasoT) break;
      c.fillText(textoT(s), px, H - abajo + 9);
    }
    c.textAlign = 'right';
    c.fillText(t.vistaGrafico.ahora, W - der, H - abajo + 9);

    // Curvas
    c.save();
    c.beginPath();
    c.rect(izq, arriba - 2, W - izq - der, H - arriba - abajo + 4);
    c.clip();
    c.lineJoin = 'round';
    this.series.lista.forEach((s, i) => {
      if (!s.visible) return;
      const estilo = estiloDeSerie(i);
      c.strokeStyle = color(estilo.variable);
      c.lineWidth = 2;
      c.setLineDash(estilo.punteada ? [6, 4] : []);
      this.curva(c, s, desde, x, y);
    });
    c.restore();
  }

  private curva(c: CanvasRenderingContext2D, s: Serie, desde: number, x: (t: number) => number, y: (v: number) => number): void {
    c.beginPath();
    let levantado = true;
    for (let i = 0; i < s.cantidad; i++) {
      const m = this.series.muestra(s, i);
      if (m.t < desde) continue;
      if (!Number.isFinite(m.v)) {
        levantado = true;
        continue;
      }
      const py = y(conTope(m.v));
      if (levantado) c.moveTo(x(m.t), py);
      else c.lineTo(x(m.t), py);
      levantado = false;
    }
    c.stroke();
  }
}

/** El gráfico como imagen: lo que se ve en el canvas, sobre el fondo, con los nombres de las series arriba. */
export function imagenDelGrafico(
  lienzo: HTMLCanvasElement,
  series: { nombre: string; variable: string; punteada: boolean; ultimo: string }[],
): Promise<Blob | null> {
  const css = getComputedStyle(lienzo);
  const color = (v: string) => css.getPropertyValue(v).trim();
  const dpr = lienzo.width / Math.max(1, lienzo.getBoundingClientRect().width) || 1;
  const cabeza = 44;
  const imagen = document.createElement('canvas');
  imagen.width = lienzo.width;
  imagen.height = lienzo.height + Math.round(cabeza * dpr);
  const c = imagen.getContext('2d');
  if (!c) return Promise.resolve(null);
  c.fillStyle = color('--mask') || '#0d0f0e';
  c.fillRect(0, 0, imagen.width, imagen.height);

  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.textBaseline = 'middle';
  let x = 16;
  const y = cabeza / 2;
  for (const s of series) {
    c.strokeStyle = color(s.variable);
    c.lineWidth = 3;
    c.setLineDash(s.punteada ? [4, 3] : []);
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + 16, y);
    c.stroke();
    x += 24;
    c.font = `600 14px ${color('--font')}`;
    c.fillStyle = color('--silk');
    c.fillText(s.nombre, x, y);
    x += c.measureText(s.nombre).width + 8;
    c.font = `500 13px ${color('--mono')}`;
    c.fillStyle = color('--silk-2');
    c.fillText(s.ultimo, x, y);
    x += c.measureText(s.ultimo).width + 24;
  }
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.drawImage(lienzo, 0, Math.round(cabeza * dpr));
  return new Promise((listo) => imagen.toBlob(listo, 'image/png'));
}
