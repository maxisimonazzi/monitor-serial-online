import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claseDeEstilo, color256, colorRgb, INVERSO, limpiar, NEGRITA, SUBRAYADO, visible } from '../src/lib/limpieza.ts';
import { segmentar } from '../src/lib/vista-consola.ts';

const bytes = (s: string) => new TextEncoder().encode(s);

test('los colores de ESP-IDF quedan como tramos con su estilo', () => {
  const v = visible(bytes('\x1b[0;32mI (31) boot\x1b[0m\r\n'));
  assert.equal(v.texto, 'I (31) boot');
  assert.deepEqual(v.tramos, [0, 11, 3]);
  const e = visible(bytes('\x1b[1;31mE\x1b[0m listo'));
  assert.equal(e.texto, 'E listo');
  assert.deepEqual(e.tramos, [0, 1, 2 | NEGRITA]);
});

test('sin colores no hay tramos', () => {
  assert.equal(visible(bytes('hola\n')).tramos, null);
  assert.equal(visible(bytes('\x1b[0mhola\x1b[0m')).tramos, null);
});

test('fondo, brillantes, subrayado y lo que se apaga por separado', () => {
  const v = visible(bytes('\x1b[44;93ma\x1b[4mb\x1b[24;39mc\x1b[49md'));
  assert.equal(v.texto, 'abcd');
  assert.deepEqual(v.tramos, [0, 1, 12 | (5 << 5), 1, 2, 12 | (5 << 5) | SUBRAYADO, 2, 3, 5 << 5]);
});

test('256 colores y color directo van al más parecido de los 16', () => {
  assert.equal(color256(1), 2);
  assert.equal(color256(196), 10);
  assert.equal(color256(-1), 0);
  assert.equal(colorRgb(250, 250, 250), 16);
  assert.deepEqual(visible(bytes('\x1b[38;5;196mx\x1b[38;2;0;0;230my')).tramos, [0, 1, 10, 1, 2, 5]);
});

test('el retroceso escribe encima, como en una terminal', () => {
  assert.equal(limpiar('a\x08b'), 'b');
  assert.equal(limpiar('abc\x08\x08X'), 'aXc');
  assert.equal(limpiar('\x08x'), 'x');
  // Lo que hace el REPL de MicroPython al borrar una letra
  assert.equal(limpiar('>>> 12\x08 \x08'), '>>> 1 ');
});

test('borrar hasta el final y mover el cursor en el renglón', () => {
  assert.equal(limpiar('hola\x1b[2D\x1b[K'), 'ho');
  assert.equal(limpiar('abcdef\x1b[3GX'), 'abXdef');
  assert.equal(limpiar('abc\x1b[2Kxy'), '   xy');
  assert.equal(limpiar('abc\x1b[1K'), '   ');
  assert.equal(limpiar('ab\x1b[3Cc'), 'ab   c');
});

test('con escapes, las tabulaciones y los símbolos siguen andando', () => {
  assert.equal(limpiar('a\x1b[1mb\tc'), 'ab      c');
  assert.equal(limpiar('\x1b[31m\x07\x1b[0m'), '␇');
  assert.equal(limpiar('\x1b]0;título\x07\x1b[1mok'), 'ok');
});

test('las clases de CSS de cada estilo', () => {
  assert.equal(claseDeEstilo(3), 'c3');
  assert.equal(claseDeEstilo(2 | NEGRITA), 'c2 n');
  assert.equal(claseDeEstilo(4 << 5), 'b4');
  assert.equal(claseDeEstilo(2 | INVERSO), 'c0 b2');
  assert.equal(claseDeEstilo(INVERSO), 'c0 b0');
  assert.equal(claseDeEstilo((5 << 5) | 3 | INVERSO), 'c5 b3');
});

test('segmentar une los colores y lo buscado en pedazos con su clase', () => {
  assert.equal(segmentar(0, 5, null, null), null);
  assert.deepEqual(segmentar(0, 10, [2, 5, 3], null), [
    { desde: 0, hasta: 2, clase: '' },
    { desde: 2, hasta: 5, clase: 'c3' },
    { desde: 5, hasta: 10, clase: '' },
  ]);
  assert.deepEqual(segmentar(0, 10, [2, 5, 3], [4, 7]), [
    { desde: 0, hasta: 2, clase: '' },
    { desde: 2, hasta: 4, clase: 'c3' },
    { desde: 4, hasta: 5, clase: 'c3 m' },
    { desde: 5, hasta: 7, clase: 'm' },
    { desde: 7, hasta: 10, clase: '' },
  ]);
  // La segunda fila de una línea larga: las posiciones quedan relativas a la fila
  assert.deepEqual(segmentar(8, 16, null, [6, 10]), [
    { desde: 0, hasta: 2, clase: 'm' },
    { desde: 2, hasta: 8, clase: '' },
  ]);
  // Lo buscado fuera de la fila no cuenta
  assert.equal(segmentar(8, 16, null, [0, 3]), null);
});
