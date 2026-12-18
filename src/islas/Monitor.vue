<script setup lang="ts">
// La página: la cabecera con una pestaña por puerto y, abajo, el puerto de la pestaña elegida
// (Sesion.vue), cada uno con su consola, sus ajustes y sus contadores. Acá vive lo que comparten todos
// (comandos, secuencias, reglas y perfiles) y se guarda cómo quedaron las pestañas. Con un solo puerto
// no hay pestañas: solo el botón para abrir otro.
import { computed, nextTick, onMounted, provide, ref, toRaw, watch } from 'vue';
import { CLAVE_IDIOMA, carpetaDe, IDIOMAS, LISTA_IDIOMAS, ponerIdioma, t, type Idioma } from '../idiomas/index.ts';
import {
  AJUSTES_INICIALES,
  COMANDOS_DE_EJEMPLO,
  MAXIMO_SESIONES,
  REGLAS_DE_EJEMPLO,
  SECUENCIAS_DE_EJEMPLO,
  guardar,
  leer,
  revisarComandos,
  revisarPerfiles,
  revisarReglas,
  revisarSecuencias,
  type Ajustes,
  type Comando,
  type Perfil,
} from '../lib/ajustes.ts';
import { bajarArchivo, textoJuntos } from '../lib/exportar.ts';
import { entero, nombreArchivo } from '../lib/formato.ts';
import { resumen } from '../lib/puerto.ts';
import type { Regla } from '../lib/reglas.ts';
import type { Secuencia } from '../lib/secuencias.ts';
import { COMUN, monitores, sesionesGuardadas, type SesionVista } from './comun.ts';
import Sesion from './Sesion.vue';

const props = defineProps<{ idioma: Idioma }>();
// Antes que nada: todo lo que se arme desde acá (también al compilar la página) sale en este idioma
ponerIdioma(props.idioma);

const comandos = ref<Comando[]>(COMANDOS_DE_EJEMPLO.map((c) => ({ ...c })));
const secuencias = ref<Secuencia[]>(structuredClone(SECUENCIAS_DE_EJEMPLO));
const reglas = ref<Regla[]>(REGLAS_DE_EJEMPLO.map((r) => ({ ...r })));
const perfiles = ref<Perfil[]>([]);
provide(COMUN, { comandos, secuencias, reglas, perfiles });

let siguiente = 1;
function nueva(ajustes: Ajustes, perfil: string, cargada: boolean): SesionVista {
  return { clave: siguiente++, ajustes, perfil, cargada, estado: 'desconectado', puerto: '', nuevas: 0, hayDatos: false };
}

const sesiones = ref<SesionVista[]>([nueva(structuredClone(AJUSTES_INICIALES), '', false)]);
const activa = ref(sesiones.value[0].clave);
const varias = computed(() => sesiones.value.length > 1);
const algunaConDatos = computed(() => sesiones.value.some((s) => s.hayDatos));

/** Lo que dice la pestaña: el perfil que se cargó, o el adaptador. */
function nombreDe(s: SesionVista): string {
  return perfiles.value.find((p) => p.id === s.perfil)?.nombre || s.puerto || t.app.sinPuerto;
}

function tituloDe(s: SesionVista, i: number): string {
  const nuevas = s.nuevas && s.clave !== activa.value ? t.app.lineasNuevas(s.nuevas, entero(s.nuevas)) : '';
  return t.app.pestana(t.app.ref(i + 1), nombreDe(s), t.app.estados[s.estado], resumen(s.ajustes.opciones), nuevas);
}

function elegir(clave: number, enfocar = false): void {
  activa.value = clave;
  void nextTick(() => {
    mostrarPestana(clave);
    if (enfocar) document.getElementById(`pestana-${clave}`)?.focus();
  });
}

/** Las líneas nuevas de una pestaña de atrás, en 4 letras como mucho: así la pestaña no cambia de ancho mientras cuenta. */
function contador(n: number): string {
  return n < 1000 ? String(n) : `${Math.min(99, Math.floor(n / 1000))}k`;
}

