// Ir a una hora: leer lo que se escribe, ubicarlo en el día de lo que llegó y encontrar la línea.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { horaCorta, leerHora, momentoDeHora } from '../src/lib/formato.ts';
import { Registro } from '../src/lib/registro.ts';

const bytes = (s: string) => new TextEncoder().encode(s);
const MINUTO = 60_000;
const HORA = 60 * MINUTO;

test('lee horas con o sin segundos y milésimas', () => {
  assert.equal(leerHora('14:03'), 14 * HORA + 3 * MINUTO);
  assert.equal(leerHora('14:03:21'), 14 * HORA + 3 * MINUTO + 21_000);
  assert.equal(leerHora(' 9:05:01.5 '), 9 * HORA + 5 * MINUTO + 1_500);
  assert.equal(leerHora('00:00:00,042'), 42);
  for (const mala of ['', '24:00', '12:60', '12:30:61', 'doce', '12']) assert.ok(Number.isNaN(leerHora(mala)), mala);
});

test('la hora corta, sin milésimas', () => {
  assert.equal(horaCorta(new Date(2026, 2, 15, 9, 5, 7, 999).getTime()), '09:05:07');
});

test('la hora se busca en el día de lo que llegó, o al día siguiente si pasó la medianoche', () => {
  const desde = new Date(2026, 2, 15, 22, 0).getTime();
  const hasta = new Date(2026, 2, 16, 2, 0).getTime();
  assert.equal(momentoDeHora(23 * HORA, desde, hasta), new Date(2026, 2, 15, 23, 0).getTime());
  assert.equal(momentoDeHora(1 * HORA, desde, hasta), new Date(2026, 2, 16, 1, 0).getTime());
  // Antes de lo primero y sin pasar la medianoche: queda antes (se va al principio)
  const corta = new Date(2026, 2, 15, 23, 0).getTime();
  assert.equal(momentoDeHora(21 * HORA, desde, corta), new Date(2026, 2, 15, 21, 0).getTime());
});

test('la primera línea que llegó en un momento o después', () => {
  const r = new Registro();
  r.agregarRx(bytes('a\n'), 1000);
  r.agregarRx(bytes('b\n'), 2000);
  r.agregarRx(bytes('c\n'), 2000);
  r.agregarRx(bytes('d\n'), 3000);
  assert.equal(r.primeraDesde(0), 0);
  assert.equal(r.primeraDesde(1000), 0);
  assert.equal(r.primeraDesde(1500), 1);
  assert.equal(r.primeraDesde(2000), 1);
  assert.equal(r.primeraDesde(2001), 3);
  assert.equal(r.primeraDesde(9000), 4, 'después de todo');
});
