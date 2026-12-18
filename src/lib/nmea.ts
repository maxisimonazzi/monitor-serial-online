// NMEA 0183, lo que mandan los GPS: frases de texto como
//   $GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,*47
// Cada una empieza con $ (o con ! las de AIS), dice quién la manda (GP es GPS, GN varios sistemas a la
// vez) y qué es (GGA la posición, RMC lo mínimo recomendado), y termina con * y el XOR de lo de adentro,
// en hex. Acá se revisa ese checksum, se ubica el tipo para resaltarlo y se leen GGA y RMC para la tabla.

import { formatoNumero, t } from '../idiomas/index.ts';

export interface Sentencia {
  /** Dónde termina la dirección ($GPGGA), para resaltarla. */
  finDireccion: number;
  /** Quién la manda (GP, GN, GL…); vacío en las de un fabricante ($PUBX, $PMTK…). */
  talker: string;
  /** Qué es: GGA, RMC… En las de un fabricante, la dirección entera. */
  tipo: string;
  /** Dónde está el asterisco del checksum; -1 si no trae. */
  estrella: number;
  /** Si el checksum está bien; null si no trae. */
  bien: boolean | null;
  /** El checksum que tendría que tener, en hex. */
  esperado: string;
  /** Los campos que siguen a la dirección, sin el checksum. */
  campos: string[];
}

const hex2 = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');

/** Revisa una línea: null si no es una sentencia NMEA. */
export function revisarSentencia(texto: string): Sentencia | null {
  if (texto.length < 6 || (texto[0] !== '$' && texto[0] !== '!')) return null;
  const estrella = texto.lastIndexOf('*');
  const coma = texto.indexOf(',');
  const finDireccion = coma > 0 && (estrella < 0 || coma < estrella) ? coma : estrella > 0 ? estrella : texto.length;
  const direccion = texto.slice(1, finDireccion);
  if (!/^[A-Z][A-Z0-9]{2,9}$/.test(direccion)) return null;
  const propia = direccion[0] === 'P';
  let suma = 0;
  const hasta = estrella > 0 ? estrella : texto.length;
  for (let i = 1; i < hasta; i++) suma ^= texto.charCodeAt(i) & 0xff;
  let bien: boolean | null = null;
  if (estrella > 0) {
    const resto = texto.slice(estrella + 1).trimEnd();
    bien = /^[0-9A-Fa-f]{2}$/.test(resto) && parseInt(resto, 16) === suma;
  }
  return {
    finDireccion,
    talker: propia ? '' : direccion.slice(0, 2),
    tipo: propia ? direccion : direccion.slice(2),
    estrella,
    bien,
    esperado: hex2(suma),
    campos: finDireccion < hasta ? texto.slice(finDireccion + 1, hasta).split(',') : [],
  };
}

/** "4807.038" y "N" a grados con signo: 48 + 7,038/60. NaN si no vino. */
export function grados(valor: string, hemisferio: string): number {
  const punto = valor.indexOf('.');
  const enteros = punto < 0 ? valor.length : punto;
  if (enteros < 3 || !/^\d+(\.\d+)?$/.test(valor)) return NaN;
  const g = Number(valor.slice(0, enteros - 2));
  const m = Number(valor.slice(enteros - 2));
  if (m >= 60) return NaN;
  const v = g + m / 60;
  return hemisferio === 'S' || hemisferio === 'W' ? -v : v;
}

/** "123519.00" a "12:35:19"; vacío si no vino. */
function hora(valor: string): string {
  if (!/^\d{6}/.test(valor)) return '';
  return `${valor.slice(0, 2)}:${valor.slice(2, 4)}:${valor.slice(4, 6)}`;
}

const numero = (valor: string) => (valor.trim() === '' ? NaN : Number(valor));

export interface Gga {
  hora: string;
  lat: number;
  lon: number;
  /** 0 sin posición, 1 GPS, 2 diferencial, 4 RTK… */
  calidad: number;
  satelites: number;
  hdop: number;
  /** Sobre el nivel del mar, en metros. */
  altura: number;
}

export function leerGga(c: string[]): Gga {
  return {
    hora: hora(c[0] ?? ''),
    lat: grados(c[1] ?? '', c[2] ?? ''),
    lon: grados(c[3] ?? '', c[4] ?? ''),
    calidad: numero(c[5] ?? ''),
    satelites: numero(c[6] ?? ''),
    hdop: numero(c[7] ?? ''),
    altura: numero(c[8] ?? ''),
  };
}

