import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mensajeLecturaCortada, Puerto } from '../src/lib/puerto.ts';
import type { Opciones } from '../src/lib/puerto.ts';

const OPCIONES: Opciones = { baudios: 115200, datos: 8, paridad: 'none', parada: 1, flujo: 'none' };
const CH9102 = { usbVendorId: 0x1a86, usbProductId: 0x55d4 };
const CP2102 = { usbVendorId: 0x10c4, usbProductId: 0xea60 };
const FIREFOX_WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:162.0) Gecko/20100101 Firefox/162.0';
const FIREFOX_LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0';
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';

/** Un puerto de mentira: la prueba decide cuándo termina la lectura y si avisa que se desenchufó. */
class PuertoFalso extends EventTarget {
  readable: ReadableStream<Uint8Array> | null = null;
  writable: WritableStream<Uint8Array> | null = null;
  connected: boolean | undefined = undefined;
  control: ReadableStreamDefaultController<Uint8Array> | null = null;
  cerrado = false;

  async open(): Promise<void> {
    this.readable = new ReadableStream<Uint8Array>({
      start: (c) => {
        this.control = c;
      },
    });
  }

  async close(): Promise<void> {
    this.cerrado = true;
    this.readable = null;
  }

  getInfo(): SerialPortInfo {
    return CH9102;
  }

  async setSignals(): Promise<void> {}
}

/** Abre el puerto de mentira y empieza a leer. `llego` se cumple cuando el monitor avisa que lo perdió. */
async function abrir(falso: PuertoFalso) {
  const avisos: { detalle: string; esperar: boolean }[] = [];
  let avisar = () => {};
  const llego = new Promise<void>((listo) => (avisar = listo));
  const puerto = new Puerto({
    datos() {},
    errorLinea() {},
    perdido(detalle, esperar) {
      avisos.push({ detalle, esperar });
      avisar();
    },
  });
  await puerto.abrir(falso as unknown as SerialPort, OPCIONES, { dtr: false, rts: false });
  puerto.empezarLectura();
  return { puerto, avisos, llego };
}

test('el navegador corta la lectura con la placa enchufada: lo dice y no espera que vuelva', async () => {
  const falso = new PuertoFalso();
  const { puerto, avisos, llego } = await abrir(falso);
  // Como Firefox con algunos drivers de WCH: la lectura termina sola y no llega aviso de desenchufe
  falso.control!.close();
  await llego;
  assert.deepEqual(avisos, [{ detalle: 'El navegador cortó la lectura con la placa enchufada', esperar: false }]);
  assert.equal(falso.cerrado, true);
  assert.equal(puerto.abierto, false);
});

test('Firefox hasta la 162 termina la lectura al desenchufar y avisa aparte: se espera que vuelva', async () => {
  const falso = new PuertoFalso();
  const { avisos, llego } = await abrir(falso);
  falso.control!.close();
  falso.dispatchEvent(new Event('disconnect'));
  await llego;
  assert.deepEqual(avisos, [{ detalle: 'Se desconectó la placa', esperar: true }]);
});

test('el aviso de desenchufe puede llegar un rato después del fin de la lectura', async () => {
  const falso = new PuertoFalso();
  const { avisos, llego } = await abrir(falso);
  falso.control!.close();
  setTimeout(() => (falso.connected = false), 200);
  await llego;
  assert.deepEqual(avisos, [{ detalle: 'Se desconectó la placa', esperar: true }]);
});

test('un error de red sigue siendo un desenchufe, sin esperar nada', async () => {
  const falso = new PuertoFalso();
  const { avisos, llego } = await abrir(falso);
  falso.control!.error(new DOMException('The device has been lost.', 'NetworkError'));
  await llego;
  assert.deepEqual(avisos, [{ detalle: 'Se desconectó la placa', esperar: true }]);
});

test('al cerrar el puerto nosotros no avisa nada', async () => {
  const falso = new PuertoFalso();
  const { puerto, avisos } = await abrir(falso);
  await puerto.cerrar();
  assert.deepEqual(avisos, []);
  assert.equal(falso.cerrado, true);
});

test('el aviso nombra a Firefox y, en Windows con un adaptador WCH, el driver', () => {
  const conDriver =
    'Firefox cortó la lectura con la placa enchufada. Pasa en Windows con algunos drivers de WCH (CH340, CH9102): probá con Chrome o Edge, o actualizá el driver';
  const sinDriver = 'Firefox cortó la lectura con la placa enchufada. Probá con Chrome o Edge';
  assert.equal(mensajeLecturaCortada(FIREFOX_WINDOWS, CH9102), conDriver);
  assert.equal(mensajeLecturaCortada(FIREFOX_WINDOWS, CP2102), sinDriver);
  assert.equal(mensajeLecturaCortada(FIREFOX_WINDOWS, null), sinDriver);
  assert.equal(mensajeLecturaCortada(FIREFOX_LINUX, CH9102), sinDriver);
  assert.equal(mensajeLecturaCortada(CHROME, CH9102), 'El navegador cortó la lectura con la placa enchufada');
});
