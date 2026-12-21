// El gráfico, dibujado en un canvas de mentira que anota dónde cae cada cosa: los números del eje Y tienen
// que entrar enteros, y la grilla, las curvas y el tiempo, empezar donde termina su margen. Y se tiene que
// poder dibujar cualquier número que llegue, por más grande o más chico que sea.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { idioma, ponerIdioma } from '../src/idiomas/index.ts';
import { Series } from '../src/lib/series.ts';
import { VistaGrafico } from '../src/lib/vista-grafico.ts';

/** El ancho del canvas en una pantalla grande y en un celular de 320 px. */
const GRANDE = 1074;
const CELULAR = 252;

/** Entre qué alturas van la grilla y las curvas, en un canvas de 300 px. */
const ARRIBA = 12;
const ABAJO = 272;

/** En la letra del eje todos los caracteres miden lo mismo. */
const mide = (texto: string) => texto.length * 8.4;

function graficoDePrueba(ancho: number) {
  const series = new Series();
  let textos: { texto: string; desde: number; hasta: number; numero: boolean }[] = [];
  let grilla: number[] = [];
  let curva: number[] = [];
  let recorte = NaN;
  const nada = () => {};
  const c = {
    textAlign: '',
    measureText: (texto: string) => ({ width: mide(texto) }),
    fillText(texto: string, x: number, _y: number, maximo = Infinity) {
      // Un gráfico lleva menos de veinte textos. Sin este tope, si la grilla no termina, la prueba tampoco
      assert.ok(textos.length < 100, 'el gráfico se termina de dibujar');
      const largo = Math.min(mide(texto), maximo);
      const desde = x - (c.textAlign === 'right' ? largo : largo / 2);
      textos.push({ texto, desde, hasta: desde + largo, numero: /^-?\d/.test(texto) });
    },
    // Lo que se dibuja antes del recorte es la grilla; después, las curvas
    moveTo: (x: number, y: number) => void (Number.isNaN(recorte) ? grilla.push(x) : curva.push(y)),
    lineTo: (_x: number, y: number) => void (Number.isNaN(recorte) || curva.push(y)),
    rect: (x: number) => void (recorte = x),
    setTransform: nada, clearRect: nada, beginPath: nada, stroke: nada, save: nada, clip: nada, restore: nada, setLineDash: nada,
  };
  const g = globalThis as unknown as { window: unknown; getComputedStyle: unknown };
  g.window = globalThis;
  g.getComputedStyle = () => ({ getPropertyValue: () => '' });
  const lienzo = { getBoundingClientRect: () => ({ width: ancho, height: 300 }), getContext: () => c };
  const vista = new VistaGrafico(lienzo as unknown as HTMLCanvasElement, series);
  return {
    series,
    agregar: (t: number, valor: number, nombre = 'x') => series.agregar(t, [{ nombre, valor }]),
    dibujar(ahora: number, deCero = false) {
      textos = [];
      grilla = [];
      curva = [];
      recorte = NaN;
      vista.dibujar(ahora, deCero);
      assert.deepEqual([...new Set(grilla)], [recorte], 'la grilla y las curvas empiezan en el mismo lugar');
      return { margen: recorte, numeros: textos.filter((x) => x.numero), tiempo: textos.filter((x) => !x.numero), curva };
    },
  };
}

test('gráfico: los números largos entran enteros, en los dos idiomas y también en un celular', () => {
  const casos: [desde: number, hasta: number, es: string, en: string][] = [
    [100, 9800, '10.000', '10,000'],
    [-9800, -100, '-10.000', '-10,000'],
    [1000, 98_000, '100.000', '100,000'],
    [123_024, 130_512, '130.000', '130,000'],
    [10_000, 980_000, '1.000.000', '1,000,000'],
    [0.00012, 0.00042, '0,0001', '0.0001'],
    [100_000_000, 4_100_000_000, '4.000.000.000', '4,000,000,000'],
    [1_766_577_600_000, 1_766_577_612_000, '1.766.577.600.000', '1,766,577,600,000'],
  ];
  const antes = idioma;
  try {
    for (const cual of ['es', 'en'] as const) {
      ponerIdioma(cual);
      for (const ancho of [GRANDE, CELULAR]) {
        for (const [desde, hasta, es, en] of casos) {
          const g = graficoDePrueba(ancho);
          g.agregar(0, desde);
          g.agregar(12_000, hasta);
          const { margen, numeros } = g.dibujar(12_000);
          const donde = `${cual === 'es' ? es : en} en ${ancho} px`;
          assert.ok(numeros.some((n) => n.texto === (cual === 'es' ? es : en)), donde);
          for (const n of numeros) assert.ok(n.desde >= 0 && n.hasta < margen, `${n.texto}: ${donde}`);
          assert.ok(ancho - margen > ancho / 2, `a las curvas les queda más de la mitad: ${donde}`);
        }
      }
    }
  } finally {
    ponerIdioma(antes);
  }
});

test('gráfico: con números cortos el margen mide 56', () => {
  for (const ancho of [GRANDE, CELULAR]) {
    for (const [desde, hasta] of [[0, 0], [-20, 95], [3, 980], [23.41, 23.68]]) {
      const g = graficoDePrueba(ancho);
      g.agregar(0, desde);
      g.agregar(12_000, hasta);
      assert.equal(g.dibujar(12_000).margen, 56, `de ${desde} a ${hasta} en ${ancho} px`);
    }
  }
});

