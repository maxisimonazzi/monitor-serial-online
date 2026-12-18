// Grabar en un archivo todo lo que pasa, mientras pasa (Chrome y Edge: File System Access).
//
// El navegador escribe en una copia y recién la pasa al archivo cuando se cierra. Para que lo grabado
// quede a salvo aunque se cierre la pestaña de golpe, cada tanto se cierra el archivo y se vuelve a
// abrir para seguir al final. Con archivos grandes eso cuesta más, así que se hace más espaciado.

import { t } from '../idiomas/index.ts';
import { lineaParaExportar } from './exportar.ts';
import { CORTADA, CR_SOLO, type Registro } from './registro.ts';

const codificador = new TextEncoder();

export function puedeGrabar(): boolean {
  return typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function';
}

export class Grabador {
  activo = false;
  nombre = '';
  /** Bytes escritos en el archivo. */
  bytes = 0;
  /** Cuándo quedó a salvo lo último (hora de performance.now). */
  guardadoEn = 0;
  /** Se llama si la grabación se corta sola (permiso quitado, disco lleno…). */
  alFallar: ((mensaje: string) => void) | null = null;
  /** El CR solo vuelve al principio: cada renglón se graba como quedó escrito. */
  terminal = false;

  private readonly registro: Registro;
  private archivo: FileSystemFileHandle | null = null;
  private escritor: FileSystemWritableFileStream | null = null;
  /** Número de la próxima línea a escribir, contando las descartadas. */
  private siguiente = 0;
  /** Lo tomado del registro que todavía no se escribió: así el orden se respeta aunque se limpie la consola. */
  private pendiente = '';
  /** El archivo termina a mitad de una línea. */
  private mitad = false;
  private sinGuardar = 0;
  private reloj = 0;
  private cola: Promise<void> = Promise.resolve();

  constructor(registro: Registro) {
    this.registro = registro;
  }

  /** Pide el archivo y empieza: escribe lo que ya está en la consola y después lo que llegue. */
  async empezar(nombreSugerido: string, encabezado: string): Promise<boolean> {
    if (this.activo || !puedeGrabar()) return false;
    let archivo: FileSystemFileHandle;
    try {
      archivo = await window.showSaveFilePicker!({
        suggestedName: nombreSugerido,
        types: [{ description: t.grabador.tipoTexto, accept: { 'text/plain': ['.txt', '.log'] } }],
      });
    } catch {
      return false; // cerró el selector sin elegir
    }
    this.archivo = archivo;
    this.escritor = await archivo.createWritable();
    this.nombre = archivo.name;
    this.bytes = 0;
    this.sinGuardar = 0;
    this.pendiente = '';
    this.mitad = false;
    this.siguiente = this.registro.descartadas;
    this.activo = true;
    this.guardadoEn = performance.now();
    await this.escribir(`${encabezado}\n`);
    this.reloj = window.setInterval(() => this.enCola(() => this.volcar(false)), 500);
    return true;
  }

  /** Escribe lo que falta (también la línea que no terminó) y cierra el archivo. */
  parar(): Promise<void> {
    if (!this.activo) return this.cola;
    clearInterval(this.reloj);
    return this.enCola(async () => {
      await this.volcar(true);
      await this.escritor?.close();
      this.cerrado();
    });
  }

  /**
   * Hay que llamarlo justo antes de limpiar el registro: toma lo que falta grabar (lo escribe en la
   * próxima vuelta) y sigue desde el principio del registro vacío.
   */
  alLimpiar(): void {
    if (!this.activo) return;
    this.juntar(true);
    this.pendiente += `${this.mitad ? '\n' : ''}• ${t.grabador.seLimpio}\n`;
    this.mitad = false;
    this.siguiente = 0;
  }

  private enCola(tarea: () => Promise<void>): Promise<void> {
    this.cola = this.cola.then(tarea).catch((e) => this.fallo(e));
    return this.cola;
  }

  /** Pasa a `pendiente` las líneas del registro que faltan. Con `todo`, también la que sigue llegando. */
  private juntar(todo: boolean): void {
    const reg = this.registro;
    let desde = this.siguiente - reg.descartadas;
    let texto = '';
    if (desde < 0) {
      texto += `${this.mitad ? '\n' : ''}• ${t.grabador.lineasPerdidas(-desde, String(-desde))}\n`;
      desde = 0;
    }
    // Solo líneas terminadas: la que sigue llegando, y una cortada que todavía no tiene su continuación, esperan.
    // Con el CR que vuelve, también la que terminó en un CR solo: la próxima puede escribirle encima.
    let hasta = reg.lineaAbierta >= 0 ? reg.lineaAbierta : reg.n;
    const espera = CORTADA | (this.terminal ? CR_SOLO : 0);
    if (!todo && hasta > 0 && hasta === reg.n && reg.tipo[hasta - 1] & espera) hasta--;
    if (todo) hasta = reg.n;
    for (let k = desde; k < hasta; k++) texto += lineaParaExportar(reg, k, 'reloj', this.terminal);
    this.siguiente = reg.descartadas + Math.max(desde, hasta);
    if (texto) {
      this.pendiente += texto;
      this.mitad = !texto.endsWith('\n');
    }
  }

  private async volcar(todo: boolean): Promise<void> {
    if (!this.activo || !this.escritor) return;
    this.juntar(todo);
    if (todo && this.mitad) {
      this.pendiente += '\n';
      this.mitad = false;
    }
    if (this.pendiente) {
      const texto = this.pendiente;
      this.pendiente = '';
      await this.escribir(texto);
    }

    // Cada 5 segundos (o más espaciado si el archivo es grande) se cierra para que quede a salvo
    const espera = this.bytes < 20e6 ? 5000 : this.bytes < 200e6 ? 30_000 : 120_000;
    if (!todo && this.sinGuardar > 0 && performance.now() - this.guardadoEn >= espera) await this.asegurar();
  }

  private async escribir(texto: string): Promise<void> {
    const bytes = codificador.encode(texto);
    await this.escritor!.write(bytes);
    this.bytes += bytes.length;
    this.sinGuardar += bytes.length;
  }

  /** Cierra (el navegador pasa la copia al archivo) y vuelve a abrir para seguir al final. */
  private async asegurar(): Promise<void> {
    await this.escritor!.close();
    this.escritor = await this.archivo!.createWritable({ keepExistingData: true });
    await this.escritor.seek(this.bytes);
    this.sinGuardar = 0;
    this.guardadoEn = performance.now();
  }

  private cerrado(): void {
    this.activo = false;
    this.escritor = null;
    this.archivo = null;
    this.pendiente = '';
    this.sinGuardar = 0;
    this.guardadoEn = performance.now();
  }

  private fallo(e: unknown): void {
    if (!this.activo) return;
    clearInterval(this.reloj);
    void this.escritor?.close().catch(() => {});
    this.cerrado();
    this.alFallar?.(t.grabador.seCorto((e as Error)?.message ?? t.grabador.errorDesconocido));
  }
}
