import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Busqueda, compilarBusqueda, posiciones } from '../src/lib/busqueda.ts';
import { Registro } from '../src/lib/registro.ts';

const bytes = (s: string) => new TextEncoder().encode(s);

function registroCon(...lineas: string[]): Registro {
  const r = new Registro();
  r.agregarRx(bytes(lineas.map((l) => `${l}\n`).join('')), 1);
  return r;
}

test('marca las líneas con lo buscado, sin importar mayúsculas', () => {
  const r = registroCon('uno', 'Error dos', 'tres', 'error cuatro');
  const b = new Busqueda(r);
  assert.equal(b.poner('ERROR'), true);
  assert.equal(b.poner('error'), false, 'es lo mismo');
  assert.equal(b.avanzar(100), true);
  assert.equal(b.total, 2);
  assert.deepEqual(Array.from(b.coincide.subarray(0, 4)), [0, 1, 0, 1]);
  assert.equal(b.numero(3), 2);
});

test('siguiente y anterior dan la vuelta', () => {
  const r = registroCon('a', 'x', 'b', 'x', 'c');
  const b = new Busqueda(r);
  b.poner('x');
  b.avanzar(100);
  assert.equal(b.siguiente(-1), 1);
  assert.equal(b.siguiente(1), 3);
  assert.equal(b.siguiente(3), 1);
  assert.equal(b.anterior(3), 1);
  assert.equal(b.anterior(1), 3);
  b.poner('nada');
  b.avanzar(100);
  assert.equal(b.siguiente(0), -1);
  assert.equal(b.anterior(0), -1);
});

test('la línea que sigue llegando se vuelve a revisar', () => {
  const r = new Registro();
  const b = new Busqueda(r);
  b.poner('error');
  r.agregarRx(bytes('Err'), 1);
  b.avanzar(100);
  assert.equal(b.total, 0);
  r.agregarRx(bytes('or 5\nok\n'), 2);
  b.avanzar(100);
  assert.equal(b.total, 1);
  assert.equal(b.coincide[0], 1);
});

test('dice desde dónde cambiaron las marcas', () => {
  const r = registroCon('a', 'b', 'xa');
  const b = new Busqueda(r);
  b.poner('a');
  assert.equal(b.tomarCambio(), 0, 'cambiar lo buscado cambia todo');
  b.avanzar(100);
  assert.equal(b.tomarCambio(), 0);
  assert.equal(b.tomarCambio(), Number.POSITIVE_INFINITY);
  r.agregarRx(bytes('b\nya\n'), 2);
  b.avanzar(100);
  assert.equal(b.tomarCambio(), 4);
});

test('al limpiar el registro vuelve a empezar', () => {
  const r = registroCon('x', 'x');
  const b = new Busqueda(r);
  b.poner('x');
  b.avanzar(100);
  assert.equal(b.total, 2);
  r.limpiar();
  r.agregarRx(bytes('y\nx\n'), 3);
  b.avanzar(100);
  assert.equal(b.total, 1);
  assert.equal(b.coincide[1], 1);
});

test('sin nada que buscar no marca nada', () => {
  const b = new Busqueda(registroCon('a'));
  assert.equal(b.activa, false);
  assert.equal(b.avanzar(10), true);
  assert.equal(b.total, 0);
});

test('posiciones de lo buscado en el texto', () => {
  assert.deepEqual(posiciones('Hola hola HOLA', 'hola'), [0, 4, 5, 9, 10, 14]);
  assert.deepEqual(posiciones('aaaa', 'aa'), [0, 2, 2, 4]);
  assert.deepEqual(posiciones('abc', ''), []);
});

test('expresión regular entre barras, con y sin distinguir mayúsculas', () => {
  const r = registroCon('E (12) uno', 'e (7) dos', 'E 12', 'nada');
  const b = new Busqueda(r);
  b.poner('/E \\(\\d+\\)/');
  b.avanzar(100);
  assert.deepEqual(Array.from(b.coincide.subarray(0, 4)), [1, 1, 0, 0], 'sin distinguir lleva la i');
  assert.equal(b.poner('/E \\(\\d+\\)/', true), true, 'distinguir es otra búsqueda');
  b.avanzar(100);
  assert.deepEqual(Array.from(b.coincide.subarray(0, 4)), [1, 0, 0, 0]);
  // Con el texto común también
  b.poner('E', true);
  b.avanzar(100);
  assert.deepEqual(Array.from(b.coincide.subarray(0, 4)), [1, 0, 1, 0]);
  assert.equal(b.poner('e', true), true, 'distinguiendo, "E" y "e" no son lo mismo');
});

test('una expresión mal escrita no marca nada y dice qué tiene', () => {
  const r = registroCon('a(b', 'c');
  const b = new Busqueda(r);
  b.poner('/a(b/');
  assert.equal(b.activa, false);
  assert.match(b.error, /no es válida/);
  b.avanzar(100);
  assert.equal(b.total, 0);
  // Arreglada, el error se va
  b.poner('/a\\(b/');
  assert.equal(b.error, '');
  b.avanzar(100);
  assert.equal(b.total, 1);
  // Sin barras es texto: el paréntesis se busca tal cual
  b.poner('a(b');
  b.avanzar(100);
  assert.equal(b.total, 1);
});

/** Lo buscado ya armado (la prueba falla si la expresión está mal). */
function armado(texto: string, distinguir: boolean) {
  const c = compilarBusqueda(texto, distinguir);
  if ('error' in c) throw new Error(c.error);
  return c;
}

test('posiciones de una expresión: todas, y sin las que no tienen largo', () => {
  assert.deepEqual(armado('/\\d+/', false).posiciones('a1 b22 c333'), [1, 2, 4, 6, 8, 11]);
  assert.deepEqual(armado('/x*/', false).posiciones('axxb'), [1, 3]);
  const texto = armado('Ab', true);
  assert.deepEqual(texto.posiciones('ab Ab AB'), [3, 5]);
  assert.equal(texto.prueba('AB'), false);
});

test('con el CR que vuelve, se busca en lo que quedó escrito en cada renglón', () => {
  const r = new Registro();
  r.agregarRx(bytes('Subiendo 10%\rSubiendo 50%\r'), 1);
  const b = new Busqueda(r);
  b.ponerTerminal(true);
  b.poner('50%');
  b.avanzar(100);
  // La línea del 10 % se pisó: no cuenta. La del 50 % es la que se ve
  assert.equal(b.total, 1);
  assert.equal(b.coincide[1], 1);
  // Llega el 100 %: el 50 % queda pisado y deja de contar
  r.agregarRx(bytes('Subiendo 100%\nListo\n'), 2);
  b.avanzar(100);
  assert.equal(b.total, 0);
  b.poner('subiendo');
  b.avanzar(100);
  assert.equal(b.total, 1, 'un solo renglón');
  assert.equal(b.coincide[2], 1);
  // Sin el modo terminal, cada pedazo es una línea
  b.ponerTerminal(false);
  b.avanzar(100);
  assert.equal(b.total, 3);
});
