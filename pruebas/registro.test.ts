import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AVISO, AVISO_ERROR, CONTINUA, CORTADA, MAX_BYTES_LINEA, Registro, RX, TX, type Corte } from '../src/lib/registro.ts';

const bytes = (s: string) => new TextEncoder().encode(s);
const textos = (r: Registro) => Array.from({ length: r.n }, (_, k) => r.textoDe(k));

test('corta en LF, en CR LF y en un CR solo', () => {
  const r = new Registro();
  r.agregarRx(bytes('uno\rdos\r\ntres\ncuatro\r'), 1);
  assert.deepEqual(textos(r), ['uno', 'dos', 'tres', 'cuatro']);
});

test('un CR LF partido entre dos pedazos no deja una línea vacía de más', () => {
  const r = new Registro();
  r.agregarRx(bytes('hola\r'), 1);
  r.agregarRx(bytes('\nchau\n'), 2);
  assert.deepEqual(textos(r), ['hola', 'chau']);
  assert.equal(r.largo[0], 6, 'el LF queda en la línea que cerró el CR (para la vista hex)');
});

test('una línea vacía es una línea', () => {
  const r = new Registro();
  r.agregarRx(bytes('a\n\nb\n'), 1);
  assert.deepEqual(textos(r), ['a', '', 'b']);
});

test('una línea que llega en pedazos es una sola, con la hora del primero', () => {
  const r = new Registro();
  r.agregarRx(bytes('ho'), 10);
  r.agregarRx(bytes('la'), 20);
  assert.equal(r.n, 1);
  assert.equal(r.textoDe(0), 'hola');
  r.agregarRx(bytes(' mundo\nsigue'), 30);
  assert.deepEqual(textos(r), ['hola mundo', 'sigue']);
  assert.equal(r.t[0], 10);
  assert.equal(r.t[1], 30);
});

test('lo enviado corta la línea recibida a medias y todo queda en orden', () => {
  const r = new Registro();
  r.agregarRx(bytes('>>> '), 1);
  r.agregarTx(bytes('print(1)\r\n'), 2);
  r.agregarRx(bytes('print(1)\r\n1\r\n'), 3);
  assert.deepEqual(textos(r), ['>>> ', 'print(1)', 'print(1)', '1']);
  assert.equal(r.tipoDe(0), RX);
  assert.equal(r.tipoDe(1), TX);
  assert.ok(r.tipo[0] & CORTADA);
  assert.ok(r.tipo[2] & CONTINUA);
  assert.ok(r.terminaRenglon(0), 'después viene lo enviado: hay salto');
  assert.ok(r.empiezaRenglon(2), 'lo que sigue después de un envío lleva hora');
});

test('una línea de más de 4096 bytes se parte sin perder nada', () => {
  const r = new Registro();
  r.agregarRx(bytes('a'.repeat(5000) + '\n'), 1);
  assert.equal(r.n, 2);
  assert.equal(r.largo[0], MAX_BYTES_LINEA);
  assert.ok(r.tipo[0] & CORTADA);
  assert.ok(r.tipo[1] & CONTINUA);
  assert.equal(r.textoDe(0).length + r.textoDe(1).length, 5000);
  assert.ok(!r.terminaRenglon(0), 'el pedazo sigue en la próxima línea');
  assert.ok(!r.empiezaRenglon(1), 'la continuación no lleva hora');
});

test('el corte por largo no parte un carácter UTF-8', () => {
  const r = new Registro();
  r.agregarRx(bytes('a'.repeat(MAX_BYTES_LINEA - 1) + 'é' + 'b\n'), 1);
  assert.equal(r.largo[0], MAX_BYTES_LINEA - 1);
  assert.equal(r.textoDe(1), 'éb');
});

test('avisa solo las líneas completas (para el gráfico)', () => {
  const r = new Registro();
  const completas: string[] = [];
  r.alCompletar = (_t, texto) => completas.push(texto);
  r.agregarRx(bytes('1 2\n3 '), 1);
  r.agregarTx(bytes('x\n'), 2);
  r.agregarRx(bytes('4\n5 6\n'), 3);
  assert.deepEqual(completas, ['1 2', '5 6']);
});

