// Cómo se resetea cada placa con las líneas DTR y RTS del adaptador.
//
// Arduino (Uno, Nano, Mega…): DTR va al reset del micro por un capacitor. Al prender DTR, el
//   capacitor le da un pulso al reset. Se invierte DTR un momento y se vuelve a como estaba:
//   uno de los dos cambios lo prende, y ese es el que resetea.
// ESP32 (y ESP8266): las placas traen dos transistores. RTS prendido con DTR apagado baja EN
//   (el reset). Al soltarlo con los dos apagados, GPIO0 queda alto y arranca el programa, no el
//   modo de grabación. Al final se espera a que el chip lea sus pines de arranque y recién ahí
//   DTR y RTS vuelven a como los dejó el usuario.

import type { Senales } from './puerto.ts';

export type TipoReset = 'arduino' | 'esp32';

export const RESETS: Record<TipoReset, { nombre: string; detalle: string }> = {
  arduino: { nombre: 'Arduino', detalle: 'Pulso en DTR, como hace el IDE de Arduino' },
  esp32: { nombre: 'ESP32', detalle: 'Pulso en RTS con DTR apagado: reinicia y arranca tu programa' },
};

export interface ConSenales {
  senales(s: Senales): Promise<void>;
}

const pausa = (ms: number) => new Promise<void>((listo) => setTimeout(listo, ms));

export async function resetear(
  tipo: TipoReset,
  puerto: ConSenales,
  actuales: Senales,
  esperar: (ms: number) => Promise<void> = pausa,
): Promise<void> {
  if (tipo === 'arduino') {
    await puerto.senales({ dtr: !actuales.dtr, rts: actuales.rts });
    await esperar(100);
    await puerto.senales(actuales);
    return;
  }
  await puerto.senales({ dtr: false, rts: true });
  await esperar(100);
  await puerto.senales({ dtr: false, rts: false });
  await esperar(250);
  if (actuales.dtr || actuales.rts) await puerto.senales(actuales);
}
