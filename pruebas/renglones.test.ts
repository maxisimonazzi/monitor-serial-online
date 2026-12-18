// El CR que vuelve al principio: cada pedazo entre CR sigue siendo una línea del registro, y el
// renglón de terminal muestra lo que quedaría en la pantalla. Se prueba con lo que mandan de verdad
// esptool, pip (con rich y con la barra vieja) y la consola de ESP-IDF (linenoise).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { textoParaExportar } from '../src/lib/exportar.ts';
import { CR_SOLO, Registro, RX, type Limites } from '../src/lib/registro.ts';

const bytes = (s: string) => new TextEncoder().encode(s);

/** Los renglones que se ven: las líneas que nadie pisó, con lo que muestra la terminal. */
const renglones = (r: Registro) =>
  Array.from({ length: r.n }, (_, k) => k)
    .filter((k) => !r.pisada(k))
    .map((k) => r.renglonDe(k).texto);

/** Manda el texto partido en pedazos de largo al azar (con semilla, para que se repita igual). */
function enPedazos(r: Registro, texto: string, semilla = 7, t = 0): void {
  const b = bytes(texto);
  let s = semilla;
  for (let i = 0; i < b.length; ) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const n = 1 + (s % 23);
    r.agregarRx(b.subarray(i, i + n), t++);
    i += n;
  }
}

test('un CR solo deja la línea en el registro, pero la siguiente la pisa', () => {
  const r = new Registro();
  r.agregarRx(bytes('hola\rchau\n'), 1);
  assert.equal(r.n, 2);
  assert.equal(r.textoDe(0), 'hola');
  assert.equal(r.textoDe(1), 'chau');
  assert.ok(r.pisada(0));
  assert.ok(!r.pisada(1));
  assert.equal(r.renglon[1], 0, 'la segunda es parte del renglón de la primera');
  assert.deepEqual(renglones(r), ['chau']);
});

test('escribe encima como una terminal: lo que no se pisa queda', () => {
  const r = new Registro();
  r.agregarRx(bytes('Progreso 100%\rListo\n'), 1);
  assert.deepEqual(renglones(r), ['Listoeso 100%']);
  assert.equal(r.anchoRenglon[1], 13);
});

test('CR LF no es un CR solo, aunque llegue partido', () => {
  const r = new Registro();
  r.agregarRx(bytes('uno\r'), 1);
  assert.ok(r.tipo[0] & CR_SOLO, 'mientras no llegue nada más, puede ser un CR solo');
  r.agregarRx(bytes('\ndos\r\ntres\n'), 2);
  assert.equal(r.tipo[0] & CR_SOLO, 0);
  assert.deepEqual(renglones(r), ['uno', 'dos', 'tres']);
  assert.ok([0, 1, 2].every((k) => r.renglon[k] === k));
});

test('un CR al final de un pedazo pisa lo que llega en el siguiente', () => {
  const r = new Registro();
  r.agregarRx(bytes('10 %\r'), 1);
  r.agregarRx(bytes('20 %'), 2);
  assert.ok(r.pisada(0));
  assert.deepEqual(renglones(r), ['20 %'], 'la línea que sigue llegando ya muestra lo nuevo');
  r.agregarRx(bytes('\r30 %\n'), 3);
  assert.deepEqual(renglones(r), ['30 %']);
});

test('lo enviado corta el renglón: lo que llega después es otro', () => {
  const r = new Registro();
  r.agregarRx(bytes('esperando\r'), 1);
  r.agregarTx(bytes('AT\r\n'), 2);
  r.agregarRx(bytes('OK\n'), 3);
  assert.equal(r.renglon[2], 2);
  assert.ok(!r.pisada(0));
});

const ESPTOOL =
  'Compressed 851968 bytes to 543210...\n' +
  Array.from({ length: 30 }, (_, i) => `\rWriting at 0x${(0x10000 + i * 0x4000).toString(16).padStart(8, '0')}... (${Math.floor(((i + 1) * 100) / 30)} %)`).join('') +
  '\rWrote 851968 bytes (543210 compressed) at 0x00010000 in 12.3 seconds (effective 553.9 kbit/s)...\n' +
  'Hash of data verified.\n' +
  '\n' +
  'Leaving...\n' +
  'Hard resetting via RTS pin...\n';

