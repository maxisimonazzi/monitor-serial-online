// Los diccionarios: que cada idioma tenga todos los textos del castellano, con la misma forma.
import assert from 'node:assert/strict';
import test from 'node:test';
import { IDIOMAS, LISTA_IDIOMAS, carpetaDe, formatoNumero, idioma, ponerIdioma, t } from '../src/idiomas/index.ts';

type Hoja = { ruta: string; valor: unknown };

/** Cada texto del diccionario, con su ruta (app.estados.conectado). */
function hojas(objeto: object, ruta = ''): Hoja[] {
  return Object.entries(objeto).flatMap(([clave, valor]) =>
    valor && typeof valor === 'object' ? hojas(valor, `${ruta}${clave}.`) : [{ ruta: ruta + clave, valor }],
  );
}

/** Un texto de ejemplo: los que son funciones se llaman con datos de mentira. */
function muestra(valor: unknown): string {
  if (typeof valor !== 'function') return String(valor);
  const datos = Array.from({ length: valor.length }, (_, i) => (i === 0 ? 2 : `x${i}`));
  return String(valor(...datos));
}

test('cada idioma tiene las mismas claves que el castellano, con la misma forma', () => {
  const referencia = new Map(hojas(IDIOMAS.es).map((h) => [h.ruta, h.valor]));
  for (const i of LISTA_IDIOMAS) {
    const propias = new Map(hojas(IDIOMAS[i]).map((h) => [h.ruta, h.valor]));
    for (const [ruta, valor] of referencia) {
      assert.ok(propias.has(ruta), `a ${i} le falta ${ruta}`);
      const otro = propias.get(ruta);
      assert.equal(typeof otro, typeof valor, `${i}: ${ruta} es ${typeof otro} y en castellano ${typeof valor}`);
      if (typeof valor === 'function') assert.equal((otro as () => unknown).length, valor.length, `${i}: ${ruta} recibe otros datos`);
    }
    for (const ruta of propias.keys()) assert.ok(referencia.has(ruta), `${i} tiene ${ruta}, que el castellano no tiene`);
  }
});

test('ningún texto queda vacío ni lleva guiones largos', () => {
  for (const i of LISTA_IDIOMAS) {
    for (const { ruta, valor } of hojas(IDIOMAS[i])) {
      if (typeof valor !== 'string' && typeof valor !== 'function') continue;
      const texto = muestra(valor);
      assert.ok(texto.length > 0 || ruta.startsWith('idioma.'), `${i}: ${ruta} quedó vacío`);
      assert.doesNotMatch(texto, /[—–]/, `${i}: ${ruta} tiene un guion largo`);
    }
  }
});

/** Textos que no hay que probar con un 1: los límites (que son fijos) y los que salen solo con más de una vuelta. */
const NUNCA_UNO = new Set([
  'app.hastaPuertos',
  'listaComandos.problemaVueltas',
  'secuencias.problemas.muchosPasos',
  'secuencias.problemas.enPaso',
  'secuencias.resumen.vueltas',
  'secuencias.corrida.termino',
]);
/** Palabras que terminan en s y no son un plural. */
const SIN_PLURAL = /^(m?s|es|is|was|has|does|sends|waits|chunks)$/;

test('con una sola cosa, los textos van en singular', () => {
  for (const i of LISTA_IDIOMAS) {
    for (const { ruta, valor } of hojas(IDIOMAS[i])) {
      if (typeof valor !== 'function' || NUNCA_UNO.has(ruta)) continue;
      const texto = String(valor(...Array.from({ length: valor.length }, () => 1)));
      // "1 líneas", o con una palabra en el medio: "1 viejas descartadas"
      for (const [junto, ...palabras] of texto.matchAll(/(?<![\d.,])1 (\p{L}+)(?: (\p{L}+))?/gu)) {
        const plural = palabras.some((p) => p?.endsWith('s') && !SIN_PLURAL.test(p));
        assert.ok(!plural, `${i}: ${ruta} dice «${junto}»`);
      }
    }
  }
  const { sesion, listaComandos, listaReglas, grabador, secuencias } = IDIOMAS.es;
  assert.deepEqual([1, 2].map((n) => sesion.pie.lineas(n, false)), ['línea', 'líneas']);
  assert.deepEqual([1, 2].map((n) => sesion.pie.lineas(n, true)), ['trama', 'tramas']);
  assert.deepEqual([1, 2].map((n) => sesion.pie.descartadas(n, String(n))), ['y 1 vieja descartada', 'y 2 viejas descartadas']);
  assert.deepEqual([1, 2].map((n) => listaComandos.correSecuencia('X', n, String(n))), ['Corre X: 1 paso', 'Corre X: 2 pasos en orden']);
  assert.equal(listaComandos.ayudaDeOtros(1, '1'), '1 es de otro perfil: aparece en las pestañas que lo usan');
  assert.equal(listaReglas.ayudaDeOtros(2, '2'), '2 son de otros perfiles: valen en las pestañas que los usan');
  assert.match(grabador.lineasPerdidas(1, '1'), /^\(se perdió 1 línea: llegó/);
  assert.deepEqual([1, 2].map((n) => secuencias.repeticion.noSalieron(n, String(n))), ['1 no salió', '2 no salieron']);
});

test('cada idioma se reconoce por su código y tiene su carpeta', () => {
  const codigos = LISTA_IDIOMAS.map((i) => IDIOMAS[i].idioma.codigo);
  assert.equal(new Set(codigos).size, codigos.length);
  assert.equal(carpetaDe('es'), '');
  assert.equal(carpetaDe('en'), 'en/');
});

test('los números siguen al idioma elegido', () => {
  const numero = formatoNumero({ maximumFractionDigits: 1 });
  const antes = idioma;
  try {
    ponerIdioma('es');
    assert.equal(numero(1234.5), '1.234,5');
    assert.equal(t.idioma.codigo, 'es-AR');
    ponerIdioma('en');
    assert.equal(numero(1234.5), '1,234.5');
    assert.equal(t.idioma.codigo, 'en');
  } finally {
    ponerIdioma(antes);
  }
});