test('los avisos del monitor son líneas propias', () => {
  const r = new Registro();
  r.agregarAviso('Conectado', 1);
  r.agregarAviso('Se desconectó la placa', 2, true);
  assert.equal(r.tipoDe(0), AVISO);
  assert.equal(r.tipoDe(1), AVISO_ERROR);
  assert.deepEqual(textos(r), ['Conectado', 'Se desconectó la placa']);
});

test('un aviso que se agrega al completarse una línea queda justo debajo y no corta la que sigue llegando', () => {
  // Como el menú del gadget: la regla salta con la línea 4 y en el mismo pedazo ya venía el principio de la 5
  const r = new Registro();
  r.alCompletar = (t, texto) => {
    if (texto.includes('Guru')) assert.equal(r.agregarAviso('Pausa', t), 2, 'devuelve su número de línea');
  };
  r.agregarRx(bytes('3 gps\r\n4 logs y Guru Meditation\r\n  5'), 10);
  r.agregarRx(bytes('  terminal\r\n6 binario\r\n'), 20);
  assert.deepEqual(textos(r), ['3 gps', '4 logs y Guru Meditation', 'Pausa', '  5  terminal', '6 binario']);
  assert.equal(r.tipoDe(2), AVISO);
  assert.equal(r.tipo[3] & (CORTADA | CONTINUA), 0, 'la 5 quedó entera');
  assert.deepEqual([r.t[1], r.t[2], r.t[3]], [10, 10, 10], 'el aviso lleva la hora de su línea y las horas siguen en orden');
});

test('con el CR LF partido justo en esa línea, el LF va a la línea y no a una vacía después del aviso', () => {
  const r = new Registro();
  r.alCompletar = (t, texto) => {
    if (texto === 'panic') r.agregarAviso('Pausa', t);
  };
  r.agregarRx(bytes('panic\r'), 1);
  r.agregarRx(bytes('\nsigue\n'), 2);
  assert.deepEqual(textos(r), ['panic', 'Pausa', 'sigue']);
  assert.equal(r.largo[0], 7, 'el LF quedó en la línea del CR');
});

test('cuenta los bytes recibidos y enviados', () => {
  const r = new Registro();
  r.agregarRx(bytes('hola\n'), 1);
  r.agregarTx(bytes('AT\r\n'), 2);
  assert.equal(r.bytesRx, 5);
  assert.equal(r.bytesTx, 4);
});

test('al pasarse del límite descarta lo más viejo y lo que queda sigue bien', () => {
  const r = new Registro({ bytes: 200, lineas: 40 });
  for (let i = 0; i < 100; i++) {
    r.agregarRx(bytes(`linea ${i}\n`), i);
    if (i % 10 === 0) r.agregarTx(bytes(`envio ${i}\n`), i);
  }
  assert.ok(r.descartadas > 0);
  assert.ok(r.rx.largo + r.tx.largo <= 200 + 20);
  assert.equal(r.textoDe(r.n - 1), 'linea 99');
  // Cada línea que queda sigue apuntando a sus bytes
  for (let k = 0; k < r.n; k++) assert.match(r.textoDe(k), /^(linea|envio) \d+$/);
  assert.equal(r.rxDescartados + r.rx.largo, r.bytesRx);
});

test('el descarte no se lleva la línea que todavía está llegando', () => {
  const r = new Registro({ bytes: 1_000_000, lineas: 8 });
  for (let i = 0; i < 8; i++) r.agregarRx(bytes(`${i}\n`), i);
  r.agregarRx(bytes('abierta'), 9);
  r.agregarRx(bytes(' sigue\n'), 10);
  assert.equal(r.textoDe(r.n - 1), 'abierta sigue');
});

test('limpiar borra todo, contadores incluidos', () => {
  const r = new Registro();
  r.agregarRx(bytes('hola\nmedia'), 1);
  r.contarError();
  const antes = r.recortes;
  r.limpiar();
  assert.equal(r.n, 0);
  assert.equal(r.bytesRx, 0);
  assert.equal(r.errores, 0);
  assert.ok(r.recortes > antes);
  r.agregarRx(bytes('nueva\n'), 2);
  assert.deepEqual(textos(r), ['nueva']);
});