export interface Rmc {
  hora: string;
  /** dd/mm/aaaa, o vacío. */
  fecha: string;
  /** A: posición válida; V: todavía no. */
  valida: boolean;
  lat: number;
  lon: number;
  /** En nudos. */
  velocidad: number;
  /** En grados desde el norte. */
  rumbo: number;
}

export function leerRmc(c: string[]): Rmc {
  const f = c[8] ?? '';
  return {
    hora: hora(c[0] ?? ''),
    fecha: /^\d{6}$/.test(f) ? `${f.slice(0, 2)}/${f.slice(2, 4)}/20${f.slice(4, 6)}` : '',
    valida: c[1] === 'A',
    lat: grados(c[2] ?? '', c[3] ?? ''),
    lon: grados(c[4] ?? '', c[5] ?? ''),
    velocidad: numero(c[6] ?? ''),
    rumbo: numero(c[7] ?? ''),
  };
}

/** El nombre de la calidad de la posición (0 sin posición, 1 GPS…), o su número si no se conoce. */
function calidad(n: number): string {
  return (t.nmea.calidades as Record<number, string | undefined>)[n] ?? String(n);
}

// Un formato por cantidad de decimales, que sigue al idioma (48,11730 o 48.11730)
const decimales = (n: number) => formatoNumero({ minimumFractionDigits: n, maximumFractionDigits: n, useGrouping: false });
const d1 = decimales(1);
const d5 = decimales(5);

/** Lo de una sentencia para mostrar en la tabla, ya en texto. Lo que no vino queda en '–'. */
export function textoGga(g: Gga): Record<'hora' | 'lat' | 'lon' | 'fix' | 'satelites' | 'hdop' | 'altura', string> {
  return {
    hora: g.hora || '–',
    lat: latitud(g.lat),
    lon: longitud(g.lon),
    fix: Number.isFinite(g.calidad) ? calidad(g.calidad) : '–',
    satelites: Number.isFinite(g.satelites) ? String(g.satelites) : '–',
    hdop: Number.isFinite(g.hdop) ? d1(g.hdop) : '–',
    altura: Number.isFinite(g.altura) ? `${d1(g.altura)} m` : '–',
  };
}

export function textoRmc(r: Rmc): Record<'hora' | 'fecha' | 'lat' | 'lon' | 'fix' | 'velocidad' | 'rumbo', string> {
  return {
    hora: r.hora || '–',
    fecha: r.fecha ? fecha(r.fecha) : '–',
    lat: latitud(r.lat),
    lon: longitud(r.lon),
    fix: r.valida ? t.nmea.valida : t.nmea.todaviaNo,
    velocidad: Number.isFinite(r.velocidad) ? `${d1(r.velocidad * 1.852)} km/h` : '–',
    rumbo: Number.isFinite(r.rumbo) ? `${d1(r.rumbo)}°` : '–',
  };
}

/** La fecha de la RMC (dd/mm/aaaa) como se escribe en el idioma: en inglés va primero el mes. */
function fecha(ddmmaaaa: string): string {
  const [dia, mes, anio] = ddmmaaaa.split('/');
  return t.nmea.fecha(dia, mes, anio);
}

function latitud(v: number): string {
  return Number.isFinite(v) ? t.nmea.latitud(d5(Math.abs(v)), v < 0) : '–';
}

function longitud(v: number): string {
  return Number.isFinite(v) ? t.nmea.longitud(d5(Math.abs(v)), v < 0) : '–';
}

/** Lo último que dijo el GPS y cuántas sentencias llegaron bien y mal. */
export class EstadoNmea {
  bien = 0;
  mal = 0;
  /** Las que no traen checksum (está permitido, aunque casi ningún GPS lo hace). */
  sinChecksum = 0;
  gga: Gga | null = null;
  rmc: Rmc | null = null;
  /** Sube con cada cambio, para que la pantalla sepa si tiene que volver a leer. */
  version = 0;

  agregar(texto: string): void {
    const s = revisarSentencia(texto);
    if (!s) return;
    this.version++;
    if (s.bien === false) {
      this.mal++;
      return;
    }
    if (s.bien) this.bien++;
    else this.sinChecksum++;
    if (s.tipo === 'GGA') this.gga = leerGga(s.campos);
    else if (s.tipo === 'RMC') this.rmc = leerRmc(s.campos);
  }

  limpiar(): void {
    this.bien = 0;
    this.mal = 0;
    this.sinChecksum = 0;
    this.gga = null;
    this.rmc = null;
    this.version++;
  }
}
