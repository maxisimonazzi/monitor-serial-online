import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AJUSTES_INICIALES,
  perfilDe,
  perfilEnUso,
  revisarAjustes,
  revisarComandos,
  revisarPerfiles,
  revisarSecuencias,
  SECUENCIAS_DE_EJEMPLO,
} from '../src/lib/ajustes.ts';
import { duracion } from '../src/lib/formato.ts';
import { compilarPatron, type Prueba } from '../src/lib/reglas.ts';
import type { Reloj } from '../src/lib/reloj.ts';
import {
  Corrida,
  Escucha,
  problemaDePaso,
  problemaDeSecuencia,
  Repeticion,
  resumenSecuencia,
  type Entorno,
  type Final,
  type Paso,
  type Secuencia,
  type Tarea,
  Turno,
} from '../src/lib/secuencias.ts';

const cod = new TextEncoder();
const dec = new TextDecoder();
/** Deja correr lo pendiente (las promesas de los envíos). */
const tanda = () => new Promise<void>((listo) => setTimeout(listo, 0));

/** Un reloj que avanza solo cuando se le pide, cumpliendo las esperas en orden. */
class RelojFalso implements Reloj {
  t = 0;
  private esperas: { vence: number; fn: () => void; orden: number }[] = [];
  private orden = 0;

  ahora(): number {
    return this.t;
  }

  despues(ms: number, fn: () => void): () => void {
    const espera = { vence: this.t + ms, fn, orden: this.orden++ };
    this.esperas.push(espera);
    return () => {
      this.esperas = this.esperas.filter((e) => e !== espera);
    };
  }

  async avanzar(ms: number): Promise<void> {
    const hasta = this.t + ms;
    await tanda();
    for (;;) {
      const proxima = this.esperas.filter((e) => e.vence <= hasta).sort((a, b) => a.vence - b.vence || a.orden - b.orden)[0];
      if (!proxima) break;
      this.esperas = this.esperas.filter((e) => e !== proxima);
      this.t = proxima.vence;
      proxima.fn();
      await tanda();
    }
    this.t = hasta;
    await tanda();
  }

  get pendientes(): number {
    return this.esperas.length;
  }
}

function entornoFalso(reloj: RelojFalso, sale = true) {
  const enviados: string[] = [];
  const entorno: Entorno = {
    reloj,
    turno: new Turno(),
    enviar: async (b) => {
      enviados.push(dec.decode(b));
      return sale;
    },
  };
  return { enviados, entorno };
}

const enviar = (texto: string, fin: 'crlf' | 'lf' | 'nada' = 'crlf'): Paso => ({ tipo: 'enviar', texto, formato: 'texto', fin, suma: 'ninguna' });
const llega = (patron: string, limite = 1000): Paso => ({ tipo: 'llega', patron, limite });
const pausa = (ms: number): Paso => ({ tipo: 'esperar', ms });
const secuencia = (pasos: Paso[], vueltas = 1): Secuencia => ({ id: 's', nombre: 'Prueba', pasos, vueltas });

function correr(s: Secuencia, sale = true) {
  const reloj = new RelojFalso();
  const { enviados, entorno } = entornoFalso(reloj, sale);
  const corrida = new Corrida(s, entorno);
  let final: Final | null = null;
  corrida.alTerminar = (f) => (final = f);
  corrida.empezar();
  return { corrida, reloj, enviados, final: () => final, llega: (texto: string) => corrida.recibir(cod.encode(texto)) };
}

test('una secuencia manda, espera la respuesta y sigue', async () => {
  const r = correr(secuencia([enviar('AT'), llega('OK'), enviar('AT+GMR'), pausa(500), enviar('chau', 'lf')]));
  await tanda();
  assert.deepEqual(r.enviados, ['AT\r\n']);
  assert.match(r.corrida.detalle, /paso 2 de 5 · esperando «OK»/);
  // La respuesta llega partida
  r.llega('O');
  r.llega('K\r\n');
  await tanda();
  assert.deepEqual(r.enviados, ['AT\r\n', 'AT+GMR\r\n']);
  await r.reloj.avanzar(499);
  assert.equal(r.enviados.length, 2);
  await r.reloj.avanzar(1);
  assert.equal(r.enviados.at(-1), 'chau\n');
  assert.deepEqual(r.final(), { como: 'termino' });
  assert.equal(r.reloj.pendientes, 0);
});