test('tomarCambios dice desde qué línea hay que volver a mirar', () => {
  const r = new Registro();
  r.agregarRx(bytes('a\nb\n'), 1);
  assert.equal(r.tomarCambios(), 0);
  r.agregarRx(bytes('c'), 2);
  assert.equal(r.tomarCambios(), 2);
  r.agregarRx(bytes('d\n'), 3);
  assert.equal(r.tomarCambios(), 2, 'la línea abierta cambió');
  assert.equal(r.tomarCambios(), 3, 'sin cambios: desde el final');
});

// ---------- Tramas binarias ----------

const h = (s: string) => Uint8Array.from(s.trim().split(/\s+/).map((x) => parseInt(x, 16)));
const largos = (r: Registro) => Array.from({ length: r.n }, (_, k) => r.largo[k]);
const corte = (x: Partial<Corte>): Corte => ({ tipo: 'silencio', silencio: 5, largo: 16, msPorByte: 0, ...x });

test('por silencio: lo que llega seguido es una trama y CR o LF no la cortan', () => {
  const r = new Registro();
  r.ponerCorte(corte({}));
  r.agregarRx(h('01 0A 0D'), 100);
  r.agregarRx(h('02 03'), 103);
  assert.equal(r.n, 1);
  assert.equal(r.lineaAbierta, 0, 'sigue abierta hasta que haya silencio');
  r.agregarRx(h('04'), 120);
  assert.deepEqual(largos(r), [5, 1]);
  assert.equal(r.t[1], 120);
});

test('por silencio: si no llega nada más, la trama se cierra cuando pasa el silencio', () => {
  const r = new Registro();
  const cerradas: number[] = [];
  r.alCerrarRx = (k) => cerradas.push(k);
  r.ponerCorte(corte({ silencio: 10 }));
  r.agregarRx(h('AA BB'), 100);
  assert.equal(r.faltaSilencio(104), 6);
  assert.equal(r.cerrarPorSilencio(104), false);
  assert.equal(r.cerrarPorSilencio(110), true);
  assert.equal(r.lineaAbierta, -1);
  assert.deepEqual(cerradas, [0]);
  assert.equal(r.faltaSilencio(200), -1, 'no hay nada abierto');
});

test('por silencio: un pedazo grande que tardó en pasar por la línea no cuenta como silencio', () => {
  const r = new Registro();
  // A 9600 8N1 cada byte tarda 1,04 ms: 20 bytes entregados a los 24 ms empezaron a llegar a los 3 ms
  r.ponerCorte(corte({ msPorByte: 10 / 9.6 }));
  r.agregarRx(new Uint8Array(4), 100);
  r.agregarRx(new Uint8Array(20), 124);
  assert.deepEqual(largos(r), [24]);
});

test('por largo: corta cada tantos bytes, aunque lleguen juntos o partidos', () => {
  const r = new Registro();
  r.ponerCorte(corte({ tipo: 'largo', largo: 4 }));
  r.agregarRx(h('01 02 03 04 05 06 07 08 09 0A'), 1);
  assert.deepEqual(largos(r), [4, 4, 2]);
  r.agregarRx(h('0B 0C 0D'), 50);
  assert.deepEqual(largos(r), [4, 4, 4, 1]);
  assert.equal(r.lineaAbierta, 3);
});

test('lo que se manda cierra la trama recibida, y lo que sigue es otra (no la continuación)', () => {
  const r = new Registro();
  const completas: string[] = [];
  r.alCompletar = (_t, texto) => completas.push(texto);
  r.ponerCorte(corte({ silencio: 1000 }));
  r.agregarRx(bytes('> '), 1);
  r.agregarTx(bytes('hola'), 2);
  r.agregarRx(bytes('ok'), 3);
  assert.deepEqual(textos(r), ['> ', 'hola', 'ok']);
  assert.equal(r.tipo[0] & (CORTADA | CONTINUA), 0);
  assert.equal(r.tipo[2] & (CORTADA | CONTINUA), 0);
  assert.deepEqual(completas, ['> '], 'la que se cerró por el envío está completa');
});

