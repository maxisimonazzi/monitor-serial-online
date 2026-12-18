// El gráfico en un canvas, dibujado a mano: grilla en serigrafía y una curva por serie con los
// colores de los materiales de la placa. El eje X es el tiempo hasta ahora; el Y se ajusta solo.

import { formatoNumero, t } from '../idiomas/index.ts';
import type { Serie, Series } from './series.ts';

/** Muestras que entran en el ancho del gráfico: definen cuánto tiempo se ve. */
const MUESTRAS_A_LA_VISTA = 400;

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

export class VistaGrafico {
  private readonly lienzo: HTMLCanvasElement;
  private readonly series: Series;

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

  dibujar(ahora: number): void {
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
    const izq = 56;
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
        if (m.v < min) min = m.v;
        if (m.v > max) max = m.v;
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
      const margen = (max - min) * 0.08;
      min -= margen;
      max += margen;
    }
    const paso = pasoRedondo(max - min, 5);
    const yDesde = Math.floor(min / paso) * paso;
    const yHasta = Math.ceil(max / paso) * paso;

    const x = (t: number) => izq + ((t - desde) / (ahora - desde)) * (W - izq - der);
    const y = (v: number) => arriba + (1 - (v - yDesde) / (yHasta - yDesde)) * (H - arriba - abajo);

    // Grilla y números del eje Y
    const decimales = Math.max(0, -Math.floor(Math.log10(paso)));
    const numero = formatoEje(decimales);
    c.lineWidth = 1;
    c.strokeStyle = 'rgba(236, 235, 228, 0.10)';
    c.fillStyle = color('--silk-3');
    c.font = `500 12px ${css.getPropertyValue('--mono')}`;
    c.textAlign = 'right';
    c.textBaseline = 'middle';
    for (let v = yDesde; v <= yHasta + paso / 2; v += paso) {
      const py = Math.round(y(v)) + 0.5;
      c.beginPath();
      c.moveTo(izq, py);
      c.lineTo(W - der, py);
      c.stroke();
      c.fillText(numero(Math.abs(v) < paso / 1e6 ? 0 : v), izq - 10, py);
    }

    // Marcas del eje X: segundos (o minutos) hasta ahora
    const segundos = (ahora - desde) / 1000;
    const pasoT = PASOS_TIEMPO.find((p) => segundos / p <= 6) ?? 3600;
    c.textAlign = 'center';
    c.textBaseline = 'top';
    for (let s = pasoT; s < segundos; s += pasoT) {
      const px = x(ahora - s * 1000);
      if (px < izq + 24) break;
      c.fillText(s >= 120 && s % 60 === 0 ? `−${s / 60} min` : `−${s} s`, px, H - abajo + 9);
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
      if (levantado) c.moveTo(x(m.t), y(m.v));
      else c.lineTo(x(m.t), y(m.v));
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