test('si no llega a tiempo, se frena y dice qué faltó', async () => {
  const r = correr(secuencia([enviar('AT'), llega('OK', 2000), enviar('no sale')]));
  await tanda();
  r.llega('ERROR\r\n');
  await r.reloj.avanzar(1999);
  assert.equal(r.final(), null);
  await r.reloj.avanzar(1);
  const final = r.final();
  assert.equal(final?.como, 'fallo');
  assert.equal(r.corrida.textoFinal(final!), '«Prueba» se frenó en el paso 2: no llegó «OK» en 2 s');
  assert.deepEqual(r.enviados, ['AT\r\n']);
});

test('sin tiempo límite, espera lo que haga falta', async () => {
  const r = correr(secuencia([llega('listo', 0), enviar('ya')]));
  await r.reloj.avanzar(3_600_000);
  assert.equal(r.final(), null);
  r.llega('listo\n');
  await tanda();
  assert.deepEqual(r.enviados, ['ya\r\n']);
});

test('el prompt que no trae fin de línea también cuenta', async () => {
  const r = correr(secuencia([enviar('AT+CIPSEND=4'), llega('>'), enviar('hola', 'nada')]));
  await tanda();
  r.llega('\r\nOK\r\n> ');
  await tanda();
  assert.deepEqual(r.enviados, ['AT+CIPSEND=4\r\n', 'hola']);
});

test('lo que llegó antes de mandar no cuenta; lo que llegó durante una pausa, sí', async () => {
  const r = correr(secuencia([pausa(100), enviar('AT+RST'), pausa(1000), llega('ready')]));
  r.llega('ready\r\n');
  await r.reloj.avanzar(100);
  assert.deepEqual(r.enviados, ['AT+RST\r\n']);
  await r.reloj.avanzar(500);
  // Con colores de terminal: se compara el texto que se ve
  r.llega('\x1b[0;32mready\x1b[0m\r\n');
  await r.reloj.avanzar(500);
  assert.deepEqual(r.final(), { como: 'termino' });
});

test('una línea que ya cumplió una espera no cumple la siguiente', async () => {
  const r = correr(secuencia([enviar('x'), llega('OK'), llega('OK')]));
  await tanda();
  r.llega('OK\r\n');
  await tanda();
  assert.equal(r.final(), null);
  r.llega('OK\r\n');
  await tanda();
  assert.deepEqual(r.final(), { como: 'termino' });
});

test('las vueltas se repiten; sin fin, sigue hasta que se para', async () => {
  const r = correr(secuencia([enviar('a', 'nada'), pausa(100)], 3));
  await r.reloj.avanzar(1000);
  assert.deepEqual(r.enviados, ['a', 'a', 'a']);
  assert.deepEqual(r.final(), { como: 'termino' });

  // Sin pausas, cada vuelta dura por lo menos 10 ms: no tapa el puerto
  const s = correr(secuencia([enviar('b', 'nada')], 0));
  await s.reloj.avanzar(100);
  assert.equal(s.enviados.length, 11);
  assert.match(s.corrida.detalle, /vuelta 11$/);
  s.corrida.parar('a mano');
  assert.deepEqual(s.final(), { como: 'parada', motivo: 'a mano' });
  assert.equal(s.reloj.pendientes, 0);
  await s.reloj.avanzar(100);
  assert.equal(s.enviados.length, 11);
  assert.match(s.corrida.textoFinal(s.final()!), /^Se paró «Prueba» en el paso 1 de la vuelta 11: a mano$/);
});

test('parar en medio de una espera no deja nada pendiente', async () => {
  const r = correr(secuencia([enviar('a'), llega('OK', 5000), enviar('b')]));
  await tanda();
  r.corrida.parar();
  assert.equal(r.final()?.como, 'parada');
  assert.equal(r.reloj.pendientes, 0);
  r.llega('OK\r\n');
  await r.reloj.avanzar(10_000);
  assert.deepEqual(r.enviados, ['a\r\n']);
});

