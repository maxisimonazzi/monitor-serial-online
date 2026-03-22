// Todo lo que pasó por el puerto, guardado como llegó.
//
// Los bytes van a tres tiras (lo recibido, lo enviado y los avisos del monitor) y cada línea es una
// entrada en arreglos numéricos: cuándo llegó, de qué tipo es, dónde empieza y cuánto mide. Así un
// millón de líneas ocupa unos 20 MB más los bytes, y el texto se arma solo para las que se ven.
//
// Las líneas se cortan en LF, en CR LF y también en un CR solo, que es como terminan algunas placas.
// Una línea que pasa de 4096 bytes se parte en pedazos: si llegan datos binarios sin fin de línea,
// la consola sigue liviana igual.

import { textoVisible, visible, type Visible } from './limpieza.ts';

export const RX = 0;
export const TX = 1;
export const AVISO = 2;
export const AVISO_ERROR = 3;
/** Máscara para leer el tipo; lo demás son marcas. */
export const TIPO = 3;
/** La línea no terminó en un fin de línea: la cortó el largo máximo, un envío o un aviso. */
export const CORTADA = 4;
/** La línea sigue a una cortada: no empieza al principio de un renglón de la placa. */
export const CONTINUA = 8;

export const MAX_BYTES_LINEA = 4096;

export interface Limites {
  /** Bytes guardados (recibidos más enviados) antes de descartar lo más viejo. */
  bytes: number;
  lineas: number;
}

export const LIMITES: Limites = { bytes: 32 * 1024 * 1024, lineas: 1_000_000 };

class Tira {
  datos = new Uint8Array(1 << 16);
  largo = 0;

  agregar(b: Uint8Array): number {
    this.asegurar(this.largo + b.length);
    this.datos.set(b, this.largo);
    const inicio = this.largo;
    this.largo += b.length;
    return inicio;
  }

  ver(inicio: number, largo: number): Uint8Array {
    return this.datos.subarray(inicio, inicio + largo);
  }

  descartar(n: number): void {
    this.datos.copyWithin(0, n, this.largo);
    this.largo -= n;
  }

  vaciar(): void {
    this.largo = 0;
    if (this.datos.length > 1 << 20) this.datos = new Uint8Array(1 << 16);
  }

  private asegurar(n: number): void {
    if (n <= this.datos.length) return;
    let capacidad = this.datos.length;
    while (capacidad < n) capacidad *= 2;
    const nuevos = new Uint8Array(capacidad);
    nuevos.set(this.datos.subarray(0, this.largo));
    this.datos = nuevos;
  }
}

const codificador = new TextEncoder();

export class Registro {
  readonly rx = new Tira();
  readonly tx = new Tira();
  readonly avisos = new Tira();

  /** Cantidad de líneas guardadas. */
  n = 0;
  t = new Float64Array(4096);
  inicio = new Uint32Array(4096);
  largo = new Uint32Array(4096);
  tipo = new Uint8Array(4096);
  /** Caracteres del texto visible de cada línea. */
  ancho = new Uint32Array(4096);

  bytesRx = 0;
  bytesTx = 0;
  errores = 0;
  /** Líneas viejas que se descartaron para no llenar la memoria. */
  descartadas = 0;
  /** Bytes recibidos que se descartaron (para que la posición en la vista hex siga siendo la real). */
  rxDescartados = 0;
  /** Sube cada vez que se descartan líneas o se limpia todo: la vista tiene que rearmarse. */
  recortes = 0;
  /** Se llama con cada línea recibida completa (para el gráfico). */
  alCompletar: ((t: number, texto: string) => void) | null = null;

  private abierta = -1;
  private ultimaRx = -1;
  private crPendiente = false;
  private rxCortada = false;
  private sucioDesde = 0;
  private readonly limites: Limites;

  constructor(limites: Limites = LIMITES) {
    this.limites = limites;
  }

