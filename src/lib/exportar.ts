// Lo que se baja: el .txt con todo lo de la consola, el .csv con los números del gráfico y el .png
// del gráfico. En el .txt lo enviado va con →, los avisos del monitor con •, y los pedazos de una
// línea larga vuelven a unirse.

import { horaDelta, horaReloj } from './formato.ts';
import { AVISO, CONTINUA, CORTADA, RX, TX, type Registro } from './registro.ts';
import { leerValores } from './series.ts';
import type { Hora } from './vista-consola.ts';

/** Una línea del registro como va al archivo, con su salto de línea si termina el renglón. */
export function lineaParaExportar(reg: Registro, k: number, hora: Hora): string {
  let s = '';
  if (reg.empiezaRenglon(k)) {
    if (hora === 'reloj') s += `${horaReloj(reg.t[k])}  `;
    else if (hora === 'delta') s += `${horaDelta(k === 0 ? 0 : reg.t[k] - reg.t[k - 1])}  `;
    const tipo = reg.tipoDe(k);
    if (tipo === TX) s += '→ ';
    else if (tipo >= AVISO) s += '• ';
  }
  s += reg.textoDe(k);
  if (reg.terminaRenglon(k)) s += '\n';
  return s;
}

export function textoParaExportar(reg: Registro, hora: Hora): string {
  const partes: string[] = [];
  for (let k = 0; k < reg.n; k++) partes.push(lineaParaExportar(reg, k, hora));
  return partes.join('');
}

const decimal = new Intl.NumberFormat('es-AR', { useGrouping: false, maximumFractionDigits: 6 });
const segundos = new Intl.NumberFormat('es-AR', { useGrouping: false, minimumFractionDigits: 3, maximumFractionDigits: 3 });

/**
 * Todos los números que llegaron, una fila por línea con valores. Separado con punto y coma y con coma
 * decimal, que es como lo abre Excel en castellano. null si no hay ningún número.
 */
export function csvDeSeries(reg: Registro): string | null {
  const nombres: string[] = [];
  const columna = new Map<string, number>();
  const filas: string[] = [];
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
      celdas[i] = Number.isFinite(valor) ? decimal.format(valor) : '';
    }
    filas.push([horaReloj(reg.t[k]), segundos.format((reg.t[k] - inicio) / 1000), ...celdas.map((c) => c ?? '')].join(';'));
  }
  if (!filas.length) return null;
  const titulo = ['hora', 'segundos', ...nombres.map((n) => (/[;"\n]/.test(n) ? `"${n.replace(/"/g, '""')}"` : n))].join(';');
  // Las filas con menos columnas se completan para que todas tengan las mismas
  const ancho = nombres.length + 2;
  return [titulo, ...filas.map((f) => f + ';'.repeat(Math.max(0, ancho - 1 - (f.match(/;/g)?.length ?? 0))))].join('\r\n') + '\r\n';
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
