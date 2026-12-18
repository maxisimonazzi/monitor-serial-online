// Lo que se manda solo: un comando que se repite cada tanto, y las secuencias, una lista de pasos
// (mandar, esperar un tiempo, esperar que llegue algo) que se hacen en orden, como un guion corto para
// probar una placa:
//
//   Enviar AT · Esperar que llegue OK · Enviar AT+CWJAP="red","clave" · Esperar que llegue WIFI GOT IP
//
// No sabe nada del puerto ni de la página: recibe con qué mandar y un reloj. Así se prueba con un
// reloj de mentira.

import { t } from '../idiomas/index.ts';
import type { Suma } from './crc.ts';
import { prepararEnvio, type Fin, type Formato } from './envio.ts';
import { duracion, entero } from './formato.ts';
import { textoVisible } from './limpieza.ts';
import { compilarPatron, type Prueba } from './reglas.ts';
import type { Reloj } from './reloj.ts';

export type Paso =
  | { tipo: 'enviar'; texto: string; formato: Formato; fin: Fin; suma: Suma }
  | { tipo: 'esperar'; ms: number }
  /** Espera que llegue una línea con el patrón (texto o /expresión/). `limite` en ms; 0 es sin límite. */
  | { tipo: 'llega'; patron: string; limite: number };

export type TipoPaso = Paso['tipo'];

export interface Secuencia {
  id: string;
  nombre: string;
  pasos: Paso[];
  /** Cuántas vueltas da; 0 es sin fin, hasta que se pare. */
  vueltas: number;
  /** El id del perfil en el que aparece; sin perfil aparece siempre. */
  perfil?: string;
}

export const LIMITES_ENVIO = {
  pasos: 50,
  /** Una espera, un tiempo límite o el período de un envío periódico: hasta una hora. */
  ms: 3_600_000,
  vueltas: 1_000_000,
  /** El envío periódico más rápido. */
  cadaMinimo: 10,
};

/** Una secuencia sin esperas que da vueltas sin fin no puede tapar el puerto: entre vueltas pasa al menos esto. */
const PAUSA_ENTRE_VUELTAS = 10;

