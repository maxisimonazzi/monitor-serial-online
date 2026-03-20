// La consola: solo existen en la página las filas que se ven (unas 30), no las miles del registro.
// Con cada cambio se rellenan esas filas y listo: dibujar cuesta lo mismo con 100 líneas que con un
// millón. El corte de las líneas largas lo hacemos acá (la letra es de ancho fijo), así cada fila de
// pantalla mide siempre lo mismo y se puede saber qué hay en cualquier altura sin medir nada.

import { IndiceFilas } from './indice-filas.ts';
import { filaHex, horaDelta, horaReloj, posicionHex } from './formato.ts';
import { AVISO, AVISO_ERROR, RX, TX, type Registro } from './registro.ts';

export type Modo = 'texto' | 'hex';
export type Hora = 'no' | 'reloj' | 'delta';

/** Más alto que esto, el navegador no deja crecer una caja (Firefox corta cerca de 17 millones de píxeles). */
const ALTO_MAXIMO = 8_000_000;
/** Las columnas de una fila: hora, dirección, texto, posición, bytes y ASCII. */
const PARTES = ['h', 'd', 'x', 'o', 'b', 'a'] as const;

const CLASES = ['f', 'f tx', 'f aviso', 'f aviso error'];

interface Fila {
  el: HTMLDivElement;
  partes: HTMLSpanElement[];
  /** Lo último que se escribió en cada parte, para no tocar la página si no cambió. */
  valores: string[];
}

export class VistaConsola {
  private readonly caja: HTMLElement;
  private readonly registro: Registro;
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
  private readonly indiceTexto: IndiceFilas;
  private readonly indiceHex: IndiceFilas;
  private recortesVistos = -1;
  private descartadasVistas = 0;
  private altoRelleno = -1;
  private scrollPropio = -1;
  private pedido = 0;
  private siguiendo = true;
  private readonly observador: ResizeObserver;

  /** Avisa cuando la consola deja de seguir lo último (o vuelve a seguirlo). */
  alCambiarSeguimiento: ((siguiendo: boolean) => void) | null = null;

  constructor(caja: HTMLElement, registro: Registro) {
    this.caja = caja;
    this.registro = registro;
    this.relleno = document.createElement('div');
    this.relleno.className = 'salida-alto';
    this.capa = document.createElement('div');
    this.capa.className = 'salida-filas';
    this.sonda = document.createElement('span');
    this.sonda.className = 'salida-sonda';
    this.sonda.setAttribute('aria-hidden', 'true');
    this.sonda.textContent = '0'.repeat(100);
    caja.replaceChildren(this.relleno, this.capa, this.sonda);

    this.indiceTexto = new IndiceFilas((k) => Math.max(1, Math.ceil(registro.ancho[k] / this.columnas)));
    this.indiceHex = new IndiceFilas((k) =>
      registro.tipoDe(k) >= AVISO ? 1 : Math.max(1, Math.ceil(registro.largo[k] / this.porFila)),
    );

    caja.addEventListener('scroll', this.alScroll, { passive: true });
    document.addEventListener('selectionchange', this.alSeleccionar);
    this.observador = new ResizeObserver(() => this.remedir(true));
    this.observador.observe(caja);
    this.remedir(false);
    document.fonts?.ready.then(() => this.remedir(true));
  }

  destruir(): void {
    this.caja.removeEventListener('scroll', this.alScroll);
    document.removeEventListener('selectionchange', this.alSeleccionar);
    this.observador.disconnect();
    if (this.pedido) cancelAnimationFrame(this.pedido);
  }

  get estaSiguiendo(): boolean {
    return this.siguiendo;
  }

  ponerModo(modo: Modo): void {
    if (modo === this.modo) return;
    const arriba = this.lineaArriba();
    this.modo = modo;
    this.caja.classList.toggle('modo-hex', modo === 'hex');
    this.remedir(false);
    this.irALinea(arriba);
  }

  ponerHora(hora: Hora): void {
    if (hora === this.hora) return;
    const arriba = this.lineaArriba();
    this.hora = hora;
    this.remedir(false);
    this.irALinea(arriba);
  }

  /** Deja de seguir lo último: lo que llega se guarda igual. */
  pausar(): void {
    this.cambiarSeguimiento(false);
  }