/** Que la pestaña se vea entera, moviendo solo la tira de pestañas (no la página). */
function mostrarPestana(clave: number): void {
  document.getElementById(`pestana-${clave}`)?.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' } as ScrollIntoViewOptions);
}

/**
 * Otra pestaña: es otra placa, así que arranca como de fábrica (115200, líneas, texto) y sin perfil.
 * Lo que es gusto de cada uno (la hora, el eco, reconectar sola) queda como en la de adelante.
 */
function agregar(): void {
  if (sesiones.value.length >= MAXIMO_SESIONES) return;
  const desde = toRaw(sesiones.value.find((s) => s.clave === activa.value) ?? sesiones.value[0]).ajustes;
  const ajustes: Ajustes = { ...structuredClone(AJUSTES_INICIALES), hora: desde.hora, eco: desde.eco, reconectar: desde.reconectar };
  const s = nueva(ajustes, '', true);
  sesiones.value.push(s);
  elegir(s.clave);
}

function cerrar(clave: number): void {
  if (sesiones.value.length < 2) return;
  const i = sesiones.value.findIndex((s) => s.clave === clave);
  const s = sesiones.value[i];
  const abierta = s.estado === 'conectado' || s.estado === 'esperando';
  if ((s.hayDatos || abierta) && !confirm(t.app.confirmarCerrar(t.app.ref(i + 1), abierta))) return;
  // Si el foco estaba en la tira, que no se pierda con la pestaña que se va
  const teniaFoco = !!document.activeElement?.closest('.pestanas-puertos');
  sesiones.value.splice(i, 1);
  if (activa.value === clave) activa.value = sesiones.value[Math.min(i, sesiones.value.length - 1)].clave;
  void nextTick(() => {
    mostrarPestana(activa.value);
    // Con una sola pestaña la tira desaparece: el foco pasa a «Otro puerto»
    if (teniaFoco) (document.getElementById(`pestana-${activa.value}`) ?? document.querySelector<HTMLElement>('.otro-puerto'))?.focus();
  });
}

/** Las flechas pasan de pestaña (y la eligen), Inicio y Fin van a las puntas, Supr cierra la que tiene el foco. */
function teclaPestanas(e: KeyboardEvent): void {
  const n = sesiones.value.length;
  const conFoco = Number((e.target as HTMLElement).closest('[role=tab]')?.id.replace('pestana-', ''));
  const desde = sesiones.value.some((s) => s.clave === conFoco) ? conFoco : activa.value;
  const i = sesiones.value.findIndex((s) => s.clave === desde);
  let j: number;
  if (e.key === 'ArrowRight') j = (i + 1) % n;
  else if (e.key === 'ArrowLeft') j = (i - 1 + n) % n;
  else if (e.key === 'Home') j = 0;
  else if (e.key === 'End') j = n - 1;
  else if (e.key === 'Delete') {
    e.preventDefault();
    cerrar(desde);
    return;
  } else return;
  e.preventDefault();
  elegir(sesiones.value[j].clave, true);
}

/** Lo de todos los puertos en un .txt, ordenado por hora. */
function exportarTodo(): void {
  const fuentes = sesiones.value.flatMap((s, i) => {
    const m = monitores.get(s.clave);
    if (!m?.registro.n) return [];
    const perfil = perfiles.value.find((p) => p.id === s.perfil)?.nombre;
    const detalle = [perfil, s.puerto, resumen(s.ajustes.opciones)].filter(Boolean).join(' · ');
    return [{ ref: t.app.ref(i + 1), detalle, reg: m.registro, terminal: s.ajustes.tramas.modo === 'terminal' }];
  });
  if (fuentes.length) bajarArchivo(nombreArchivo(t.app.archivoTodos, 'txt'), textoJuntos(fuentes));
}

/** Los demás idiomas, cada uno con su página. */
const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');
const otrosIdiomas = LISTA_IDIOMAS.filter((i) => i !== props.idioma).map((i) => ({
  idioma: i,
  codigo: IDIOMAS[i].idioma.codigo,
  nombre: IDIOMAS[i].idioma.nombre,
  href: base + carpetaDe(i),
}));

/**
 * Cambiar el idioma es ir a su página: se recarga todo. Queda guardado, así la próxima vez abre en ese
 * idioma, y se lleva lo que diga la dirección (?simular sigue en la demo).
 */