  /** Lo que llegó de la placa. `t` es la hora de llegada en milisegundos. */
  agregarRx(pedazo: Uint8Array, t: number): void {
    const largo = pedazo.length;
    if (largo === 0) return;
    this.bytesRx += largo;
    const base = this.rx.agregar(pedazo);
    let i = 0;

    // El CR LF puede llegar partido: el LF se suma a la línea que cerró el CR.
    if (this.crPendiente) {
      this.crPendiente = false;
      if (pedazo[0] === 0x0a && this.ultimaRx >= 0 && this.abierta < 0) {
        this.largo[this.ultimaRx] += 1;
        this.marcar(this.ultimaRx);
        i = 1;
      }
    }

    while (i < largo) {
      if (this.abierta < 0) {
        this.abierta = this.nueva(RX | (this.rxCortada ? CONTINUA : 0), base + i, 0, t);
        this.rxCortada = false;
      }
      const k = this.abierta;
      let j = i;
      while (j < largo && pedazo[j] !== 0x0a && pedazo[j] !== 0x0d) j++;

      const lugar = MAX_BYTES_LINEA - this.largo[k];
      if (j - i > lugar) {
        // No entra: se corta sin partir un carácter UTF-8 de varios bytes.
        let corte = i + lugar;
        while (corte > i && (pedazo[corte] & 0xc0) === 0x80) corte--;
        if (corte === i && lugar > 0) corte = i + lugar;
        this.largo[k] += corte - i;
        this.cortar(k);
        i = corte;
        continue;
      }

      this.largo[k] += j - i;
      i = j;
      if (j === largo) break;

      if (pedazo[j] === 0x0d) {
        if (j + 1 < largo) {
          const lf = pedazo[j + 1] === 0x0a ? 1 : 0;
          this.largo[k] += 1 + lf;
          i = j + 1 + lf;
        } else {
          this.largo[k] += 1;
          i = j + 1;
          this.crPendiente = true;
        }
      } else {
        this.largo[k] += 1;
        i = j + 1;
      }
      this.cerrar(k);
    }

    if (this.abierta >= 0) this.medir(this.abierta);
    this.recortarSiHaceFalta();
  }

  /** Lo que mandamos, para verlo en la consola. */
  agregarTx(bytes: Uint8Array, t: number): void {
    this.interrumpir();
    this.bytesTx += bytes.length;
    const k = this.nueva(TX, this.tx.agregar(bytes), bytes.length, t);
    this.medir(k);
    this.recortarSiHaceFalta();
  }

  /** Un aviso del monitor (conectado, se desconectó, error de paridad…). */
  agregarAviso(texto: string, t: number, esError = false): void {
    this.interrumpir();
    const bytes = codificador.encode(texto);
    const k = this.nueva(esError ? AVISO_ERROR : AVISO, this.avisos.agregar(bytes), bytes.length, t);
    this.medir(k);
  }

  contarError(): void {
    this.errores++;
  }

  /** Lo que se mandó sin mostrarlo en la consola (eco apagado o modo Teclas). */
  contarTx(n: number): void {
    this.bytesTx += n;
  }

  /** La línea recibida que todavía no terminó (-1 si no hay): puede seguir creciendo. */
  get lineaAbierta(): number {
    return this.abierta;
  }

  /** Borra todo, contadores incluidos. */
  limpiar(): void {
    this.n = 0;
    this.rx.vaciar();
    this.tx.vaciar();
    this.avisos.vaciar();
    this.abierta = -1;
    this.ultimaRx = -1;
    this.crPendiente = false;
    this.rxCortada = false;
    this.bytesRx = 0;
    this.bytesTx = 0;
    this.errores = 0;
    this.descartadas = 0;
    this.rxDescartados = 0;
    this.recortes++;
    this.sucioDesde = 0;
  }

  /** Desde qué línea cambió algo desde la última vez que se preguntó. */
  tomarCambios(): number {
    const desde = this.sucioDesde;
    this.sucioDesde = this.n;
    return desde;
  }

  tipoDe(k: number): number {
    return this.tipo[k] & TIPO;
  }

  /** La línea empieza un renglón (lleva hora): no es la continuación de una línea recibida cortada. */
  empiezaRenglon(k: number): boolean {
    return (this.tipo[k] & CONTINUA) === 0 || k === 0 || (this.tipo[k - 1] & TIPO) !== RX;
  }

  /** La línea termina el renglón: no sigue en la próxima. */
  terminaRenglon(k: number): boolean {
    return (this.tipo[k] & CORTADA) === 0 || k + 1 >= this.n || (this.tipo[k + 1] & TIPO) !== RX;
  }

  bytesDe(k: number): Uint8Array {
    return this.tiraDe(k).ver(this.inicio[k], this.largo[k]);
  }

