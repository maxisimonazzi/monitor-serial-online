import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leerValores, MAX_SERIES, Series } from '../src/lib/series.ts';

const valores = (linea: string) => leerValores(linea)?.map((v) => [v.nombre, v.valor]) ?? null;

test('números sueltos: una serie por posición', () => {
  assert.deepEqual(valores('23.5 41 -2'), [['1', 23.5], ['2', 41], ['3', -2]]);
  assert.deepEqual(valores('23.5,41;7'), [['1', 23.5], ['2', 41], ['3', 7]]);
  assert.deepEqual(valores('  12\t13  '), [['1', 12], ['2', 13]]);
});

test('con nombre: nombre:valor, nombre=valor y con espacios', () => {
  assert.deepEqual(valores('temp:23.5 hum:41'), [['temp', 23.5], ['hum', 41]]);
  assert.deepEqual(valores('temp = 23.5, hum: 41'), [['temp', 23.5], ['hum', 41]]);
  assert.deepEqual(valores('setpoint:50 temp:41.20 pwm:88'), [['setpoint', 50], ['temp', 41.2], ['pwm', 88]]);
  assert.deepEqual(valores('ángulo:12'), [['ángulo', 12]]);
});

test('acepta números con exponente, con signo y con el punto suelto', () => {
  assert.deepEqual(valores('1e3 .5 +2 5.'), [['1', 1000], ['2', 0.5], ['3', 2], ['4', 5]]);
  assert.deepEqual(valores('-1.5E-3'), [['1', -0.0015]]);
});

test('nan, inf y ovf dejan un hueco', () => {
  const v = leerValores('temp:nan hum:41');
  assert.ok(Number.isNaN(v?.[0].valor));
  assert.equal(v?.[1].valor, 41);
});

test('las líneas con texto no se grafican', () => {
  assert.equal(leerValores('I (1204) pid: kp=2.40 ki=0.35'), null);
  assert.equal(leerValores('hola 12'), null);
  assert.equal(leerValores('12 grados'), null);
  assert.equal(leerValores(''), null);
  assert.equal(leerValores('   '), null);
});

test('cada serie guarda sus últimas muestras en un anillo', () => {
  const s = new Series(3);
  for (let i = 1; i <= 5; i++) s.agregar(i, [{ nombre: 'a', valor: i * 10 }]);
  const a = s.lista[0];
  assert.equal(a.cantidad, 3);
  assert.deepEqual([0, 1, 2].map((i) => s.muestra(a, i).v), [30, 40, 50]);
  assert.equal(s.ultimo(a), 50);
});

test('no pasa de 8 series', () => {
  const s = new Series();
  s.agregar(1, Array.from({ length: MAX_SERIES + 3 }, (_, i) => ({ nombre: `s${i}`, valor: i })));
  assert.equal(s.lista.length, MAX_SERIES);
});

test('limpiar las borra', () => {
  const s = new Series();
  s.agregar(1, [{ nombre: 'a', valor: 1 }]);
  const v = s.version;
  s.limpiar();
  assert.equal(s.lista.length, 0);
  assert.ok(s.version > v);
});