function irAIdioma(destino: (typeof otrosIdiomas)[number], e: MouseEvent): void {
  e.preventDefault();
  const enUso = sesiones.value.some((s) => s.hayDatos || s.estado === 'conectado' || s.estado === 'esperando');
  if (enUso && !confirm(t.app.confirmarIdioma)) return;
  try {
    localStorage.setItem(CLAVE_IDIOMA, destino.idioma);
  } catch {
    // Sin almacenamiento igual cambia, solo que no se recuerda
  }
  location.assign(destino.href + location.search + location.hash);
}

onMounted(() => {
  comandos.value = leer('comandos', revisarComandos);
  secuencias.value = leer('secuencias', revisarSecuencias);
  reglas.value = leer('reglas', revisarReglas);
  perfiles.value = leer('perfiles', revisarPerfiles);
  // La primera pestaña ya puso lo suyo al montarse; las demás vuelven como estaban
  const g = sesionesGuardadas();
  for (const x of g.lista.slice(1)) sesiones.value.push(nueva(x.ajustes, x.perfil, true));
  activa.value = sesiones.value[Math.min(g.activa, sesiones.value.length - 1)].clave;

  // Al conectar, una pestaña cambia "Sin puerto" por el nombre de la placa y se alarga, y a la de atrás le aparece la
  // cuenta de líneas nuevas: que la de adelante siga entera a la vista
  watch(
    () => sesiones.value.map((s) => nombreDe(s) + (s.nuevas && s.clave !== activa.value ? ' +' : '')).join('\n'),
    () => void nextTick(() => mostrarPestana(activa.value)),
  );
  watch(comandos, () => guardar('comandos', comandos.value), { deep: true });
  watch(secuencias, () => guardar('secuencias', secuencias.value), { deep: true });
  watch(reglas, () => guardar('reglas', reglas.value), { deep: true });
  watch(perfiles, () => guardar('perfiles', perfiles.value), { deep: true });
  // Si se borra un perfil, las pestañas que lo usaban quedan sin perfil, y sus comandos y reglas pasan a
  // valer siempre (no se pierden)
  watch(perfiles, (lista) => {
    const existe = (id?: string) => !id || lista.some((p) => p.id === id);
    for (const s of sesiones.value) if (!existe(s.perfil)) s.perfil = '';
    const soltar = <T extends { perfil?: string }>(x: T): T => {
      if (existe(x.perfil)) return x;
      const { perfil: _perfil, ...resto } = x;
      return resto as T;
    };
    if (!comandos.value.every((c) => existe(c.perfil))) comandos.value = comandos.value.map(soltar);
    if (!secuencias.value.every((c) => existe(c.perfil))) secuencias.value = secuencias.value.map(soltar);
    if (!reglas.value.every((c) => existe(c.perfil))) reglas.value = reglas.value.map(soltar);
  });
  watch(
    () => ({
      lista: sesiones.value.map((s) => ({ ajustes: s.ajustes, perfil: s.perfil })),
      activa: sesiones.value.findIndex((s) => s.clave === activa.value),
    }),
    (v) => guardar('sesiones', v),
    { deep: true },
  );
});
</script>

