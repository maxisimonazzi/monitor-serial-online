// Todo lo que pasó por el puerto, guardado como llegó.
//
// Los bytes van a tres tiras (lo recibido, lo enviado y los avisos del monitor) y cada línea es una
// entrada en arreglos numéricos: cuándo llegó, de qué tipo es, dónde empieza y cuánto mide. Así un
// millón de líneas ocupa unos 20 MB más los bytes, y el texto se arma solo para las que se ven.
//
// Lo recibido se corta en líneas, en LF, en CR LF y también en un CR solo, que es como terminan algunas
// placas. Con datos binarios se corta en tramas: cuando la línea queda callada un rato (el silencio entre
// paquetes), cada tantos bytes, o donde termina cada trama Modbus. Una línea que pasa de 4096 bytes se
// parte en pedazos: si llega algo sin fin, la consola sigue liviana igual.
//
// Un CR solo también puede ser lo que es en una terminal: volver al principio del renglón para escribir
// encima (las barras de progreso, un valor que se actualiza en el lugar). Cada pedazo sigue siendo una
// línea, pero se anota que pisa a la anterior: con eso la consola de texto los muestra como un solo
// renglón que se reescribe (renglonDe), si se elige así.

import { decodificar, Renglon, textoVisible, visible, type Visible } from './limpieza.ts';
import { esTrama, MAX_TRAMA, partirTramas } from './modbus.ts';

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
/** La línea terminó en un CR solo (sin LF): en una terminal, lo que sigue escribe encima. */
export const CR_SOLO = 16;

export const MAX_BYTES_LINEA = 4096;

export interface Limites {
  /** Bytes guardados (recibidos más enviados) antes de descartar lo más viejo. */
  bytes: number;
  lineas: number;
}

export const LIMITES: Limites = { bytes: 32 * 1024 * 1024, lineas: 1_000_000 };

export type TipoCorte = 'linea' | 'silencio' | 'largo' | 'modbus';

/** Cómo se corta lo que llega. */
export interface Corte {
  tipo: TipoCorte;
  /** Silencio que cierra una trama, en milisegundos (por silencio y Modbus). */
  silencio: number;
  /** Bytes de cada trama (por largo). */
  largo: number;
  /** Lo que tarda un byte en pasar por la línea, en milisegundos (a 9600 8N1, 1,04). */
  msPorByte: number;
}

export const POR_LINEA: Corte = { tipo: 'linea', silencio: 0, largo: 16, msPorByte: 0 };

/**
 * Cuánto hubo desde el principio, contando lo descartado. Los renglones son los que se ven con el CR que
 * vuelve al principio: una barra de progreso suma una línea con cada vuelta, pero es un solo renglón.
 */
