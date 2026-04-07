import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leerEscapes, leerHex, prepararEnvio } from '../src/lib/envio.ts';
import { bytesDePegado, bytesDeTecla, type Tecla } from '../src/lib/teclas.ts';

const lista = (b: Uint8Array | string | null | undefined) => (b instanceof Uint8Array ? Array.from(b) : b);

test('hex: con espacios, todo junto, con 0x, con comas o dos puntos', () => {
  assert.deepEqual(lista(leerHex('48 6F 6c 61')), [0x48, 0x6f, 0x6c, 0x61]);
  assert.deepEqual(lista(leerHex('486F6C61')), [0x48, 0x6f, 0x6c, 0x61]);
  assert.deepEqual(lista(leerHex('0x48, 0x6F')), [0x48, 0x6f]);
  assert.deepEqual(lista(leerHex('01:03-00')), [1, 3, 0]);
  assert.deepEqual(lista(leerHex('A 1')), [0x0a, 0x01]);
  assert.deepEqual(lista(leerHex('  ')), []);
});

test('hex: dice qué está mal', () => {
  assert.match(leerHex('123') as string, /impar/);
  assert.match(leerHex('48 zz') as string, /«zz» no es un número hexadecimal/);
});

test('en hex no se agrega el fin de línea', () => {
  assert.deepEqual(lista(prepararEnvio('48 49', 'crlf', 'hex').bytes), [0x48, 0x49]);
  assert.match(prepararEnvio('4', 'lf', 'hex').error ?? 'sin error', /sin error/);
  assert.ok(prepararEnvio('xyz', 'lf', 'hex').error);
});

test('escapes: los conocidos son bytes, lo demás queda como está', () => {
  assert.deepEqual(lista(leerEscapes('a\\x41\\xff\\n\\\\')), [0x61, 0x41, 0xff, 0x0a, 0x5c]);
  assert.deepEqual(lista(leerEscapes('\\r\\t\\0\\e')), [0x0d, 0x09, 0x00, 0x1b]);
  assert.equal(new TextDecoder().decode(leerEscapes('\\q y \\xZ y x\\')), '\\q y \\xZ y x\\');
  assert.deepEqual(lista(leerEscapes('ñ')), [0xc3, 0xb1]);
  assert.deepEqual(lista(prepararEnvio('AT\\r', 'lf', 'escapes').bytes), [0x41, 0x54, 0x0d, 0x0a]);
});

test('texto: tal cual, con su fin', () => {
  assert.deepEqual(lista(prepararEnvio('hola', 'nada', 'texto').bytes), [0x68, 0x6f, 0x6c, 0x61]);
  assert.deepEqual(lista(prepararEnvio('a\\n', 'cr', 'texto').bytes), [0x61, 0x5c, 0x6e, 0x0d]);
});

const tecla = (key: string, extra: Partial<Tecla> = {}): Tecla => ({ key, ctrlKey: false, altKey: false, metaKey: false, ...extra });

test('teclas: Enter manda el fin elegido, o CR si es Nada', () => {
  assert.deepEqual(lista(bytesDeTecla(tecla('Enter'), 'lf')), [0x0a]);
  assert.deepEqual(lista(bytesDeTecla(tecla('Enter'), 'crlf')), [0x0d, 0x0a]);
  assert.deepEqual(lista(bytesDeTecla(tecla('Enter'), 'nada')), [0x0d]);
});

test('teclas: letras, Ctrl, AltGr y las especiales', () => {
  assert.deepEqual(lista(bytesDeTecla(tecla('a'), 'lf')), [0x61]);
  assert.deepEqual(lista(bytesDeTecla(tecla('ñ'), 'lf')), [0xc3, 0xb1]);
  assert.equal(bytesDeTecla(tecla('😀'), 'lf')?.length, 4);
  assert.deepEqual(lista(bytesDeTecla(tecla('c', { ctrlKey: true }), 'lf')), [3]);
  assert.deepEqual(lista(bytesDeTecla(tecla('D', { ctrlKey: true, shiftKey: true }), 'lf')), [4]);
  assert.deepEqual(lista(bytesDeTecla(tecla('[', { ctrlKey: true }), 'lf')), [0x1b]);
  assert.deepEqual(lista(bytesDeTecla(tecla('@', { ctrlKey: true, altKey: true }), 'lf')), [0x40]);
  assert.deepEqual(lista(bytesDeTecla(tecla('ArrowUp'), 'lf')), [0x1b, 0x5b, 0x41]);
  assert.deepEqual(lista(bytesDeTecla(tecla('Backspace'), 'lf')), [0x08]);
  assert.deepEqual(lista(bytesDeTecla(tecla('Tab'), 'lf')), [0x09]);
});

test('teclas: lo que no se manda', () => {
  assert.equal(bytesDeTecla(tecla('v', { ctrlKey: true }), 'lf'), null, 'Ctrl+V pega');
  assert.equal(bytesDeTecla(tecla('Tab', { shiftKey: true }), 'lf'), null, 'Shift+Tab sale del campo');
  assert.equal(bytesDeTecla(tecla('F5'), 'lf'), null);
  assert.equal(bytesDeTecla(tecla('Shift'), 'lf'), null);
  assert.equal(bytesDeTecla(tecla('a', { metaKey: true }), 'lf'), null);
  assert.equal(bytesDeTecla(tecla('a', { isComposing: true }), 'lf'), null);
});

test('teclas: lo pegado lleva el fin elegido en cada salto', () => {
  assert.equal(new TextDecoder().decode(bytesDePegado('a\nb\r\nc', 'cr')), 'a\rb\rc');
  assert.equal(new TextDecoder().decode(bytesDePegado('a\nb', 'nada')), 'a\rb');
});
