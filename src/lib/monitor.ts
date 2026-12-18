// El que une todo: el puerto, el registro, la consola, el gráfico, la búsqueda, las reglas, lo que se
// manda solo (envío periódico y secuencias), cómo se cortan las tramas (y lo que se cuenta de Modbus y
// de NMEA) y los LEDs.
// Vue maneja los botones; lo que pasa muchas veces por segundo se hace acá, sin pasar por Vue.

import { t } from '../idiomas/index.ts';
import { describirPuerto } from './adaptadores.ts';
import { EnvioArchivo, PEDAZOS, textoCrc, type OpcionesArchivo } from './archivo.ts';
import type { Vista } from './ajustes.ts';
import { Busqueda } from './busqueda.ts';
import { prepararEnvio } from './envio.ts';
import { bajarArchivo, csvDeSeries, textoParaExportar } from './exportar.ts';
import { duracion, entero, nombreArchivo, tamano } from './formato.ts';
import { Grabador } from './grabador.ts';
import { esTrama } from './modbus.ts';
import { EstadoNmea } from './nmea.ts';
import { ahora, hayWebSerial, Puerto, puertoEnUso, resumen, type Entradas, type Opciones, type Senales } from './puerto.ts';
import { Registro } from './registro.ts';
import { Reglas, type Regla } from './reglas.ts';
import { esperar, relojDelNavegador } from './reloj.ts';
import { resetear, RESETS, type TipoReset } from './reset.ts';
import { Corrida, Repeticion, type Entorno, type Secuencia, type Tarea } from './secuencias.ts';
import { leerValores, Series } from './series.ts';
import { corteDe, derechaDe, TRAMAS_INICIALES, type Tramas } from './tramas.ts';
import { VistaConsola, type Hora } from './vista-consola.ts';
import { imagenDelGrafico, VistaGrafico } from './vista-grafico.ts';

export type Estado = 'sin-soporte' | 'desconectado' | 'abriendo' | 'conectado' | 'cerrando' | 'esperando';

export interface AvisosMonitor {
  estado(estado: Estado): void;
  puerto(nombre: string, id: string): void;
  /** Un problema para mostrar al lado del estado; '' lo borra. */
  error(texto: string): void;
  /** Si se pausó en una línea, `vistas` son las líneas hasta ella (contando las descartadas): lo demás es nuevo. */
  seguimiento(siguiendo: boolean, vistas?: number): void;
  entradas(entradas: Entradas | null): void;
  /** Lo que se está mandando solo: id del comando o de la secuencia, y cómo va. */
  tareas(enCurso: Record<string, string>): void;
  /** Se puso o se sacó un marcador. */
  marcadores(): void;
}

// Por el nombre del error en Web Serial. Son getters: el texto se lee al usarlo, ya con el idioma puesto.
const ERRORES_DE_LINEA: Record<string, string> = {
  get ParityError() {
    return t.monitor.erroresDeLinea.paridad;
  },
  get FramingError() {
    return t.monitor.erroresDeLinea.trama;
  },
  get BufferOverrunError() {
    return t.monitor.erroresDeLinea.desborde;
  },
  get BreakError() {
    return t.monitor.erroresDeLinea.breakRecibido;
  },
};

/** Una regla que contesta más de esto por segundo se frena: seguro se está contestando a sí misma. */
const RESPUESTAS_POR_SEGUNDO = 5;

function mensajeDeApertura(e: unknown): string {
  const nombre = (e as DOMException)?.name;
  if (nombre === 'EnUsoError') return t.monitor.enOtraPestana;
  if (nombre === 'InvalidStateError') return t.monitor.yaAbierto;
  if (nombre === 'NetworkError' || nombre === 'NotReadableError') return t.monitor.usadoPorOtro;
  return t.monitor.noSeAbrio((e as Error)?.message ?? nombre ?? t.monitor.errorDesconocido);
}

export class Monitor {
  readonly registro = new Registro();
  readonly series = new Series();
  readonly busqueda = new Busqueda(this.registro);
  readonly reglas = new Reglas();
  readonly grabador = new Grabador(this.registro);
  /** Lo último que dijo el GPS (con NMEA). */
  readonly nmea = new EstadoNmea();
  /** Con Modbus: las tramas recibidas, las que llegaron mal y las respuestas de error. */
  readonly modbus = { tramas: 0, malas: 0, excepciones: 0 };
  private readonly puerto: Puerto;
  private readonly avisos: AvisosMonitor;
  private estado: Estado;
  private operacion: Promise<unknown> = Promise.resolve();