  /** Vuelve a lo último y lo sigue. */
  seguir(): void {
    this.cambiarSeguimiento(true);
    this.pedirDibujo();
  }

  pedirDibujo(): void {
    if (!this.pedido) this.pedido = requestAnimationFrame(this.dibujar);
  }

  private cambiarSeguimiento(siguiendo: boolean): void {
    if (siguiendo === this.siguiendo) return;
    this.siguiendo = siguiendo;
    this.alCambiarSeguimiento?.(siguiendo);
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
    const columnaHora = this.hora === 'reloj' ? 14 : this.hora === 'delta' ? 10 : 0;
    const estilo = this.caja.style;
    estilo.setProperty('--c-hora', `${columnaHora * letra}px`);
    estilo.setProperty('--c-dir', `${2 * letra}px`);

    // Lo que queda para el texto: el ancho sin barra de scroll, sin márgenes y sin las columnas de la izquierda
    const disponible = this.caja.clientWidth - 32 - (columnaHora + 2) * letra;
    const columnas = Math.max(8, Math.floor((disponible - 1) / letra));
    const porFila = disponible / letra >= 9 + 48 + 3 + 16 ? 16 : 8;
    estilo.setProperty('--c-pos', `${9 * letra}px`);
    estilo.setProperty('--c-bytes', `${(porFila * 3 + 3) * letra}px`);

    if (columnas !== this.columnas) {
      this.columnas = columnas;
      this.indiceTexto.actualizar(0, this.indiceTexto.lineas);
    }
    if (porFila !== this.porFila) {
      this.porFila = porFila;
      this.indiceHex.actualizar(0, this.indiceHex.lineas);
    }
    if (arriba >= 0) this.irALinea(arriba);
    this.pedirDibujo();
  }