test('esptool: la barra de progreso queda en un solo renglón', () => {
  const r = new Registro();
  enPedazos(r, ESPTOOL);
  assert.deepEqual(renglones(r), [
    'Compressed 851968 bytes to 543210...',
    'Wrote 851968 bytes (543210 compressed) at 0x00010000 in 12.3 seconds (effective 553.9 kbit/s)...',
    'Hash of data verified.',
    '',
    'Leaving...',
    'Hard resetting via RTS pin...',
  ]);
  // En el registro (y en hex) está cada paso, con su hora
  assert.equal(r.n, 37);
  assert.equal(r.textoDe(16), 'Writing at 0x00048000... (50 %)');
});

test('esptool: mientras escribe, el renglón muestra el último porcentaje', () => {
  const r = new Registro();
  const corte = ESPTOOL.indexOf('(50 %)') + 6;
  enPedazos(r, ESPTOOL.slice(0, corte));
  assert.equal(renglones(r).at(-1), 'Writing at 0x00048000... (50 %)');
});

// pip 24 con rich: esconde el cursor, cada vuelta borra el renglón (ESC [ 2 K) y lo escribe con colores
const PIP =
  'Collecting numpy\n' +
  '  Downloading numpy-2.1.3-cp312-cp312-win_amd64.whl.metadata (59 kB)\n' +
  'Downloading numpy-2.1.3-cp312-cp312-win_amd64.whl (12.6 MB)\n' +
  '\x1b[?25l   \x1b[90m━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\x1b[0m \x1b[32m0.0/12.6 MB\x1b[0m \x1b[31m?\x1b[0m eta \x1b[36m-:--:--\x1b[0m' +
  '\r\x1b[2K   \x1b[38;5;197m━━━━━━━━━━━━━━━━\x1b[0m\x1b[38;5;237m╺\x1b[0m\x1b[38;5;237m━━━━━━━━━━━━━━━━━━━━━━━\x1b[0m \x1b[32m5.2/12.6 MB\x1b[0m \x1b[31m26.1 MB/s\x1b[0m eta \x1b[36m0:00:01\x1b[0m' +
  '\r\x1b[2K   \x1b[38;5;70m━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\x1b[0m \x1b[32m12.6/12.6 MB\x1b[0m \x1b[31m31.0 MB/s\x1b[0m eta \x1b[36m0:00:00\x1b[0m' +
  '\n\x1b[?25hInstalling collected packages: numpy\n' +
  'Successfully installed numpy-2.1.3\n';

test('pip con rich: la barra se reescribe en el lugar y conserva sus colores', () => {
  const r = new Registro();
  enPedazos(r, PIP, 3);
  const vistos = renglones(r);
  assert.deepEqual(vistos, [
    'Collecting numpy',
    '  Downloading numpy-2.1.3-cp312-cp312-win_amd64.whl.metadata (59 kB)',
    'Downloading numpy-2.1.3-cp312-cp312-win_amd64.whl (12.6 MB)',
    `   ${'━'.repeat(40)} 12.6/12.6 MB 31.0 MB/s eta 0:00:00`,
    'Installing collected packages: numpy',
    'Successfully installed numpy-2.1.3',
  ]);
  const barra = Array.from({ length: r.n }, (_, k) => k).filter((k) => !r.pisada(k))[3];
  const tramos = r.renglonDe(barra).tramos!;
  assert.deepEqual(tramos.slice(0, 3), [3, 43, 3], 'la barra completa va en verde');
});

// La barra de pip 20 (la de antes de rich): cada vuelta es CR, borrar hasta el final y el renglón entero
const PIP_VIEJO =
  '\x1b[?25l' +
  ['     |▍                               | 10 kB 2.1 MB/s eta 0:00:01', '     |████████████████▏               | 727 kB 5.2 MB/s eta 0:00:01', '     |████████████████████████████████| 1.4 MB 5.3 MB/s '].map((s) => `\r\x1b[K${s}`).join('') +
  '\n\x1b[?25hInstalling collected packages: requests\n';

test('pip viejo: la barra con CR al principio queda en un renglón', () => {
  const r = new Registro();
  enPedazos(r, PIP_VIEJO, 11);
  assert.deepEqual(renglones(r), ['     |████████████████████████████████| 1.4 MB 5.3 MB/s ', 'Installing collected packages: requests']);
});