  private consola: VistaConsola | null = null;
  private grafico: VistaGrafico | null = null;
  private lienzo: HTMLCanvasElement | null = null;
  private vista: Vista = 'texto';
  private pedidoGrafico = 0;
  private relojGrafico = 0;
  private pausadoEn = 0;

  private ledRx: HTMLElement | null = null;
  private ledTx: HTMLElement | null = null;
  private ultimoRx = 0;
  private ultimoTx = 0;
  private apagarLeds = 0;

  private sondeo = 0;
  private fallasSondeo = 0;
  private ultimoErrorLinea = { nombre: '', t: 0 };

  /** Con qué se abre (y se reabre si la placa vuelve): lo último que eligió el usuario. */
  private opciones: Opciones | null = null;
  private senalesActuales: Senales = { dtr: true, rts: true };
  private reconectar = true;
  private esperado: SerialPortInfo | null = null;
  private relojEspera = 0;
  private buscandoPuerto = false;

  /** Comandos que se repiten y secuencias que están corriendo, por id. */
  private readonly tareas = new Map<string, Tarea>();
  /** El archivo que se está mandando (o el último que se mandó). */
  private archivo: EnvioArchivo | null = null;
  private eco = true;

  /** Reglas que se dispararon mientras se guardaba lo que llegó: se atienden al terminar. */
  private disparos: Regla[] = [];
  /** El aviso de la regla que pausa, recién puesto (contando las descartadas): al terminar, la consola para ahí. */
  private avisoPausa = -1;
  private respuestas = new Map<string, number[]>();
  private frenadas = new Map<string, number>();

  private tramas: Tramas = TRAMAS_INICIALES;
  /** Cortando por silencio: cierra la trama abierta cuando pasa el silencio sin que llegue nada. */
  private relojSilencio = 0;

  constructor(avisos: AvisosMonitor) {
    this.avisos = avisos;
    this.estado = hayWebSerial() ? 'desconectado' : 'sin-soporte';
    this.puerto = new Puerto({
      datos: (bytes, t) => this.alRecibir(bytes, t),
      errorLinea: (nombre) => this.alErrorDeLinea(nombre),
      perdido: (detalle, esperar) => this.alPerder(detalle, esperar),
    });
    this.registro.alCompletar = (cuando, texto) => {
      const valores = leerValores(texto);
      if (valores) this.series.agregar(cuando, valores);
      for (const regla of this.reglas.disparadas(texto)) {
        this.disparos.push(regla);
        // El aviso de la pausa va ya, justo debajo de la línea que la disparó. Al terminar el pedazo
        // cortaría la línea que esté llegando, y las cortadas no se revisan con las reglas.
        if (regla.pausar && this.avisoPausa < 0 && this.consola?.estaSiguiendo) {
          this.avisoPausa = this.registro.agregarAviso(t.monitor.pausaPorRegla(regla.patron), cuando) + this.registro.descartadas;
        }
      }
      if (this.tramas.modo === 'nmea') this.nmea.agregar(texto);
    };
    this.registro.alCerrarRx = (k) => {
      if (this.tramas.modo !== 'modbus') return;
      const b = this.registro.bytesDe(k);
      this.modbus.tramas++;
      if (!esTrama(b)) this.modbus.malas++;
      else if (b[1] & 0x80) this.modbus.excepciones++;
    };
    this.grabador.alFallar = (mensaje) => {
      this.registro.agregarAviso(mensaje, ahora(), true);
      this.pedirDibujo();
    };
  }

  get estadoActual(): Estado {
    return this.estado;
  }

  montar(salida: HTMLElement, lienzo: HTMLCanvasElement, leds: { rx: HTMLElement; tx: HTMLElement }): void {
    this.consola = new VistaConsola(salida, this.registro, this.busqueda, this.reglas);
    this.consola.alCambiarMarcadores = () => this.avisos.marcadores();
    this.consola.alCambiarSeguimiento = (siguiendo, vistas) => {
      this.pausadoEn = siguiendo ? 0 : ahora();
      this.avisos.seguimiento(siguiendo, vistas);
      if (siguiendo) this.pedirGrafico();
    };
    this.grafico = new VistaGrafico(lienzo, this.series);
    this.lienzo = lienzo;
    this.ledRx = leds.rx;
    this.ledTx = leds.tx;
    this.avisos.estado(this.estado);
  }