test('por silencio, una trama de más de 4096 bytes se parte como una línea larga', () => {
  const r = new Registro();
  r.ponerCorte(corte({}));
  r.agregarRx(new Uint8Array(5000), 1);
  assert.deepEqual(largos(r), [MAX_BYTES_LINEA, 5000 - MAX_BYTES_LINEA]);
  assert.ok(r.tipo[0] & CORTADA);
  assert.ok(r.tipo[1] & CONTINUA);
});

test('al cambiar cómo se corta, lo que estaba a medias se cierra', () => {
  const r = new Registro();
  r.agregarRx(bytes('a medias'), 1);
  r.ponerCorte(corte({ tipo: 'largo', largo: 2 }));
  assert.equal(r.lineaAbierta, -1);
  r.agregarRx(bytes('xyz\n'), 2);
  assert.deepEqual(textos(r), ['a medias', 'xy', 'z']);
  r.ponerCorte(corte({ tipo: 'linea' }));
  r.agregarRx(bytes('uno\r\ndos\n'), 3);
  assert.deepEqual(textos(r).slice(3), ['uno', 'dos']);
});

test('Modbus: la trama se cierra apenas está entera, aunque llegue en dos pedazos', () => {
  const r = new Registro();
  r.ponerCorte(corte({ tipo: 'modbus', silencio: 20 }));
  r.agregarRx(h('01 03 00'), 1);
  r.agregarRx(h('00 00 04 44 09'), 3);
  assert.deepEqual(largos(r), [8]);
  assert.equal(r.lineaAbierta, -1, 'no espera el silencio');
});

test('Modbus: dos tramas que llegan juntas van en dos líneas', () => {
  const r = new Registro();
  r.ponerCorte(corte({ tipo: 'modbus', silencio: 20 }));
  r.agregarRx(h('11 03 00 6B 00 03 76 87 11 03 06 AE 41 56 52 43 40 49 AD'), 1);
  assert.deepEqual(largos(r), [8, 11]);
  assert.equal(r.lineaAbierta, -1);
});

test('Modbus: el ruido antes de una trama queda aparte cuando llega el silencio', () => {
  const r = new Registro();
  const cerradas: number[] = [];
  r.alCerrarRx = (k) => cerradas.push(r.largo[k]);
  r.ponerCorte(corte({ tipo: 'modbus', silencio: 20 }));
  r.agregarRx(h('FF 01 03 02 00 64 B9 AF'), 1);
  assert.equal(r.lineaAbierta, 0, 'con el ruido adelante no se ve dónde termina');
  assert.ok(r.cerrarPorSilencio(30));
  assert.deepEqual(largos(r), [1, 7]);
  assert.deepEqual(cerradas, [1, 7]);
  assert.equal(r.t[1], 1);
});

test('Modbus: un aviso al completarse el ruido pegado a una trama queda entre los dos', () => {
  const r = new Registro();
  r.ponerCorte(corte({ tipo: 'modbus', silencio: 20 }));
  r.alCompletar = (t) => {
    if (r.n === 1) r.agregarAviso('Pausa', t);
  };
  r.agregarRx(h('FF 01 03 02 00 64 B9 AF'), 1);
  assert.ok(r.cerrarPorSilencio(30));
  assert.deepEqual([r.tipoDe(0), r.tipoDe(1), r.tipoDe(2)], [RX, AVISO, RX]);
  assert.deepEqual([r.largo[0], r.largo[2]], [1, 7]);
  // Lo que siga es otra trama, después de la última recibida (no del aviso)
  r.agregarRx(h('01 03 02 00 64 B9 AF'), 40);
  assert.equal(r.n, 4);
  assert.equal(r.tipoDe(3), RX);
});

test('Modbus: una trama con el CRC mal se cierra por silencio y no se mezcla con la próxima', () => {
  const r = new Registro();
  r.ponerCorte(corte({ tipo: 'modbus', silencio: 20 }));
  r.agregarRx(h('01 03 00 00 00 04 44 08'), 1);
  assert.equal(r.lineaAbierta, 0);
  r.agregarRx(h('01 03 00 00 00 04 44 09'), 50);
  assert.deepEqual(largos(r), [8, 8]);
  assert.equal(r.lineaAbierta, -1);
});