export interface Cuenta {
  lineas: number;
  renglones: number;
}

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
  /**
   * Dónde empieza el renglón de cada línea: la misma línea, salvo que la anterior haya terminado en un CR
   * solo (entonces esta la pisa y es parte del mismo renglón).
   */
  renglon = new Uint32Array(4096);
  /** Caracteres del renglón hasta esta línea: lo que se ve si es la última del renglón. */
  anchoRenglon = new Uint32Array(4096);

  bytesRx = 0;
  bytesTx = 0;
  errores = 0;
  /** Líneas viejas que se descartaron para no llenar la memoria. */
  descartadas = 0;
  /** Las líneas que escriben encima de la anterior, de las guardadas y de las descartadas: no suman un renglón. */
  vueltas = 0;
  vueltasDescartadas = 0;
  /** Bytes recibidos que se descartaron (para que la posición en la vista hex siga siendo la real). */
  rxDescartados = 0;
  /** Sube cada vez que se descartan líneas o se limpia todo: la vista tiene que rearmarse. */
  recortes = 0;
  /**
   * Se llama con cada línea recibida completa (para el gráfico y las reglas). Un aviso que se agrega desde
   * acá queda justo debajo de la línea, antes de lo que siga en el mismo pedazo, sin cortar nada.
   */
  alCompletar: ((t: number, texto: string) => void) | null = null;
  /** Se llama con cada línea recibida que se cierra, completa o cortada (para contar las tramas). */
  alCerrarRx: ((k: number) => void) | null = null;

  private corte: Corte = POR_LINEA;
  /** Cuándo llegó el último pedazo, para medir el silencio. */
  private ultimaLlegada = 0;
  private abierta = -1;
  private ultimaRx = -1;
  private crPendiente = false;
  private rxCortada = false;
  private sucioDesde = 0;
  private readonly limites: Limites;
  /** El último renglón armado hasta la línea `hasta`: así no se rearma con cada pedazo que llega. */
  private ultimoRenglon: { hasta: number; estado: Renglon } | null = null;
  /** Renglones viejos ya armados (no cambian): para no rearmarlos en cada cuadro. */
  private renglonesVistos = new Map<number, Visible>();

  constructor(limites: Limites = LIMITES) {
    this.limites = limites;
  }

  /** Lo que llegó de la placa. `t` es la hora de llegada en milisegundos. */
  agregarRx(pedazo: Uint8Array, t: number): void {
    if (pedazo.length === 0) return;
    this.bytesRx += pedazo.length;
    const base = this.rx.agregar(pedazo);
    if (this.corte.tipo === 'linea') this.agregarLineas(pedazo, t, base);
    else this.agregarTramas(pedazo, t, base);
    this.ultimaLlegada = t;
    if (this.abierta >= 0) this.medir(this.abierta);
    this.recortarSiHaceFalta();
  }

  private agregarLineas(pedazo: Uint8Array, t: number, base: number): void {
    const largo = pedazo.length;
    let i = 0;

    // El CR LF puede llegar partido: el LF se suma a la línea que cerró el CR (y ya no es un CR solo).
    if (this.crPendiente) {
      this.crPendiente = false;
      if (pedazo[0] === 0x0a && this.ultimaRx >= 0 && this.abierta < 0) {
        this.largo[this.ultimaRx] += 1;
        this.tipo[this.ultimaRx] &= ~CR_SOLO;
        this.marcar(this.ultimaRx);
        i = 1;
      }
    }

    while (i < largo) {
      if (this.abierta < 0) {
        const k = this.nueva(RX | (this.rxCortada ? CONTINUA : 0), base + i, 0, t);
        // Después de un CR solo, la línea escribe encima de la anterior: es el mismo renglón
        if (k > 0 && (this.tipo[k - 1] & (TIPO | CR_SOLO)) === (RX | CR_SOLO)) {
          this.renglon[k] = this.renglon[k - 1];
          this.vueltas++;
          this.marcar(k - 1);
        }
        this.abierta = k;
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
          if (!lf) this.tipo[k] |= CR_SOLO;
        } else {
          // Si en el próximo pedazo llega el LF, deja de ser un CR solo
          this.largo[k] += 1;
          i = j + 1;
          this.crPendiente = true;
          this.tipo[k] |= CR_SOLO;
        }
      } else {
        this.largo[k] += 1;
        i = j + 1;
      }
      this.cerrar(k);
    }
  }

  /** Con datos binarios: CR y LF son bytes como cualquiera y se corta por silencio, por largo o por trama. */
  private agregarTramas(pedazo: Uint8Array, t: number, base: number): void {
    const c = this.corte;
    const n = pedazo.length;
    if (this.abierta >= 0 && c.tipo !== 'largo') {
      // Los bytes de este pedazo tardaron lo suyo en pasar por la línea: el silencio se mide hasta que
      // empezó a llegar, no hasta que el adaptador lo entregó entero.
      const empezo = t - n * c.msPorByte;
      if (empezo - this.ultimaLlegada > c.silencio) this.cerrar(this.abierta);
    }
    let i = 0;
    while (i < n) {
      if (this.abierta < 0) {
        this.abierta = this.nueva(RX | (this.rxCortada ? CONTINUA : 0), base + i, 0, t);
        this.rxCortada = false;
      }
      const k = this.abierta;
      if (c.tipo === 'modbus') {
        // De a un byte: apenas se completa una trama con el CRC bien, se cierra sin esperar el silencio
        this.largo[k]++;
        i++;
        if (this.largo[k] >= MAX_TRAMA || esTrama(this.bytesDe(k))) this.cerrar(k);
        continue;
      }
      let toma = n - i;
      let completa = false;
      if (c.tipo === 'largo' && toma >= c.largo - this.largo[k]) {
        toma = c.largo - this.largo[k];
        completa = true;
      }
      const lugar = MAX_BYTES_LINEA - this.largo[k];
      if (toma > lugar) {
        this.largo[k] += lugar;
        i += lugar;
        this.cortar(k);
        continue;
      }
      this.largo[k] += toma;
      i += toma;
      if (completa) this.cerrar(k);
    }
  }

  /** Cambia cómo se corta lo que llega. Lo que estaba a medias se cierra como está. */
  ponerCorte(c: Corte): void {
    const largo = Math.max(1, Math.min(MAX_BYTES_LINEA, Math.round(c.largo) || 1));
    const cambia = c.tipo !== this.corte.tipo || (c.tipo === 'largo' && largo !== this.corte.largo);
    if (cambia && this.abierta >= 0) this.cerrar(this.abierta);
    this.corte = { tipo: c.tipo, silencio: Math.max(0, c.silencio), largo, msPorByte: Math.max(0, c.msPorByte) };
    if (cambia) {
      this.crPendiente = false;
      this.rxCortada = false;
    }
  }

  /** Cortando por silencio: cuántos milisegundos faltan para cerrar la trama abierta (-1 si no hay que esperar). */
  faltaSilencio(ahora: number): number {
    const tipo = this.corte.tipo;
    if (this.abierta < 0 || (tipo !== 'silencio' && tipo !== 'modbus')) return -1;
    return Math.max(0, this.ultimaLlegada + this.corte.silencio - ahora);
  }

  /** Cierra la trama abierta si ya pasó el silencio. Devuelve true si cerró algo. */
  cerrarPorSilencio(ahora: number): boolean {
    if (this.faltaSilencio(ahora) !== 0) return false;
    this.cerrar(this.abierta);
    this.recortarSiHaceFalta();
    return true;
  }

  /** Lo que mandamos, para verlo en la consola. */
  agregarTx(bytes: Uint8Array, t: number): void {
    this.interrumpir();
    this.bytesTx += bytes.length;
    const k = this.nueva(TX, this.tx.agregar(bytes), bytes.length, t);
    this.medir(k);
    this.recortarSiHaceFalta();
  }

  /** Un aviso del monitor (conectado, se desconectó, error de paridad…). Devuelve su número de línea. */
  agregarAviso(texto: string, t: number, esError = false): number {
    this.interrumpir();
    const bytes = codificador.encode(texto);
    const k = this.nueva(esError ? AVISO_ERROR : AVISO, this.avisos.agregar(bytes), bytes.length, t);
    this.medir(k);
    return k;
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
    this.ultimaLlegada = 0;
    this.crPendiente = false;
    this.rxCortada = false;
    this.bytesRx = 0;
    this.bytesTx = 0;
    this.errores = 0;
    this.descartadas = 0;
    this.vueltas = 0;
    this.vueltasDescartadas = 0;
    this.rxDescartados = 0;
    this.recortes++;
    this.sucioDesde = 0;
    this.ultimoRenglon = null;
    this.renglonesVistos.clear();
  }

  /** Cuánto hubo hasta la línea `k` (sin decir cuál, hasta la última). Cuenta de a una las que le siguen. */
  cuentaHasta(k = this.n - 1): Cuenta {
    let vueltas = this.vueltas + this.vueltasDescartadas;
    for (let j = k + 1; j < this.n; j++) if (this.renglon[j] !== j) vueltas--;
    const lineas = this.descartadas + k + 1;
    return { lineas, renglones: lineas - vueltas };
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

  /** La línea terminó en un CR solo y la siguiente escribió encima: en una terminal ya no se vería. */
  pisada(k: number): boolean {
    return k + 1 < this.n && this.renglon[k + 1] !== k + 1;
  }

  /**
   * Lo que se ve del renglón hasta la línea `k`, como en una terminal: cada CR solo vuelve al principio y
   * lo que sigue escribe encima. Si la línea no pisa a otra, es su texto de siempre.
   */
  renglonDe(k: number): Visible {
    if (this.renglon[k] === k) return this.visibleDe(k);
    // Los renglones de antes ya no cambian: se arman una vez
    const ultimo = this.renglon[k] === this.renglon[this.n - 1];
    if (!ultimo) {
      const visto = this.renglonesVistos.get(k);
      if (visto) return visto;
    }
    const v = this.estadoDe(k).visible();
    if (!ultimo) {
      if (this.renglonesVistos.size >= 256) this.renglonesVistos.delete(this.renglonesVistos.keys().next().value!);
      this.renglonesVistos.set(k, v);
    }
    return v;
  }

  /** La primera línea que llegó en ese momento o después (n si ninguna). */
  primeraDesde(momento: number): number {
    let bajo = 0;
    let alto = this.n;
    while (bajo < alto) {
      const medio = (bajo + alto) >> 1;
      if (this.t[medio] < momento) bajo = medio + 1;
      else alto = medio;
    }
    return bajo;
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

  /**
   * El renglón que arman las líneas desde el principio del renglón hasta `k` (no hay que tocarlo: puede
   * ser el que se guarda para seguir). Para el último renglón, lo ya cerrado queda guardado y con cada
   * pedazo nuevo solo se escribe lo que falta.
   */
  private estadoDe(k: number): Renglon {
    const a = this.renglon[k];
    const ultimo = this.n > 0 && this.renglon[this.n - 1] === a;
    const c = ultimo ? this.ultimoRenglon : null;
    if (c && c.hasta === k) return c.estado;
    let estado: Renglon;
    let j = a;
    if (c && c.hasta >= a && c.hasta < k) {
      estado = c.estado.copia();
      j = c.hasta + 1;
    } else estado = new Renglon();
    for (; j <= k; j++) {
      // La línea abierta cambia con cada pedazo: se guarda lo de antes de ella
      if (ultimo && j === k && k === this.abierta && j > a && c?.hasta !== k - 1) {
        this.ultimoRenglon = { hasta: k - 1, estado: estado.copia() };
      }
      if (j > a) estado.volver();
      estado.escribir(decodificar(this.bytesDe(j)));
    }
    if (ultimo && k !== this.abierta) this.ultimoRenglon = { hasta: k, estado };
    return estado;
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
    this.renglon[k] = k;
    this.anchoRenglon[k] = 0;
    this.marcar(k);
    return k;
  }

  private cerrar(k: number): void {
    this.abierta = -1;
    this.ultimaRx = k;
    if (this.corte.tipo === 'modbus') {
      const partes = partirTramas(this.bytesDe(k));
      if (partes.length > 1) {
        // Llegaron juntas varias tramas (o ruido y una trama): cada una va en su línea, con la misma hora
        let inicio = this.inicio[k];
        this.largo[k] = partes[0];
        this.completar(k);
        // (al completarse una puede entrar un aviso: la última recibida no es siempre la última línea)
        let ultima = k;
        for (let p = 1; p < partes.length; p++) {
          inicio += partes[p - 1];
          ultima = this.nueva(RX, inicio, partes[p], this.t[k]);
          this.completar(ultima);
        }
        this.ultimaRx = ultima;
        return;
      }
    }
    this.completar(k);
  }

  private completar(k: number): void {
    const texto = this.medir(k);
    if (this.alCompletar && (this.tipo[k] & (CORTADA | CONTINUA)) === 0) this.alCompletar(this.t[k], texto);
    this.alCerrarRx?.(k);
  }

  private cortar(k: number): void {
    this.tipo[k] |= CORTADA;
    this.abierta = -1;
    this.rxCortada = true;
    this.medir(k);
    this.alCerrarRx?.(k);
  }

  /**
   * Un envío o un aviso en medio de una línea recibida la corta, para que todo quede en orden. Una trama
   * binaria se cierra: lo que llegue después es otra trama.
   */
  private interrumpir(): void {
    if (this.abierta < 0) return;
    if (this.corte.tipo === 'linea') this.cortar(this.abierta);
    else this.cerrar(this.abierta);
  }

  private medir(k: number): string {
    const texto = this.textoDe(k);
    this.ancho[k] = texto.length;
    this.anchoRenglon[k] = this.renglon[k] === k ? texto.length : this.estadoDe(k).ancho;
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
    const renglon = new Uint32Array(capacidad);
    const anchoRenglon = new Uint32Array(capacidad);
    t.set(this.t);
    inicio.set(this.inicio);
    largo.set(this.largo);
    tipo.set(this.tipo);
    ancho.set(this.ancho);
    renglon.set(this.renglon);
    anchoRenglon.set(this.anchoRenglon);
    this.t = t;
    this.inicio = inicio;
    this.largo = largo;
    this.tipo = tipo;
    this.ancho = ancho;
    this.renglon = renglon;
    this.anchoRenglon = anchoRenglon;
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
    this.renglon.copyWithin(0, quitar, this.n);
    this.anchoRenglon.copyWithin(0, quitar, this.n);
    this.n -= quitar;
    if (this.abierta >= 0) this.abierta -= quitar;
    this.ultimaRx -= quitar;
    if (this.ultimaRx < 0) {
      this.ultimaRx = -1;
      this.crPendiente = false;
    }
    this.ultimoRenglon = null;
    this.renglonesVistos.clear();
    let partido = false;
    let vueltas = 0;
    for (let k = 0; k < this.n; k++) {
      const r = this.renglon[k] - quitar;
      if (r < 0) partido = true;
      this.renglon[k] = Math.max(0, r);
      if (this.renglon[k] !== k) vueltas++;
    }
    this.vueltasDescartadas += this.vueltas - vueltas;
    this.vueltas = vueltas;
    // Si el primer renglón perdió su principio, ahora empieza en la primera línea que quedó
    if (partido) {
      const estado = new Renglon();
      for (let k = 0; k < this.n && this.renglon[k] === 0; k++) {
        if (k > 0) estado.volver();
        estado.escribir(decodificar(this.bytesDe(k)));
        this.anchoRenglon[k] = k === 0 ? this.ancho[0] : estado.ancho;
      }
    }
    this.descartadas += quitar;
    this.recortes++;
    this.sucioDesde = 0;
  }
}
