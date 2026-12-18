// La consola: solo existen en la página las filas que se ven (unas 30), no las miles del registro.
// Con cada cambio se rellenan esas filas y listo: dibujar cuesta lo mismo con 100 líneas que con un
// millón. El corte de las líneas largas lo hacemos acá (la letra es de ancho fijo), así cada fila de
// pantalla mide siempre lo mismo y se puede saber qué hay en cualquier altura sin medir nada.
//
// Encima de eso: los colores de la terminal, lo buscado resaltado, las líneas que pintan las reglas y,
// si se filtra, solo las líneas con lo buscado (las demás ocupan cero filas en el índice). En hex (y en
// binario, que muestra los 8 bits de cada byte) la columna de la derecha muestra los bytes como texto,
// como números o, con Modbus, lo que dice cada trama.
//
// Con el CR que vuelve al principio, en texto las líneas que se pisaron también ocupan cero filas y la
// última de cada renglón muestra lo que quedó escrito. Los marcadores se ponen tocando el margen de la
// línea (la hora) o con la M, y se guardan contando las líneas descartadas, así no se corren cuando se
// descarta lo viejo.

import { t } from '../idiomas/index.ts';
import type { Busqueda } from './busqueda.ts';
import { filaBin, filaHex, horaCorta, horaDelta, horaReloj, momentoDeHora, posicionHex } from './formato.ts';
import { IndiceFilas } from './indice-filas.ts';
import { claseDeEstilo, PROTO_BIEN, PROTO_MAL, PROTO_TIPO, type Visible } from './limpieza.ts';
import { decodificar, type Trama } from './modbus.ts';
import { revisarSentencia } from './nmea.ts';
import { anchoColumna, numeros, TAMANO, type LeerComo, type Orden } from './numeros.ts';
import { AVISO, RX, TX, type Registro } from './registro.ts';
import type { Reglas } from './reglas.ts';

/** Texto, o los bytes en hex o en binario (las dos vistas de bytes comparten columnas). */
export type Modo = 'texto' | 'hex' | 'bin';
export type Hora = 'no' | 'reloj' | 'delta';
/** Lo que muestra la columna de la derecha en hex: los bytes leídos de una forma, o la trama Modbus. */
export type Derecha = LeerComo | 'modbus';

/** Letras que necesita la columna de la derecha para leer una trama Modbus al lado de 16 bytes. */
const ANCHO_MODBUS = 56;

/** Más alto que esto, el navegador no deja crecer una caja (Firefox corta cerca de 17 millones de píxeles). */
const ALTO_MAXIMO = 8_000_000;
/** Cuánto después del último paso se da por terminado un movimiento del usuario (la ruedita, la barra). */
const FIN_MOVIMIENTO = 150;
/** Las columnas de una fila: hora, dirección, texto, posición, bytes y ASCII. */
const PARTES = ['h', 'd', 'x', 'o', 'b', 'a'] as const;

const CLASES = ['f', 'f tx', 'f aviso', 'f aviso error'];

interface Fila {
  el: HTMLDivElement;
  /** La línea que muestra (-1 si ninguna). */
  k: number;
  partes: HTMLSpanElement[];
  /** Lo último que se escribió en cada parte, para no tocar la página si no cambió. */
  valores: string[];
  /** El título de la columna de la derecha (vacío casi siempre). */
  titulo: string;
}

interface Segmento {
  desde: number;
  hasta: number;
  clase: string;
}

/** Lo que hace falta de una línea para pintar sus filas. */
interface Linea {
  k: number;
  vista: Visible | null;
  marcas: number[] | null;
  color: number;
  /** Con Modbus: lo que dice la trama, ya partido en los renglones de la columna de la derecha. */
  derecha: string[] | null;
  /** Clase de más para la fila (una trama con el CRC mal o una respuesta de error). */
  extra: string;
}

export class VistaConsola {
  private readonly caja: HTMLElement;
  private readonly registro: Registro;
  private readonly busqueda: Busqueda;
  private readonly reglas: Reglas;
  private readonly relleno: HTMLDivElement;
  private readonly capa: HTMLDivElement;
  private readonly sonda: HTMLSpanElement;
  private filas: Fila[] = [];

  private modo: Modo = 'texto';
  private hora: Hora = 'reloj';
  private alto = 22;
  private anchoLetra = 8;
  private columnas = 80;
  private porFila = 16;
  private derecha: Derecha = 'ascii';
  private orden: Orden = 'le';
  /** Letras de la columna de la derecha en hex. */
  private anchoDerecha = 16;
  private nmea = false;
  /** El CR solo vuelve al principio del renglón (la consola de texto muestra renglones de terminal). */
  private terminal = false;
  /** Poco lugar (el celular): la hora sin milésimas y, en hex, sin la columna de la posición. */
  private compacta = false;
  /** En hex, la columna de la posición (y el espacio de más en la mitad de los bytes). */
  private conPosicion = true;
  /** Hasta dónde llega el margen de una fila, en píxeles: tocarlo marca la línea. */
  private margen = 0;
  /** Las líneas marcadas, contando las descartadas (así no se corren), en orden. */
  private marcas: number[] = [];
  private readonly indiceTexto: IndiceFilas;
  private readonly indiceHex: IndiceFilas;
  private recortesVistos = -1;
  private descartadasVistas = 0;
  private altoRelleno = -1;
  private scrollPropio = -1;
  private pedido = 0;
  private siguiendo = true;
  /** El usuario está moviendo la consola: mientras tanto no se la lleva al final (ver alScroll). */
  private moviendo = false;
  private relojMovimiento = 0;
  /** Hasta dónde se podía bajar cuando el usuario empezó a moverla. */
  private finAlEmpezar = 0;
  /**
   * La línea que una regla dejó abajo de todo al pausar (contando las descartadas), o -1. Mientras no se mueva
   * la consola se queda abajo, aunque cambie el ancho y lo de arriba pase a ocupar más o menos filas.
   */
  private fijaAbajo = -1;
  private filtrando = false;
  /** La línea elegida con ↑ ↓ en la búsqueda (-1 si ninguna). */
  private actual = -1;
  private readonly observador: ResizeObserver;