test('si no se puede mandar, se frena', async () => {
  const r = correr(secuencia([enviar('a'), enviar('b')]), false);
  await tanda();
  assert.equal(r.final()?.como, 'fallo');
  assert.deepEqual(r.enviados, ['a\r\n']);
});

test('en hex se manda con su suma de control', async () => {
  const r = correr(secuencia([{ tipo: 'enviar', texto: '01 03 00 00 00 0A', formato: 'hex', fin: 'lf', suma: 'crc16-modbus' }]));
  await tanda();
  assert.deepEqual(Array.from(cod.encode(r.enviados[0])).slice(0, 6), [1, 3, 0, 0, 0, 0x0a]);
  assert.deepEqual(r.final(), { como: 'termino' });
});

test('el envío periódico va a ritmo fijo y cuenta', async () => {
  const reloj = new RelojFalso();
  const { enviados, entorno } = entornoFalso(reloj);
  const r = new Repeticion({ id: 'c', nombre: 'Ping' }, cod.encode('ping'), 100, entorno);
  r.empezar();
  await reloj.avanzar(1000);
  assert.equal(enviados.length, 11);
  assert.equal(r.detalle, 'cada 100 ms · 11 veces');
  r.parar();
  await reloj.avanzar(1000);
  assert.equal(enviados.length, 11);
  assert.equal(reloj.pendientes, 0);
  assert.equal(r.textoFinal(r.final!), 'Se paró «Ping» después de 11 veces');
});

test('si el puerto no terminó de mandar el anterior, esa vez se saltea', async () => {
  const reloj = new RelojFalso();
  const control = { soltar: () => {} };
  const entorno: Entorno = { reloj, turno: new Turno(), enviar: () => new Promise<boolean>((listo) => (control.soltar = () => listo(true))) };
  const r = new Repeticion({ id: 'c', nombre: 'Lento' }, cod.encode('x'), 10, entorno);
  r.empezar();
  await reloj.avanzar(30);
  assert.equal(r.enviados, 1);
  assert.equal(r.salteados, 3);
  control.soltar();
  await tanda();
  await reloj.avanzar(10);
  assert.equal(r.enviados, 2);
  assert.equal(r.detalle, 'cada 10 ms · 2 veces · 3 no salieron');
  r.parar();
  assert.match(r.textoFinal(r.final!), /después de 2 veces; 3 no salieron porque el puerto no daba abasto/);
});

test('el envío periódico no baja de 10 ms y no se pone al día de a ráfagas', async () => {
  const reloj = new RelojFalso();
  const { enviados, entorno } = entornoFalso(reloj);
  const r = new Repeticion({ id: 'c', nombre: 'Rápido' }, cod.encode('x'), 1, entorno);
  r.empezar();
  await reloj.avanzar(100);
  assert.equal(enviados.length, 11);
  r.parar();
});

/** Varias cosas mandándose solas por el mismo puerto: todas reciben lo que llega, como en Monitor. */
function enUnPuerto() {
  const reloj = new RelojFalso();
  const { enviados, entorno } = entornoFalso(reloj);
  const tareas: Tarea[] = [];
  const empezar = <T extends Tarea>(tarea: T): T => {
    tareas.push(tarea);
    tarea.empezar();
    return tarea;
  };
  return {
    reloj,
    enviados,
    tareas,
    correr: (nombre: string, pasos: Paso[], vueltas = 1) => empezar(new Corrida({ id: nombre, nombre, pasos, vueltas }, entorno)),
    repetir: (texto: string, cada: number) => empezar(new Repeticion({ id: texto, nombre: texto }, cod.encode(texto), cada, entorno)),
    llega: async (texto: string) => {
      for (const tarea of tareas) if (!tarea.final) tarea.recibir(cod.encode(texto));
      await tanda();
    },
  };
}

