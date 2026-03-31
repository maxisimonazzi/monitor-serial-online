// De bytes a texto para la consola: se decodifica en UTF-8 y se interpreta lo que no se ve.
//
// - Los colores de la terminal (ESC [ … m, los que mandan ESP-IDF o Zephyr) salen del texto y quedan
//   aparte, como tramos con su estilo, para pintarlos con los colores de la paleta.
// - El retroceso (BS) y lo que mueve el cursor dentro del renglón (ESC [ K, ESC [ D, ESC [ C, ESC [ G)
//   se aplican como en una terminal: así se ve bien lo que se edita en el REPL de MicroPython. Con
//   Renglon se puede seguir escribiendo encima después de un CR solo (ver Registro.renglonDe).
// - Las tabulaciones llevan a la próxima columna múltiplo de 8.
// - Los demás caracteres de control se muestran con su símbolo (␀, ␇…), para que se note que llegaron.

const decodificador = new TextDecoder('utf-8');

const CONTROLES = /[\x00-\x1f\x7f]/;

// Un estilo entra en un número: color de letra (bits 0 a 4, de 1 a 16), de fondo (bits 5 a 9) y marcas.
export const NEGRITA = 1 << 10;
export const TENUE = 1 << 11;
export const CURSIVA = 1 << 12;
export const SUBRAYADO = 1 << 13;
export const INVERSO = 1 << 14;
// Marcas que no vienen de la terminal: las pone la vista para resaltar un protocolo (el tipo de una
// sentencia NMEA y su checksum, bien o mal)
export const PROTO_TIPO = 1 << 15;
export const PROTO_BIEN = 1 << 16;
export const PROTO_MAL = 1 << 17;
const LETRA = 0x1f;
const FONDO = 0x1f << 5;

export interface Visible {
  texto: string;
  /** De a tres números: desde, hasta (sin incluirlo) y estilo. null si todo va sin estilo. */
  tramos: number[] | null;
}

/** Cuántos bytes del final son el fin de línea (CR, LF o CR LF). */
export function largoDelFin(bytes: Uint8Array): number {
  const n = bytes.length;
  if (n === 0) return 0;
  if (bytes[n - 1] === 0x0a) return n > 1 && bytes[n - 2] === 0x0d ? 2 : 1;
  return bytes[n - 1] === 0x0d ? 1 : 0;
}

/** El texto que se ve de una línea y sus tramos de color. */
export function visible(bytes: Uint8Array): Visible {
  return interpretar(decodificar(bytes));
}

/** El texto de una línea tal como llegó, sin el fin de línea y sin interpretar nada. */
export function decodificar(bytes: Uint8Array): string {
  return decodificador.decode(bytes.subarray(0, bytes.length - largoDelFin(bytes)));
}

/** Solo el texto que se ve: sin el fin de línea, sin escapes y con los controles a la vista. */
export function textoVisible(bytes: Uint8Array): string {
  return visible(bytes).texto;
}

/** Lo mismo, a partir de texto ya decodificado. */
export function limpiar(texto: string): string {
  return interpretar(texto).texto;
}

export function interpretar(s: string): Visible {
  if (!CONTROLES.test(s)) return { texto: s, tramos: null };
  if (!s.includes('\x1b') && !s.includes('\b')) return { texto: simbolos(s), tramos: null };
  return emular(s);
}

/** El caso común: solo tabulaciones y controles sueltos. */
function simbolos(s: string): string {
  let salida = '';
  let columna = 0;
  let desde = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0x20 && c !== 0x7f) continue;
    salida += s.slice(desde, i);
    columna += i - desde;
    if (c === 0x09) {
      const espacios = 8 - (columna % 8);
      salida += ' '.repeat(espacios);
      columna += espacios;
    } else {
      salida += simbolo(c);
      columna += 1;
    }
    desde = i + 1;
  }
  return salida + s.slice(desde);
}

function simbolo(c: number): string {
  return String.fromCharCode(c === 0x7f ? 0x2421 : 0x2400 + c);
}

function emular(s: string): Visible {
  const r = new Renglon();
  r.escribir(s);
  return r.visible();
}

/** Hasta dónde puede ir el cursor: un ESC [ 99999 C no tiene que armar un renglón enorme. */
const COLUMNAS_MAXIMAS = 8192;

/**
 * Un renglón de terminal: un cursor que escribe encima, retrocede, borra hasta el final y, con
 * `volver()`, vuelve al principio (lo que hace un CR solo). Se le puede seguir escribiendo de a
 * pedazos: así se arma el renglón que reescriben las barras de progreso sin empezar de cero cada vez.
 */