  /**
   * Avisa cuando la consola deja de seguir lo último (o vuelve a seguirlo). Si se pausó en una línea, `vistas`
   * son las líneas hasta ella, contando las descartadas: las de después, aunque ya estuvieran, son nuevas.
   */
  alCambiarSeguimiento: ((siguiendo: boolean, vistas?: number) => void) | null = null;
  /** Avisa cuando se pone o se saca un marcador. */
  alCambiarMarcadores: (() => void) | null = null;

  constructor(caja: HTMLElement, registro: Registro, busqueda: Busqueda, reglas: Reglas) {
    this.caja = caja;
    this.registro = registro;
    this.busqueda = busqueda;
    this.reglas = reglas;
    this.relleno = document.createElement('div');
    this.relleno.className = 'salida-alto';
    this.capa = document.createElement('div');
    this.capa.className = 'salida-filas';
    this.sonda = document.createElement('span');
    this.sonda.className = 'salida-sonda';
    this.sonda.setAttribute('aria-hidden', 'true');
    this.sonda.textContent = '0'.repeat(100);
    caja.replaceChildren(this.relleno, this.capa, this.sonda);

    // Filtrando, las líneas sin lo buscado (o que todavía no se revisaron) ocupan cero filas
    const oculta = (k: number) => this.filtrando && this.busqueda.activa && !this.busqueda.coincide[k];
    this.indiceTexto = new IndiceFilas((k) => {
      if (oculta(k)) return 0;
      // Con el CR que vuelve, lo pisado no se ve y la última línea del renglón muestra todo
      if (!this.terminal) return Math.max(1, Math.ceil(registro.ancho[k] / this.columnas));
      return registro.pisada(k) ? 0 : Math.max(1, Math.ceil(registro.anchoRenglon[k] / this.columnas));
    });
    this.indiceHex = new IndiceFilas((k) =>
      oculta(k) ? 0 : registro.tipoDe(k) >= AVISO ? 1 : Math.max(1, Math.ceil(registro.largo[k] / this.porFila)),
    );

    caja.addEventListener('scroll', this.alScroll, { passive: true });
    caja.addEventListener('wheel', this.alGirarRueda, { passive: true });
    this.capa.addEventListener('click', this.alTocar);
    caja.addEventListener('keydown', this.alTeclear);
    document.addEventListener('selectionchange', this.alSeleccionar);
    this.observador = new ResizeObserver(() => this.remedir(true));
    this.observador.observe(caja);
    this.remedir(false);
    document.fonts?.ready.then(() => this.remedir(true));
  }

  destruir(): void {
    this.caja.removeEventListener('scroll', this.alScroll);
    this.caja.removeEventListener('wheel', this.alGirarRueda);
    this.capa.removeEventListener('click', this.alTocar);
    this.caja.removeEventListener('keydown', this.alTeclear);
    document.removeEventListener('selectionchange', this.alSeleccionar);
    this.observador.disconnect();
    if (this.pedido) cancelAnimationFrame(this.pedido);
    clearTimeout(this.relojMovimiento);
  }

  get estaSiguiendo(): boolean {
    return this.siguiendo;
  }

  ponerModo(modo: Modo): void {
    if (modo === this.modo) return;
    const arriba = this.lineaArriba();
    this.modo = modo;
    this.caja.classList.toggle('modo-hex', modo !== 'texto');
    this.remedir(false);
    this.volverA(arriba);
  }

  ponerHora(hora: Hora): void {
    if (hora === this.hora) return;
    const arriba = this.lineaArriba();
    this.hora = hora;
    this.remedir(false);
    this.volverA(arriba);
  }

  /** Qué muestra la columna de la derecha en hex y en qué orden van los bytes de los números. */
  ponerColumna(derecha: Derecha, orden: Orden): void {
    if (derecha === this.derecha && orden === this.orden) return;
    this.derecha = derecha;
    this.orden = orden;
    this.caja.classList.toggle('derecha-modbus', derecha === 'modbus');
    this.remedir(true);
  }

  /** El CR solo vuelve al principio: en texto, lo que se reescribe queda en un solo renglón. */
  ponerTerminal(si: boolean): void {
    if (si === this.terminal) return;
    const arriba = this.actual >= 0 ? this.actual : this.lineaArriba();
    this.terminal = si;
    this.indiceTexto.actualizar(0, this.registro.n);
    if (!this.siguiendo) this.volverA(arriba);
    this.pedirDibujo();
  }

  /** Resalta las sentencias NMEA en la vista de texto: el tipo, y el checksum bien o mal. */
  ponerNmea(si: boolean): void {
    if (si === this.nmea) return;
    this.nmea = si;
    this.pedirDibujo();
  }

  /** Deja de seguir lo último: lo que llega se guarda igual. */
  pausar(): void {
    this.cambiarSeguimiento(false);
  }

