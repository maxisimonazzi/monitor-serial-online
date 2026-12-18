// Lo que el monitor recuerda entre visitas, en el almacenamiento del navegador (no sale de tu compu).
// Todo lo que se lee se revisa: si algo vino roto o de una versión vieja, se usa el valor de siempre.

import { t } from '../idiomas/index.ts';
import { OPCIONES_ARCHIVO, PAUSAS, PEDAZOS, type OpcionesArchivo } from './archivo.ts';
import { SUMAS, type Suma } from './crc.ts';
import type { Fin, Formato } from './envio.ts';
import { PEDIDO_INICIAL, type FuncionPedido, type Pedido } from './modbus.ts';
import { LECTURAS } from './numeros.ts';
import type { Opciones, Senales } from './puerto.ts';
import { COLORES_REGLA, type Regla } from './reglas.ts';
import type { TipoReset } from './reset.ts';
import { LIMITES_ENVIO, type Paso, type Secuencia } from './secuencias.ts';
import { LIMITES_TRAMAS, MODOS_TRAMAS, TRAMAS_INICIALES, type Tramas } from './tramas.ts';
import type { Derecha, Hora, Modo } from './vista-consola.ts';

export type Vista = Modo | 'grafico';
/** Cómo se manda lo que se escribe abajo: un formato, tecla por tecla, o un pedido Modbus armado. */
export type ModoEnvio = Formato | 'teclas' | 'modbus';

export interface Ajustes {
  opciones: Opciones;
  senales: Senales;
  reset: TipoReset;
  vista: Vista;
  hora: Hora;
  fin: Fin;
  envio: ModoEnvio;
  /** La suma de control que se agrega al mandar en hex. */
  suma: Suma;
  /** Mostrar en la consola lo que se manda. */
  eco: boolean;
  /** Si la placa se desenchufa, esperarla y volver a conectar sola. */
  reconectar: boolean;
  /** Cuánto dura el break, en milisegundos. */
  duracionBreak: number;
  /** Cómo se cortan y se leen las tramas. */
  tramas: Tramas;
  /** El último pedido Modbus que se armó abajo. */
  modbus: Pedido;
  /** Cómo se mandan los archivos. */
  archivo: OpcionesArchivo;
}

export interface Comando {
  id: string;
  nombre: string;
  texto: string;
  fin: Fin;
  formato: Formato;
  /** Solo en hex: la suma de control que va al final. */
  suma: Suma;
  /** Cada cuántos milisegundos se repite; 0 si se manda una vez. */
  cada: number;
  /** El id del perfil en el que aparece; sin perfil aparece siempre. */
  perfil?: string;
}

/** Un perfil: cómo se habla con una placa, para volver a eso con un clic. */
export interface Perfil {
  id: string;
  nombre: string;
  opciones: Opciones;
  senales: Senales;
  reset: TipoReset;
  fin: Fin;
  envio: ModoEnvio;
  suma: Suma;
  eco: boolean;
  tramas: Tramas;
}

export const VELOCIDADES = [300, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 74880, 115200, 230400, 250000, 460800, 500000, 921600, 1000000, 2000000];

/** Las duraciones del break que se pueden elegir, en milisegundos. */
export const DURACIONES_BREAK = [10, 50, 100, 250, 500, 1000, 2000];

export const AJUSTES_INICIALES: Ajustes = {
  opciones: { baudios: 115200, datos: 8, paridad: 'none', parada: 1, flujo: 'none' },
  senales: { dtr: true, rts: true },
  reset: 'arduino',
  vista: 'texto',
  hora: 'reloj',
  fin: 'lf',
  envio: 'texto',
  suma: 'ninguna',
  eco: true,
  reconectar: true,
  duracionBreak: 250,
  tramas: TRAMAS_INICIALES,
  modbus: PEDIDO_INICIAL,
  archivo: OPCIONES_ARCHIVO,
};

/** Cuántos puertos se pueden tener abiertos a la vez, cada uno en su pestaña. */
export const MAXIMO_SESIONES = 6;

/** Una pestaña, como queda guardada: sus ajustes y el perfil que se cargó en ella. */
export interface SesionGuardada {
  ajustes: Ajustes;
  perfil: string;
}

export interface Sesiones {
  lista: SesionGuardada[];
  /** Cuál estaba al frente. */
  activa: number;
}

// Los ejemplos salen en el idioma de la página: sus textos son getters, y quien los usa se lleva una copia
export const COMANDOS_DE_EJEMPLO: Comando[] = [
  { id: 'ejemplo-1', get nombre() { return t.ajustes.comandos.pruebaAt; }, texto: 'AT', fin: 'crlf', formato: 'texto', suma: 'ninguna', cada: 0 },
  { id: 'ejemplo-2', get nombre() { return t.ajustes.comandos.ayuda; }, texto: 'help', fin: 'lf', formato: 'texto', suma: 'ninguna', cada: 0 },
  { id: 'ejemplo-3', get nombre() { return t.ajustes.comandos.leerRegistros; }, texto: '01 03 00 00 00 0A', fin: 'nada', formato: 'hex', suma: 'crc16-modbus', cada: 0 },
];