  destruir(): void {
    this.archivo?.cancelar(t.monitor.motivos.seCerroLaPestana);
    for (const t of this.tareas.values()) {
      t.alTerminar = null;
      t.parar();
    }
    this.tareas.clear();
    this.consola?.destruir();
    clearTimeout(this.relojSilencio);
    clearInterval(this.sondeo);
    clearInterval(this.relojGrafico);
    clearTimeout(this.apagarLeds);
    this.terminarEspera();
    if (this.pedidoGrafico) cancelAnimationFrame(this.pedidoGrafico);
    void this.grabador.parar();
    void this.puerto.cerrar();
  }

  // ---------- Conexión ----------

  /** Las operaciones del puerto van de a una: si se cambia la velocidad dos veces seguidas, se esperan. */
  private enFila<T>(tarea: () => Promise<T>): Promise<T> {
    const siguiente = this.operacion.then(tarea, tarea);
    this.operacion = siguiente.catch(() => {});
    return siguiente;
  }

  private ponerEstado(estado: Estado): void {
    this.estado = estado;
    // Lo que se manda solo no sigue si se cierra el puerto (también al reabrirlo o si se va la placa)
    if (estado !== 'conectado') {
      this.pararTodo(t.monitor.motivos.seCerroElPuerto);
      this.archivo?.cancelar(t.monitor.motivos.seCerroElPuerto);
    }
    this.avisos.estado(estado);
  }

  conectar(op: Opciones, senales: Senales): Promise<void> {
    this.opciones = op;
    this.senalesActuales = senales;
    return this.enFila(async () => {
      if (this.estado !== 'desconectado' && this.estado !== 'esperando') return;
      let port: SerialPort | null;
      try {
        port = await this.puerto.elegir();
      } catch (e) {
        this.avisos.error(t.monitor.noSePidio((e as Error).message));
        return;
      }
      if (!port) return;
      if (this.estado === 'esperando') this.terminarEspera();
      await this.abrir(port, op, senales, t.monitor.conectado);
    });
  }

  /**
   * Abre el puerto y lo anota con `aviso` (conectado, reabierto, reconectado). Con `silencioso` (al probar
   * si volvió la placa), mientras prueba y si falla no cambia el estado ni anota nada: se sigue esperando.
   */
  private async abrir(
    port: SerialPort,
    op: Opciones,
    senales: Senales,
    aviso: (puerto: string, opciones: string) => string,
    silencioso = false,
  ): Promise<boolean> {
    if (!silencioso) this.ponerEstado('abriendo');
    this.avisos.error('');
    try {
      await this.puerto.abrir(port, op, senales);
    } catch (e) {
      if (silencioso) return false;
      this.ponerEstado('desconectado');
      const mensaje = mensajeDeApertura(e);
      this.registro.agregarAviso(mensaje, ahora(), true);
      this.pedirDibujo();
      this.avisos.error(mensaje);
      return false;
    }
    const { nombre, id } = describirPuerto(this.puerto.info());
    this.avisos.puerto(nombre, id);
    this.registro.agregarAviso(aviso(id ? `${nombre} (${id})` : nombre, resumen(op)), ahora());
    this.pedirDibujo();
    this.ponerEstado('conectado');
    this.puerto.empezarLectura();
    this.empezarSondeo();
    return true;
  }

  desconectar(): Promise<void> {
    if (this.estado === 'esperando') {
      this.dejarDeEsperar();
      return Promise.resolve();
    }
    return this.enFila(async () => {
      if (this.estado !== 'conectado') return;
      this.ponerEstado('cerrando');
      this.pararSondeo();
      await this.puerto.cerrar();
      this.registro.agregarAviso(t.monitor.puertoCerrado, ahora());
      this.pedirDibujo();
      this.ponerEstado('desconectado');
    });
  }

  /** Aplica otras opciones con el puerto abierto: se cierra y se vuelve a abrir. */
  reabrir(op: Opciones, senales: Senales): Promise<void> {
    this.opciones = op;
    this.senalesActuales = senales;
    return this.enFila(async () => {
      const port = this.puerto.elegido;
      if (this.estado !== 'conectado' || !port) return;
      this.ponerEstado('abriendo');
      this.pararSondeo();
      await this.puerto.cerrar();
      await this.abrir(port, op, senales, t.monitor.reabierto);
    });
  }

  async senales(s: Senales): Promise<void> {
    this.senalesActuales = s;
    if (this.estado !== 'conectado') return;
    try {
      await this.puerto.senales(s);
    } catch {
      this.avisos.error(t.monitor.noCambioSenales);
    }
  }