  /**
   * Deja quieta la consola con la línea `k` abajo de todo (la usa una regla que pausa: `k` es su aviso, justo
   * debajo de la línea que la disparó). Lo que llegó después queda más abajo, para verlo bajando.
   */
  pausarEn(k: number): void {
    if (!this.siguiendo) return;
    this.sincronizar();
    this.cambiarSeguimiento(false, k + 1 + this.registro.descartadas);
    this.fijaAbajo = k + this.registro.descartadas;
    this.irAbajoDe(k);
    this.pedirDibujo();
  }

  /** Vuelve a lo último y lo sigue. */
  seguir(): void {
    this.cambiarSeguimiento(true);
    this.pedirDibujo();
  }

  pedirDibujo(): void {
    if (!this.pedido) this.pedido = requestAnimationFrame(this.dibujar);
  }

  // ---------- Búsqueda ----------

  /** Busca: lo encontrado se resalta y, si se está filtrando, quedan solo esas líneas. */
  ponerBusqueda(texto: string, distinguir: boolean): void {
    if (!this.busqueda.poner(texto, distinguir)) return;
    this.actual = -1;
    this.pedirDibujo();
  }

  ponerFiltro(filtrar: boolean): void {
    if (filtrar === this.filtrando) return;
    const arriba = this.actual >= 0 ? this.actual : this.lineaArriba();
    this.filtrando = filtrar;
    this.indiceTexto.actualizar(0, this.registro.n);
    this.indiceHex.actualizar(0, this.registro.n);
    if (!this.siguiendo) this.volverA(arriba);
    this.pedirDibujo();
  }

  /** La línea a la que se fue (una coincidencia, un marcador o una hora), o -1. */
  get lineaActual(): number {
    return this.actual;
  }

  /** Salta a la próxima (1) o a la anterior (-1) línea con lo buscado. Devuelve false si no hay ninguna. */
  irACoincidencia(paso: 1 | -1): boolean {
    const b = this.busqueda;
    if (!b.activa) return false;
    b.avanzar(80);
    let desde = this.actual;
    if (desde < 0) desde = paso > 0 ? this.lineaArriba() - 1 : this.lineaAbajo() + 1;
    const k = paso > 0 ? b.siguiente(desde) : b.anterior(desde);
    if (k < 0) return false;
    this.ir(k);
    return true;
  }

  /**
   * Va a la primera línea que llegó a esa hora del día o después. Si es antes de lo primero que llegó o
   * después de lo último, va a la punta que corresponde y lo dice.
   */
  irAHora(msDelDia: number): 'bien' | 'antes' | 'despues' | 'nada' {
    const reg = this.registro;
    if (reg.n === 0) return 'nada';
    const ultima = reg.n - 1;
    const momento = momentoDeHora(msDelDia, reg.t[0], reg.t[ultima]);
    if (momento < reg.t[0]) {
      this.ir(0);
      return 'antes';
    }
    if (momento > reg.t[ultima]) {
      this.ir(ultima);
      return 'despues';
    }
    this.ir(reg.primeraDesde(momento));
    return 'bien';
  }

  private ir(k: number): void {
    this.actual = k;
    this.fijaAbajo = -1;
    this.cambiarSeguimiento(false);
    this.mostrarLinea(k);
    this.pedirDibujo();
  }

  // ---------- Marcadores ----------

  get marcadores(): number {
    return this.marcas.length;
  }

  /** Qué número de marcador es la línea a la que se fue (desde 1), o 0 si no es un marcador. */
  get marcadorActual(): number {
    if (this.actual < 0 || !this.marcas.length) return 0;
    const { desde, hasta } = this.alcance(this.lineaVisible(this.actual));
    const base = this.registro.descartadas;
    const i = primeroDesde(this.marcas, desde + base);
    return i < this.marcas.length && this.marcas[i] <= hasta + base ? i + 1 : 0;
  }

  /** Marca la línea, o la desmarca si ya estaba. */
  alternarMarcador(k: number): void {
    const { desde, hasta } = this.alcance(k);
    const base = this.registro.descartadas;
    const i = primeroDesde(this.marcas, desde + base);
    let j = i;
    while (j < this.marcas.length && this.marcas[j] <= hasta + base) j++;
    if (j > i) this.marcas.splice(i, j - i);
    else this.marcas.splice(i, 0, desde + base);
    this.alCambiarMarcadores?.();
    this.pedirDibujo();
  }

  quitarMarcadores(): void {
    if (!this.marcas.length) return;
    this.marcas = [];
    this.alCambiarMarcadores?.();
    this.pedirDibujo();
  }

  /** Va al próximo marcador (1) o al anterior (-1), dando la vuelta. Devuelve false si no hay ninguno. */
  irAMarcador(paso: 1 | -1): boolean {
    this.sincronizar();
    const marcas = this.marcas;
    if (!marcas.length) return false;
    const base = this.registro.descartadas;
    // Desde dónde: la línea a la que se fue o, si no, lo que está en pantalla
    let desde: number;
    if (this.actual >= 0) {
      const a = this.alcance(this.lineaVisible(this.actual));
      desde = paso > 0 ? a.hasta : a.desde;
    } else desde = paso > 0 ? this.lineaArriba() - 1 : this.lineaAbajo() + 1;
    let i: number;
    if (paso > 0) {
      i = primeroDesde(marcas, desde + base + 1);
      if (i >= marcas.length) i = 0;
    } else {
      i = primeroDesde(marcas, desde + base) - 1;
      if (i < 0) i = marcas.length - 1;
    }
    this.ir(marcas[i] - base);
    return true;
  }

