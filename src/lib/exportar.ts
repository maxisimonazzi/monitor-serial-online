// El .txt con todo lo que hay en la consola, con la hora como se está viendo.
// Lo enviado va con →, los avisos del monitor con •, y los pedazos de una línea larga vuelven a unirse.

import { horaDelta, horaReloj } from './formato.ts';
import { AVISO, TX, type Registro } from './registro.ts';
import type { Hora } from './vista-consola.ts';

export function textoParaExportar(reg: Registro, hora: Hora): string {
  const partes: string[] = [];
  for (let k = 0; k < reg.n; k++) {
    if (reg.empiezaRenglon(k)) {
      if (hora === 'reloj') partes.push(horaReloj(reg.t[k]), '  ');
      else if (hora === 'delta') partes.push(horaDelta(k === 0 ? 0 : reg.t[k] - reg.t[k - 1]), '  ');
      const tipo = reg.tipoDe(k);
      if (tipo === TX) partes.push('→ ');
      else if (tipo >= AVISO) partes.push('• ');
    }
    partes.push(reg.textoDe(k));
    if (reg.terminaRenglon(k)) partes.push('\n');
  }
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