export const SECUENCIAS_DE_EJEMPLO: Secuencia[] = [
  {
    id: 'secuencia-1',
    get nombre() { return t.ajustes.secuencia.nombre; },
    vueltas: 1,
    pasos: [
      { tipo: 'enviar', texto: 'AT', formato: 'texto', fin: 'crlf', suma: 'ninguna' },
      { tipo: 'llega', patron: 'OK', limite: 1000 },
      { tipo: 'enviar', get texto() { return `AT+CWJAP="${t.ajustes.secuencia.red}","${t.ajustes.secuencia.clave}"`; }, formato: 'texto', fin: 'crlf', suma: 'ninguna' },
      { tipo: 'llega', patron: 'WIFI GOT IP', limite: 15000 },
      { tipo: 'llega', patron: 'OK', limite: 2000 },
    ],
  },
];

/**
 * El panic de una ESP32 empieza así («Guru Meditation Error: Core  0 panic'ed…»). La regla de ejemplo decía
 * solo «Guru Meditation» y pausaba también con los textos que lo nombran, como el menú de ayuda de una placa.
 */
const PATRON_PANIC = 'Guru Meditation Error';
const PATRON_PANIC_VIEJO = 'Guru Meditation';

export const REGLAS_DE_EJEMPLO: Regla[] = [
  { id: 'regla-1', activa: true, patron: 'error', color: 'rojo', pausar: false, responder: '', formato: 'texto', fin: 'lf' },
  { id: 'regla-2', activa: true, patron: PATRON_PANIC, color: 'rojo', pausar: true, responder: '', formato: 'texto', fin: 'lf' },
];

const PREFIJO = 'monitor-serie:';
/** La demo (?simular) guarda aparte, para no tocar los ajustes de las placas de verdad. */
const PREFIJO_DEMO = 'monitor-serie-demo:';
const FINES_VALIDOS = ['nada', 'lf', 'cr', 'crlf'] as const;
const FORMATOS_VALIDOS = ['texto', 'escapes', 'hex'] as const;
const MODOS_ENVIO = ['texto', 'escapes', 'hex', 'teclas', 'modbus'] as const;
const DERECHAS: Derecha[] = ['modbus', ...LECTURAS.map((l) => l.valor)];
const SUMAS_VALIDAS = Object.keys(SUMAS) as Suma[];

const uno = <T>(valor: unknown, validos: readonly T[], porDefecto: T): T =>
  validos.includes(valor as T) ? (valor as T) : porDefecto;

const objeto = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' ? (x as Record<string, unknown>) : {});
const booleano = (x: unknown, porDefecto: boolean): boolean => (typeof x === 'boolean' ? x : porDefecto);
const enteroEntre = (x: unknown, min: number, max: number, porDefecto: number): number =>
  typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max ? x : porDefecto;

export function velocidadValida(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 50 && n <= 20_000_000;
}

export function revisarAjustes(x: unknown): Ajustes {
  const a = objeto(x);
  const op = objeto(a.opciones);
  const se = objeto(a.senales);
  const ini = AJUSTES_INICIALES;
  return {
    opciones: {
      baudios: velocidadValida(op.baudios) ? op.baudios : ini.opciones.baudios,
      datos: uno(op.datos, [7, 8] as const, ini.opciones.datos),
      paridad: uno(op.paridad, ['none', 'even', 'odd'] as const, ini.opciones.paridad),
      parada: uno(op.parada, [1, 2] as const, ini.opciones.parada),
      flujo: uno(op.flujo, ['none', 'hardware'] as const, ini.opciones.flujo),
    },
    senales: { dtr: booleano(se.dtr, ini.senales.dtr), rts: booleano(se.rts, ini.senales.rts) },
    reset: uno(a.reset, ['arduino', 'esp32'] as const, ini.reset),
    vista: uno(a.vista, ['texto', 'hex', 'bin', 'grafico'] as const, ini.vista),
    hora: uno(a.hora, ['no', 'reloj', 'delta'] as const, ini.hora),
    fin: uno(a.fin, FINES_VALIDOS, ini.fin),
    envio: uno(a.envio, MODOS_ENVIO, ini.envio),
    suma: uno(a.suma, SUMAS_VALIDAS, ini.suma),
    eco: booleano(a.eco, ini.eco),
    reconectar: booleano(a.reconectar, ini.reconectar),
    duracionBreak: uno(a.duracionBreak, DURACIONES_BREAK, ini.duracionBreak),
    tramas: revisarTramas(a.tramas),
    modbus: revisarPedido(a.modbus),
    archivo: revisarArchivo(a.archivo),
  };
}