  textoDe(k: number): string {
    return textoVisible(this.bytesDe(k));
  }

  /** El texto con sus tramos de color (los avisos y lo enviado van sin color). */
  visibleDe(k: number): Visible {
    if ((this.tipo[k] & TIPO) !== RX) return { texto: this.textoDe(k), tramos: null };
    return visible(this.bytesDe(k));
  }

  private tiraDe(k: number): Tira {
    const tipo = this.tipo[k] & TIPO;
    return tipo === RX ? this.rx : tipo === TX ? this.tx : this.avisos;
  }

  private nueva(tipo: number, inicio: number, largo: number, t: number): number {
    if (this.n === this.t.length) this.agrandar();
    const k = this.n++;
    this.t[k] = t;
    this.inicio[k] = inicio;
    this.largo[k] = largo;
    this.tipo[k] = tipo;
    this.ancho[k] = 0;
    this.marcar(k);
    return k;
  }

  private cerrar(k: number): void {
    this.abierta = -1;
    this.ultimaRx = k;
    const texto = this.medir(k);
    if (this.alCompletar && (this.tipo[k] & (CORTADA | CONTINUA)) === 0) this.alCompletar(this.t[k], texto);
  }

  private cortar(k: number): void {
    this.tipo[k] |= CORTADA;
    this.abierta = -1;
    this.rxCortada = true;
    this.medir(k);
  }

  /** Un envío o un aviso en medio de una línea recibida la corta, para que todo quede en orden. */
  private interrumpir(): void {
    if (this.abierta >= 0) this.cortar(this.abierta);
  }

  private medir(k: number): string {
    const texto = this.textoDe(k);
    this.ancho[k] = texto.length;
    this.marcar(k);
    return texto;
  }

  private marcar(k: number): void {
    if (k < this.sucioDesde) this.sucioDesde = k;
  }

  private agrandar(): void {
    const capacidad = this.t.length * 2;
    const t = new Float64Array(capacidad);
    const inicio = new Uint32Array(capacidad);
    const largo = new Uint32Array(capacidad);
    const tipo = new Uint8Array(capacidad);
    const ancho = new Uint32Array(capacidad);
    t.set(this.t);
    inicio.set(this.inicio);
    largo.set(this.largo);
    tipo.set(this.tipo);
    ancho.set(this.ancho);
    this.t = t;
    this.inicio = inicio;
    this.largo = largo;
    this.tipo = tipo;
    this.ancho = ancho;
  }

  /** Si se pasó del límite, descarta la cuarta parte más vieja. */
  private recortarSiHaceFalta(): void {
    if (this.rx.largo + this.tx.largo <= this.limites.bytes && this.n <= this.limites.lineas) return;
    let quitar = Math.max(1, Math.floor(this.n / 4));
    if (this.abierta >= 0) quitar = Math.min(quitar, this.abierta);
    if (quitar <= 0) return;

    // Dónde empieza, en cada tira, la primera línea que queda
    const desde = [this.rx.largo, this.tx.largo, this.avisos.largo];
    const vistos = [false, false, false];
    for (let k = quitar; k < this.n; k++) {
      const tira = Math.min(this.tipo[k] & TIPO, 2);
      if (vistos[tira]) continue;
      vistos[tira] = true;
      desde[tira] = this.inicio[k];
      if (vistos[0] && vistos[1] && vistos[2]) break;
    }
    this.rx.descartar(desde[0]);
    this.tx.descartar(desde[1]);
    this.avisos.descartar(desde[2]);
    this.rxDescartados += desde[0];

    for (let k = quitar; k < this.n; k++) this.inicio[k] -= desde[Math.min(this.tipo[k] & TIPO, 2)];
    this.t.copyWithin(0, quitar, this.n);
    this.inicio.copyWithin(0, quitar, this.n);
    this.largo.copyWithin(0, quitar, this.n);
    this.tipo.copyWithin(0, quitar, this.n);
    this.ancho.copyWithin(0, quitar, this.n);
    this.n -= quitar;
    if (this.abierta >= 0) this.abierta -= quitar;
    this.ultimaRx -= quitar;
    if (this.ultimaRx < 0) {
      this.ultimaRx = -1;
      this.crPendiente = false;
    }
    this.descartadas += quitar;
    this.recortes++;
    this.sucioDesde = 0;
  }
}