test('una secuencia no toma la respuesta de un comando que se repite, y el comando la espera', async () => {
  const p = enUnPuerto();
  const ping = p.repetir('ping', 100);
  await p.reloj.avanzar(50);
  const s = p.correr('Versión', [enviar('AT', 'nada'), llega('OK'), enviar('AT+GMR', 'nada'), llega('OK')]);
  // Antes de pedir algo, le deja medio segundo a la respuesta del último ping
  await p.reloj.avanzar(449);
  assert.deepEqual(p.enviados, ['ping']);
  assert.equal(s.detalle, 'paso 1 de 4 · espera su turno');
  await p.llega('OK\r\n');
  assert.equal(s.paso, 0);
  await p.reloj.avanzar(1);
  assert.deepEqual(p.enviados, ['ping', 'AT']);
  assert.equal(s.detalle, 'paso 2 de 4 · esperando «OK»');
  assert.equal(ping.detalle, 'cada 100 ms · 1 vez · espera su turno');
  await p.reloj.avanzar(300);
  await p.llega('OK\r\n');
  assert.deepEqual(p.enviados, ['ping', 'AT', 'AT+GMR']);
  // Con la última respuesta termina, y el comando sigue con su ritmo desde ahí
  await p.llega('OK\r\n');
  assert.deepEqual(s.final, { como: 'termino' });
  assert.deepEqual(p.enviados, ['ping', 'AT', 'AT+GMR', 'ping']);
  await p.reloj.avanzar(99);
  assert.equal(p.enviados.length, 4);
  await p.reloj.avanzar(1);
  assert.equal(p.enviados.length, 5);
  assert.equal(ping.detalle, 'cada 100 ms · 3 veces');
});

test('nada se mete entre el ">" de un módulo y los datos que está esperando', async () => {
  const p = enUnPuerto();
  p.correr('Mandar', [enviar('AT+CIPSEND=4', 'nada'), llega('>'), enviar('hola', 'nada')]);
  p.repetir('AT', 1000);
  await tanda();
  assert.deepEqual(p.enviados, ['AT+CIPSEND=4']);
  await p.llega('> ');
  assert.deepEqual(p.enviados, ['AT+CIPSEND=4', 'hola', 'AT']);
});

test('dos secuencias que esperan respuesta van de a una, en orden', async () => {
  const p = enUnPuerto();
  const a = p.correr('A', [enviar('a', 'nada'), llega('OK')]);
  const b = p.correr('B', [enviar('b', 'nada'), llega('OK')]);
  p.correr('C', [enviar('c', 'nada')]);
  await tanda();
  assert.deepEqual(p.enviados, ['a']);
  assert.equal(b.detalle, 'paso 1 de 2 · espera su turno');
  // Este OK es para la primera: la segunda recién ahora manda lo suyo
  await p.llega('OK\r\n');
  assert.deepEqual(a.final, { como: 'termino' });
  assert.deepEqual(p.enviados, ['a', 'b']);
  assert.equal(b.final, null);
  await p.llega('OK\r\n');
  assert.deepEqual(b.final, { como: 'termino' });
  assert.deepEqual(p.enviados, ['a', 'b', 'c']);
  assert.equal(p.reloj.pendientes, 0);
});

test('si se para la que tenía el turno sigue la próxima; si se para todo, ninguna', async () => {
  const p = enUnPuerto();
  const a = p.correr('A', [enviar('a', 'nada'), llega('OK', 5000)]);
  p.correr('B', [enviar('b', 'nada'), llega('OK', 5000)]);
  p.repetir('c', 100);
  await tanda();
  a.parar();
  await tanda();
  // La respuesta que no esperó la primera todavía puede llegar
  assert.deepEqual(p.enviados, ['a']);
  await p.reloj.avanzar(500);
  assert.deepEqual(p.enviados, ['a', 'b']);
  for (const tarea of p.tareas) tarea.parar();
  await p.reloj.avanzar(10_000);
  assert.deepEqual(p.enviados, ['a', 'b']);
  assert.equal(p.reloj.pendientes, 0);
});

