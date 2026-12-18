import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describirPuerto } from '../src/lib/adaptadores.ts';
import { AJUSTES_INICIALES, COMANDOS_DE_EJEMPLO, revisarAjustes, revisarComandos, revisarHistorial, velocidadValida } from '../src/lib/ajustes.ts';
import { armarEnvio, Historial } from '../src/lib/envio.ts';
import { textoParaExportar } from '../src/lib/exportar.ts';
import { entero, filaHex, horaDelta, horaReloj, nombreArchivo, posicionHex, tamano } from '../src/lib/formato.ts';
import { IndiceFilas } from '../src/lib/indice-filas.ts';
import { Registro } from '../src/lib/registro.ts';
import { resetear } from '../src/lib/reset.ts';
import type { Senales } from '../src/lib/puerto.ts';
import { pasoRedondo } from '../src/lib/vista-grafico.ts';

const bytes = (s: string) => new TextEncoder().encode(s);

test('índice de filas: ubica cada fila en su línea', () => {
  const filas = [1, 3, 2];
  const indice = new IndiceFilas((k) => filas[k]);
  indice.actualizar(0, 3);
  assert.equal(indice.total, 6);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((f) => indice.lineaDeFila(f)), [0, 1, 1, 1, 2, 2]);
  assert.equal(indice.inicio(2), 4);
  filas.push(5);
  filas[2] = 4;
  indice.actualizar(2, 4);
  assert.equal(indice.total, 13);
  assert.equal(indice.lineaDeFila(12), 3);
});

test('índice de filas: la línea que se ve antes de otra, salteando las que no ocupan ninguna', () => {
  const filas = [2, 0, 0, 1, 0, 3];
  const indice = new IndiceFilas((k) => filas[k]);
  indice.actualizar(0, 6);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((k) => indice.anterior(k)), [-1, 0, 0, 0, 3, 3]);
  // Si las primeras no se ven, la primera que se ve no tiene ninguna antes
  filas[0] = 0;
  indice.actualizar(0, 6);
  assert.deepEqual([indice.anterior(3), indice.anterior(5)], [-1, 3]);
});

test('índice de filas: crece con muchas líneas', () => {
  const indice = new IndiceFilas(() => 2);
  indice.actualizar(0, 100_000);
  assert.equal(indice.total, 200_000);
  assert.equal(indice.lineaDeFila(199_999), 99_999);
  indice.actualizar(0, 0);
  assert.equal(indice.total, 0);
  assert.equal(indice.lineaDeFila(0), -1);
});

test('formato de horas, tamaños y bytes', () => {
  assert.equal(horaDelta(501), '+0,501');
  assert.equal(horaDelta(125_000), '+125,000');
  assert.equal(horaDelta(-3), '+0,000');
  const t = new Date(2026, 2, 14, 14, 3, 21, 5).getTime();
  assert.equal(horaReloj(t), '14:03:21.005');
  assert.equal(nombreArchivo('monitor-serie', 'txt', t), 'monitor-serie-2026-03-14_14-03-21.txt');
  assert.equal(tamano(36), '36 B');
  assert.equal(tamano(48_200), '48,2 kB');
  assert.equal(tamano(1_300_000), '1,3 MB');
  assert.equal(entero(1214), '1.214');
  assert.equal(posicionHex(164), '0000A4');
});

test('fila hex con un espacio de más a la mitad y el ASCII', () => {
  const fila = filaHex(bytes('setpoint:50\r\n'), 16);
  assert.equal(fila.hex, '73 65 74 70 6F 69 6E 74  3A 35 30 0D 0A');
  assert.equal(fila.ascii, 'setpoint:50··');
});

test('arma lo que se envía con su fin de línea', () => {
  assert.deepEqual([...armarEnvio('AT', 'crlf')], [65, 84, 13, 10]);
  assert.deepEqual([...armarEnvio('AT', 'nada')], [65, 84]);
  assert.deepEqual([...armarEnvio('', 'lf')], [10]);
  assert.deepEqual([...armarEnvio('°', 'cr')], [0xc2, 0xb0, 13]);
});

test('historial: ↑ va a lo anterior y ↓ devuelve lo que estabas escribiendo', () => {
  const h = new Historial(['uno', 'dos']);
  assert.equal(h.anterior('borrador'), 'dos');
  assert.equal(h.anterior('dos'), 'uno');
  assert.equal(h.anterior('uno'), null);
  assert.equal(h.siguiente(), 'dos');
  assert.equal(h.siguiente(), 'borrador');
  assert.equal(h.siguiente(), null);
  h.agregar('tres');
  h.agregar('tres');
  assert.deepEqual(h.todos(), ['uno', 'dos', 'tres'], 'no repite lo mismo dos veces seguidas');
  h.agregar('');
  assert.deepEqual(h.todos(), ['uno', 'dos', 'tres'], 'no guarda envíos vacíos');
});

