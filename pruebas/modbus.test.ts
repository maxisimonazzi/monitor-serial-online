import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armarPedido, crcBien, decodificar, esTrama, largosDe, leerValor, leerValores, partirTramas } from '../src/lib/modbus.ts';

const h = (s: string) => Uint8Array.from(s.trim().split(/\s+/).map((x) => parseInt(x, 16)));
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');

// Los ejemplos de siempre de la especificación (esclavo 0x11)
const LEER = h('11 03 00 6B 00 03 76 87');
const LEIDOS = h('11 03 06 AE 41 56 52 43 40 49 AD');
const ESCRIBIR_UNO = h('11 06 00 01 00 03 9A 9B');
const ESCRIBIR_VARIOS = h('11 10 00 01 00 02 04 00 0A 01 02 C6 F0');
const ESCRIBIO_VARIOS = h('11 10 00 01 00 02 12 98');
const LEER_BOBINAS = h('11 01 00 13 00 25 0E 84');
const BOBINAS = h('11 01 05 CD 6B B2 0E 1B 45 E6');
const ERROR = h('0A 81 02 B0 53');

test('el CRC de las tramas de la especificación da bien, y con un bit cambiado da mal', () => {
  for (const t of [LEER, LEIDOS, ESCRIBIR_UNO, ESCRIBIR_VARIOS, ESCRIBIO_VARIOS, LEER_BOBINAS, BOBINAS, ERROR]) {
    assert.ok(crcBien(t), hex(t));
    const rota = t.slice();
    rota[2] ^= 0x10;
    assert.ok(!crcBien(rota), `rota: ${hex(rota)}`);
  }
});

test('el largo sale de la función: fijo, o del byte de cantidad', () => {
  assert.deepEqual(largosDe(h('11 03')), { pedido: 8, respuesta: 0 });
  assert.deepEqual(largosDe(h('11 03 06')), { pedido: 8, respuesta: 11 });
  assert.deepEqual(largosDe(h('11 10 00 01 00 02 04')), { pedido: 13, respuesta: 8 });
  assert.deepEqual(largosDe(h('0A 81')), { pedido: 0, respuesta: 5 });
  assert.equal(largosDe(h('01 41')), null, 'una función que no se conoce');
  assert.ok(esTrama(LEIDOS));
  assert.ok(!esTrama(LEIDOS.subarray(0, 10)), 'le falta un byte');
});

test('lo que llega junto se parte en tramas, y el ruido queda aparte', () => {
  const junto = Uint8Array.from([...LEER, ...LEIDOS]);
  assert.deepEqual(partirTramas(junto), [8, 11]);
  const conRuido = Uint8Array.from([0xff, ...LEER, 0x00, 0x00, ...LEIDOS]);
  assert.deepEqual(partirTramas(conRuido), [1, 8, 2, 11]);
  const rota = LEIDOS.slice();
  rota[5] ^= 1;
  assert.deepEqual(partirTramas(Uint8Array.from([...rota, ...LEER])), [11, 8], 'la del CRC mal queda sola');
});

test('lee un pedido y su respuesta, que dice a qué registros corresponde', () => {
  const pedido = decodificar(LEER);
  assert.equal(pedido.clase, 'pedido');
  assert.equal(pedido.texto, 'Esclavo 17: leer 3 registros desde 107');
  const respuesta = decodificar(LEIDOS, pedido);
  assert.equal(respuesta.clase, 'respuesta');
  assert.equal(respuesta.texto, 'Esclavo 17: registros 107 a 109: 44609 22098 17216');
  assert.equal(decodificar(LEIDOS).texto, 'Esclavo 17: 3 registros: 44609 22098 17216', 'sin el pedido no sabe cuáles son');
});

test('las escrituras, las bobinas y los errores', () => {
  assert.equal(decodificar(ESCRIBIR_UNO).texto, 'Esclavo 17: escribir 3 en el registro 1');
  const eco = decodificar(ESCRIBIR_UNO, decodificar(ESCRIBIR_UNO));
  assert.equal(eco.texto, 'Esclavo 17: escribió 3 en el registro 1', 'la respuesta repite el pedido');
  assert.equal(decodificar(ESCRIBIR_VARIOS).texto, 'Esclavo 17: escribir 2 registros desde 1: 10 258');
  assert.equal(decodificar(ESCRIBIO_VARIOS).texto, 'Esclavo 17: escribió 2 registros desde 1');
  const bobinas = decodificar(BOBINAS, decodificar(LEER_BOBINAS));
  assert.equal(bobinas.texto, 'Esclavo 17: bobinas 19 a 55: 10110011 11010110 01001101 01110000 11011');
  const error = decodificar(ERROR);
  assert.equal(error.clase, 'excepcion');
  assert.equal(error.texto, 'Esclavo 10: error 02, dirección fuera de rango (leer bobinas)');
});

test('con el CRC mal lo dice y muestra el que tendría que tener', () => {
  const t = decodificar(h('01 03 00 00 00 04 44 08'));
  assert.equal(t.crcBien, false);
  assert.equal(t.texto, 'Esclavo 1: leer 4 registros desde 0 · CRC mal, tendría que ser 44 09');
  assert.equal(decodificar(h('01 03 00')).texto, 'Muy corta para ser una trama (3 bytes)');
  assert.match(decodificar(h('01 03 00 00 00 04 44 09 00')).texto, /con 9 bytes no cierra/);
});

test('arma los pedidos de las funciones 03, 04, 06 y 16 con su CRC', () => {
  const p = (x: object) => {
    const r = armarPedido({ esclavo: 1, funcion: 3, desde: 0, cantidad: 4, valores: [0], ...x });
    return 'bytes' in r ? hex(r.bytes) : r.error;
  };
  assert.equal(p({}), '01 03 00 00 00 04 44 09');
  assert.equal(p({ esclavo: 0x11, desde: 107, cantidad: 3 }), hex(LEER));
  assert.equal(p({ esclavo: 0x11, funcion: 6, desde: 1, valores: [3] }), hex(ESCRIBIR_UNO));
  assert.equal(p({ esclavo: 0x11, funcion: 16, desde: 1, valores: [10, 258] }), hex(ESCRIBIR_VARIOS));
  assert.match(p({ funcion: 4 }), /^01 04 00 00 00 04/);
  assert.equal(p({ cantidad: 126 }), 'Se pueden leer de 1 a 125 registros');
  assert.equal(p({ esclavo: 248 }), 'El esclavo va de 0 (a todos) a 247');
  assert.equal(p({ desde: 65535, cantidad: 2 }), 'Se pasa del último registro (65535)');
});

test('los valores se escriben en decimal, negativos o en hex', () => {
  assert.equal(leerValor('100'), 100);
  assert.equal(leerValor('-1'), 0xffff);
  assert.equal(leerValor('0x1F4'), 500);
  assert.equal(leerValor('65536'), null);
  assert.equal(leerValor('1,5'), null);
  assert.deepEqual(leerValores('1, 2;3  0x10'), [1, 2, 3, 16]);
  assert.equal(leerValores('1 dos'), null);
});