test('con vueltas, los demás salen en la pausa entre una y otra', async () => {
  const p = enUnPuerto();
  p.correr('Señal', [enviar('AT+CSQ', 'nada'), llega('OK'), pausa(2000)], 0);
  p.repetir('ping', 1000);
  await tanda();
  assert.deepEqual(p.enviados, ['AT+CSQ']);
  await p.llega('OK\r\n');
  assert.deepEqual(p.enviados, ['AT+CSQ', 'ping']);
  await p.reloj.avanzar(2000);
  assert.deepEqual(p.enviados, ['AT+CSQ', 'ping', 'ping', 'AT+CSQ']);
});

test('lo que no espera respuesta, o la espera sin límite, no frena a nadie', async () => {
  const p = enUnPuerto();
  p.repetir('ping', 100);
  p.correr('Sin esperas', [enviar('uno', 'nada'), pausa(50), enviar('dos', 'nada')]);
  p.correr('Sin límite', [enviar('calibrar', 'nada'), llega('listo', 0), enviar('fin', 'nada')]);
  await p.reloj.avanzar(1000);
  assert.equal(p.enviados.filter((x) => x === 'ping').length, 11);
  assert.deepEqual(p.enviados.filter((x) => x !== 'ping'), ['uno', 'calibrar', 'dos']);
  await p.llega('listo\n');
  assert.equal(p.enviados.at(-1), 'fin');
});

test('la escucha corta en CR, LF y CR LF (aunque llegue partido) y guarda la línea abierta', () => {
  const e = new Escucha();
  const prueba = (p: string): Prueba => compilarPatron(p).prueba!;
  e.sumar(cod.encode('uno\r'));
  e.sumar(cod.encode('\ndos\rtres'));
  assert.equal(e.buscar(prueba('/^$/')), false);
  assert.equal(e.buscar(prueba('dos')), true);
  // "uno" quedó antes de lo encontrado: ya no está
  assert.equal(e.buscar(prueba('uno')), false);
  assert.equal(e.buscar(prueba('/^tres$/')), true);
  e.sumar(cod.encode('cuatro'));
  assert.equal(e.buscar(prueba('tres')), false);
  e.vaciar();
  assert.equal(e.buscar(prueba('cuatro')), false);
});

test('la escucha guarda las últimas líneas y corta las muy largas', () => {
  const e = new Escucha();
  for (let i = 0; i < Escucha.MAX_LINEAS + 50; i++) e.sumar(cod.encode(`linea ${i}\n`));
  assert.equal(e.buscar(compilarPatron('/^linea 0$/').prueba!), false);
  assert.equal(e.buscar(compilarPatron('/^linea 249$/').prueba!), true);
  e.sumar(new Uint8Array(Escucha.MAX_LINEA + 10).fill(0x61));
  assert.equal(e.buscar(compilarPatron(`/^a{${Escucha.MAX_LINEA}}$/`).prueba!), true);
});

test('qué tiene mal un paso o una secuencia', () => {
  assert.equal(problemaDePaso(enviar('AT')), '');
  assert.equal(problemaDePaso(enviar('', 'nada')), 'Falta qué mandar');
  assert.equal(problemaDePaso(enviar('', 'crlf')), '');
  assert.equal(problemaDePaso({ tipo: 'enviar', texto: ' ', formato: 'hex', fin: 'lf', suma: 'ninguna' }), 'Faltan los bytes');
  assert.match(problemaDePaso({ tipo: 'enviar', texto: '0G', formato: 'hex', fin: 'lf', suma: 'ninguna' }), /no es un número hexadecimal/);
  assert.match(problemaDePaso(pausa(0)), /de 1 a/);
  assert.match(problemaDePaso(pausa(1.5)), /de 1 a/);
  assert.equal(problemaDePaso(llega('')), 'Falta qué tiene que llegar');
  assert.match(problemaDePaso(llega('/(/')), /no es válida/);
  assert.match(problemaDePaso(llega('OK', -1)), /sin límite/);
  assert.equal(problemaDeSecuencia({ pasos: [], vueltas: 1 }), 'Agregá al menos un paso');
  assert.equal(problemaDeSecuencia({ pasos: [enviar('a'), pausa(0)], vueltas: 1 }), 'Paso 2: el tiempo va de 1 a 3.600.000 ms');
  assert.match(problemaDeSecuencia({ pasos: [enviar('a')], vueltas: -1 }), /vueltas/);
  assert.equal(problemaDeSecuencia({ pasos: [enviar('a')], vueltas: 0 }), '');
  assert.equal(resumenSecuencia(secuencia([enviar('a')])), '1 paso');
  assert.equal(resumenSecuencia(secuencia([enviar('a'), pausa(5)], 0)), '2 pasos · sin fin');
  assert.equal(resumenSecuencia(secuencia([enviar('a'), pausa(5)], 1500)), '2 pasos · 1.500 vueltas');
});

