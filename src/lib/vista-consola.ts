// La consola: solo existen en la página las filas que se ven (unas 30), no las miles del registro.
// Con cada cambio se rellenan esas filas y listo: dibujar cuesta lo mismo con 100 líneas que con un
// millón. El corte de las líneas largas lo hacemos acá (la letra es de ancho fijo), así cada fila de
// pantalla mide siempre lo mismo y se puede saber qué hay en cualquier altura sin medir nada.
//
// Encima de eso: los colores de la terminal, lo buscado resaltado, las líneas que pintan las reglas y,
// si se filtra, solo las líneas con lo buscado (las demás ocupan cero filas en el índice).

import { posiciones, type Busqueda } from './busqueda.ts';
import { filaHex, horaDelta, horaReloj, posicionHex } from './formato.ts';
import { IndiceFilas } from './indice-filas.ts';
import { claseDeEstilo, type Visible } from './limpieza.ts';
import { AVISO, RX, TX, type Registro } from './registro.ts';
import type { Reglas } from './reglas.ts';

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
  marcas: number[] | null;
  color: number;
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
  private readonly indiceTexto: IndiceFilas;
  private readonly indiceHex: IndiceFilas;
  private recortesVistos = -1;
  private descartadasVistas = 0;
  private altoRelleno = -1;
  private scrollPropio = -1;
  private pedido = 0;
  private siguiendo = true;
  private filtrando = false;
  /** La línea elegida con ↑ ↓ en la búsqueda (-1 si ninguna). */
  private actual = -1;
  private readonly observador: ResizeObserver;

  /** Avisa cuando la consola deja de seguir lo último (o vuelve a seguirlo). */
  alCambiarSeguimiento: ((siguiendo: boolean) => void) | null = null;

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
    this.indiceTexto = new IndiceFilas((k) => (oculta(k) ? 0 : Math.max(1, Math.ceil(registro.ancho[k] / this.columnas))));
    this.indiceHex = new IndiceFilas((k) =>
      oculta(k) ? 0 : registro.tipoDe(k) >= AVISO ? 1 : Math.max(1, Math.ceil(registro.largo[k] / this.porFila)),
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

  /** Deja quieta la consola mostrando lo último que llegó (la usa una regla que pausa). */
  pausarAlFinal(): void {
    if (!this.siguiendo) return;
    this.sincronizar();
    const m = this.medidas();
    this.cambiarSeguimiento(false);
    if (this.altoRelleno !== m.altoRelleno) {
      this.altoRelleno = m.altoRelleno;
      this.relleno.style.height = `${m.altoRelleno}px`;
    }
    this.caja.scrollTop = m.maxScroll;
    this.scrollPropio = this.caja.scrollTop;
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
  ponerBusqueda(texto: string): void {
    if (!this.busqueda.poner(texto)) return;
    this.actual = -1;
    this.pedirDibujo();
  }

  ponerFiltro(filtrar: boolean): void {
    if (filtrar === this.filtrando) return;
    const arriba = this.actual >= 0 ? this.actual : this.lineaArriba();
    this.filtrando = filtrar;
    this.indiceTexto.actualizar(0, this.registro.n);
    this.indiceHex.actualizar(0, this.registro.n);
    if (!this.siguiendo) this.irALinea(arriba);
    this.pedirDibujo();
  }

  /** La línea de la coincidencia elegida, o -1. */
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
    this.actual = k;
    this.cambiarSeguimiento(false);
    this.mostrarLinea(k);
    this.pedirDibujo();
    return true;
  }

  // ---------- Medidas y posición ----------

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
      reg.tomarCambios();
      this.indiceTexto.actualizar(0, reg.n);
      this.indiceHex.actualizar(0, reg.n);
      if (arriba >= 0) this.irALinea(quitadas > 0 ? Math.max(0, arriba - quitadas) : 0);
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
    if (this.siguiendo && Math.abs(this.caja.scrollTop - m.maxScroll) >= 1) this.caja.scrollTop = m.maxScroll;
    this.scrollPropio = this.caja.scrollTop;

    const scroll = Math.min(this.caja.scrollTop, m.maxScroll);
    const primera = this.primeraFila(m);
    this.capa.style.transform = `translateY(${m.escalado ? scroll : primera * this.alto}px)`;
    this.asegurarFilas(m.visibles);

    const indice = this.indice;
    let linea = m.total > 0 ? indice.lineaDeFila(primera) : -1;
    let datos: Linea | null = null;
    for (let r = 0; r < m.visibles; r++) {
      const fila = this.filas[r];
      const f = primera + r;
      if (linea < 0 || f >= m.total) {
        this.escribir(fila, 'f vacia', ['', '', '', '', '', '']);
        continue;
      }
      // Las líneas que ocupan cero filas (filtradas) se saltean
      while (indice.inicio(linea + 1) <= f) linea++;
      if (datos?.k !== linea) datos = this.datosDe(linea);
      this.pintar(fila, datos, f - indice.inicio(linea));
    }
  };

  private datosDe(k: number): Linea {
    const reg = this.registro;
    const rx = reg.tipoDe(k) === RX;
    const necesitaTexto = this.modo === 'texto' || !rx || this.reglas.hayColores;
    const vista = necesitaTexto ? reg.visibleDe(k) : null;
    const color = rx && vista && this.reglas.hayColores ? this.reglas.colorDe(vista.texto) : 0;
    let marcas: number[] | null = null;
    if (this.modo === 'texto' && vista && this.busqueda.activa) {
      marcas = posiciones(vista.texto, this.busqueda.consulta);
      if (!marcas.length) marcas = null;
    }
    return { k, vista, marcas, color };
  }

  private pintar(fila: Fila, l: Linea, j: number): void {
    const reg = this.registro;
    const k = l.k;
    const tipo = reg.tipoDe(k);
    const hora = j === 0 && reg.empiezaRenglon(k) ? this.textoHora(k) : '';
    const dir = j === 0 ? (tipo === TX ? '→' : tipo >= AVISO ? '•' : '') : '';
    let clase = CLASES[tipo];
    if (l.color) clase += ` r${l.color}`;
    if (k === this.actual) clase += ' ma';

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
      this.capa.append(el);
      this.filas.push({ el, partes, valores: ['', '', '', '', '', ''] });
    }
    while (this.filas.length > cuantas) this.filas.pop()!.el.remove();
  }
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