test('la consola de ESP-IDF (linenoise) reescribe el renglón con cada tecla', () => {
  // linenoise: CR, el prompt y lo escrito, borrar hasta el final, CR y llevar el cursor a su lugar
  let texto = 'esp32> ';
  let escrito = '';
  for (const letra of 'help') {
    escrito += letra;
    texto += `\resp32> ${escrito}\x1b[0K\r\x1b[${7 + escrito.length}C`;
  }
  texto += '\nhelp\n  Print the list of registered commands\n';
  const r = new Registro();
  enPedazos(r, texto, 5);
  assert.deepEqual(renglones(r), ['esp32> help', 'help', '  Print the list of registered commands']);
});

test('el ancho del renglón sigue a lo que se ve, pedazo a pedazo', () => {
  const r = new Registro();
  const b = bytes(PIP + ESPTOOL);
  for (let i = 0; i < b.length; i += 5) {
    r.agregarRx(b.subarray(i, i + 5), i);
    const k = r.n - 1;
    assert.equal(r.anchoRenglon[k], r.renglonDe(k).texto.length, `después del byte ${i}`);
  }
});

test('al descartar lo viejo, el renglón que perdió su principio sigue bien', () => {
  const limites: Limites = { bytes: 1 << 20, lineas: 40 };
  const r = new Registro(limites);
  r.agregarRx(bytes('inicio\n'), 0);
  for (let i = 0; i <= 100; i++) r.agregarRx(bytes(`\rvalor ${i} `), i + 1);
  assert.ok(r.descartadas > 0);
  assert.equal(r.renglon[0], 0);
  for (let k = 1; k < r.n; k++) assert.equal(r.renglon[k], 0, 'todo es un mismo renglón');
  const ultima = r.n - 1;
  assert.equal(r.renglonDe(ultima).texto, 'valor 100 ');
  assert.equal(r.anchoRenglon[ultima], 10);
  assert.equal(r.tipoDe(ultima), RX);
  // Hubo dos renglones: el del inicio, que se descartó, y este
  assert.equal(r.cuentaHasta().renglones, 2);
  assert.equal(r.descartadas - r.vueltasDescartadas, 1);
});

test('la cuenta: una barra de progreso suma un solo renglón', () => {
  const r = new Registro();
  const b = bytes(ESPTOOL);
  for (let i = 0; i < b.length; i += 7) {
    r.agregarRx(b.subarray(i, i + 7), i);
    assert.deepEqual(r.cuentaHasta(), { lineas: r.n, renglones: renglones(r).length }, `después del byte ${i}`);
  }
  assert.deepEqual(r.cuentaHasta(), { lineas: 37, renglones: 6 });
  // Hasta una línea del medio, como cuando una regla pausa en su aviso
  assert.deepEqual(r.cuentaHasta(16), { lineas: 17, renglones: 2 });
  assert.deepEqual(r.cuentaHasta(0), { lineas: 1, renglones: 1 });
  r.limpiar();
  assert.deepEqual(r.cuentaHasta(), { lineas: 0, renglones: 0 });
});

test('la cuenta no salta al descartar lo viejo, aunque se corte un renglón por la mitad', () => {
  const r = new Registro({ bytes: 1 << 20, lineas: 40 });
  let partidos = 0;
  for (let i = 1; i <= 60; i++) {
    const recortes = r.recortes;
    r.agregarRx(bytes(`paso ${i}: 10 %\rpaso ${i}: 50 %\rpaso ${i}: 100 %\n`), i);
    assert.deepEqual(r.cuentaHasta(), { lineas: i * 3, renglones: i });
    assert.equal(r.descartadas - r.vueltasDescartadas + renglones(r).length, i, 'los descartados y los que se ven');
    if (r.recortes > recortes && r.descartadas % 3) partidos++;
  }
  assert.ok(partidos > 0);
});

test('exportar con el CR que vuelve: cada renglón como quedó, con la hora de su principio', () => {
  const r = new Registro();
  r.agregarRx(bytes('Subiendo 10%\r'), new Date(2026, 2, 15, 10, 0, 0).getTime());
  r.agregarRx(bytes('Subiendo 100%\nListo\n'), new Date(2026, 2, 15, 10, 0, 5).getTime());
  assert.equal(textoParaExportar(r, 'no', true), 'Subiendo 100%\nListo\n');
  assert.equal(textoParaExportar(r, 'no'), 'Subiendo 10%\nSubiendo 100%\nListo\n', 'sin el modo, cada pedazo');
  const conHora = textoParaExportar(r, 'reloj', true).split('\n');
  assert.equal(conHora[0], '10:00:00.000  Subiendo 100%');
  assert.equal(conHora[1], '10:00:05.000  Listo');
});
