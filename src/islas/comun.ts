// Lo que comparten las pestañas de puertos: los comandos, las secuencias, las reglas y los perfiles (los
// trae Monitor.vue y cada pestaña los recibe con inject), los monitores de cada una (para exportar todo
// junto) y cómo quedaron guardadas las pestañas.
import type { InjectionKey, Ref } from 'vue';
import { leer, perfilEnUso, revisarAjustes, revisarPerfiles, revisarSesiones, type Ajustes, type Comando, type Perfil, type Sesiones } from '../lib/ajustes.ts';
import type { Estado, Monitor } from '../lib/monitor.ts';
import type { Regla } from '../lib/reglas.ts';
import type { Secuencia } from '../lib/secuencias.ts';

export interface Comun {
  comandos: Ref<Comando[]>;
  secuencias: Ref<Secuencia[]>;
  reglas: Ref<Regla[]>;
  perfiles: Ref<Perfil[]>;
}

export const COMUN: InjectionKey<Comun> = Symbol('comun');

/** Una pestaña: sus ajustes y su perfil (se guardan) y lo que muestra su pestaña (no se guarda). */
export interface SesionVista {
  /** Fija mientras la pestaña existe: Vue la usa para no mezclarlas al cerrar una. */
  clave: number;
  ajustes: Ajustes;
  /** El id del perfil que se cargó en esta pestaña ('' si ninguno): sus comandos y reglas valen acá. */
  perfil: string;
  /** Ya tiene puestos sus ajustes guardados (la primera los pone al montarse). */
  cargada: boolean;
  estado: Estado;
  /** El adaptador, cuando ya se eligió el puerto. */
  puerto: string;
  /** Líneas que llegaron mientras se miraba otra pestaña. */
  nuevas: number;
  hayDatos: boolean;
}

/** El monitor de cada pestaña, por clave. Va fuera de Vue: es grande y no tiene que ser reactivo. */
export const monitores = new Map<number, Monitor>();

let guardadas: Sesiones | null = null;

/**
 * Las pestañas como quedaron la última vez. La primera vez (o al venir de cuando había un solo puerto)
 * es una sola, con los ajustes de antes y el perfil que coincide con ellos.
 */
export function sesionesGuardadas(): Sesiones {
  if (guardadas) return guardadas;
  const s = leer('sesiones', revisarSesiones);
  if (s) return (guardadas = s);
  const ajustes = leer('ajustes', revisarAjustes);
  const perfil = leer('perfiles', revisarPerfiles).find((p) => perfilEnUso(p, ajustes))?.id ?? '';
  return (guardadas = { lista: [{ ajustes, perfil }], activa: 0 });
}
