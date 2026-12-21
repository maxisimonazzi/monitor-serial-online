// El gráfico, dibujado en un canvas de mentira que anota dónde cae cada cosa: los números del eje Y tienen
// que entrar enteros, y la grilla, las curvas y el tiempo, empezar donde termina su margen.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { idioma, ponerIdioma } from '../src/idiomas/index.ts';
import { Series } from '../src/lib/series.ts';
import { VistaGrafico } from '../src/lib/vista-grafico.ts';

/** El ancho del canvas en una pantalla grande y en un celular de 320 px. */
const GRANDE = 1074;
const CELULAR = 252;

/** En la letra del eje todos los caracteres miden lo mismo. */
const mide = (texto: string) => texto.length * 8.4;

function graficoDePrueba(ancho: number) {
  const series = new Series();
  let textos: { texto: string; desde: number; hasta: number; numero: boolean }[] = [];
  let grilla: number[] = [];
  let recorte = NaN;
  const nada = () => {};
  const c = {
    textAlign: '',
    measureText: (texto: string) => ({ width: mide(texto) }),
    fillText(texto: string, x: number, _y: number, maximo = Infinity) {
      const largo = Math.min(mide(texto), maximo);
      const desde = x - (c.textAlign === 'right' ? largo : largo / 2);
      textos.push({ texto, desde, hasta: desde + largo, numero: /^-?\d/.test(texto) });
    },
    // Lo que se dibuja antes del recorte es la grilla; después, las curvas
    moveTo: (x: number) => void (Number.isNaN(recorte) && grilla.push(x)),
    rect: (x: number) => void (recorte = x),
    setTransform: nada, clearRect: nada, beginPath: nada, lineTo: nada, stroke: nada, save: nada, clip: nada, restore: nada, setLineDash: nada,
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
      recorte = NaN;
      vista.dibujar(ahora, deCero);
      assert.deepEqual([...new Set(grilla)], [recorte], 'la grilla y las curvas empiezan en el mismo lugar');
      return { margen: recorte, numeros: textos.filter((x) => x.numero), tiempo: textos.filter((x) => !x.numero) };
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