const enRango = (n: unknown, min: number, max: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max;

/** Qué tiene mal un paso, o '' si está bien. */
export function problemaDePaso(p: Paso): string {
  const problemas = t.secuencias.problemas;
  switch (p.tipo) {
    case 'enviar':
      if (p.formato === 'hex') return p.texto.trim() ? (prepararEnvio(p.texto, p.fin, 'hex').error ?? '') : problemas.faltanBytes;
      return p.texto === '' && p.fin === 'nada' ? problemas.faltaQueMandar : '';
    case 'esperar':
      return enRango(p.ms, 1, LIMITES_ENVIO.ms) ? '' : problemas.tiempo(entero(LIMITES_ENVIO.ms));
    case 'llega':
      if (!p.patron) return problemas.faltaQueLlega;
      return compilarPatron(p.patron).error ?? (enRango(p.limite, 0, LIMITES_ENVIO.ms) ? '' : problemas.limite(entero(LIMITES_ENVIO.ms)));
  }
}

/** Qué tiene mal una secuencia, o '' si se puede correr. */
export function problemaDeSecuencia(s: Pick<Secuencia, 'pasos' | 'vueltas'>): string {
  const problemas = t.secuencias.problemas;
  if (!s.pasos.length) return problemas.sinPasos;
  if (s.pasos.length > LIMITES_ENVIO.pasos) return problemas.muchosPasos(LIMITES_ENVIO.pasos);
  for (let i = 0; i < s.pasos.length; i++) {
    const problema = problemaDePaso(s.pasos[i]);
    if (problema) return problemas.enPaso(i + 1, problema);
  }
  return enRango(s.vueltas, 0, LIMITES_ENVIO.vueltas) ? '' : problemas.vueltas(entero(LIMITES_ENVIO.vueltas));
}

/** Para la lista: "4 pasos · 3 vueltas". */
export function resumenSecuencia(s: Secuencia): string {
  const resumen = t.secuencias.resumen;
  const partes = [resumen.pasos(s.pasos.length)];
  if (s.vueltas === 0) partes.push(resumen.sinFin);
  else if (s.vueltas > 1) partes.push(resumen.vueltas(entero(s.vueltas)));
  return partes.join(' · ');
}

/**
 * Lo que llegó desde el último envío de una secuencia, cortado en líneas, para buscar lo que se espera.
 * Lo que ya encontró una espera se descarta junto con lo anterior: la próxima espera mira lo que vino
 * después. La línea que todavía no terminó también cuenta: los prompts ("> ", ">>> ") no traen fin.
 */
export class Escucha {
  static readonly MAX_LINEAS = 200;
  static readonly MAX_LINEA = 4096;
  private lineas: string[] = [];
  /** Cuántas de las líneas guardadas ya se compararon con `buscada`. */
  private revisadas = 0;
  private buscada: Prueba | null = null;
  private actual = new Uint8Array(Escucha.MAX_LINEA);
  private largo = 0;
  private crAntes = false;

  vaciar(): void {
    this.lineas = [];
    this.revisadas = 0;
    this.largo = 0;
    this.crAntes = false;
  }

  sumar(bytes: Uint8Array): void {
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      if (b === 0x0a || b === 0x0d) {
        // CR LF corta una sola vez, aunque llegue partido en dos pedazos
        const parDeCr = b === 0x0a && this.crAntes;
        this.crAntes = b === 0x0d;
        if (!parDeCr) this.cerrarLinea();
        continue;
      }
      this.crAntes = false;
      if (this.largo === Escucha.MAX_LINEA) this.cerrarLinea();
      this.actual[this.largo++] = b;
    }
  }

  /** Si ya llegó una línea que pasa la prueba, la descarta con todo lo anterior y devuelve true. */
  buscar(prueba: Prueba): boolean {
    // Con otra prueba, las líneas guardadas se vuelven a mirar
    if (prueba !== this.buscada) {
      this.buscada = prueba;
      this.revisadas = 0;
    }
    for (let i = this.revisadas; i < this.lineas.length; i++) {
      if (!prueba(this.lineas[i])) continue;
      this.lineas.splice(0, i + 1);
      this.revisadas = 0;
      return true;
    }
    this.revisadas = this.lineas.length;
    if (this.largo && prueba(textoVisible(this.actual.subarray(0, this.largo)))) {
      this.lineas = [];
      this.revisadas = 0;
      this.largo = 0;
      return true;
    }
    return false;
  }

  private cerrarLinea(): void {
    this.lineas.push(textoVisible(this.actual.subarray(0, this.largo)));
    this.largo = 0;
    const sobran = this.lineas.length - Escucha.MAX_LINEAS;
    if (sobran > 0) {
      this.lineas.splice(0, sobran);
      this.revisadas = Math.max(0, this.revisadas - sobran);
    }
  }
}

export type Final = { como: 'termino' } | { como: 'parada'; motivo?: string } | { como: 'fallo'; motivo: string };

export interface Entorno {
  reloj: Reloj;
  /** Manda los bytes. Devuelve false si no se pudo (por ejemplo, se cerró el puerto). */
  enviar(bytes: Uint8Array): Promise<boolean>;
}

/** Algo que se está mandando solo: un comando que se repite o una secuencia. */
export interface Tarea {
  readonly id: string;
  readonly nombre: string;
  final: Final | null;
  alTerminar: ((final: Final) => void) | null;
  empezar(): void;
  parar(motivo?: string): void;
  /** Lo que llegó de la placa, tal cual. */
  recibir(bytes: Uint8Array): void;
  /** Cómo va, para la lista: "paso 2 de 4 · esperando «OK»". */
  readonly detalle: string;
  /** Cómo empezó y cómo terminó, para la consola. */
  readonly inicio: string;
  textoFinal(final: Final): string;
}

/** Una secuencia corriendo: hace los pasos en orden y espera donde corresponde. */
export class Corrida implements Tarea {
  readonly id: string;
  readonly nombre: string;
  final: Final | null = null;
  alTerminar: ((final: Final) => void) | null = null;
  /** El paso en curso (desde 0) y la vuelta (desde 1). */
  paso = 0;
  vuelta = 1;
  private readonly pasos: Paso[];
  private readonly vueltas: number;
  private readonly entorno: Entorno;
  private readonly escucha = new Escucha();
  private prueba: Prueba | null = null;
  private cancelar: (() => void) | null = null;
  private inicioVuelta = 0;
  private empezo = 0;