test('los tiempos se escriben para leerlos de un vistazo', () => {
  assert.equal(duracion(500), '500 ms');
  assert.equal(duracion(1500), '1,5 s');
  assert.equal(duracion(2000), '2 s');
  assert.equal(duracion(60_000), '1 min');
  assert.equal(duracion(150_000), '2 min 30 s');
});

test('ajustes: suma de control, break, repetición y secuencias guardadas se revisan al leerlas', () => {
  const a = revisarAjustes({ suma: 'crc16-modbus', duracionBreak: 500 });
  assert.equal(a.suma, 'crc16-modbus');
  assert.equal(a.duracionBreak, 500);
  const b = revisarAjustes({ suma: 'crc99', duracionBreak: 333 });
  assert.equal(b.suma, 'ninguna');
  assert.equal(b.duracionBreak, AJUSTES_INICIALES.duracionBreak);

  const [c1, c2, c3] = revisarComandos([
    { id: 'a', nombre: 'Viejo', texto: 'AT', fin: 'crlf', formato: 'texto' },
    { id: 'b', nombre: 'Rápido', texto: 'x', cada: 5 },
    { id: 'c', nombre: 'Modbus', texto: '01 03', formato: 'hex', suma: 'crc16-modbus', cada: 250 },
  ]);
  assert.equal(c1.suma, 'ninguna');
  assert.equal(c1.cada, 0);
  assert.equal(c2.cada, 0, 'menos de 10 ms no vale');
  assert.equal(c3.suma, 'crc16-modbus');
  assert.equal(c3.cada, 250);

  assert.deepEqual(revisarSecuencias(undefined), SECUENCIAS_DE_EJEMPLO);
  assert.notEqual(revisarSecuencias(undefined)[0], SECUENCIAS_DE_EJEMPLO[0], 'es una copia');
  const [s] = revisarSecuencias([
    {
      id: 's1',
      nombre: 'Rara',
      vueltas: -3,
      pasos: [{ tipo: 'enviar', texto: 'AT' }, { tipo: 'esperar', ms: 'mucho' }, { tipo: 'llega', patron: 'OK' }, { tipo: 'volar' }, null],
    },
    { nombre: 'Sin pasos' },
  ]);
  assert.equal(s.vueltas, 1);
  assert.deepEqual(s.pasos, [
    { tipo: 'enviar', texto: 'AT', formato: 'texto', fin: 'lf', suma: 'ninguna' },
    { tipo: 'esperar', ms: 1000 },
    { tipo: 'llega', patron: 'OK', limite: 2000 },
  ]);
  assert.equal(revisarSecuencias([{ nombre: 'Sin pasos' }]).length, 0);
});

test('perfiles: guardan la suma de control y los viejos siguen andando', () => {
  const a = { ...structuredClone(AJUSTES_INICIALES), envio: 'hex' as const, suma: 'crc16-modbus' as const };
  const p = perfilDe(a, 'Modbus');
  assert.equal(p.suma, 'crc16-modbus');
  assert.ok(perfilEnUso(p, a));
  assert.ok(!perfilEnUso(p, { ...a, suma: 'xor8' }));
  // Un perfil guardado antes de que existiera la suma
  const { suma: _suma, ...viejo } = perfilDe(AJUSTES_INICIALES, 'Viejo');
  const [revisado] = revisarPerfiles([viejo]);
  assert.equal(revisado.suma, 'ninguna');
  assert.ok(perfilEnUso(revisado, structuredClone(AJUSTES_INICIALES)));
});
