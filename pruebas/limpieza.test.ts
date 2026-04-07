import { test } from 'node:test';
import assert from 'node:assert/strict';
import { largoDelFin, limpiar, textoVisible } from '../src/lib/limpieza.ts';

const bytes = (s: string) => new TextEncoder().encode(s);

test('reconoce el fin de línea: LF, CR LF y CR solo', () => {
  assert.equal(largoDelFin(bytes('')), 0);
  assert.equal(largoDelFin(bytes('hola')), 0);
  assert.equal(largoDelFin(bytes('hola\n')), 1);
  assert.equal(largoDelFin(bytes('hola\r\n')), 2);
  assert.equal(largoDelFin(bytes('hola\r')), 1);
  assert.equal(largoDelFin(bytes('\n')), 1);
});

test('saca los colores de la terminal que manda ESP-IDF', () => {
  assert.equal(textoVisible(bytes('\x1b[0;32mI (31) boot: listo\x1b[0m\r\n')), 'I (31) boot: listo');
  assert.equal(limpiar('\x1b[1;31mE\x1b[0m'), 'E');
});

test('saca una secuencia de escape cortada al final', () => {
  assert.equal(limpiar('hola\x1b[0;3'), 'hola');
  assert.equal(limpiar('hola\x1b'), 'hola');
});

test('saca los títulos de ventana (OSC) y los escapes cortos', () => {
  assert.equal(limpiar('\x1b]0;titulo\x07texto'), 'texto');
  assert.equal(limpiar('\x1b]0;titulo\x1b\\texto'), 'texto');
  assert.equal(limpiar('a\x1b7b\x1b8c'), 'abc');
  assert.equal(limpiar('\x1b(Bx'), 'x');
});

test('pasa las tabulaciones a espacios hasta la columna múltiplo de 8', () => {
  assert.equal(limpiar('a\tb'), 'a' + ' '.repeat(7) + 'b');
  assert.equal(limpiar('abcdefgh\tx'), 'abcdefgh' + ' '.repeat(8) + 'x');
  assert.equal(limpiar('\t'), ' '.repeat(8));
});

test('muestra los caracteres de control con su símbolo', () => {
  assert.equal(limpiar('\x00\x07\x7f'), '␀␇␡');
  assert.equal(limpiar('a\x0cb'), 'a␌b');
});

test('decodifica UTF-8 y marca los bytes inválidos', () => {
  assert.equal(textoVisible(bytes('60.0 °C\n')), '60.0 °C');
  assert.equal(textoVisible(new Uint8Array([0x61, 0xff, 0x62])), 'a�b');
});

test('deja igual el texto que no tiene nada raro', () => {
  const s = 'setpoint:50 temp:41.20 pwm:88';
  assert.equal(limpiar(s), s);
});