  resetear(tipo: TipoReset, actuales: Senales): Promise<void> {
    return this.enFila(async () => {
      if (this.estado !== 'conectado') return;
      this.registro.agregarAviso(t.monitor.reset(RESETS[tipo].nombre), ahora());
      this.pedirDibujo();
      try {
        await resetear(tipo, this.puerto, actuales);
      } catch {
        this.avisos.error(t.monitor.noReseteo);
      }
    });
  }

  /** Mantiene la línea en break `ms` milisegundos (lo usan algunos bootloaders y la consola de Linux). */
  async mandarBreak(ms: number): Promise<void> {
    if (this.estado !== 'conectado') return;
    // Los milisegundos van como siempre, sin separar los miles (1000 ms)
    this.registro.agregarAviso(t.monitor.breakDe(String(ms)), ahora());
    this.pedirDibujo();
    try {
      await this.puerto.mandarBreak(ms, (x) => esperar(relojDelNavegador(), x));
    } catch {
      this.avisos.error(t.monitor.noMandoBreak);
    }
  }

  /** Manda los bytes y, con eco, los muestra en la consola. Devuelve false si no se pudo. */
  async enviar(bytes: Uint8Array, eco = true): Promise<boolean> {
    // Mientras sale un archivo no se mezcla nada en el medio
    if (this.estado !== 'conectado' || bytes.length === 0 || this.mandandoArchivo) return false;
    if (eco) this.registro.agregarTx(bytes, ahora());
    else this.registro.contarTx(bytes.length);
    this.encenderLed('tx');
    this.pedirDibujo();
    try {
      await this.puerto.escribir(bytes);
      return true;
    } catch (e) {
      this.registro.agregarAviso(t.monitor.noSeEnvio((e as Error).message), ahora(), true);
      this.pedirDibujo();
      return false;
    }
  }

  // ---------- Archivos ----------

  get mandandoArchivo(): boolean {
    return this.archivo?.fase === 'mandando';
  }

  /** Cómo va el archivo: null si no se mandó ninguno. */
  get estadoArchivo() {
    const a = this.archivo;
    if (!a) return null;
    const t = ahora();
    return {
      nombre: a.nombre,
      total: a.total,
      enviados: a.enviados,
      fase: a.fase,
      motivo: a.motivo,
      crc: textoCrc(a.crc),
      velocidad: a.velocidad(t),
      /** Milisegundos desde que salió el último pedazo. */
      quieto: a.fase === 'mandando' ? t - a.ultimoAvance : 0,
      duracion: (a.fase === 'mandando' ? t : a.fin) - a.inicio,
    };
  }

  /**
   * Manda un archivo en pedazos, cada uno cuando salió el anterior. Lo que se repite solo se para antes,
   * para que nada se mezcle en el medio. Termina cuando el archivo salió, se canceló o falló.
   */
  async enviarArchivo(nombre: string, datos: Uint8Array, opciones: OpcionesArchivo): Promise<void> {
    if (this.estado !== 'conectado' || this.mandandoArchivo || datos.length === 0) return;
    this.pararTodo(t.monitor.motivos.seEmpezoUnArchivo);
    const envio = new EnvioArchivo(nombre, datos, opciones);
    this.archivo = envio;
    // El tamaño de cada pedazo como en el selector (1 kB), o null si va línea por línea
    const pedazo = opciones.pedazo === 'linea' ? null : (PEDAZOS.find((p) => p.valor === opciones.pedazo)?.texto ?? '');
    const pausa = opciones.pausa ? duracion(opciones.pausa) : '';
    this.registro.agregarAviso(t.monitor.mandandoArchivo(nombre, tamano(datos.length), pedazo, pausa), ahora());
    this.pedirDibujo();
    await envio.mandar(
      async (bytes) => {
        if (this.estado !== 'conectado') throw new Error(t.monitor.motivos.seCerroElPuerto);
        await this.puerto.escribir(bytes);
        this.registro.contarTx(bytes.length);
        this.encenderLed('tx');
      },
      (ms) => esperar(relojDelNavegador(), ms),
      ahora,
    );
    const enviados = tamano(envio.enviados);
    const total = tamano(envio.total);
    if (envio.fase === 'listo') {
      const segundos = duracion(envio.fin - envio.inicio);
      const velocidad = tamano(Math.round(envio.velocidad(envio.fin)));
      const listo = t.monitor.archivoListo(nombre, envio.total, entero(envio.total), segundos, velocidad, textoCrc(envio.crc));
      this.registro.agregarAviso(listo, ahora());
    } else if (envio.fase === 'cancelado') {
      this.registro.agregarAviso(t.monitor.archivoCortado(nombre, envio.motivo, enviados, total), ahora(), !!envio.motivo);
    } else this.registro.agregarAviso(t.monitor.archivoFallo(nombre, envio.motivo, enviados, total), ahora(), true);
    this.pedirDibujo();
  }

