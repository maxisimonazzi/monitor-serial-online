// Los textos para personas, en cada idioma. Cada idioma tiene su archivo (es.ts, en.ts) con todos los
// textos del monitor, y el código no tiene ninguno escrito: los toma de `t`. Para sumar un idioma
// alcanza con su archivo y su línea en IDIOMAS; su página, su manifiesto y su enlace en la cabecera
// se arman solos.
//
// Cada idioma es una página aparte (el primero en la raíz, los demás en su carpeta), así que se elige
// una sola vez, antes de mostrar nada. En el navegador sale del <html lang> de la página; al compilar,
// cada página lo pone con ponerIdioma antes de armar la isla.

import en from './en.ts';
import es from './es.ts';

/** Los idiomas del monitor. Cada clave es el código de dos letras con que lo pide el navegador. */
export const IDIOMAS = { es, en };

export type Idioma = keyof typeof IDIOMAS;
/** Los textos de un idioma. Los de castellano son la referencia: los demás tienen que tenerlos todos. */
export type Textos = typeof es;

/** El de la raíz del sitio. */
export const IDIOMA_PRINCIPAL: Idioma = 'es';
/** Para un navegador en un idioma que el monitor no tiene: el inglés, que lo lee más gente. */
export const IDIOMA_DESCONOCIDO: Idioma = 'en';
/** Dónde se guarda el idioma que se eligió en la cabecera (vale también para la demo). */
export const CLAVE_IDIOMA = 'monitor-serie:idioma';

export const LISTA_IDIOMAS = Object.keys(IDIOMAS) as Idioma[];

export function esIdioma(x: unknown): x is Idioma {
  return typeof x === 'string' && Object.hasOwn(IDIOMAS, x);
}

/** El idioma de la página, por su <html lang>. Sin página (al compilar, en las pruebas) es el principal. */
function delDocumento(): Idioma {
  const lang = typeof document === 'undefined' ? '' : document.documentElement.lang;
  return LISTA_IDIOMAS.find((i) => IDIOMAS[i].idioma.codigo === lang) ?? IDIOMA_PRINCIPAL;
}

/** El idioma elegido. */
export let idioma: Idioma = delDocumento();

/**
 * Los textos del idioma elegido. Se leen al usarlos (en una función, un getter o una plantilla), nunca
 * al cargar un módulo: al compilar, las páginas de todos los idiomas se arman con los mismos módulos.
 */
export let t: Textos = IDIOMAS[idioma];

export function ponerIdioma(nuevo: Idioma): void {
  idioma = nuevo;
  t = IDIOMAS[nuevo];
}

/** La carpeta de la página de un idioma, desde la raíz del sitio: '' la principal, 'en/' el inglés. */
export function carpetaDe(i: Idioma): string {
  return i === IDIOMA_PRINCIPAL ? '' : `${i}/`;
}

/**
 * Un formato de números que sigue al idioma elegido: 1.234,5 en castellano, 1,234.5 en inglés. Se puede
 * crear al cargar el módulo, porque el idioma se mira cada vez que se usa.
 */
export function formatoNumero(opciones: Intl.NumberFormatOptions = {}): (n: number) => string {
  const formatos = new Map<Idioma, Intl.NumberFormat>();
  return (n) => {
    let f = formatos.get(idioma);
    if (!f) formatos.set(idioma, (f = new Intl.NumberFormat(t.idioma.codigo, opciones)));
    return f.format(n);
  };
}
