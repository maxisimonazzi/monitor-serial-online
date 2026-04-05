// El puerto serie, con Web Serial: abrir, leer sin parar, escribir, manejar DTR y RTS, y cerrar.

export interface Opciones {
  baudios: number;
  datos: 7 | 8;
  paridad: 'none' | 'even' | 'odd';
  parada: 1 | 2;
  flujo: 'none' | 'hardware';
}

export interface Senales {
  dtr: boolean;
  rts: boolean;
}

export interface Entradas {
  cts: boolean;
  dsr: boolean;
  dcd: boolean;
  ri: boolean;
}

export interface EventosPuerto {
  /** Llegaron bytes. `t` es la hora de llegada en milisegundos. */
  datos(bytes: Uint8Array, t: number): void;
  /** Un error de la línea que no corta la conexión (paridad, trama, desborde, break). */
  errorLinea(nombre: string): void;
  /** El puerto se cerró sin que lo pidiéramos: se desenchufó la placa o falló el adaptador. */
  perdido(detalle: string): void;
}

/** Errores de lectura que no cierran el puerto: se avisa y se sigue leyendo. */
const RECUPERABLES = new Set(['BreakError', 'FramingError', 'ParityError', 'BufferOverrunError']);

/** Lo que guarda el navegador entre lecturas: con velocidades altas conviene que sobre. */
const BUFFER = 256 * 1024;

/** Los puertos que tiene abiertos el monitor, en cualquiera de sus pestañas: otra no los puede abrir. */
const enUso = new Set<SerialPort>();

export function puertoEnUso(port: SerialPort): boolean {
  return enUso.has(port);
}

/** Hora en milisegundos, con decimales y sin saltos si el reloj de la compu se corrige. */
export function ahora(): number {
  return performance.timeOrigin + performance.now();
}

export function hayWebSerial(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.serial;
}

/** 115200 8N1 */
export function resumen(op: Opciones): string {
  return `${op.baudios} ${op.datos}${op.paridad === 'none' ? 'N' : op.paridad === 'even' ? 'E' : 'O'}${op.parada}`;
}

export class Puerto {
  private readonly eventos: EventosPuerto;
  private port: SerialPort | null = null;
  private lector: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private lectura: Promise<void> | null = null;
  private escritura: Promise<void> = Promise.resolve();
  /** El que está escribiendo ahora, para poder cortarlo si la placa no deja mandar. */
  private escritor: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private cerrando = false;
  private flujo: Opciones['flujo'] = 'none';
  abierto = false;

  constructor(eventos: EventosPuerto) {
    this.eventos = eventos;
  }

  /** Muestra la lista de puertos del navegador. Devuelve null si el usuario la cerró sin elegir. */
  async elegir(): Promise<SerialPort | null> {
    try {
      return await navigator.serial!.requestPort();
    } catch (e) {
      if ((e as DOMException).name === 'NotFoundError') return null;
      throw e;
    }
  }

  info(): SerialPortInfo | null {
    return this.port?.getInfo() ?? null;
  }

  get elegido(): SerialPort | null {
    return this.port;
  }

  async abrir(port: SerialPort, op: Opciones, senales: Senales): Promise<void> {
    if (enUso.has(port)) throw new DOMException('Ese puerto ya está abierto en otra pestaña del monitor', 'EnUsoError');
    this.port = port;
    this.flujo = op.flujo;
    this.lectura = null;
    await port.open({
      baudRate: op.baudios,
      dataBits: op.datos,
      parity: op.paridad,
      stopBits: op.parada,
      flowControl: op.flujo,
      bufferSize: BUFFER,
    });
    this.abierto = true;
    this.cerrando = false;
    enUso.add(port);
    // DTR y RTS quedan como los dejó elegidos el usuario. Algunos adaptadores no los manejan: no es grave.
    await this.senales(senales).catch(() => {});
  }

  /** Empieza a leer. Va aparte de abrir para poder anotar "Conectado" antes de lo primero que llegue. */
  empezarLectura(): void {
    if (this.port && this.abierto && !this.lectura) this.lectura = this.leer(this.port);
  }

