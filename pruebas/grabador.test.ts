import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Grabador } from '../src/lib/grabador.ts';
import { Registro } from '../src/lib/registro.ts';

const bytes = (s: string) => new TextEncoder().encode(s);
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Un archivo de mentira que se porta como File System Access: lo escrito se ve recién al cerrar. */
function archivoFalso() {
  const estado = { guardado: new Uint8Array(0), aperturas: 0 };
  const handle = {
    name: 'prueba.txt',
    async createWritable(op?: { keepExistingData?: boolean }) {
      estado.aperturas++;
      let copia = op?.keepExistingData ? estado.guardado.slice() : new Uint8Array(0);
      let posicion = 0;
      return {
        async write(datos: Uint8Array) {
          const fin = posicion + datos.length;
          if (fin > copia.length) {
            const mas = new Uint8Array(fin);
            mas.set(copia);
            copia = mas;
          }
          copia.set(datos, posicion);
          posicion = fin;
        },
        async seek(n: number) {
          posicion = n;
        },
        async close() {
          estado.guardado = copia;
        },
      };
    },
  };
  const g = globalThis as unknown as { window: unknown; showSaveFilePicker: unknown };
  g.window = globalThis;
  g.showSaveFilePicker = async () => handle;
  return { estado, texto: () => new TextDecoder().decode(estado.guardado) };
}

test('graba lo que ya había, lo que llega y lo deja a salvo cada tanto', async () => {
  const archivo = archivoFalso();
  const r = new Registro();
  r.agregarRx(bytes('antes\n'), 1);
  const g = new Grabador(r);
  assert.equal(await g.empezar('x.txt', '• encabezado'), true);
  assert.equal(g.nombre, 'prueba.txt');
  r.agregarRx(bytes('uno\ndo'), 2);
  // Que toque guardar en la próxima vuelta
  g.guardadoEn = performance.now() - 10_000;
  await esperar(700);
  const aSalvo = archivo.texto();
  assert.match(aSalvo, /^• encabezado\n.*antes\n.*uno\n$/s, 'la línea que sigue llegando espera');
  assert.equal(archivo.estado.aperturas, 2, 'se cerró y se volvió a abrir');
  r.agregarRx(bytes('s\n'), 3);
  await g.parar();
  assert.equal(g.activo, false);
  assert.match(archivo.texto(), /uno\n.*dos\n$/s);
  assert.equal(archivo.texto().split('\n').length, 5);
});

test('si se limpia la consola mientras graba, no se pierde nada y sigue grabando', async () => {
  const archivo = archivoFalso();
  const r = new Registro();
  const g = new Grabador(r);
  await g.empezar('x.txt', '• encabezado');
  r.agregarRx(bytes('viejo\nmedia lí'), 1);
  g.alLimpiar();
  r.limpiar();
  r.agregarRx(bytes('nuevo\n'), 2);
  await g.parar();
  const lineas = archivo.texto().split('\n');
  assert.match(lineas[1], /viejo$/);
  assert.match(lineas[2], /media lí$/);
  assert.equal(lineas[3], '• Se limpió la consola');
  assert.match(lineas[4], /nuevo$/);
  assert.equal(lineas.length, 6);
});

test('si el archivo falla, la grabación se corta y avisa', async () => {
  archivoFalso();
  const r = new Registro();
  const g = new Grabador(r);
  let aviso = '';
  g.alFallar = (m) => (aviso = m);
  await g.empezar('x.txt', '• encabezado');
  // El disco se llena
  (g as unknown as { escritor: { write: () => Promise<void> } }).escritor.write = async () => {
    throw new Error('sin lugar');
  };
  r.agregarRx(bytes('algo\n'), 1);
  await esperar(700);
  assert.equal(g.activo, false);
  assert.match(aviso, /sin lugar/);
});

test('con el CR que vuelve, graba cada renglón como quedó y espera al que se puede reescribir', async () => {
  const archivo = archivoFalso();
  const r = new Registro();
  const g = new Grabador(r);
  g.terminal = true;
  await g.empezar('x.txt', '• encabezado');
  r.agregarRx(bytes('Subiendo 10%\rSubiendo 50%\r'), 1);
  g.guardadoEn = performance.now() - 10_000;
  await esperar(700);
  assert.equal(archivo.texto(), '• encabezado\n', 'la barra todavía puede cambiar: no se graba');
  r.agregarRx(bytes('Subiendo 100%\nListo\n'), 2);
  await g.parar();
  const lineas = archivo.texto().split('\n');
  assert.match(lineas[1], /  Subiendo 100%$/);
  assert.match(lineas[2], /  Listo$/);
  assert.equal(lineas.length, 4);
});