  /** Corta el archivo que se está mandando; lo que está saliendo se descarta. */
  cancelarArchivo(): void {
    if (!this.mandandoArchivo) return;
    this.archivo?.cancelar();
    void this.puerto.abortarEscritura();
  }

  // ---------- Si la placa se desenchufa y vuelve ----------

  ponerReconectar(si: boolean): void {
    this.reconectar = si;
    if (!si && this.estado === 'esperando') this.dejarDeEsperar();
  }

  private esperar(info: SerialPortInfo): void {
    this.esperado = info;
    this.ponerEstado('esperando');
    navigator.serial?.addEventListener('connect', this.alEnchufar);
    // Por si el navegador no avisa: se mira cada segundo
    clearInterval(this.relojEspera);
    this.relojEspera = window.setInterval(this.alEnchufar, 1000);
  }

  private terminarEspera(): void {
    navigator.serial?.removeEventListener('connect', this.alEnchufar);
    clearInterval(this.relojEspera);
    this.relojEspera = 0;
    this.esperado = null;
  }

  dejarDeEsperar(): void {
    if (this.estado !== 'esperando') return;
    this.terminarEspera();
    this.registro.agregarAviso(t.monitor.yaNoSeEspera, ahora());
    this.pedirDibujo();
    this.ponerEstado('desconectado');
  }

  private alEnchufar = (): void => {
    void this.buscarPuerto();
  };

  private async buscarPuerto(): Promise<void> {
    const esperado = this.esperado;
    if (this.estado !== 'esperando' || !esperado || !this.opciones || this.buscandoPuerto) return;
    this.buscandoPuerto = true;
    try {
      const puertos = (await navigator.serial?.getPorts()) ?? [];
      // El mismo puerto si el navegador lo conserva; si no, uno con los mismos números USB
      // (sin tocar los que tiene abiertos otra pestaña, aunque sean del mismo modelo)
      const anterior = this.puerto.elegido;
      const libres = puertos.filter((p) => !puertoEnUso(p));
      const port =
        libres.find((p) => p === anterior) ??
        libres.find((p) => {
          const i = p.getInfo();
          return i.usbVendorId === esperado.usbVendorId && i.usbProductId === esperado.usbProductId;
        });
      if (!port || this.estado !== 'esperando') return;
      await this.enFila(async () => {
        if (this.estado !== 'esperando' || !this.opciones) return;
        // Si todavía no se deja abrir (recién enchufada, o la tiene otro programa), se sigue esperando
        if (await this.abrir(port, this.opciones, this.senalesActuales, t.monitor.reconectado, true)) this.terminarEspera();
      });
    } catch {
      // se vuelve a probar en el próximo intento
    } finally {
      this.buscandoPuerto = false;
    }
  }

  // ---------- Lo que llega ----------

  private alRecibir(bytes: Uint8Array, t: number): void {
    this.registro.agregarRx(bytes, t);
    this.encenderLed('rx');
    this.pedirDibujo();
    this.esperarSilencio();
    if (this.disparos.length) this.atenderDisparos();
    if (this.tareas.size) for (const tarea of [...this.tareas.values()]) tarea.recibir(bytes);
  }

  // ---------- Tramas ----------

  /** Cómo se cortan y se leen las tramas. Las opciones del puerto dan el tiempo de cada byte. */
  ponerTramas(tramas: Tramas, op: Opciones): void {
    if (tramas.modo !== this.tramas.modo) {
      this.nmea.limpiar();
      Object.assign(this.modbus, { tramas: 0, malas: 0, excepciones: 0 });
    }
    this.tramas = tramas;
    this.registro.ponerCorte(corteDe(tramas, op));
    const terminal = tramas.modo === 'terminal';
    this.consola?.ponerTerminal(terminal);
    this.busqueda.ponerTerminal(terminal);
    this.grabador.terminal = terminal;
    this.consola?.ponerColumna(derechaDe(tramas), tramas.orden);
    this.consola?.ponerNmea(tramas.modo === 'nmea');
    if (this.disparos.length) this.atenderDisparos();
    this.esperarSilencio();
    this.pedirDibujo();
  }

