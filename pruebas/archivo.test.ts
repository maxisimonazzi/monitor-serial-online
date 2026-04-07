import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EnvioArchivo, OPCIONES_ARCHIVO, pedazos, textoCrc } from '../src/lib/archivo.ts';
import { crc32 } from '../src/lib/crc.ts';

const bytes = (s: string) => new TextEncoder().encode(s);
const texto = (b: Uint8Array) => new TextDecoder().decode(b);
const sinEsperar = async () => {};

test('crc32: el valor de referencia y de a pedazos', () => {
  assert.equal(crc32(bytes('123456789')), 0xcbf43926);
  assert.equal(crc32(new Uint8Array(0)), 0);
  const todo = bytes('El veloz murciélago hindú comía feliz cardillo y kiwi');
  assert.equal(crc32(todo.subarray(10), crc32(todo.subarray(0, 10))), crc32(todo));
  assert.equal(textoCrc(0xcbf43926), 'CBF43926');
  assert.equal(textoCrc(0x1a), '0000001A');
});

test('pedazos: de a bytes, el último más corto', () => {
  const datos = new Uint8Array(10).map((_, i) => i);
  const partes = [...pedazos(datos, 64)];
  assert.equal(partes.length, 1);
  const chicos = [...pedazos(new Uint8Array(300), 64)];
  assert.deepEqual(chicos.map((p) => p.length), [64, 64, 64, 64, 44]);
});

test('pedazos: línea por línea, cada una con su fin y la última aunque no lo tenga', () => {
  const partes = [...pedazos(bytes('G0 X1\nG1 Y2\r\n\nM2'), 'linea')].map(texto);
  assert.deepEqual(partes, ['G0 X1\n', 'G1 Y2\r\n', '\n', 'M2']);
  // Una "línea" enorme (un binario sin saltos) se corta igual, de a 4 kB
  assert.deepEqual([...pedazos(new Uint8Array(9000), 'linea')].map((p) => p.length), [4096, 4096, 808]);
});

test('archivo: sale entero, en orden, con pausas solo entre pedazos', async () => {
  const datos = new Uint8Array(2500).map((_, i) => (i * 7) & 0xff);
  const envio = new EnvioArchivo('a.bin', datos, { pedazo: 1024, pausa: 5 });
  const salieron: Uint8Array[] = [];
  const pausas: number[] = [];
  let t = 0;
  await envio.mandar(
    async (b) => void salieron.push(b.slice()),
    async (ms) => void pausas.push(ms),
    () => (t += 10),
  );
  assert.equal(envio.fase, 'listo');
  assert.equal(envio.enviados, 2500);
  assert.deepEqual(salieron.map((b) => b.length), [1024, 1024, 452]);
  const juntos = new Uint8Array(2500);
  let i = 0;
  for (const b of salieron) juntos.set(b, (i += b.length) - b.length);
  assert.deepEqual(juntos, datos);
  assert.deepEqual(pausas, [5, 5]);
  assert.equal(envio.crc, crc32(datos));
  assert.ok(envio.fin > envio.inicio);
});

test('archivo: cada pedazo sale recién cuando terminó el anterior', async () => {
  const envio = new EnvioArchivo('b.bin', new Uint8Array(300), { pedazo: 64, pausa: 0 });
  let escribiendo = 0;
  let maximo = 0;
  await envio.mandar(
    async () => {
      maximo = Math.max(maximo, ++escribiendo);
      await new Promise((r) => setTimeout(r, 1));
      escribiendo--;
    },
    sinEsperar,
    () => 0,
  );
  assert.equal(maximo, 1);
  assert.equal(envio.fase, 'listo');
});

test('archivo: cancelar corta después del pedazo que está saliendo', async () => {
  const envio = new EnvioArchivo('c.bin', new Uint8Array(1000), { pedazo: 256, pausa: 0 });
  let n = 0;
  await envio.mandar(
    async () => {
      if (++n === 2) envio.cancelar();
    },
    sinEsperar,
    () => 0,
  );
  assert.equal(envio.fase, 'cancelado');
  assert.equal(envio.enviados, 512);
  assert.equal(envio.motivo, '');
});

test('archivo: si la escritura falla, queda el motivo y lo que salió', async () => {
  const envio = new EnvioArchivo('d.bin', new Uint8Array(1000), OPCIONES_ARCHIVO);
  await envio.mandar(
    async () => {
      throw new Error('se desconectó la placa');
    },
    sinEsperar,
    () => 0,
  );
  assert.equal(envio.fase, 'fallo');
  assert.equal(envio.motivo, 'se desconectó la placa');
  assert.equal(envio.enviados, 0);
});

test('archivo: si se cierra el puerto en el medio, se corta con ese motivo', async () => {
  const envio = new EnvioArchivo('e.bin', new Uint8Array(4096), { pedazo: 1024, pausa: 0 });
  await envio.mandar(
    async () => {
      if (envio.enviados === 2048) {
        // Lo que pasa al cerrar: se corta el envío y la escritura que estaba saliendo falla
        envio.cancelar('se cerró el puerto');
        throw new Error('The stream was aborted');
      }
    },
    sinEsperar,
    () => 0,
  );
  assert.equal(envio.fase, 'cancelado');
  assert.equal(envio.motivo, 'se cerró el puerto');
  assert.equal(envio.enviados, 2048);
});

test('archivo: la velocidad cuenta lo que salió en el tiempo que pasó', async () => {
  const envio = new EnvioArchivo('f.bin', new Uint8Array(2000), { pedazo: 1024, pausa: 0 });
  let t = 1000;
  await envio.mandar(sinEsperar, sinEsperar, () => (t += 500));
  // empezó en 1500, terminó en 3000 (dos pedazos y el final): 2000 bytes en 1,5 s
  assert.equal(Math.round(envio.velocidad(0)), 1333);
});
