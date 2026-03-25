// El .txt con todo lo que hay en la consola, con la hora como se está viendo.
// Lo enviado va con →, los avisos del monitor con •, y los pedazos de una línea larga vuelven a unirse.

import { horaDelta, horaReloj } from './formato.ts';
import { AVISO, TX, type Registro } from './registro.ts';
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