export class Renglon {
  private letras: string[] = [];
  private estilos: number[] = [];
  private cursor = 0;
  private estilo = 0;
  private hayEstilo = false;

  /** Caracteres del renglón. */
  get ancho(): number {
    return this.letras.length;
  }

  /** Vuelve al principio del renglón: lo que siga escribe encima. */
  volver(): void {
    this.cursor = 0;
  }

  copia(): Renglon {
    const r = new Renglon();
    r.letras = this.letras.slice();
    r.estilos = this.estilos.slice();
    r.cursor = this.cursor;
    r.estilo = this.estilo;
    r.hayEstilo = this.hayEstilo;
    return r;
  }

  private rellenar(hasta: number): void {
    const letras = this.letras;
    while (letras.length < hasta) {
      letras.push(' ');
      this.estilos.push(0);
    }
  }

  private poner(letra: string): void {
    if (this.cursor >= COLUMNAS_MAXIMAS) return;
    this.rellenar(this.cursor);
    this.letras[this.cursor] = letra;
    this.estilos[this.cursor] = this.estilo;
    if (this.estilo) this.hayEstilo = true;
    this.cursor++;
  }

  escribir(s: string): void {
    const letras = this.letras;
    const estilos = this.estilos;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c === 0x1b) {
        const siguiente = s.charCodeAt(i + 1);
        if (siguiente === 0x5b) {
          // CSI: ESC [ parámetros intermedios final
          let j = i + 2;
          while (j < s.length && s.charCodeAt(j) >= 0x30 && s.charCodeAt(j) <= 0x3f) j++;
          const parametros = s.slice(i + 2, j);
          while (j < s.length && s.charCodeAt(j) >= 0x20 && s.charCodeAt(j) <= 0x2f) j++;
          if (j >= s.length) break; // cortada al final: no se muestra
          const final = s[j];
          const n = Number.parseInt(parametros, 10) || 0;
          if (final === 'm') this.estilo = aplicarSgr(this.estilo, parametros);
          else if (final === 'K') {
            if (n === 0) {
              letras.length = Math.min(letras.length, this.cursor);
              estilos.length = letras.length;
            } else if (n === 1) {
              for (let k = 0; k <= this.cursor && k < letras.length; k++) {
                letras[k] = ' ';
                estilos[k] = 0;
              }
            } else {
              letras.length = 0;
              estilos.length = 0;
            }
          } else if (final === 'D') this.cursor = Math.max(0, this.cursor - (n || 1));
          else if (final === 'C') this.cursor = Math.min(COLUMNAS_MAXIMAS, this.cursor + (n || 1));
          else if (final === 'G') this.cursor = Math.min(COLUMNAS_MAXIMAS, Math.max(0, (n || 1) - 1));
          i = j;
        } else if (siguiente === 0x5d) {
          // OSC (título de la ventana y parecidos): hasta BEL o ESC \
          let j = i + 2;
          while (j < s.length && s.charCodeAt(j) !== 0x07 && s.charCodeAt(j) !== 0x1b) j++;
          if (s.charCodeAt(j) === 0x1b) j++;
          i = j;
        } else {
          // Las de dos o tres bytes (ESC 7, ESC ( B…)
          let j = i + 1;
          while (j < s.length && s.charCodeAt(j) >= 0x20 && s.charCodeAt(j) <= 0x2f) j++;
          i = j;
        }
        continue;
      }
      if (c === 0x08) {
        if (this.cursor > 0) this.cursor--;
        continue;
      }
      if (c === 0x09) {
        const destino = Math.min(COLUMNAS_MAXIMAS, this.cursor + 8 - (this.cursor % 8));
        this.rellenar(destino);
        this.cursor = destino;
        continue;
      }
      this.poner(c < 0x20 || c === 0x7f ? simbolo(c) : s[i]);
    }
  }

  visible(): Visible {
    const texto = this.letras.join('');
    if (!this.hayEstilo) return { texto, tramos: null };
    const estilos = this.estilos;
    const tramos: number[] = [];
    let desde = 0;
    for (let k = 1; k <= estilos.length; k++) {
      if (k === estilos.length || estilos[k] !== estilos[desde]) {
        if (estilos[desde]) tramos.push(desde, k, estilos[desde]);
        desde = k;
      }
    }
    return { texto, tramos: tramos.length ? tramos : null };
  }
}

