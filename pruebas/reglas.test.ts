import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AJUSTES_INICIALES, perfilDe, perfilEnUso, REGLAS_DE_EJEMPLO, revisarAjustes, revisarComandos, revisarPerfiles, revisarReglas } from '../src/lib/ajustes.ts';
import { csvDeSeries } from '../src/lib/exportar.ts';
import { horaReloj } from '../src/lib/formato.ts';
import { Registro } from '../src/lib/registro.ts';
import { compilarPatron, Reglas, resumenRegla, type Regla } from '../src/lib/reglas.ts';

const bytes = (s: string) => new TextEncoder().encode(s);

const regla = (r: Partial<Regla>): Regla => ({
  id: r.patron ?? 'r',
  activa: true,
  patron: '',
  color: '',
  pausar: false,
  responder: '',
  formato: 'texto',
  fin: 'lf',
  ...r,
});

test('patrón: texto sin mayúsculas, o expresión regular entre barras', () => {
  assert.equal(compilarPatron('error').prueba?.('Un ERROR acá'), true);
  const re = compilarPatron('/^E \\(\\d+\\)/');
  assert.equal(re.prueba?.('E (123) algo'), true);
  assert.equal(re.prueba?.('XE (1)'), false);
  // Con g, test() se acordaría de dónde quedó y fallaría la segunda vez: se saca
  const g = compilarPatron('/ok/gi');
  assert.equal(g.prueba?.('OK'), true);
  assert.equal(g.prueba?.('OK'), true);
  assert.match(compilarPatron('/[/').error ?? '', /no es válida/);
  assert.match(compilarPatron('').error ?? '', /Falta/);
});

test('reglas: color de la primera que coincide y las que pausan o contestan', () => {
  const r = new Reglas();
  const pausa = regla({ patron: 'guru', pausar: true });
  const contesta = regla({ patron: 'login:', responder: 'root' });
  r.poner([
    regla({ patron: 'apagada', color: 'verde', activa: false }),
    regla({ patron: '/[/', color: 'azul' }),
    regla({ patron: 'error', color: 'rojo' }),
    regla({ patron: 'e', color: 'amarillo' }),
    pausa,
    contesta,
  ]);
  assert.equal(r.hayColores, true);
  assert.equal(r.colorDe('Error 5'), 2);
  assert.equal(r.colorDe('hola'), 0);
  assert.equal(r.colorDe('apagada esta'), 4, 'la apagada no cuenta, pero la "e" sí');
  assert.deepEqual(r.disparadas('Guru Meditation Error'), [pausa]);
  assert.deepEqual(r.disparadas('esp32 login: '), [contesta]);
  const antes = r.version;
  r.poner([]);
  assert.equal(r.version, antes + 1);
  assert.equal(r.hayColores, false);
});

test('resumen de una regla para la lista', () => {
  assert.equal(resumenRegla(regla({ patron: 'x', color: 'rojo', pausar: true, responder: 'OK' })), 'pinta rojo · pausa · contesta «OK»');
  assert.equal(resumenRegla(regla({ patron: 'x' })), 'no hace nada');
});

test('ajustes nuevos: modo de envío, eco y reconexión', () => {
  const a = revisarAjustes({ envio: 'teclas', eco: false, reconectar: false });
  assert.equal(a.envio, 'teclas');
  assert.equal(a.eco, false);
  assert.equal(a.reconectar, false);
  const b = revisarAjustes({ envio: 'morse', eco: 'si' });
  assert.equal(b.envio, AJUSTES_INICIALES.envio);
  assert.equal(b.eco, AJUSTES_INICIALES.eco);
});

test('comandos guardados antes del formato quedan en texto', () => {
  const [viejo, hex] = revisarComandos([
    { id: 'a', nombre: 'x', texto: 'y', fin: 'cr' },
    { id: 'b', nombre: 'z', texto: '01 03', fin: 'lf', formato: 'hex' },
  ]);
  assert.equal(viejo.formato, 'texto');
  assert.equal(hex.formato, 'hex');
});

test('la regla de ejemplo del panic salta con el panic y no con un texto que lo nombra', () => {
  const r = new Reglas();
  r.poner(REGLAS_DE_EJEMPLO);
  const panic = REGLAS_DE_EJEMPLO.find((x) => x.pausar)!;
  assert.deepEqual(r.disparadas("Guru Meditation Error: Core  1 panic'ed (LoadProhibited). Exception was unhandled."), [panic]);
  // La línea del menú del gadget (lo que contesta a «?»)
  assert.deepEqual(r.disparadas('  4  logs       logs con colores, errores y Guru Meditation'), []);
});

test('la regla de ejemplo vieja del panic pasa a la nueva; una propia con el mismo texto, no', () => {
  const [ejemplo, propia] = revisarReglas([
    { ...REGLAS_DE_EJEMPLO[1], patron: 'Guru Meditation' },
    { id: 'mia', patron: 'Guru Meditation', pausar: true },
  ]);
  assert.equal(ejemplo.patron, 'Guru Meditation Error');
  assert.equal(propia.patron, 'Guru Meditation');
});

test('reglas guardadas: lo roto se arregla o se descarta', () => {
  assert.deepEqual(revisarReglas(null), REGLAS_DE_EJEMPLO);
  const lista = revisarReglas([{ id: 'a', patron: 'x', color: 'fucsia', pausar: 'si' }, { patron: 3 }, { id: 'a', patron: 'y', formato: 'hex' }]);
  assert.equal(lista.length, 2);
  assert.equal(lista[0].color, '');
  assert.equal(lista[0].pausar, false);
  assert.equal(lista[0].activa, true);
  assert.notEqual(lista[1].id, 'a', 'id repetido');
  assert.equal(lista[1].formato, 'hex');
});

test('perfiles: se guardan, se revisan y se sabe cuál está en uso', () => {
  const ajustes = revisarAjustes({ opciones: { baudios: 9600 }, reset: 'esp32' });
  const p = perfilDe(ajustes, 'Horno');
  assert.equal(perfilEnUso(p, ajustes), true);
  assert.equal(perfilEnUso(p, { ...ajustes, fin: 'crlf' }), false);
  assert.equal(perfilEnUso(p, { ...ajustes, tramas: { ...ajustes.tramas, modo: 'modbus' } }), false, 'las tramas también son del perfil');
  const [leido, ...resto] = revisarPerfiles([JSON.parse(JSON.stringify(p)), { nombre: '  ' }, { nombre: 'Otro', opciones: { baudios: 'rápido' } }]);
  assert.deepEqual(leido, p);
  assert.equal(resto.length, 1);
  assert.equal(resto[0].opciones.baudios, AJUSTES_INICIALES.opciones.baudios);
  assert.deepEqual(revisarPerfiles(undefined), []);
});

test('CSV: una fila por línea con números, coma decimal y punto y coma', () => {
  const r = new Registro();
  r.agregarRx(bytes('temp:23.5 hum:41\n'), 1_000);
  r.agregarRx(bytes('arrancando\n'), 1_500);
  r.agregarTx(bytes('1 2\n'), 1_700);
  r.agregarRx(bytes('temp:24 hum:-40.25 pwm:3\n'), 2_000);
  assert.equal(
    csvDeSeries(r),
    ['hora;segundos;temp;hum;pwm', `${horaReloj(1_000)};0,000;23,5;41;`, `${horaReloj(2_000)};1,000;24;-40,25;3`, ''].join('\r\n'),
  );
  const vacio = new Registro();
  vacio.agregarRx(bytes('sin números\n'), 1);
  assert.equal(csvDeSeries(vacio), null);
});