function revisarArchivo(x: unknown): OpcionesArchivo {
  const o = objeto(x);
  return {
    pedazo: uno(o.pedazo, PEDAZOS.map((p) => p.valor), OPCIONES_ARCHIVO.pedazo),
    pausa: uno(o.pausa, PAUSAS, OPCIONES_ARCHIVO.pausa),
  };
}

/** El perfil al que pertenece un comando, una secuencia o una regla (solo si es un texto con algo). */
const conPerfil = (x: Record<string, unknown>): { perfil?: string } => (typeof x.perfil === 'string' && x.perfil ? { perfil: x.perfil.slice(0, 80) } : {});

/** Las pestañas guardadas, o null si no hay (la primera vez, o si venían rotas). */
export function revisarSesiones(x: unknown): Sesiones | null {
  const s = objeto(x);
  if (!Array.isArray(s.lista) || !s.lista.length) return null;
  const lista = s.lista.slice(0, MAXIMO_SESIONES).map((g) => {
    const o = objeto(g);
    return { ajustes: revisarAjustes(o.ajustes), perfil: typeof o.perfil === 'string' ? o.perfil : '' };
  });
  return { lista, activa: enteroEntre(s.activa, 0, lista.length - 1, 0) };
}

function revisarTramas(x: unknown): Tramas {
  const t = objeto(x);
  const ini = TRAMAS_INICIALES;
  return {
    modo: uno(t.modo, MODOS_TRAMAS.map((m) => m.valor), ini.modo),
    silencio: enteroEntre(t.silencio, 0, LIMITES_TRAMAS.silencio, ini.silencio),
    largo: enteroEntre(t.largo, 1, LIMITES_TRAMAS.largo, ini.largo),
    leer: uno(t.leer, DERECHAS, ini.leer),
    orden: uno(t.orden, ['le', 'be'] as const, ini.orden),
  };
}

function revisarPedido(x: unknown): Pedido {
  const p = objeto(x);
  const ini = PEDIDO_INICIAL;
  const valores = Array.isArray(p.valores) ? p.valores.filter((v): v is number => Number.isInteger(v) && v >= 0 && v <= 0xffff).slice(0, 123) : [];
  return {
    esclavo: enteroEntre(p.esclavo, 0, 247, ini.esclavo),
    funcion: uno(p.funcion, [3, 4, 6, 16] as FuncionPedido[], ini.funcion),
    desde: enteroEntre(p.desde, 0, 0xffff, ini.desde),
    cantidad: enteroEntre(p.cantidad, 1, 125, ini.cantidad),
    valores: valores.length ? valores : [...ini.valores],
  };
}

/** Repara los ids repetidos o que faltan. */
function conIds<T extends { id: string }>(lista: T[]): T[] {
  const vistos = new Set<string>();
  for (const item of lista) {
    if (!item.id || vistos.has(item.id)) item.id = nuevoId();
    vistos.add(item.id);
  }
  return lista;
}

export function revisarComandos(x: unknown): Comando[] {
  if (!Array.isArray(x)) return COMANDOS_DE_EJEMPLO.map((c) => ({ ...c }));
  const lista: Comando[] = [];
  for (const c of x.map(objeto)) {
    if (typeof c.nombre !== 'string' || typeof c.texto !== 'string') continue;
    lista.push({
      id: typeof c.id === 'string' ? c.id : '',
      nombre: c.nombre.slice(0, 80),
      texto: c.texto.slice(0, 4096),
      fin: uno(c.fin, FINES_VALIDOS, 'lf'),
      formato: uno(c.formato, FORMATOS_VALIDOS, 'texto'),
      suma: uno(c.suma, SUMAS_VALIDAS, 'ninguna'),
      cada: enteroEntre(c.cada, LIMITES_ENVIO.cadaMinimo, LIMITES_ENVIO.ms, 0),
      ...conPerfil(c),
    });
  }
  return conIds(lista);
}

function revisarPaso(x: unknown): Paso | null {
  const p = objeto(x);
  if (p.tipo === 'enviar' && typeof p.texto === 'string') {
    return {
      tipo: 'enviar',
      texto: p.texto.slice(0, 4096),
      formato: uno(p.formato, FORMATOS_VALIDOS, 'texto'),
      fin: uno(p.fin, FINES_VALIDOS, 'lf'),
      suma: uno(p.suma, SUMAS_VALIDAS, 'ninguna'),
    };
  }
  if (p.tipo === 'esperar') return { tipo: 'esperar', ms: enteroEntre(p.ms, 1, LIMITES_ENVIO.ms, 1000) };
  if (p.tipo === 'llega' && typeof p.patron === 'string') {
    return { tipo: 'llega', patron: p.patron.slice(0, 500), limite: enteroEntre(p.limite, 0, LIMITES_ENVIO.ms, 2000) };
  }
  return null;
}