  private esperarSilencio(): void {
    if (this.relojSilencio) return;
    const falta = this.registro.faltaSilencio(ahora());
    if (falta >= 0) this.relojSilencio = window.setTimeout(this.alPasarSilencio, falta + 1);
  }

  private alPasarSilencio = (): void => {
    this.relojSilencio = 0;
    if (this.registro.cerrarPorSilencio(ahora())) {
      this.pedirDibujo();
      if (this.disparos.length) this.atenderDisparos();
    }
    // Si mientras tanto llegó algo, se vuelve a esperar
    this.esperarSilencio();
  };

  private alErrorDeLinea(nombre: string): void {
    this.registro.contarError();
    // Con la velocidad equivocada llegan errores en cada byte: se anota uno por segundo de cada tipo
    const cuando = ahora();
    if (nombre === this.ultimoErrorLinea.nombre && cuando - this.ultimoErrorLinea.t < 1000) return;
    this.ultimoErrorLinea = { nombre, t: cuando };
    this.registro.agregarAviso(ERRORES_DE_LINEA[nombre] ?? t.monitor.erroresDeLinea.otro(nombre), cuando, true);
    this.pedirDibujo();
  }

  private alPerder(detalle: string, esperar: boolean): void {
    this.pararSondeo();
    const info = this.puerto.info();
    // Si el navegador cortó la lectura con la placa enchufada, al reabrir pasaría lo mismo: no se espera
    const vuelve = esperar && this.reconectar && info?.usbVendorId !== undefined && this.opciones !== null;
    this.registro.agregarAviso(vuelve ? t.monitor.esperandoQueVuelva(detalle) : detalle, ahora(), true);
    this.pedirDibujo();
    if (vuelve) {
      this.esperar(info!);
      return;
    }
    this.avisos.error(detalle);
    this.ponerEstado('desconectado');
  }

  // ---------- Reglas ----------

  ponerReglas(lista: Regla[]): void {
    this.reglas.poner(lista);
    this.consola?.pedirDibujo();
  }

  private atenderDisparos(): void {
    const lista = this.disparos;
    this.disparos = [];
    const cuando = ahora();
    for (const regla of lista) {
      if (!regla.responder || this.estado !== 'conectado') continue;
      // Si contesta sin parar (la placa repite lo que le mandamos), se frena y se avisa una vez
      const recientes = (this.respuestas.get(regla.id) ?? []).filter((x) => cuando - x < 1000);
      if (recientes.length >= RESPUESTAS_POR_SEGUNDO) {
        if (cuando - (this.frenadas.get(regla.id) ?? 0) > 10_000) {
          this.frenadas.set(regla.id, cuando);
          const aviso = t.monitor.reglaFrenada(regla.patron, RESPUESTAS_POR_SEGUNDO, entero(RESPUESTAS_POR_SEGUNDO));
          this.registro.agregarAviso(aviso, cuando, true);
        }
        continue;
      }
      recientes.push(cuando);
      this.respuestas.set(regla.id, recientes);
      const envio = prepararEnvio(regla.responder, regla.fin, regla.formato);
      if (envio.bytes) void this.enviar(envio.bytes);
    }
    // La consola queda quieta con el aviso de la pausa abajo de todo (lo puso alCompletar)
    if (this.avisoPausa >= 0) {
      const k = this.avisoPausa - this.registro.descartadas;
      this.avisoPausa = -1;
      if (k >= 0) this.consola?.pausarEn(k);
    }
    this.pedirDibujo();
  }

  // ---------- Lo que se manda solo ----------

  /** Si lo que mandan los comandos repetidos y las secuencias se muestra en la consola. */
  ponerEco(si: boolean): void {
    this.eco = si;
  }

  /** Manda un comando cada `cada` milisegundos, hasta que se pare o se cierre el puerto. */
  repetir(comando: { id: string; nombre: string }, bytes: Uint8Array, cada: number): void {
    this.empezarTarea(new Repeticion(comando, bytes, cada, this.entorno()));
  }

  /** Corre una secuencia: sus pasos en orden, las vueltas que tenga. */
  correr(secuencia: Secuencia): void {
    this.empezarTarea(new Corrida(secuencia, this.entorno()));
  }

  parar(id: string): void {
    this.tareas.get(id)?.parar();
  }