  /** Las líneas que cubre la que se ve: con el CR que vuelve, el renglón entero. */
  private alcance(k: number): { desde: number; hasta: number } {
    return { desde: this.terminalTexto ? this.registro.renglon[k] : k, hasta: k };
  }

  /** Con el CR que vuelve, una línea pisada se ve en la última de su renglón. */
  private lineaVisible(k: number): number {
    const reg = this.registro;
    if (!this.terminalTexto) return k;
    while (k + 1 < reg.n && reg.renglon[k + 1] !== k + 1) k++;
    return k;
  }

  private get terminalTexto(): boolean {
    return this.terminal && this.modo === 'texto';
  }

  private marcada(desde: number, hasta: number): boolean {
    if (!this.marcas.length) return false;
    const base = this.registro.descartadas;
    const i = primeroDesde(this.marcas, desde + base);
    return i < this.marcas.length && this.marcas[i] <= hasta + base;
  }

  /** Tocar el margen de una fila (la hora, o donde iría) la marca o la desmarca. */
  private alTocar = (e: MouseEvent): void => {
    const el = (e.target as HTMLElement).closest('.f');
    // El segundo clic de un doble clic (que elige una palabra) no la vuelve a desmarcar
    if (!el || e.button !== 0 || e.detail > 1) return;
    // Si se estaba seleccionando texto, no
    const sel = document.getSelection();
    if (sel && !sel.isCollapsed) return;
    const fila = this.filas.find((f) => f.el === el);
    if (!fila || fila.k < 0) return;
    if (e.clientX - el.getBoundingClientRect().left > this.margen) return;
    this.alternarMarcador(fila.k);
  };

