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