  pararTodo(motivo?: string): void {
    for (const t of [...this.tareas.values()]) t.parar(motivo);
  }

  /** Lo que está en curso y cómo va: id del comando o de la secuencia, y "paso 2 de 4 · esperando «OK»". */
  get estadoTareas(): Record<string, string> {
    const estado: Record<string, string> = {};
    for (const [id, t] of this.tareas) estado[id] = t.detalle;
    return estado;
  }

  private entorno(): Entorno {
    return { reloj: relojDelNavegador(), enviar: (bytes) => this.enviar(bytes, this.eco) };
  }

  private empezarTarea(tarea: Tarea): void {
    if (this.estado !== 'conectado' || this.tareas.has(tarea.id)) return;
    this.tareas.set(tarea.id, tarea);
    tarea.alTerminar = (final) => {
      this.tareas.delete(tarea.id);
      this.registro.agregarAviso(tarea.textoFinal(final), ahora(), final.como === 'fallo');
      this.pedirDibujo();
      this.avisos.tareas(this.estadoTareas);
    };
    this.registro.agregarAviso(tarea.inicio, ahora());
    this.pedirDibujo();
    this.avisos.tareas(this.estadoTareas);
    tarea.empezar();
  }

  // ---------- Búsqueda, horas y marcadores ----------

  buscar(texto: string, distinguir: boolean): void {
    this.consola?.ponerBusqueda(texto, distinguir);
  }

  filtrar(si: boolean): void {
    this.consola?.ponerFiltro(si);
  }

  irACoincidencia(paso: 1 | -1): boolean {
    return this.consola?.irACoincidencia(paso) ?? false;
  }

  /** Cuántas líneas tienen lo buscado, en cuál está parada la búsqueda (0 si en ninguna) y qué tiene mal. */
  get estadoBusqueda(): { total: number; actual: number; alDia: boolean; error: string } {
    const b = this.busqueda;
    const linea = this.consola?.lineaActual ?? -1;
    return { total: b.total, actual: linea >= 0 && b.coincide[linea] ? b.numero(linea) : 0, alDia: b.alDia, error: b.error };
  }

  /** Va a la primera línea que llegó a esa hora del día (en milisegundos desde la medianoche). */
  irAHora(msDelDia: number): 'bien' | 'antes' | 'despues' | 'nada' {
    return this.consola?.irAHora(msDelDia) ?? 'nada';
  }

  irAMarcador(paso: 1 | -1): boolean {
    return this.consola?.irAMarcador(paso) ?? false;
  }

  quitarMarcadores(): void {
    this.consola?.quitarMarcadores();
  }

  /** Cuántos marcadores hay y en cuál se está parado (0 si en ninguno). */
  get estadoMarcadores(): { total: number; actual: number } {
    return { total: this.consola?.marcadores ?? 0, actual: this.consola?.marcadorActual ?? 0 };
  }

  // ---------- Señales que llegan de la placa ----------

  private empezarSondeo(): void {
    this.pararSondeo();
    this.fallasSondeo = 0;
    // Web Serial no avisa cuando cambian CTS, DSR, DCD o RI: hay que preguntar
    this.sondeo = window.setInterval(async () => {
      try {
        this.avisos.entradas(await this.puerto.entradas());
        this.fallasSondeo = 0;
      } catch {
        if (++this.fallasSondeo >= 3) {
          this.pararSondeo();
          this.avisos.entradas(null);
        }
      }
    }, 150);
  }

  private pararSondeo(): void {
    clearInterval(this.sondeo);
    this.sondeo = 0;
    this.avisos.entradas(null);
  }

  // ---------- Dibujo ----------

  private encenderLed(cual: 'rx' | 'tx'): void {
    const t = performance.now();
    const led = cual === 'rx' ? this.ledRx : this.ledTx;
    if (cual === 'rx') this.ultimoRx = t;
    else this.ultimoTx = t;
    if (led && !led.classList.contains('on')) led.classList.add('on');
    if (!this.apagarLeds) this.apagarLeds = window.setTimeout(this.revisarLeds, 70);
  }

  private revisarLeds = (): void => {
    this.apagarLeds = 0;
    const t = performance.now();
    let falta = false;
    for (const [led, ultimo] of [
      [this.ledRx, this.ultimoRx],
      [this.ledTx, this.ultimoTx],
    ] as const) {
      if (!led?.classList.contains('on')) continue;
      if (t - ultimo >= 60) led.classList.remove('on');
      else falta = true;
    }
    if (falta) this.apagarLeds = window.setTimeout(this.revisarLeds, 40);
  };