  async cerrar(): Promise<void> {
    if (!this.port || !this.abierto) return;
    this.cerrando = true;
    try {
      await this.lector?.cancel();
    } catch {
      // ya estaba cancelado
    }
    await this.lectura?.catch(() => {});
    // Lo que no salió se descarta: si la placa no deja mandar (CTS apagado), cerrar no espera para siempre
    await this.abortarEscritura();
    await this.escritura.catch(() => {});
    try {
      await this.port.close();
    } catch {
      // ya estaba cerrado
    }
    enUso.delete(this.port);
    this.abierto = false;
    this.lectura = null;
  }

  /** Descarta lo que se está escribiendo (lo que ya entró al adaptador sale igual). */
  async abortarEscritura(): Promise<void> {
    await this.escritor?.abort().catch(() => {});
  }

  /** Cierra y vuelve a abrir con otras opciones: Web Serial no deja cambiarlas con el puerto abierto. */
  async reabrir(op: Opciones, senales: Senales): Promise<void> {
    const port = this.port;
    if (!port) return;
    await this.cerrar();
    await this.abrir(port, op, senales);
  }

  /** Escribe en orden: si se mandan dos cosas seguidas, la segunda espera a la primera. */
  escribir(bytes: Uint8Array): Promise<void> {
    const port = this.port;
    const tanda = this.escritura.then(async () => {
      if (!port?.writable) throw new Error('El puerto no está abierto');
      const escritor = port.writable.getWriter();
      this.escritor = escritor;
      try {
        await escritor.write(bytes);
      } finally {
        this.escritor = null;
        escritor.releaseLock();
      }
    });
    this.escritura = tanda.catch(() => {});
    return tanda;
  }

  /**
   * Mantiene la línea en break (en cero) `ms` milisegundos. Va en la misma fila que lo que se escribe:
   * espera a que salga lo anterior, y lo que se mande mientras sale después.
   */
  mandarBreak(ms: number, esperar: (ms: number) => Promise<void>): Promise<void> {
    const port = this.port;
    const tanda = this.escritura.then(async () => {
      if (!port || !this.abierto) throw new Error('El puerto no está abierto');
      await port.setSignals({ break: true });
      try {
        await esperar(ms);
      } finally {
        await port.setSignals({ break: false }).catch(() => {});
      }
    });
    this.escritura = tanda.catch(() => {});
    return tanda;
  }

  async senales(s: Senales): Promise<void> {
    if (!this.port || !this.abierto) return;
    // Con control de flujo por hardware, RTS lo maneja el adaptador
    const pedido: SerialOutputSignals = { dataTerminalReady: s.dtr };
    if (this.flujo === 'none') pedido.requestToSend = s.rts;
    await this.port.setSignals(pedido);
  }

  async entradas(): Promise<Entradas | null> {
    if (!this.port || !this.abierto) return null;
    const s = await this.port.getSignals();
    return { cts: s.clearToSend, dsr: s.dataSetReady, dcd: s.dataCarrierDetect, ri: s.ringIndicator };
  }

  private async leer(port: SerialPort): Promise<void> {
    let perdido = '';
    while (port.readable && !this.cerrando && !perdido) {
      const lector = port.readable.getReader();
      this.lector = lector;
      try {
        for (;;) {
          const { value, done } = await lector.read();
          if (done) {
            if (!this.cerrando) perdido = 'Se cerró la lectura';
            break;
          }
          if (value?.length) this.eventos.datos(value, ahora());
        }
      } catch (e) {
        const nombre = (e as DOMException)?.name ?? 'Error';
        if (this.cerrando) break;
        if (RECUPERABLES.has(nombre)) this.eventos.errorLinea(nombre);
        else perdido = nombre === 'NetworkError' ? 'Se desconectó la placa' : `Falló la lectura (${nombre})`;
      } finally {
        lector.releaseLock();
        this.lector = null;
      }
    }
    if (this.cerrando) return;
    // Se perdió el puerto sin que lo cerráramos
    this.abierto = false;
    enUso.delete(port);
    try {
      await port.close();
    } catch {
      // ya estaba cerrado
    }
    this.eventos.perdido(perdido || 'Se desconectó la placa');
  }
}
