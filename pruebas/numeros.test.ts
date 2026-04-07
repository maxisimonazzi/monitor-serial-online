import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anchoColumna, flotante, numeros } from '../src/lib/numeros.ts';

const h = (s: string) => Uint8Array.from(s.trim().split(/\s+/).map((x) => parseInt(x, 16)));

test('enteros de 8 y 16 bits, con y sin signo, en los dos órdenes', () => {
  const b = h('FF 01 00 80');
  assert.equal(numeros(b, 'u8', 'le'), '255   1   0 128');
  assert.equal(numeros(b, 'i8', 'le'), '  -1    1    0 -128');
  assert.equal(numeros(b, 'u16', 'le'), '  511 32768');
  assert.equal(numeros(b, 'u16', 'be'), '65281   128');
  assert.equal(numeros(b, 'i16', 'le'), '   511 -32768');
});

test('enteros de 32 bits', () => {
  const b = h('78 56 34 12 FF FF FF FF');
  assert.equal(numeros(b, 'u32', 'le'), ' 305419896 4294967295');
  assert.equal(numeros(b, 'i32', 'le'), '  305419896          -1');
  assert.equal(numeros(b, 'u32', 'be'), '2018915346 4294967295');
});

test('float32 como los manda un Arduino (little endian), con coma decimal', () => {
  // 23,5 y 1013,25
  const b = h('00 00 BC 41 00 50 7D 44');
  assert.equal(numeros(b, 'f32', 'le'), '      23,5    1013,25');
  assert.equal(numeros(h('41 BC 00 00'), 'f32', 'be'), '      23,5');
});

test('float32 grandes, chicos y raros en pocas letras', () => {
  assert.equal(flotante(0.1), '0,1');
  assert.equal(flotante(-0.0123456789), '-0,0123457');
  assert.equal(flotante(1234567.8), '1234570');
  assert.equal(flotante(3.4e38), '3,4e+38');
  assert.equal(flotante(-1.17549e-38), '-1,175e-38');
  assert.equal(flotante(NaN), 'NaN');
  assert.equal(flotante(-Infinity), '-∞');
  for (const v of [-1.234567e-12, -9999999.5, -0.01, 123456.7]) assert.ok(flotante(v).length <= 10, flotante(v));
});

test('los bytes que sobran no se muestran', () => {
  assert.equal(numeros(h('01 00 02'), 'u16', 'le'), '    1');
  assert.equal(numeros(h('01 02 03'), 'f32', 'le'), '');
});

test('el ancho de la columna según cuántos bytes van por fila', () => {
  assert.equal(anchoColumna('ascii', 16), 16);
  assert.equal(anchoColumna('u8', 8), 31);
  assert.equal(anchoColumna('i16', 16), 55);
  assert.equal(anchoColumna('f32', 8), 21);
});