  /** Pone los índices al día con el registro. */
  private sincronizar(): void {
    const reg = this.registro;
    if (reg.recortes !== this.recortesVistos) {
      // Se descartaron líneas viejas o se limpió todo: se rearma, sin mover lo que se está leyendo
      const arriba = this.siguiendo ? -1 : this.lineaArriba();
      const quitadas = reg.descartadas - this.descartadasVistas;
      this.recortesVistos = reg.recortes;
      this.descartadasVistas = reg.descartadas;
      reg.tomarCambios();
      this.indiceTexto.actualizar(0, reg.n);
      this.indiceHex.actualizar(0, reg.n);
      if (arriba >= 0) this.irALinea(quitadas > 0 ? Math.max(0, arriba - quitadas) : 0);
      return;
    }
    const desde = reg.tomarCambios();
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

  /** La línea que está arriba de todo en la pantalla. */
  private lineaArriba(): number {
    if (this.indice.lineas === 0) return 0;
    const m = this.medidas();
    const scroll = Math.min(this.caja.scrollTop, m.maxScroll);
    const fila = m.escalado
      ? Math.round((m.maxScroll > 0 ? scroll / m.maxScroll : 0) * Math.max(0, m.total - m.visibles + 1))
      : Math.floor(scroll / this.alto);
    return this.indice.lineaDeFila(fila);
  }

  private irALinea(k: number): void {
    if (this.siguiendo) return;
    const m = this.medidas();
    if (this.altoRelleno !== m.altoRelleno) {
      this.altoRelleno = m.altoRelleno;
      this.relleno.style.height = `${m.altoRelleno}px`;
    }
    const fila = this.indice.inicio(k);
    const destino = m.escalado ? (fila / Math.max(1, m.total - m.visibles + 1)) * m.maxScroll : fila * this.alto;
    this.caja.scrollTop = destino;
    this.scrollPropio = this.caja.scrollTop;
  }

  private alScroll = (): void => {
    if (Math.abs(this.caja.scrollTop - this.scrollPropio) >= 1) {
      const max = this.caja.scrollHeight - this.caja.clientHeight;
      this.cambiarSeguimiento(this.caja.scrollTop >= max - this.alto / 2);
    }
    this.pedirDibujo();
  };

  /** Si el usuario está seleccionando texto de la consola, se deja quieta para que no se le escape. */
  private alSeleccionar = (): void => {
    const sel = document.getSelection();
    if (this.siguiendo && sel && !sel.isCollapsed && sel.anchorNode && this.caja.contains(sel.anchorNode)) this.pausar();
  };

  private dibujar = (): void => {
    this.pedido = 0;
    this.sincronizar();
    if (this.caja.clientHeight === 0) return;

    const m = this.medidas();
    if (this.altoRelleno !== m.altoRelleno) {
      this.altoRelleno = m.altoRelleno;
      this.relleno.style.height = `${m.altoRelleno}px`;
    }
    if (this.siguiendo && Math.abs(this.caja.scrollTop - m.maxScroll) >= 1) this.caja.scrollTop = m.maxScroll;
    this.scrollPropio = this.caja.scrollTop;

    const scroll = Math.min(this.caja.scrollTop, m.maxScroll);
    let primera: number;
    let arriba: number;
    if (!m.escalado) {
      primera = Math.floor(scroll / this.alto);
      arriba = primera * this.alto;
    } else {
      primera = Math.round((m.maxScroll > 0 ? scroll / m.maxScroll : 0) * Math.max(0, m.total - m.visibles + 1));
      arriba = scroll;
    }
    this.capa.style.transform = `translateY(${arriba}px)`;
    this.asegurarFilas(m.visibles);

    const indice = this.indice;
    let linea = m.total > 0 ? indice.lineaDeFila(primera) : -1;
    let dentro = linea >= 0 ? primera - indice.inicio(linea) : 0;
    let texto = '';
    let textoDe = -1;
    for (let r = 0; r < m.visibles; r++) {
      const fila = this.filas[r];
      if (linea < 0 || linea >= this.registro.n) {
        this.escribir(fila, 'f vacia', ['', '', '', '', '', '']);
        continue;
      }
      if (this.modo === 'texto' || this.registro.tipoDe(linea) >= AVISO) {
        if (textoDe !== linea) {
          texto = this.registro.textoDe(linea);
          textoDe = linea;
        }
      }
      this.pintar(fila, linea, dentro, texto);
      dentro++;
      if (primera + r + 1 >= indice.inicio(linea + 1)) {
        linea++;
        dentro = 0;
      }
    }
  };

  private pintar(fila: Fila, k: number, j: number, texto: string): void {
    const reg = this.registro;
    const tipo = reg.tipoDe(k);
    const hora = j === 0 && reg.empiezaRenglon(k) ? this.textoHora(k) : '';
    const dir = j === 0 ? (tipo === TX ? '→' : tipo === AVISO || tipo === AVISO_ERROR ? '•' : '') : '';

    if (this.modo === 'texto') {
      const c = this.columnas;
      this.escribir(fila, CLASES[tipo], [hora, dir, texto.slice(j * c, (j + 1) * c), '', '', '']);
      return;
    }
    if (tipo >= AVISO) {
      this.escribir(fila, CLASES[tipo], [hora, dir, texto, '', '', '']);
      return;
    }
    const bytes = reg.bytesDe(k).subarray(j * this.porFila, (j + 1) * this.porFila);
    const { hex, ascii } = filaHex(bytes, this.porFila);
    const posicion =
      tipo === RX ? posicionHex(reg.rxDescartados + reg.inicio[k] + j * this.porFila) : j === 0 ? 'enviado' : '';
    this.escribir(fila, CLASES[tipo], [hora, dir, '', posicion, hex, ascii]);
  }

  private textoHora(k: number): string {
    if (this.hora === 'reloj') return horaReloj(this.registro.t[k]);
    if (this.hora === 'delta') return k === 0 ? horaDelta(0) : horaDelta(this.registro.t[k] - this.registro.t[k - 1]);
    return '';
  }

  /** Escribe solo lo que cambió: tocar el texto de la página es lo que más cuesta. */
  private escribir(fila: Fila, clase: string, valores: string[]): void {
    if (fila.el.className !== clase) fila.el.className = clase;
    for (let i = 0; i < valores.length; i++) {
      if (fila.valores[i] !== valores[i]) {
        fila.valores[i] = valores[i];
        fila.partes[i].textContent = valores[i];
      }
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
      this.capa.append(el);
      this.filas.push({ el, partes, valores: ['', '', '', '', '', ''] });
    }
    while (this.filas.length > cuantas) this.filas.pop()!.el.remove();
  }
}
