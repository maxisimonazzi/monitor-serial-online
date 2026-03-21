// La consola: solo existen en la página las filas que se ven (unas 30), no las miles del registro.
// Con cada cambio se rellenan esas filas y listo: dibujar cuesta lo mismo con 100 líneas que con un
// millón. El corte de las líneas largas lo hacemos acá (la letra es de ancho fijo), así cada fila de
// pantalla mide siempre lo mismo y se puede saber qué hay en cualquier altura sin medir nada.
//
// Encima de eso: los colores de la terminal.

import { filaHex, horaDelta, horaReloj, posicionHex } from './formato.ts';
import { IndiceFilas } from './indice-filas.ts';
import { claseDeEstilo, type Visible } from './limpieza.ts';
import { AVISO, RX, TX, type Registro } from './registro.ts';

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

interface Segmento {
  desde: number;
  hasta: number;
  clase: string;
}

/** Lo que hace falta de una línea para pintar sus filas. */
interface Linea {
  k: number;
  vista: Visible | null;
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
    let datos: Linea | null = null;
    for (let r = 0; r < m.visibles; r++) {
      const fila = this.filas[r];
      if (linea < 0 || linea >= this.registro.n) {
        this.escribir(fila, 'f vacia', ['', '', '', '', '', '']);
        continue;
      }
      if (datos?.k !== linea) datos = this.datosDe(linea);
      this.pintar(fila, datos, dentro);
      dentro++;
      if (primera + r + 1 >= indice.inicio(linea + 1)) {
        linea++;
        dentro = 0;
      }
    }
  };

  private datosDe(k: number): Linea {
    const reg = this.registro;
    const rx = reg.tipoDe(k) === RX;
    const necesitaTexto = this.modo === 'texto' || !rx;
    const vista = necesitaTexto ? reg.visibleDe(k) : null;
    return { k, vista };
  }

  private pintar(fila: Fila, l: Linea, j: number): void {
    const reg = this.registro;
    const k = l.k;
    const tipo = reg.tipoDe(k);
    const hora = j === 0 && reg.empiezaRenglon(k) ? this.textoHora(k) : '';
    const dir = j === 0 ? (tipo === TX ? '→' : tipo >= AVISO ? '•' : '') : '';
    const clase = CLASES[tipo];

    if (this.modo === 'texto') {
      const texto = l.vista!.texto;
      const c = this.columnas;
      const a = j * c;
      const b = Math.min(texto.length, a + c);
      const segmentos = segmentar(a, b, l.vista!.tramos);
      this.escribir(fila, clase, [hora, dir, texto.slice(a, b), '', '', ''], segmentos);
      return;
    }
    if (tipo >= AVISO) {
      this.escribir(fila, clase, [hora, dir, l.vista!.texto, '', '', '']);
      return;
    }
    const bytes = reg.bytesDe(k).subarray(j * this.porFila, (j + 1) * this.porFila);
    const { hex, ascii } = filaHex(bytes, this.porFila);
    const posicion =
      tipo === RX ? posicionHex(reg.rxDescartados + reg.inicio[k] + j * this.porFila) : j === 0 ? 'enviado' : '';
    this.escribir(fila, clase, [hora, dir, '', posicion, hex, ascii]);
  }

  private textoHora(k: number): string {
    if (this.hora === 'reloj') return horaReloj(this.registro.t[k]);
    if (this.hora === 'delta') return k === 0 ? horaDelta(0) : horaDelta(this.registro.t[k] - this.registro.t[k - 1]);
    return '';
  }

  /** Escribe solo lo que cambió: tocar el texto de la página es lo que más cuesta. */
  private escribir(fila: Fila, clase: string, valores: string[], segmentos: Segmento[] | null = null): void {
    if (fila.el.className !== clase) fila.el.className = clase;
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

  /** El texto de la fila en pedazos con su clase (los colores de la terminal). */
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
      this.capa.append(el);
      this.filas.push({ el, partes, valores: ['', '', '', '', '', ''] });
    }
    while (this.filas.length > cuantas) this.filas.pop()!.el.remove();
  }
}

/**
 * Parte el pedazo [a, b) de una línea según sus tramos de color (de a tres: desde, hasta, estilo).
 * Devuelve los segmentos relativos al pedazo, o null si va sin color.
 */
export function segmentar(a: number, b: number, tramos: number[] | null): Segmento[] | null {
  if (!tramos) return null;
  const cortes = [a, b];
  for (let i = 0; i < tramos.length; i += 3) {
    if (tramos[i + 1] <= a || tramos[i] >= b) continue;
    cortes.push(Math.max(a, tramos[i]), Math.min(b, tramos[i + 1]));
  }
  cortes.sort((x, y) => x - y);
  const segmentos: Segmento[] = [];
  let alguna = false;
  for (let i = 0; i + 1 < cortes.length; i++) {
    const p = cortes[i];
    const q = cortes[i + 1];
    if (p >= q) continue;
    let clase = '';
    for (let t = 0; t < tramos.length; t += 3) {
      if (tramos[t] <= p && p < tramos[t + 1]) {
        clase = claseDeEstilo(tramos[t + 2]);
        break;
      }
    }
    if (clase) alguna = true;
    const ultimo = segmentos[segmentos.length - 1];
    if (ultimo && ultimo.clase === clase) ultimo.hasta = q - a;
    else segmentos.push({ desde: p - a, hasta: q - a, clase });
  }
  return alguna ? segmentos : null;
}