export function revisarSecuencias(x: unknown): Secuencia[] {
  if (!Array.isArray(x)) return structuredClone(SECUENCIAS_DE_EJEMPLO);
  const lista: Secuencia[] = [];
  for (const s of x.map(objeto)) {
    if (typeof s.nombre !== 'string' || !Array.isArray(s.pasos)) continue;
    lista.push({
      id: typeof s.id === 'string' ? s.id : '',
      nombre: s.nombre.slice(0, 80),
      pasos: s.pasos
        .slice(0, LIMITES_ENVIO.pasos)
        .map(revisarPaso)
        .filter((p): p is Paso => p !== null),
      vueltas: enteroEntre(s.vueltas, 0, LIMITES_ENVIO.vueltas, 1),
      ...conPerfil(s),
    });
  }
  return conIds(lista);
}

export function revisarReglas(x: unknown): Regla[] {
  if (!Array.isArray(x)) return REGLAS_DE_EJEMPLO.map((r) => ({ ...r }));
  const lista: Regla[] = [];
  for (const r of x.map(objeto)) {
    if (typeof r.patron !== 'string') continue;
    // La regla de ejemplo del panic, si quedó como venía, pasa a la de ahora
    const patron = r.id === 'regla-2' && r.patron === PATRON_PANIC_VIEJO ? PATRON_PANIC : r.patron;
    lista.push({
      id: typeof r.id === 'string' ? r.id : '',
      activa: booleano(r.activa, true),
      patron: patron.slice(0, 500),
      color: uno(r.color, ['', ...(Object.keys(COLORES_REGLA) as (keyof typeof COLORES_REGLA)[])], ''),
      pausar: booleano(r.pausar, false),
      responder: typeof r.responder === 'string' ? r.responder.slice(0, 4096) : '',
      formato: uno(r.formato, FORMATOS_VALIDOS, 'texto'),
      fin: uno(r.fin, FINES_VALIDOS, 'lf'),
      ...conPerfil(r),
    });
  }
  return conIds(lista);
}

export function revisarPerfiles(x: unknown): Perfil[] {
  if (!Array.isArray(x)) return [];
  const lista: Perfil[] = [];
  for (const p of x.map(objeto)) {
    if (typeof p.nombre !== 'string' || !p.nombre.trim()) continue;
    // Los campos del perfil son los mismos que los de los ajustes: se revisan igual
    const a = revisarAjustes(p);
    lista.push({
      id: typeof p.id === 'string' ? p.id : '',
      nombre: p.nombre.slice(0, 80),
      opciones: a.opciones,
      senales: a.senales,
      reset: a.reset,
      fin: a.fin,
      envio: a.envio,
      suma: a.suma,
      eco: a.eco,
      tramas: a.tramas,
    });
  }
  return conIds(lista);
}

export function revisarHistorial(x: unknown): string[] {
  return Array.isArray(x) ? x.filter((t): t is string => typeof t === 'string').slice(-100) : [];
}

/** Lo de los ajustes que guarda un perfil. */
export function perfilDe(a: Ajustes, nombre: string, id = nuevoId()): Perfil {
  return {
    id,
    nombre,
    opciones: { ...a.opciones },
    senales: { ...a.senales },
    reset: a.reset,
    fin: a.fin,
    envio: a.envio,
    suma: a.suma,
    eco: a.eco,
    tramas: { ...a.tramas },
  };
}

/** El perfil coincide con cómo está todo ahora. */
export function perfilEnUso(p: Perfil, a: Ajustes): boolean {
  const { id: _id, nombre: _nombre, ...resto } = p;
  const { id: _i, nombre: _n, ...actual } = perfilDe(a, '');
  return JSON.stringify(resto) === JSON.stringify(actual);
}

export function nuevoId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function prefijo(): string {
  return typeof location !== 'undefined' && new URLSearchParams(location.search).has('simular') ? PREFIJO_DEMO : PREFIJO;
}

export function leer<T>(clave: string, revisar: (x: unknown) => T): T {
  let crudo: unknown = undefined;
  try {
    const texto = localStorage.getItem(prefijo() + clave);
    if (texto !== null) crudo = JSON.parse(texto);
  } catch {
    // almacenamiento bloqueado o dato roto: se usa el valor de siempre
  }
  return revisar(crudo);
}

export function guardar(clave: string, valor: unknown): void {
  try {
    localStorage.setItem(prefijo() + clave, JSON.stringify(valor));
  } catch {
    // sin lugar o bloqueado: el monitor anda igual, solo que no recuerda
  }
}
