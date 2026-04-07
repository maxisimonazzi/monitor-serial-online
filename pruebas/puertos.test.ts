import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AJUSTES_INICIALES, MAXIMO_SESIONES, revisarAjustes, revisarComandos, revisarReglas, revisarSecuencias, revisarSesiones } from '../src/lib/ajustes.ts';
import { textoJuntos } from '../src/lib/exportar.ts';
import { filaBin } from '../src/lib/formato.ts';
import { Registro } from '../src/lib/registro.ts';

const bytes = (s: string) => new TextEncoder().encode(s);
/** Sin la hora del reloj (depende del huso horario de la compu). */
const sinHora = (texto: string) => texto.split('\n').map((l) => l.replace(/^\d\d:\d\d:\d\d\.\d{3} {2}/, ''));

test('exportar todo junto: ordenado por hora, con el puerto en cada renglón', () => {
  const a = new Registro();
  const b = new Registro();
  a.agregarRx(bytes('hola\n'), 100);
  b.agregarRx(bytes('$GPGGA,1\n'), 150);
  a.agregarTx(bytes('AT\r\n'), 200);
  b.agregarRx(bytes('$GPRMC,2\n'), 250);
  a.agregarRx(bytes('OK\n'), 300);
  const texto = textoJuntos([
    { ref: 'P1', detalle: 'ESP32 · USB-serie CH340 · 115200 8N1', reg: a, terminal: false },
    { ref: 'P2', detalle: 'USB-serie CP210x · 9600 8N1', reg: b, terminal: false },
  ]);
  assert.deepEqual(sinHora(texto), [
    'P1  ESP32 · USB-serie CH340 · 115200 8N1',
    'P2  USB-serie CP210x · 9600 8N1',
    '',
    'P1  hola',
    'P2  $GPGGA,1',
    'P1  → AT',
    'P2  $GPRMC,2',
    'P1  OK',
    '',
  ]);
});

test('exportar todo junto: una línea larga va entera aunque en el medio hable otro puerto', () => {
  const a = new Registro();
  const b = new Registro();
  a.agregarRx(bytes('b'.repeat(5000)), 10);
  b.agregarRx(bytes('x\n'), 11);
  a.agregarRx(bytes('\nfin\n'), 12);
  // Lo último de un puerto que todavía no terminó su renglón no se pega a lo del otro
  b.agregarRx(bytes('sin terminar'), 13);
  const lineas = sinHora(textoJuntos([
    { ref: 'P1', detalle: 'uno', reg: a, terminal: false },
    { ref: 'P2', detalle: 'dos', reg: b, terminal: false },
  ]));
  assert.deepEqual(lineas.slice(3), [`P1  ${'b'.repeat(5000)}`, 'P2  x', 'P1  fin', 'P2  sin terminar', '']);
});

test('exportar todo junto: los nombres se alinean', () => {
  const a = new Registro();
  a.agregarRx(bytes('uno\n'), 1);
  const texto = textoJuntos([
    { ref: 'P1', detalle: 'corto', reg: a, terminal: false },
    { ref: 'P10', detalle: 'largo', reg: new Registro(), terminal: false },
  ]);
  assert.deepEqual(sinHora(texto), ['P1   corto', 'P10  largo', '', 'P1   uno', '']);
});

test('pestañas guardadas: se revisan y no pasan del máximo', () => {
  assert.equal(revisarSesiones(undefined), null);
  assert.equal(revisarSesiones({ lista: [] }), null);
  assert.equal(revisarSesiones('roto'), null);
  const s = revisarSesiones({
    lista: [{ ajustes: { opciones: { baudios: 9600 }, vista: 'bin' }, perfil: 'p1' }, { ajustes: 'roto', perfil: 3 }],
    activa: 7,
  })!;
  assert.equal(s.lista.length, 2);
  assert.equal(s.lista[0].ajustes.opciones.baudios, 9600);
  assert.equal(s.lista[0].ajustes.vista, 'bin');
  assert.equal(s.lista[0].perfil, 'p1');
  assert.deepEqual(s.lista[1].ajustes, AJUSTES_INICIALES);
  assert.equal(s.lista[1].perfil, '');
  assert.equal(s.activa, 0);
  const muchas = revisarSesiones({ lista: Array.from({ length: 20 }, () => ({})), activa: 3 })!;
  assert.equal(muchas.lista.length, MAXIMO_SESIONES);
  assert.equal(muchas.activa, 3);
});

test('ajustes: cómo se mandan los archivos', () => {
  assert.deepEqual(revisarAjustes({}).archivo, { pedazo: 1024, pausa: 0 });
  assert.deepEqual(revisarAjustes({ archivo: { pedazo: 'linea', pausa: 50 } }).archivo, { pedazo: 'linea', pausa: 50 });
  assert.deepEqual(revisarAjustes({ archivo: { pedazo: 1000, pausa: 7 } }).archivo, { pedazo: 1024, pausa: 0 });
});

test('comandos, secuencias y reglas recuerdan su perfil', () => {
  const [c, sinPerfil] = revisarComandos([
    { nombre: 'a', texto: 'x', perfil: 'esp32' },
    { nombre: 'b', texto: 'y', perfil: '' },
  ]);
  assert.equal(c.perfil, 'esp32');
  assert.equal('perfil' in sinPerfil, false);
  assert.equal(revisarSecuencias([{ nombre: 's', pasos: [], perfil: 'gps' }])[0].perfil, 'gps');
  assert.equal(revisarReglas([{ patron: 'error', perfil: 'gps' }])[0].perfil, 'gps');
  assert.equal(revisarReglas([{ patron: 'error', perfil: 5 }])[0].perfil, undefined);
});

test('vista binaria: cada byte en sus 8 bits, el más significativo primero', () => {
  assert.deepEqual(filaBin(Uint8Array.of(0xaa, 0x55, 0x01, 0x41)), { bits: '10101010 01010101 00000001 01000001', ascii: '·U·A' });
  assert.deepEqual(filaBin(new Uint8Array(0)), { bits: '', ascii: '' });
});