  constructor(s: Secuencia, entorno: Entorno) {
    this.id = s.id;
    this.nombre = s.nombre;
    this.pasos = s.pasos.map((p) => ({ ...p }));
    this.vueltas = s.vueltas;
    this.entorno = entorno;
  }

  get inicio(): string {
    return t.secuencias.corrida.empieza(this.nombre);
  }

  empezar(): void {
    this.empezo = this.inicioVuelta = this.entorno.reloj.ahora();
    void this.seguir();
  }

  parar(motivo?: string): void {
    this.terminar({ como: 'parada', motivo });
  }

  recibir(bytes: Uint8Array): void {
    if (this.final) return;
    this.escucha.sumar(bytes);
    if (this.prueba && this.escucha.buscar(this.prueba)) {
      this.prueba = null;
      this.cancelarEspera();
      this.paso++;
      void this.seguir();
    }
  }

  get detalle(): string {
    const corrida = t.secuencias.corrida;
    const partes = [corrida.paso(Math.min(this.paso + 1, this.pasos.length), this.pasos.length)];
    if (this.vueltas !== 1) partes.push(corrida.vuelta(entero(this.vuelta), this.vueltas ? entero(this.vueltas) : ''));
    const p = this.pasos[this.paso];
    if (p?.tipo === 'llega' && this.prueba) partes.push(corrida.esperandoQueLlegue(p.patron));
    else if (p?.tipo === 'esperar') partes.push(corrida.esperando(duracion(p.ms)));
    return partes.join(' · ');
  }

  textoFinal(final: Final): string {
    const corrida = t.secuencias.corrida;
    if (final.como === 'termino') {
      return corrida.termino(this.nombre, duracion(this.entorno.reloj.ahora() - this.empezo), this.vueltas > 1 ? entero(this.vueltas) : '');
    }
    const donde = corrida.donde(Math.min(this.paso + 1, this.pasos.length), this.vueltas !== 1 ? entero(this.vuelta) : '');
    if (final.como === 'parada') return corrida.parada(this.nombre, donde, final.motivo ?? '');
    return corrida.frenada(this.nombre, donde, final.motivo);
  }

  /** Hace los pasos que siguen, hasta uno que tenga que esperar. */
  private async seguir(): Promise<void> {
    const reloj = this.entorno.reloj;
    while (!this.final) {
      if (this.paso >= this.pasos.length) {
        if (this.vueltas > 0 && this.vuelta >= this.vueltas) {
          this.terminar({ como: 'termino' });
          return;
        }
        const falta = PAUSA_ENTRE_VUELTAS - (reloj.ahora() - this.inicioVuelta);
        if (falta > 0) {
          this.esperarYSeguir(falta, false);
          return;
        }
        this.nuevaVuelta();
      }

      const p = this.pasos[this.paso];
      if (p.tipo === 'enviar') {
        const envio = prepararEnvio(p.texto, p.fin, p.formato, p.suma);
        if (!envio.bytes) {
          this.terminar({ como: 'fallo', motivo: t.secuencias.corrida.malEscrito(envio.error) });
          return;
        }
        // Lo que se espera después cuenta desde acá: la respuesta puede llegar antes de que termine de salir
        this.escucha.vaciar();
        if (envio.bytes.length) {
          const salio = await this.entorno.enviar(envio.bytes);
          if (this.final) return;
          if (!salio) {
            this.terminar({ como: 'fallo', motivo: t.secuencias.noSePudoEnviar });
            return;
          }
        }
        this.paso++;
      } else if (p.tipo === 'esperar') {
        this.esperarYSeguir(p.ms, true);
        return;
      } else {
        const { prueba, error } = compilarPatron(p.patron);
        if (!prueba) {
          this.terminar({ como: 'fallo', motivo: error });
          return;
        }
        if (this.escucha.buscar(prueba)) {
          this.paso++;
          continue;
        }
        this.prueba = prueba;
        if (p.limite > 0) {
          this.cancelar = reloj.despues(p.limite, () => {
            this.cancelar = null;
            this.terminar({ como: 'fallo', motivo: t.secuencias.corrida.noLlego(p.patron, duracion(p.limite)) });
          });
        }
        return;
      }
    }
  }