test('ajustes: lo roto o viejo vuelve al valor de siempre', () => {
  assert.deepEqual(revisarAjustes(undefined), AJUSTES_INICIALES);
  assert.deepEqual(revisarAjustes('cualquier cosa'), AJUSTES_INICIALES);
  const a = revisarAjustes({ opciones: { baudios: 9600, datos: 9, paridad: 'mark' }, vista: 'hex', hora: 'luna' });
  assert.equal(a.opciones.baudios, 9600);
  assert.equal(a.opciones.datos, 8);
  assert.equal(a.opciones.paridad, 'none');
  assert.equal(a.vista, 'hex');
  assert.equal(a.hora, 'reloj');
  assert.ok(velocidadValida(115200));
  assert.ok(!velocidadValida(0));
  assert.ok(!velocidadValida(9600.5));
  assert.ok(!velocidadValida('9600'));
});

test('ajustes: las tramas y el pedido Modbus se revisan campo por campo', () => {
  const a = revisarAjustes({
    tramas: { modo: 'modbus', silencio: -3, largo: 9000, leer: 'f32', orden: 'be' },
    modbus: { esclavo: 300, funcion: 16, desde: 10, cantidad: 0, valores: [1, 70000, 2.5, 3] },
  });
  assert.deepEqual(a.tramas, { modo: 'modbus', silencio: 0, largo: 16, leer: 'f32', orden: 'be' });
  assert.deepEqual(a.modbus, { esclavo: 1, funcion: 16, desde: 10, cantidad: 4, valores: [1, 3] });
  assert.equal(revisarAjustes({ tramas: { modo: 'ascii', leer: 'texto' } }).tramas.modo, 'lineas');
  assert.equal(revisarAjustes({ envio: 'modbus' }).envio, 'modbus');
});

test('comandos: sin nada guardado trae los de ejemplo; descarta los rotos', () => {
  assert.deepEqual(revisarComandos(null), COMANDOS_DE_EJEMPLO);
  const lista = revisarComandos([{ id: 'a', nombre: 'x', texto: 'y', fin: 'cr' }, { nombre: 3 }, { id: 'a', nombre: 'z', texto: '', fin: 'raro' }]);
  assert.equal(lista.length, 2);
  assert.equal(lista[0].fin, 'cr');
  assert.notEqual(lista[1].id, 'a', 'los ids repetidos se renuevan');
  assert.equal(lista[1].fin, 'lf');
  assert.deepEqual(revisarHistorial(['a', 2, 'b']), ['a', 'b']);
});

test('reset de Arduino: invierte DTR un momento y lo devuelve', async () => {
  const pasos: Senales[] = [];
  const puerto = { senales: async (s: Senales) => void pasos.push({ ...s }) };
  await resetear('arduino', puerto, { dtr: true, rts: true }, async () => {});
  assert.deepEqual(pasos, [
    { dtr: false, rts: true },
    { dtr: true, rts: true },
  ]);
});

test('reset de ESP32: RTS con DTR apagado, suelta y vuelve a lo del usuario', async () => {
  const pasos: Senales[] = [];
  const esperas: number[] = [];
  const puerto = { senales: async (s: Senales) => void pasos.push({ ...s }) };
  await resetear('esp32', puerto, { dtr: true, rts: true }, async (ms) => void esperas.push(ms));
  assert.deepEqual(pasos, [
    { dtr: false, rts: true },
    { dtr: false, rts: false },
    { dtr: true, rts: true },
  ]);
  assert.deepEqual(esperas, [100, 250]);
});

test('exportar: con marcas, avisos y los pedazos de una línea larga unidos', () => {
  const r = new Registro();
  r.agregarAviso('Conectado', 1);
  r.agregarRx(bytes('uno\n'), 2);
  r.agregarTx(bytes('AT\r\n'), 3);
  r.agregarRx(bytes('b'.repeat(5000) + '\nfin\n'), 4);
  const texto = textoParaExportar(r, 'no');
  assert.equal(texto, `• Conectado\nuno\n→ AT\n${'b'.repeat(5000)}\nfin\n`);
  const conDelta = textoParaExportar(r, 'delta').split('\n');
  assert.equal(conDelta[0], '+0,000  • Conectado');
  assert.equal(conDelta[1], '+0,001  uno');
});

test('nombre del adaptador a partir de sus números USB', () => {
  assert.deepEqual(describirPuerto({ usbVendorId: 0x1a86, usbProductId: 0x7523 }), { nombre: 'USB-serie CH340', id: '1a86:7523' });
  assert.deepEqual(describirPuerto({ usbVendorId: 0x2341, usbProductId: 0x0043 }), { nombre: 'Arduino por USB', id: '2341:0043' });
  assert.deepEqual(describirPuerto({ usbVendorId: 0xabcd, usbProductId: 1 }), { nombre: 'Puerto USB', id: 'abcd:0001' });
  assert.deepEqual(describirPuerto({}), { nombre: 'Puerto serie', id: '' });
  assert.deepEqual(describirPuerto(null), { nombre: 'Puerto serie', id: '' });
});

test('pasos redondos para el eje del gráfico', () => {
  assert.equal(pasoRedondo(100, 5), 20);
  assert.equal(pasoRedondo(7, 5), 2);
  assert.equal(pasoRedondo(0.3, 5), 0.1);
  assert.equal(pasoRedondo(0, 5), 1);
});