<template>
  <div class="monitor" :class="{ varias }">
    <header class="cabecera">
      <div class="marca">
        <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
          <rect x="7" y="7" width="18" height="18" rx="2" fill="#1d2220" stroke="currentColor" stroke-opacity="0.45"></rect>
          <g fill="#d6ad5b">
            <rect x="10" y="2" width="2" height="4" rx="0.5"></rect><rect x="15" y="2" width="2" height="4" rx="0.5"></rect><rect x="20" y="2" width="2" height="4" rx="0.5"></rect>
            <rect x="10" y="26" width="2" height="4" rx="0.5"></rect><rect x="15" y="26" width="2" height="4" rx="0.5"></rect><rect x="20" y="26" width="2" height="4" rx="0.5"></rect>
            <rect x="2" y="10" width="4" height="2" rx="0.5"></rect><rect x="2" y="15" width="4" height="2" rx="0.5"></rect><rect x="2" y="20" width="4" height="2" rx="0.5"></rect>
            <rect x="26" y="10" width="4" height="2" rx="0.5"></rect><rect x="26" y="15" width="4" height="2" rx="0.5"></rect><rect x="26" y="20" width="4" height="2" rx="0.5"></rect>
          </g>
          <circle cx="11" cy="11" r="1.2" fill="currentColor" fill-opacity="0.6"></circle>
        </svg>
        <h1 class="nombre">{{ t.pagina.titulo }}</h1>
        <span class="ref" aria-hidden="true">U1</span>
      </div>
      <p v-if="!varias" class="bajada">{{ t.app.bajada }}</p>

      <div v-else class="pestanas-puertos" role="tablist" :aria-label="t.app.puertos" @keydown="teclaPestanas">
        <div v-for="(s, i) in sesiones" :key="s.clave" class="pestana-puerto" role="presentation">
          <button
            :id="`pestana-${s.clave}`"
            type="button"
            role="tab"
            :aria-selected="s.clave === activa"
            :tabindex="s.clave === activa ? 0 : -1"
            aria-keyshortcuts="Delete"
            :title="tituloDe(s, i)"
            @click="elegir(s.clave)"
          >
            <span class="led" :class="{ on: s.estado === 'conectado', parpadea: s.estado === 'esperando' || s.estado === 'abriendo' }" aria-hidden="true"></span>
            <span class="ref">{{ t.app.ref(i + 1) }}</span>
            <span class="nombre">{{ nombreDe(s) }}</span>
            <span v-if="s.nuevas && s.clave !== activa" class="nuevas">+{{ contador(s.nuevas) }}</span>
          </button>
          <!-- Con el teclado se cierra con Supr: este botón es para el mouse -->
          <button class="cerrar" type="button" tabindex="-1" aria-hidden="true" :title="t.app.cerrarPestana(t.app.ref(i + 1))" @click="cerrar(s.clave)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17" /></svg>
          </button>
        </div>
      </div>

      <button
        class="boton boton-sec boton-chico otro-puerto"
        type="button"
        :disabled="sesiones.length >= MAXIMO_SESIONES"
        :aria-label="varias ? t.app.abrirOtroPuerto : t.app.otroPuerto"
        :title="sesiones.length >= MAXIMO_SESIONES ? t.app.hastaPuertos(MAXIMO_SESIONES) : t.app.ayudaOtroPuerto"
        @click="agregar"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        <!-- En el celular queda solo el +, así entran el título y el idioma -->
        <span v-if="!varias" class="solo-ancho">{{ t.app.otroPuerto }}</span>
      </button>
      <button
        v-if="varias"
        class="boton boton-sec boton-chico exportar-todo"
        type="button"
        :disabled="!algunaConDatos"
        :aria-label="t.app.exportarTodo"
        :title="t.app.ayudaExportarTodo"
        @click="exportarTodo"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
        <span class="solo-ancho">{{ t.app.exportarTodo }}</span>
      </button>
      <!-- Un enlace por idioma (los buscadores también los siguen): cambiarlo recarga la página -->
      <nav class="idiomas" :aria-label="t.app.idioma">
        <a
          v-for="o in otrosIdiomas"
          :key="o.idioma"
          class="boton boton-sec boton-chico"
          :href="o.href"
          :hreflang="o.codigo"
          :lang="o.codigo"
          :aria-label="o.nombre"
          @click="irAIdioma(o, $event)"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9s1.3-6.3 3.8-9z" /></svg>
          <!-- En el celular (y en la tablet con varios puertos) queda solo el globo, como los otros botones -->
          <span class="nombre-idioma solo-ancho">{{ o.nombre }}</span>
        </a>
      </nav>
    </header>

    <div class="sesiones">
      <Sesion
        v-for="(s, i) in sesiones"
        v-show="s.clave === activa"
        :key="s.clave"
        :sesion="s"
        :activa="s.clave === activa"
        :numero="i + 1"
        :role="varias ? 'tabpanel' : undefined"
        :aria-labelledby="varias ? `pestana-${s.clave}` : undefined"
      />
    </div>
  </div>
</template>