  /** Espera y sigue; con `pasoCumplido` pasa al paso siguiente (si no, es la pausa entre vueltas). */
  private esperarYSeguir(ms: number, pasoCumplido: boolean): void {
    this.cancelar = this.entorno.reloj.despues(ms, () => {
      this.cancelar = null;
      if (pasoCumplido) this.paso++;
      else this.nuevaVuelta();
      void this.seguir();
    });
  }

  private nuevaVuelta(): void {
    this.vuelta++;
    this.paso = 0;
    this.inicioVuelta = this.entorno.reloj.ahora();
  }

  private cancelarEspera(): void {
    this.cancelar?.();
    this.cancelar = null;
  }

  private terminar(final: Final): void {
    if (this.final) return;
    this.final = final;
    this.prueba = null;
    this.cancelarEspera();
    this.escucha.vaciar();
    this.alTerminar?.(final);
  }
}

/**
 * Un comando que se manda cada tanto, a ritmo fijo: si el puerto todavía no terminó de mandar el
 * anterior (va lento, o el control de flujo lo frena), esa vez se saltea y se cuenta, en lugar de
 * amontonar envíos. Si se atrasa, no se pone al día de a ráfagas.
 */
export class Repeticion implements Tarea {
  readonly id: string;
  readonly nombre: string;
  final: Final | null = null;
  alTerminar: ((final: Final) => void) | null = null;
  enviados = 0;
  salteados = 0;
  private readonly bytes: Uint8Array;
  private readonly cada: number;
  private readonly entorno: Entorno;
  private planeado = 0;
  private enVuelo = false;
  private cancelar: (() => void) | null = null;

  constructor(comando: { id: string; nombre: string }, bytes: Uint8Array, cada: number, entorno: Entorno) {
    this.id = comando.id;
    this.nombre = comando.nombre;
    this.bytes = bytes;
    this.cada = Math.max(LIMITES_ENVIO.cadaMinimo, cada);
    this.entorno = entorno;
  }

  get inicio(): string {
    return t.secuencias.repeticion.empieza(this.nombre, duracion(this.cada));
  }

  empezar(): void {
    this.planeado = this.entorno.reloj.ahora();
    this.tic();
  }

  parar(motivo?: string): void {
    this.terminar({ como: 'parada', motivo });
  }

  recibir(): void {
    // lo que llega no cambia nada
  }

  get detalle(): string {
    const repeticion = t.secuencias.repeticion;
    const partes = [repeticion.cada(duracion(this.cada)), repeticion.veces(this.enviados, entero(this.enviados))];
    if (this.salteados) partes.push(repeticion.noSalieron(this.salteados, entero(this.salteados)));
    return partes.join(' · ');
  }

  textoFinal(final: Final): string {
    const repeticion = t.secuencias.repeticion;
    if (final.como === 'fallo') return repeticion.frenada(this.nombre, this.enviados, entero(this.enviados), final.motivo);
    const noSalieron = this.salteados ? repeticion.noSalieron(this.salteados, entero(this.salteados)) : '';
    return repeticion.parada(this.nombre, this.enviados, entero(this.enviados), noSalieron, final.como === 'parada' && final.motivo ? final.motivo : '');
  }

  private tic = (): void => {
    this.cancelar = null;
    if (this.final) return;
    if (this.enVuelo) this.salteados++;
    else {
      this.enVuelo = true;
      this.enviados++;
      void this.entorno.enviar(this.bytes).then((salio) => {
        this.enVuelo = false;
        if (!salio) this.terminar({ como: 'fallo', motivo: t.secuencias.noSePudoEnviar });
      });
    }
    const ahora = this.entorno.reloj.ahora();
    this.planeado += this.cada;
    if (this.planeado < ahora) this.planeado = ahora;
    this.cancelar = this.entorno.reloj.despues(this.planeado - ahora, this.tic);
  };

  private terminar(final: Final): void {
    if (this.final) return;
    this.final = final;
    this.cancelar?.();
    this.cancelar = null;
    this.alTerminar?.(final);
  }
}