/** Select Graphic Rendition: los parámetros de ESC [ … m. */
export function aplicarSgr(estilo: number, parametros: string): number {
  const p = parametros === '' ? [0] : parametros.split(/[;:]/).map((x) => (x === '' ? 0 : Number(x)));
  for (let i = 0; i < p.length; i++) {
    const n = p[i];
    if (n === 0) estilo = 0;
    else if (n === 1) estilo |= NEGRITA;
    else if (n === 2) estilo |= TENUE;
    else if (n === 3) estilo |= CURSIVA;
    else if (n === 4) estilo |= SUBRAYADO;
    else if (n === 7) estilo |= INVERSO;
    else if (n === 22) estilo &= ~(NEGRITA | TENUE);
    else if (n === 23) estilo &= ~CURSIVA;
    else if (n === 24) estilo &= ~SUBRAYADO;
    else if (n === 27) estilo &= ~INVERSO;
    else if (n >= 30 && n <= 37) estilo = (estilo & ~LETRA) | (n - 29);
    else if (n === 39) estilo &= ~LETRA;
    else if (n >= 40 && n <= 47) estilo = (estilo & ~FONDO) | ((n - 39) << 5);
    else if (n === 49) estilo &= ~FONDO;
    else if (n >= 90 && n <= 97) estilo = (estilo & ~LETRA) | (n - 81);
    else if (n >= 100 && n <= 107) estilo = (estilo & ~FONDO) | ((n - 91) << 5);
    else if (n === 38 || n === 48) {
      // 256 colores (38;5;n) o color directo (38;2;r;g;b): se lleva al más parecido de los 16
      let color = 0;
      if (p[i + 1] === 5) {
        color = color256(p[i + 2]);
        i += 2;
      } else if (p[i + 1] === 2) {
        color = colorRgb(p[i + 2], p[i + 3], p[i + 4]);
        i += 4;
      }
      if (color) estilo = n === 38 ? (estilo & ~LETRA) | color : (estilo & ~FONDO) | (color << 5);
    }
  }
  return estilo;
}

// Los 16 colores de una terminal clásica (xterm), para buscar el más parecido
const BASICOS = [
  [0, 0, 0], [205, 0, 0], [0, 205, 0], [205, 205, 0], [0, 0, 238], [205, 0, 205], [0, 205, 205], [229, 229, 229],
  [127, 127, 127], [255, 0, 0], [0, 255, 0], [255, 255, 0], [92, 92, 255], [255, 0, 255], [0, 255, 255], [255, 255, 255],
];

/** De la paleta de 256 al número de color (1 a 16); 0 si no es válido. */
export function color256(n: number): number {
  if (!Number.isInteger(n) || n < 0 || n > 255) return 0;
  if (n < 16) return n + 1;
  if (n >= 232) {
    const gris = 8 + (n - 232) * 10;
    return colorRgb(gris, gris, gris);
  }
  const nivel = (v: number) => (v === 0 ? 0 : 55 + v * 40);
  const m = n - 16;
  return colorRgb(nivel(Math.floor(m / 36)), nivel(Math.floor(m / 6) % 6), nivel(m % 6));
}

export function colorRgb(r: number, g: number, b: number): number {
  if (![r, g, b].every((v) => Number.isFinite(v))) return 0;
  let mejor = 0;
  let distancia = Infinity;
  for (let i = 0; i < BASICOS.length; i++) {
    const [br, bg, bb] = BASICOS[i];
    const d = (r - br) ** 2 + (g - bg) ** 2 + (b - bb) ** 2;
    if (d < distancia) {
      distancia = d;
      mejor = i;
    }
  }
  return mejor + 1;
}

const clases = new Map<number, string>();

/** Las clases de CSS de un estilo (c1 a c16 la letra, b1 a b16 el fondo, n negrita…). */
export function claseDeEstilo(estilo: number): string {
  let clase = clases.get(estilo);
  if (clase !== undefined) return clase;
  let letra = estilo & LETRA;
  let fondo = (estilo & FONDO) >> 5;
  const partes: string[] = [];
  if (estilo & INVERSO) {
    // Invertido: la letra toma el fondo (o el color de la máscara) y el fondo, la letra (o la serigrafía)
    partes.push(fondo ? `c${fondo}` : 'c0', letra ? `b${letra}` : 'b0');
    letra = 0;
    fondo = 0;
  }
  if (letra) partes.push(`c${letra}`);
  if (fondo) partes.push(`b${fondo}`);
  if (estilo & NEGRITA) partes.push('n');
  if (estilo & TENUE) partes.push('t');
  if (estilo & CURSIVA) partes.push('i');
  if (estilo & SUBRAYADO) partes.push('s');
  if (estilo & PROTO_TIPO) partes.push('pt');
  if (estilo & PROTO_BIEN) partes.push('pb');
  if (estilo & PROTO_MAL) partes.push('pm');
  clase = partes.join(' ');
  clases.set(estilo, clase);
  return clase;
}