  /** Con la consola elegida, la M marca la línea a la que se fue o, si no, la última que se ve. */
  private alTeclear = (e: KeyboardEvent): void => {
    if (e.key.toLowerCase() !== 'm' || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    this.sincronizar();
    if (!this.registro.n) return;
    e.preventDefault();
    this.alternarMarcador(this.actual >= 0 ? this.actual : this.lineaAbajo());
  };

  // ---------- Medidas y posición ----------

  private cambiarSeguimiento(siguiendo: boolean, vistas?: number): void {
    if (siguiendo) this.fijaAbajo = -1;
    if (siguiendo === this.siguiendo) return;
    this.siguiendo = siguiendo;
    this.alCambiarSeguimiento?.(siguiendo, vistas);
  }

  private get indice(): IndiceFilas {
    return this.modo === 'texto' ? this.indiceTexto : this.indiceHex;
  }

  /** Mide la letra y el ancho, y rearma el índice si cambió cuántas letras o bytes entran por fila. */
  private remedir(conservar: boolean): void {
    const arriba = conservar ? this.lineaArriba() : -1;
    const ancho = this.sonda.getBoundingClientRect().width / 100;
    if (ancho > 0) this.anchoLetra = ancho;
    const alto = parseFloat(getComputedStyle(this.caja).getPropertyValue('--fila'));
    if (alto > 0) this.alto = alto;

    const letra = this.anchoLetra;
    const estilos = getComputedStyle(this.caja);
    const izquierda = parseFloat(estilos.getPropertyValue('--f-izq')) || 0;
    const derechaFila = parseFloat(estilos.getPropertyValue('--f-der')) || 0;
    // El ancho sin barra de scroll y sin los márgenes de la fila
    const util = this.caja.clientWidth - izquierda - derechaFila;
    // Con menos de 64 letras (un celular) la hora va sin milésimas
    this.compacta = util / letra < 64;
    const columnaHora = this.hora === 'reloj' ? (this.compacta ? 9 : 14) : this.hora === 'delta' ? 10 : 0;
    this.margen = izquierda + (columnaHora + 2) * letra;
    const estilo = this.caja.style;
    estilo.setProperty('--c-hora', `${columnaHora * letra}px`);
    estilo.setProperty('--c-dir', `${2 * letra}px`);

    // Lo que queda para el texto: sin las columnas de la izquierda
    const disponible = util - (columnaHora + 2) * letra;
    const columnas = Math.max(8, Math.floor((disponible - 1) / letra));
    // En hex: posición (9 letras), los bytes (3 por byte y 3 de márgenes) y lo de la derecha. Si no entran
    // 16 bytes van 8 y, si tampoco, se saca la posición y el espacio de más de la mitad. En binario cada
    // byte ocupa 9 letras: van 8, 4 o 2 por fila (nunca menos que lo que ocupa cada número de la derecha).
    const letras = disponible / letra;
    const bin = this.modo === 'bin';
    const porByte = bin ? 9 : 3;
    const margenes = bin ? 2 : 3;
    const minimo = this.derecha === 'modbus' ? 1 : TAMANO[this.derecha];
    const tamanos = (bin ? [8, 4, 2] : [16, 8]).filter((n, i) => i === 0 || n >= minimo);
    let porFila = tamanos[tamanos.length - 1];
    let posicion = 0;
    for (let i = 0; i < tamanos.length; i++) {
      const n = tamanos[i];
      // Lo que dice una trama Modbus se acomoda en lo que quede, salvo con la fila más larga
      const derecha = this.derecha === 'modbus' ? (i === 0 ? ANCHO_MODBUS : n) : anchoColumna(this.derecha, n);
      if (letras >= 9 + n * porByte + margenes + derecha) {
        porFila = n;
        posicion = 9;
        break;
      }
    }
    this.conPosicion = posicion > 0;
    const bytes = porFila * porByte + (posicion ? margenes : 0);
    this.anchoDerecha = Math.max(8, Math.floor(letras) - posicion - bytes);
    estilo.setProperty('--c-pos', `${posicion * letra}px`);
    estilo.setProperty('--c-bytes', `${bytes * letra}px`);

    if (columnas !== this.columnas) {
      this.columnas = columnas;
      this.indiceTexto.actualizar(0, this.indiceTexto.lineas);
    }
    if (porFila !== this.porFila) {
      this.porFila = porFila;
      this.indiceHex.actualizar(0, this.indiceHex.lineas);
    }
    if (conservar) this.volverA(arriba);
    this.pedirDibujo();
  }

  /**
   * Después de rearmar las filas, deja en su lugar lo que se estaba mirando: la línea de arriba de todo o, si
   * una regla dejó la consola quieta en su aviso, esa línea abajo de todo. Si se dejara quieta la de arriba,
   * las líneas que ahora ocupan más filas empujarían el aviso fuera de la pantalla.
   */
  private volverA(arriba: number): void {
    const abajo = this.fijaAbajo - this.registro.descartadas;
    if (this.fijaAbajo >= 0 && abajo >= 0 && abajo < this.indice.lineas) this.irAbajoDe(abajo);
    else if (arriba >= 0) this.irALinea(arriba);
  }

  /** Mueve la consola (quieta) para que la línea quede entera abajo de todo. */
  private irAbajoDe(k: number): void {
    const m = this.medidas();
    const fin = this.indice.inicio(k + 1);
    // Sin escalar va justo: el final de la línea en el borde de abajo. Escalando se cuenta en filas enteras.
    this.irAFila(Math.max(0, m.escalado ? fin - Math.floor(m.vista / this.alto) : fin - m.vista / this.alto));
  }

  /** Pone los índices al día con el registro y con lo que encontró la búsqueda. */
  private sincronizar(): void {
    const reg = this.registro;
    const cambioBusqueda = this.busqueda.tomarCambio();
    if (reg.recortes !== this.recortesVistos) {
      // Se descartaron líneas viejas o se limpió todo: se rearma, sin mover lo que se está leyendo
      const arriba = this.siguiendo ? -1 : this.lineaArriba();
      const quitadas = reg.descartadas - this.descartadasVistas;
      this.recortesVistos = reg.recortes;
      this.descartadasVistas = reg.descartadas;
      this.actual = -1;
      // Si se limpió todo, la línea que dejó una regla ya no existe
      if (quitadas <= 0) this.fijaAbajo = -1;
      // Los marcadores de lo descartado se van (al limpiar todo, los saca el monitor)
      const antes = this.marcas.length;
      this.marcas = this.marcas.filter((m) => m >= reg.descartadas);
      if (this.marcas.length !== antes) this.alCambiarMarcadores?.();
      reg.tomarCambios();
      this.indiceTexto.actualizar(0, reg.n);
      this.indiceHex.actualizar(0, reg.n);
      if (arriba >= 0) this.volverA(quitadas > 0 ? Math.max(0, arriba - quitadas) : 0);
      return;
    }
    let desde = reg.tomarCambios();
    if (this.filtrando) desde = Math.min(desde, cambioBusqueda);
    if (desde < reg.n || this.indiceTexto.lineas !== reg.n) {
      this.indiceTexto.actualizar(desde, reg.n);
      this.indiceHex.actualizar(desde, reg.n);
    }
  }

  private medidas() {
    const total = this.indice.total;
    const altoTotal = total * this.alto;
    const escalado = altoTotal > ALTO_MAXIMO;
    const altoRelleno = escalado ? ALTO_MAXIMO : altoTotal;
    const vista = this.caja.clientHeight;
    const visibles = Math.ceil(vista / this.alto) + 1;
    return { total, escalado, altoRelleno, vista, visibles, maxScroll: Math.max(0, altoRelleno - vista) };
  }

  /** La primera fila (del índice) que se ve arriba de todo. */
  private primeraFila(m: ReturnType<VistaConsola['medidas']>): number {
    const scroll = Math.min(this.caja.scrollTop, m.maxScroll);
    return m.escalado
      ? Math.round((m.maxScroll > 0 ? scroll / m.maxScroll : 0) * Math.max(0, m.total - m.visibles + 1))
      : Math.floor(scroll / this.alto);
  }

  /** La línea que está arriba de todo en la pantalla. */
  private lineaArriba(): number {
    if (this.indice.lineas === 0) return 0;
    return this.indice.lineaDeFila(this.primeraFila(this.medidas()));
  }

  /** La última línea que se ve entera. */
  private lineaAbajo(): number {
    if (this.indice.lineas === 0) return 0;
    const m = this.medidas();
    const fila = Math.min(this.primeraFila(m) + m.visibles - 2, Math.max(0, m.total - 1));
    return this.indice.lineaDeFila(fila);
  }

  private irALinea(k: number): void {
    this.irAFila(this.indice.inicio(k));
  }

  private irAFila(fila: number): void {
    if (this.siguiendo) return;
    const m = this.medidas();
    if (this.altoRelleno !== m.altoRelleno) {
      this.altoRelleno = m.altoRelleno;
      this.relleno.style.height = `${m.altoRelleno}px`;
    }
    const destino = m.escalado ? (fila / Math.max(1, m.total - m.visibles + 1)) * m.maxScroll : fila * this.alto;
    this.caja.scrollTop = destino;
    this.scrollPropio = this.caja.scrollTop;
  }

  /** Mueve la consola lo justo para que se vea la línea, con un poco de lo anterior arriba. */
  private mostrarLinea(k: number): void {
    this.sincronizar();
    const m = this.medidas();
    const fila = this.indice.inicio(k);
    const primera = this.primeraFila(m);
    // Se deja quieta si la línea ya se ve entera (la primera fila puede estar cortada por arriba)
    if (fila > primera && fila < primera + m.visibles - 3) return;
    this.irAFila(Math.max(0, fila - 3));
  }

  // Lo que mueve el usuario. El navegador lo lleva de a pasos (la ruedita suave pasa por varias posiciones
  // antes de llegar), así que se mira para dónde va: subir deja de seguir lo último, bajar hasta el final
  // vuelve a seguirlo y bajar sin llegar no cambia nada. Un pasito para arriba (menos de media fila) tampoco:
  // al terminar, si seguía, vuelve al final. Mientras se mueve no se la lleva al final, que sería pelearle
  // el movimiento al navegador y la consola temblaría. El final que cuenta es el de cuando empezó a
  // moverla: si mientras baja llegan líneas, la ruedita se queda donde estaba el final y alcanza con eso.
  private alScroll = (): void => {
    const top = this.caja.scrollTop;
    if (Math.abs(top - this.scrollPropio) >= 1) {
      this.marcarMovimiento();
      // Ya no se sostiene abajo lo que dejó una regla: está donde la puso el usuario
      this.fijaAbajo = -1;
      const max = this.caja.scrollHeight - this.caja.clientHeight;
      const alFinal = top >= Math.min(max, this.finAlEmpezar) - this.alto / 2;
      if (top < this.scrollPropio) {
        if (!alFinal) this.cambiarSeguimiento(false);
      } else if (alFinal) this.cambiarSeguimiento(true);
    }
    this.pedirDibujo();
  };

  /**
   * La ruedita para abajo con lo último a menos de un giro: vuelve a seguirlo. Anda también cuando ya está
   * al final y no hay para dónde bajar (por ejemplo, después de que una regla la pausó).
   */
  private alGirarRueda = (e: WheelEvent): void => {
    if (this.siguiendo || e.deltaY <= 0 || e.ctrlKey) return;
    const paso =
      e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * this.alto : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? e.deltaY * this.caja.clientHeight : e.deltaY;
    const falta = this.caja.scrollHeight - this.caja.clientHeight - this.caja.scrollTop;
    if (falta > paso + this.alto / 2) return;
    this.marcarMovimiento();
    this.seguir();
  };

  /** Anota que el usuario mueve la consola. Cuando para, si sigue lo último, se la lleva al final. */
  private marcarMovimiento(): void {
    if (!this.moviendo) this.finAlEmpezar = this.caja.scrollHeight - this.caja.clientHeight;
    this.moviendo = true;
    clearTimeout(this.relojMovimiento);
    this.relojMovimiento = window.setTimeout(() => {
      this.moviendo = false;
      this.pedirDibujo();
    }, FIN_MOVIMIENTO);
  }

  /** Si el usuario está seleccionando texto de la consola, se deja quieta para que no se le escape. */
  private alSeleccionar = (): void => {
    const sel = document.getSelection();
    if (this.siguiendo && sel && !sel.isCollapsed && sel.anchorNode && this.caja.contains(sel.anchorNode)) this.pausar();
  };

  // ---------- Dibujo ----------

  private dibujar = (): void => {
    this.pedido = 0;
    // La búsqueda revisa de a poco; mientras le falte, se sigue en el próximo cuadro
    if (!this.busqueda.avanzar(6)) this.pedirDibujo();
    this.sincronizar();
    if (this.caja.clientHeight === 0) return;

    const m = this.medidas();
    if (this.altoRelleno !== m.altoRelleno) {
      this.altoRelleno = m.altoRelleno;
      this.relleno.style.height = `${m.altoRelleno}px`;
    }
    if (this.siguiendo && !this.moviendo && Math.abs(this.caja.scrollTop - m.maxScroll) >= 1) this.caja.scrollTop = m.maxScroll;
    this.scrollPropio = this.caja.scrollTop;

    const scroll = Math.min(this.caja.scrollTop, m.maxScroll);
    const primera = this.primeraFila(m);
    // Van solo las filas que tienen algo, y nunca más abajo que el final: una fila vacía debajo de lo
    // último dejaría bajar la consola una fila de más, y siguiendo volvería a subir (temblaría)
    const cuantas = Math.max(0, Math.min(m.visibles, m.total - primera));
    const arriba = m.escalado ? Math.min(scroll, m.altoRelleno - cuantas * this.alto) : primera * this.alto;
    this.capa.style.transform = `translateY(${arriba}px)`;
    this.asegurarFilas(cuantas);

    const indice = this.indice;
    let linea = cuantas > 0 ? indice.lineaDeFila(primera) : -1;
    let datos: Linea | null = null;
    for (let r = 0; r < cuantas; r++) {
      const fila = this.filas[r];
      const f = primera + r;
      // Las líneas que ocupan cero filas (filtradas) se saltean
      while (indice.inicio(linea + 1) <= f) linea++;
      if (datos?.k !== linea) datos = this.datosDe(linea);
      this.pintar(fila, datos, f - indice.inicio(linea));
    }
  };

  private datosDe(k: number): Linea {
    const reg = this.registro;
    const tipo = reg.tipoDe(k);
    const rx = tipo === RX;
    const necesitaTexto = this.modo === 'texto' || !rx || this.reglas.hayColores;
    // Con el CR que vuelve, la última línea de un renglón muestra lo que quedó escrito en él
    let vista = necesitaTexto ? (rx && this.terminalTexto ? reg.renglonDe(k) : reg.visibleDe(k)) : null;
    if (vista && rx && this.nmea && this.modo === 'texto') vista = conNmea(vista);
    const color = rx && vista && this.reglas.hayColores ? this.reglas.colorDe(vista.texto) : 0;
    let marcas: number[] | null = null;
    if (this.modo === 'texto' && vista && this.busqueda.activa) {
      marcas = this.busqueda.posiciones(vista.texto);
      if (!marcas.length) marcas = null;
    }
    let derecha: string[] | null = null;
    let extra = '';
    if (this.modo !== 'texto' && this.derecha === 'modbus' && tipo <= TX) {
      const trama = decodificar(reg.bytesDe(k), this.tramaAnterior(k));
      derecha = envolver(trama.texto, this.anchoDerecha);
      if (!trama.crcBien || !trama.clase) extra = ' mal';
      else if (trama.clase === 'excepcion') extra = ' excepcion';
    }
    return { k, vista, marcas, color, derecha, extra };
  }

  /** La trama de antes (recibida o enviada): con ella, una respuesta sabe a qué pedido contesta. */
  private tramaAnterior(k: number): Trama | null {
    const reg = this.registro;
    for (let j = k - 1; j >= 0 && j >= k - 3; j--) {
      if (reg.tipoDe(j) <= TX) return decodificar(reg.bytesDe(j));
    }
    return null;
  }

  private pintar(fila: Fila, l: Linea, j: number): void {
    const reg = this.registro;
    const k = l.k;
    fila.k = k;
    const tipo = reg.tipoDe(k);
    // Un renglón de terminal lleva la hora de su primera línea
    const r = this.terminalTexto ? reg.renglon[k] : k;
    const hora = j === 0 && reg.empiezaRenglon(r) ? this.textoHora(r) : '';
    const dir = j === 0 ? (tipo === TX ? '→' : tipo >= AVISO ? '•' : '') : '';
    let clase = CLASES[tipo] + l.extra;
    if (l.color) clase += ` r${l.color}`;
    if (this.actual >= r && this.actual <= k) clase += ' ma';
    if (this.marcada(r, k)) clase += ' mk';

    if (this.modo === 'texto') {
      const texto = l.vista!.texto;
      const c = this.columnas;
      const a = j * c;
      const b = Math.min(texto.length, a + c);
      // Si una regla pinta la línea, manda su color sobre los de la terminal
      const segmentos = segmentar(a, b, l.color ? null : l.vista!.tramos, l.marcas);
      this.escribir(fila, clase, [hora, dir, texto.slice(a, b), '', '', ''], segmentos);
      return;
    }
    if (tipo >= AVISO) {
      this.escribir(fila, clase, [hora, dir, l.vista!.texto, '', '', '']);
      return;
    }
    const bytes = reg.bytesDe(k).subarray(j * this.porFila, (j + 1) * this.porFila);
    const bits = this.modo === 'bin' ? filaBin(bytes) : null;
    const { hex, ascii } = bits ? { hex: bits.bits, ascii: bits.ascii } : filaHex(bytes, this.porFila, this.conPosicion);
    const posicion =
      tipo === RX ? posicionHex(reg.rxDescartados + reg.inicio[k] + j * this.porFila) : j === 0 ? t.vistaConsola.enviado : '';
    let derecha = ascii;
    let completo = '';
    if (l.derecha) {
      // Lo que dice la trama sigue en las filas de abajo; si no entra, lo que falta va en la última
      // (cortado con "…") y el texto entero se ve al pasar el mouse
      const filas = Math.max(1, Math.ceil(reg.largo[k] / this.porFila));
      derecha = j < filas - 1 ? (l.derecha[j] ?? '') : l.derecha.slice(j).join(' ');
      if (j === filas - 1 && l.derecha.length > filas) completo = l.derecha.join(' ');
    } else if (this.derecha !== 'ascii' && this.derecha !== 'modbus') {
      derecha = numeros(bytes, this.derecha, this.orden);
    }
    this.escribir(fila, clase, [hora, dir, '', posicion, hex, derecha], null, completo);
  }

  private textoHora(k: number): string {
    if (this.hora === 'reloj') return this.compacta ? horaCorta(this.registro.t[k]) : horaReloj(this.registro.t[k]);
    if (this.hora !== 'delta') return '';
    // Desde la anterior que se ve: filtrando, las del medio no están en pantalla
    const antes = this.indice.anterior(k);
    return horaDelta(antes < 0 ? 0 : this.registro.t[k] - this.registro.t[antes]);
  }

  /** Escribe solo lo que cambió: tocar el texto de la página es lo que más cuesta. */
  private escribir(fila: Fila, clase: string, valores: string[], segmentos: Segmento[] | null = null, titulo = ''): void {
    if (fila.el.className !== clase) fila.el.className = clase;
    // El título de la columna de la derecha: lo que dice una trama Modbus que no entró
    if (fila.titulo !== titulo) {
      fila.titulo = titulo;
      fila.partes[5].title = titulo;
    }
    for (let i = 0; i < valores.length; i++) {
      if (i === 2 && segmentos) {
        this.escribirSegmentos(fila, valores[2], segmentos);
        continue;
      }
      if (fila.valores[i] !== valores[i]) {
        fila.valores[i] = valores[i];
        fila.partes[i].textContent = valores[i];
      }
    }
  }

  /** El texto de la fila en pedazos con su clase (colores de la terminal y lo buscado). */
  private escribirSegmentos(fila: Fila, texto: string, segmentos: Segmento[]): void {
    let clave = `${texto}\u0001`;
    for (const s of segmentos) clave += `${s.desde},${s.hasta},${s.clase};`;
    if (fila.valores[2] === clave) return;
    fila.valores[2] = clave;
    const parte = fila.partes[2];
    parte.replaceChildren();
    for (const s of segmentos) {
      const trozo = texto.slice(s.desde, s.hasta);
      if (!s.clase) {
        parte.append(trozo);
        continue;
      }
      const span = document.createElement('span');
      span.className = s.clase;
      span.textContent = trozo;
      parte.append(span);
    }
  }

  private asegurarFilas(cuantas: number): void {
    while (this.filas.length < cuantas) {
      const el = document.createElement('div');
      el.className = 'f';
      const partes = PARTES.map((p) => {
        const s = document.createElement('span');
        s.className = p;
        el.append(s);
        return s;
      });
      partes[0].title = t.vistaConsola.ayudaHora;
      this.capa.append(el);
      this.filas.push({ el, k: -1, partes, valores: ['', '', '', '', '', ''], titulo: '' });
    }
    while (this.filas.length > cuantas) this.filas.pop()!.el.remove();
  }
}

/** En una lista ordenada, el primer lugar con un valor igual o mayor que `x` (el largo si ninguno). */
function primeroDesde(lista: number[], x: number): number {
  let bajo = 0;
  let alto = lista.length;
  while (bajo < alto) {
    const medio = (bajo + alto) >> 1;
    if (lista[medio] < x) bajo = medio + 1;
    else alto = medio;
  }
  return bajo;
}

/** Le suma a una línea las marcas de NMEA: el tipo de sentencia, y el checksum bien o mal. */
function conNmea(v: Visible): Visible {
  const s = revisarSentencia(v.texto);
  if (!s) return v;
  const tramos = [0, s.finDireccion, PROTO_TIPO];
  if (s.estrella >= 0) tramos.push(s.estrella, v.texto.length, s.bien ? PROTO_BIEN : PROTO_MAL);
  return { texto: v.texto, tramos: v.tramos ? [...tramos, ...v.tramos] : tramos };
}

/** Parte un texto en renglones de `ancho` letras, sin cortar palabras (salvo las que no entran solas). */
export function envolver(texto: string, ancho: number): string[] {
  const renglones: string[] = [];
  let actual = '';
  for (const palabra of texto.split(' ')) {
    let p = palabra;
    while (p.length > ancho) {
      if (actual) renglones.push(actual);
      actual = '';
      renglones.push(p.slice(0, ancho));
      p = p.slice(ancho);
    }
    if (!actual) actual = p;
    else if (actual.length + 1 + p.length <= ancho) actual += ` ${p}`;
    else {
      renglones.push(actual);
      actual = p;
    }
  }
  if (actual || !renglones.length) renglones.push(actual);
  return renglones;
}

/**
 * Parte el pedazo [a, b) de una línea según sus tramos de color (de a tres: desde, hasta, estilo) y lo
 * buscado (de a dos: desde, hasta). Devuelve los segmentos relativos al pedazo, o null si va sin nada.
 */
export function segmentar(a: number, b: number, tramos: number[] | null, marcas: number[] | null): Segmento[] | null {
  if (!tramos && !marcas) return null;
  const cortes = [a, b];
  if (tramos) {
    for (let i = 0; i < tramos.length; i += 3) {
      if (tramos[i + 1] <= a || tramos[i] >= b) continue;
      cortes.push(Math.max(a, tramos[i]), Math.min(b, tramos[i + 1]));
    }
  }
  if (marcas) {
    for (let i = 0; i < marcas.length; i += 2) {
      if (marcas[i + 1] <= a || marcas[i] >= b) continue;
      cortes.push(Math.max(a, marcas[i]), Math.min(b, marcas[i + 1]));
    }
  }
  cortes.sort((x, y) => x - y);
  const segmentos: Segmento[] = [];
  let alguna = false;
  for (let i = 0; i + 1 < cortes.length; i++) {
    const p = cortes[i];
    const q = cortes[i + 1];
    if (p >= q) continue;
    let clase = '';
    if (tramos) {
      for (let t = 0; t < tramos.length; t += 3) {
        if (tramos[t] <= p && p < tramos[t + 1]) {
          clase = claseDeEstilo(tramos[t + 2]);
          break;
        }
      }
    }
    if (marcas) {
      for (let t = 0; t < marcas.length; t += 2) {
        if (marcas[t] <= p && p < marcas[t + 1]) {
          clase = clase ? `${clase} m` : 'm';
          break;
        }
      }
    }
    if (clase) alguna = true;
    const ultimo = segmentos[segmentos.length - 1];
    if (ultimo && ultimo.clase === clase) ultimo.hasta = q - a;
    else segmentos.push({ desde: p - a, hasta: q - a, clase });
  }
  return alguna ? segmentos : null;
}