  private pedirDibujo(): void {
    if (this.vista === 'grafico') this.pedirGrafico();
    else this.consola?.pedirDibujo();
  }

  private pedirGrafico(): void {
    if (this.vista !== 'grafico' || this.pedidoGrafico || this.pausadoEn) return;
    this.pedidoGrafico = requestAnimationFrame(() => {
      this.pedidoGrafico = 0;
      this.grafico?.dibujar(this.pausadoEn || ahora());
    });
  }

  ponerVista(vista: Vista): void {
    this.vista = vista;
    clearInterval(this.relojGrafico);
    if (vista === 'grafico') {
      // El eje del tiempo corre aunque no lleguen datos
      this.relojGrafico = window.setInterval(() => this.pedirGrafico(), 250);
      requestAnimationFrame(() => this.grafico?.dibujar(this.pausadoEn || ahora()));
    } else {
      this.consola?.ponerModo(vista);
      this.consola?.pedirDibujo();
    }
  }

  /** Vuelve a dibujar el gráfico aunque esté en pausa (por ejemplo, al prender o apagar una serie). */
  redibujarGrafico(): void {
    if (this.vista === 'grafico') requestAnimationFrame(() => this.grafico?.dibujar(this.pausadoEn || ahora()));
  }

  ponerHora(hora: Hora): void {
    this.consola?.ponerHora(hora);
  }

  pausar(): void {
    this.consola?.pausar();
  }

  seguir(): void {
    this.consola?.seguir();
  }

  /** Líneas guardadas desde el principio, contando las que ya se descartaron. */
  get lineasTotales(): number {
    return this.registro.n + this.registro.descartadas;
  }

  limpiar(): void {
    this.grabador.alLimpiar();
    this.registro.limpiar();
    this.avisoPausa = -1;
    // Con la consola vacía no hay nada que mirar quieto: sigue lo que llegue
    this.consola?.seguir();
    this.consola?.quitarMarcadores();
    this.series.limpiar();
    this.nmea.limpiar();
    Object.assign(this.modbus, { tramas: 0, malas: 0, excepciones: 0 });
    this.consola?.pedirDibujo();
    this.redibujarGrafico();
  }

  // ---------- Archivos ----------

  exportar(hora: Hora): void {
    bajarArchivo(nombreArchivo(t.monitor.archivoTexto, 'txt'), textoParaExportar(this.registro, hora, this.tramas.modo === 'terminal'));
  }

  /** Devuelve false si no hay números para exportar. */
  exportarCsv(): boolean {
    const csv = csvDeSeries(this.registro);
    if (!csv) return false;
    // La marca BOM hace que Excel lea bien los acentos
    bajarArchivo(nombreArchivo(t.monitor.archivoDatos, 'csv'), `﻿${csv}`, 'text/csv;charset=utf-8');
    return true;
  }

  async guardarImagen(series: { nombre: string; variable: string; punteada: boolean; ultimo: string }[]): Promise<void> {
    if (!this.lienzo) return;
    this.grafico?.dibujar(this.pausadoEn || ahora());
    const imagen = await imagenDelGrafico(this.lienzo, series);
    if (imagen) bajarArchivo(nombreArchivo(t.monitor.archivoGrafico, 'png'), imagen);
  }

  /** Empieza a grabar en un archivo lo que ya está en la consola y todo lo que llegue. */
  async grabar(): Promise<void> {
    const info = this.estado === 'conectado' ? describirPuerto(this.puerto.info()) : null;
    const fecha = new Date().toLocaleString(t.idioma.codigo, { dateStyle: 'short', timeStyle: 'short' });
    const partes = [t.monitor.encabezadoGrabacion(fecha)];
    if (info) partes.push(info.nombre);
    if (this.opciones) partes.push(resumen(this.opciones));
    if (await this.grabador.empezar(nombreArchivo(t.monitor.archivoTexto, 'txt'), `• ${partes.join(' · ')}`)) {
      this.registro.agregarAviso(t.monitor.grabandoEn(this.grabador.nombre), ahora());
      this.pedirDibujo();
    }
  }

  async pararGrabacion(): Promise<void> {
    if (!this.grabador.activo) return;
    const nombre = this.grabador.nombre;
    this.registro.agregarAviso(t.monitor.dejoDeGrabar(nombre), ahora());
    await this.grabador.parar();
    this.pedirDibujo();
  }
}