test('gráfico: no cambia de ancho cada vez que los valores van y vienen', () => {
  const g = graficoDePrueba(GRANDE);
  const margenes: number[] = [];
  // Se ven 10 segundos. Durante dos minutos pasa de 5.000 a 11.000 y vuelve cada 14 segundos; después queda en 5.000
  for (let t = 0; t < 180_000; t += 25) {
    g.agregar(t, t < 120_000 && Math.floor(t / 14_000) % 2 ? 11_000 : 5000);
    if (t % 500) continue;
    const { margen, numeros } = g.dibujar(t);
    assert.ok(numeros.every((n) => n.desde >= 0), `ninguno cortado a los ${t} ms`);
    if (margen !== margenes.at(-1)) margenes.push(margen);
  }
  assert.deepEqual(margenes, [56, 64, 56]);
});

test('gráfico: al esconder una serie, el margen se acomoda en el momento', () => {
  const g = graficoDePrueba(GRANDE);
  for (const t of [0, 12_000]) {
    g.agregar(t, 123_024 + t / 2, 'memoria');
    g.agregar(t, 300 + t / 100, 'luz');
  }
  assert.equal(g.dibujar(12_000).margen, 73);
  g.series.lista[0].visible = false;
  assert.equal(g.dibujar(12_000).margen, 73, 'si solo cambiaron los datos, espera');
  assert.equal(g.dibujar(12_000, true).margen, 56);
});

test('gráfico: las marcas del tiempo no se pisan, tampoco en un celular con números largos', () => {
  for (const ancho of [GRANDE, CELULAR]) {
    for (const valor of [50, 1_000_000]) {
      for (const segundos of [10, 12, 20, 40, 60, 90, 200, 400, 1500, 5000]) {
        const g = graficoDePrueba(ancho);
        g.agregar(0, 0);
        g.agregar(segundos * 1000, valor);
        const { tiempo } = g.dibujar(segundos * 1000);
        const donde = `${tiempo.map((m) => m.texto).join(' ')}: ${segundos} s en ${ancho} px`;
        assert.ok(tiempo.length >= 2 && tiempo.length <= 7, donde);
        tiempo.sort((a, b) => a.desde - b.desde);
        for (let i = 1; i < tiempo.length; i++) assert.ok(tiempo[i].desde > tiempo[i - 1].hasta, donde);
      }
    }
  }
});

test('gráfico: la grilla va de un número redondo a otro', () => {
  const casos: [desde: number, hasta: number, numeros: string[]][] = [
    [3, 980, ['-500', '0', '500', '1.000', '1.500']],
    [-0.31, 0.24, ['-0,4', '-0,2', '0,0', '0,2', '0,4']],
    [1013.1, 1013.4, ['1.013,0', '1.013,1', '1.013,2', '1.013,3', '1.013,4', '1.013,5']],
  ];
  for (const [desde, hasta, numeros] of casos) {
    const g = graficoDePrueba(GRANDE);
    g.agregar(0, desde);
    g.agregar(12_000, hasta);
    assert.deepEqual(g.dibujar(12_000).numeros.map((n) => n.texto), numeros);
  }
});

/** Dibuja esos valores, uno por segundo, y revisa que el gráfico salga entero. Devuelve la altura de cada uno. */
function revisar(valores: number[]): number[] {
  const g = graficoDePrueba(GRANDE);
  valores.forEach((v, i) => g.agregar(i * 1000, v));
  const { numeros, curva } = g.dibujar(10_000);
  const cuales = valores.join(' y ');
  assert.ok(numeros.length >= 3 && numeros.length <= 7, `${numeros.length} renglones con ${cuales}`);
  assert.equal(new Set(numeros.map((n) => n.texto)).size, numeros.length, `ningún número repetido con ${cuales}`);
  for (const n of numeros) assert.ok(n.desde >= 0, `ninguno se sale por el borde con ${cuales}`);
  assert.equal(curva.length, valores.length, `están todos los puntos con ${cuales}`);
  for (const y of curva) assert.ok(y >= ARRIBA && y <= ABAJO, `los puntos caen adentro con ${cuales}`);
  return curva;
}

test('gráfico: dos números enormes casi iguales no lo cuelgan, y se nota cuál es el más grande', () => {
  // Cada pareja es un número y el que le sigue: entre los dos, la computadora no puede guardar ninguno más
  const parejas = [
    [10_000_000_000_000_000, 10_000_000_000_000_002],
    [9_007_199_254_740_991, 9_007_199_254_740_992],
    [8_388_608, 8_388_608.000000002],
    [1e300, 1.0000000000000002e300],
  ];
  for (const [menor, mayor] of parejas) {
    const [a, b] = revisar([menor, mayor]);
    assert.ok(a - b > 5, `${mayor} va más arriba que ${menor}`);
    const [c, d] = revisar([-menor, -mayor]);
    assert.ok(d - c > 5, `${-mayor} va más abajo que ${-menor}`);
  }
});

test('gráfico: se dibujan también los números más grandes y los más chicos que pueden llegar', () => {
  const { MAX_VALUE: maximo, MIN_VALUE: minimo } = Number;
  for (const v of [maximo, 1.6e308, 1e307, 1e-300, minimo]) {
    revisar([v]);
    revisar([-v]);
    revisar([-v, v]);
    revisar([0, v]);
    revisar([-v, 23.5]);
  }
});
