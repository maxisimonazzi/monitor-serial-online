// Lo que se baja: el .txt con todo lo de la consola, el .csv con los números del gráfico y el .png
// del gráfico. En el .txt lo enviado va con →, los avisos del monitor con •, y los pedazos de una
// línea larga vuelven a unirse. Con el CR que vuelve al principio, cada renglón va como quedó escrito.
// Con varios puertos, también todo junto en un .txt, ordenado por hora y con el puerto en cada renglón.

import { formatoNumero, t } from '../idiomas/index.ts';
import { horaDelta, horaReloj } from './formato.ts';
import { AVISO, CONTINUA, CORTADA, RX, TX, type Registro } from './registro.ts';
import { leerValores } from './series.ts';
import type { Hora } from './vista-consola.ts';

/**
 * Una línea del registro como va al archivo, con su salto de línea si termina el renglón. Con `terminal`
 * (el CR que vuelve al principio), las pisadas no van y la última de cada renglón lleva lo que quedó.
 */
export function lineaParaExportar(reg: Registro, k: number, hora: Hora, terminal = false, prefijo = ''): string {
  if (terminal && reg.pisada(k)) return '';
  // Un renglón de terminal lleva la hora de su primera línea
  const r = terminal ? reg.renglon[k] : k;
  let s = '';
  if (reg.empiezaRenglon(r)) {
    if (hora === 'reloj') s += `${horaReloj(reg.t[r])}  `;
    else if (hora === 'delta') s += `${horaDelta(r === 0 ? 0 : reg.t[r] - reg.t[r - 1])}  `;
    s += prefijo;
    const tipo = reg.tipoDe(k);
    if (tipo === TX) s += '→ ';
    else if (tipo >= AVISO) s += '• ';
  }
  s += terminal && r !== k ? reg.renglonDe(k).texto : reg.textoDe(k);
  if (reg.terminaRenglon(k)) s += '\n';
  return s;
}

export function textoParaExportar(reg: Registro, hora: Hora, terminal = false): string {
  const partes: string[] = [];
  for (let k = 0; k < reg.n; k++) partes.push(lineaParaExportar(reg, k, hora, terminal));
  return partes.join('');
}

/** Un puerto para exportar junto con los demás. */
export interface FuenteExportar {
  /** Cómo se lo nombra en cada renglón, por ejemplo P1. */
  ref: string;
  /** Lo que se cuenta de él al principio del archivo: el perfil, el adaptador, la velocidad. */
  detalle: string;
  reg: Registro;
  terminal: boolean;
}

/**
 * Lo de varios puertos en un solo texto, ordenado por la hora de cada renglón y con la hora del reloj
 * (sin ella no se podría seguir el orden). Arriba dice qué es cada puerto. Un renglón largo, que llega en
 * pedazos, va entero: no se mezcla con lo de otro puerto.
 */
export function textoJuntos(fuentes: FuenteExportar[]): string {
  const ancho = Math.max(0, ...fuentes.map((f) => f.ref.length));
  const partes = fuentes.map((f) => `${f.ref.padEnd(ancho)}  ${f.detalle}\n`);
  partes.push('\n');
  const cursores = fuentes.map(() => 0);
  for (;;) {
    let cual = -1;
    let t = Infinity;
    for (let i = 0; i < fuentes.length; i++) {
      const { reg } = fuentes[i];
      if (cursores[i] < reg.n && reg.t[cursores[i]] < t) {
        t = reg.t[cursores[i]];
        cual = i;
      }
    }
    if (cual < 0) break;
    const { reg, ref, terminal } = fuentes[cual];
    const prefijo = `${ref.padEnd(ancho)}  `;
    let k = cursores[cual];
    let termina = false;
    while (k < reg.n && !termina) {
      partes.push(lineaParaExportar(reg, k, 'reloj', terminal, prefijo));
      termina = reg.terminaRenglon(k);
      k++;
    }
    // Lo último de un puerto puede no haber terminado su renglón: lo de otro va en el siguiente
    if (!termina) partes.push('\n');
    cursores[cual] = k;
  }
  return partes.join('');
}

// Los números siguen al idioma: coma decimal en castellano, punto en inglés
const decimal = formatoNumero({ useGrouping: false, maximumFractionDigits: 6 });
const segundos = formatoNumero({ useGrouping: false, minimumFractionDigits: 3, maximumFractionDigits: 3 });

/**
 * Todos los números que llegaron, una fila por línea con valores. Separado con punto y coma y con coma
 * decimal, que es como lo abre Excel en castellano. null si no hay ningún número.
 * En inglés va con coma y punto decimal: el separador sale del diccionario.
 */
export function csvDeSeries(reg: Registro): string | null {
  const separador = t.exportar.separador;
  /** Una celda que tiene el separador, comillas o un salto de línea va entre comillas. */
  const celda = (texto: string) => (texto.includes(separador) || /["\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto);
  const nombres: string[] = [];
  const columna = new Map<string, number>();
  const filas: string[][] = [];
  let inicio = NaN;
  for (let k = 0; k < reg.n; k++) {
    if (reg.tipoDe(k) !== RX || reg.tipo[k] & (CORTADA | CONTINUA)) continue;
    const valores = leerValores(reg.textoDe(k));
    if (!valores) continue;
    if (Number.isNaN(inicio)) inicio = reg.t[k];
    const celdas: string[] = [];
    for (const { nombre, valor } of valores) {
      let i = columna.get(nombre);
      if (i === undefined) {
        i = nombres.length;
        columna.set(nombre, i);
        nombres.push(nombre);
      }
      celdas[i] = Number.isFinite(valor) ? decimal(valor) : '';
    }
    filas.push([horaReloj(reg.t[k]), segundos((reg.t[k] - inicio) / 1000), ...Array.from(celdas, (c) => c ?? '')]);
  }
  if (!filas.length) return null;
  // Las filas con menos columnas se completan para que todas tengan las mismas
  const ancho = nombres.length + 2;
  const linea = (fila: string[]) => fila.map(celda).join(separador) + separador.repeat(Math.max(0, ancho - fila.length));
  return [linea([t.exportar.hora, t.exportar.segundos, ...nombres]), ...filas.map(linea)].join('\r\n') + '\r\n';
}

/** Hace que el navegador baje el archivo. */
export function bajarArchivo(nombre: string, contenido: string | Blob, tipo = 'text/plain;charset=utf-8'): void {
  const blob = typeof contenido === 'string' ? new Blob([contenido], { type: tipo }) : contenido;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
