<script setup lang="ts">
// Tus comandos y secuencias, como las "send sequences" de Docklight.
// Un comando se manda con un clic; si tiene "Repetir cada", se manda solo cada tanto hasta que lo parás.
// Una secuencia hace sus pasos en orden: mandar, esperar un tiempo, esperar que llegue algo.
// Lo que está en curso muestra cómo va y se para con el cuadrado. El lápiz abre el editor en la misma fila.
// Cada uno puede ser de un perfil: aparece solo en las pestañas que usan ese perfil.
import { computed, nextTick, reactive, ref } from 'vue';
import { nuevoId, type Comando, type Perfil } from '../lib/ajustes.ts';
import { bytesDeSuma, SUMAS, type Suma } from '../lib/crc.ts';
import { FINES, FORMATOS, leerHex, textoHex, type Fin, type Formato } from '../lib/envio.ts';
import { duracion, entero } from '../lib/formato.ts';
import { LIMITES_ENVIO, problemaDePaso, problemaDeSecuencia, resumenSecuencia, type Paso, type Secuencia, type TipoPaso } from '../lib/secuencias.ts';
import Interruptor from './Interruptor.vue';
import Segmentos from './Segmentos.vue';

const comandos = defineModel<Comando[]>({ required: true });
const secuencias = defineModel<Secuencia[]>('secuencias', { required: true });
const props = defineProps<{ conectado: boolean; enCurso: Record<string, string>; perfiles: Perfil[]; perfil: string }>();
const emit = defineEmits<{ enviar: [comando: Comando]; correr: [secuencia: Secuencia]; parar: [id: string]; pararTodo: [] }>();

type Clase = 'comando' | 'secuencia';
type Fila = { clase: 'comando'; id: string; c: Comando } | { clase: 'secuencia'; id: string; s: Secuencia } | { clase: 'nuevo'; id: string };
/** Un paso en el editor, con una clave fija para que Vue no mezcle los campos al moverlo. */
type PasoEnEditor = { k: number; p: Paso };

const OPCIONES_FIN = (Object.keys(FINES) as Fin[]).map((valor) => ({ valor, texto: FINES[valor].texto }));
const OPCIONES_FORMATO = (Object.keys(FORMATOS) as Formato[]).map((valor) => ({ valor, ...FORMATOS[valor] }));
const OPCIONES_SUMA = (Object.keys(SUMAS) as Suma[]).map((valor) => ({ valor, ...SUMAS[valor] }));
const CLASES: { valor: Clase; texto: string; titulo: string }[] = [
  { valor: 'comando', texto: 'Comando', titulo: 'Algo que se manda con un clic, una vez o cada tanto' },
  { valor: 'secuencia', texto: 'Secuencia', titulo: 'Pasos en orden: mandar, esperar un tiempo, esperar que llegue algo' },
];
const TIPOS_PASO: { valor: TipoPaso; texto: string }[] = [
  { valor: 'enviar', texto: 'Enviar' },
  { valor: 'esperar', texto: 'Esperar' },
  { valor: 'llega', texto: 'Esperar que llegue' },
];

/** El id de lo que se está editando, 'nuevo' o null. */
const editando = ref<string | null>(null);
const clase = ref<Clase>('comando');
const borrador = reactive({ nombre: '', texto: '', fin: 'lf' as Fin, formato: 'texto' as Formato, suma: 'ninguna' as Suma, cada: '', perfil: '' });
const pasos = ref<PasoEnEditor[]>([]);
const vueltas = ref<number | string>(1);
const sinFin = ref(false);
const lista = ref<HTMLElement | null>(null);
let siguienteClave = 1;

/** Se ven los de siempre y los del perfil de esta pestaña. */
const seVe = (x: { perfil?: string }) => !x.perfil || x.perfil === props.perfil;
const filas = computed<Fila[]>(() => [
  ...comandos.value.filter(seVe).map((c) => ({ clase: 'comando' as const, id: c.id, c })),
  ...secuencias.value.filter(seVe).map((s) => ({ clase: 'secuencia' as const, id: s.id, s })),
  ...(editando.value === 'nuevo' ? [{ clase: 'nuevo' as const, id: 'nuevo' }] : []),
]);
const hayEnCurso = computed(() => Object.keys(props.enCurso).length > 0);
/** Los de otros perfiles, que acá no se ven. */
const deOtros = computed(() => comandos.value.filter((c) => !seVe(c)).length + secuencias.value.filter((s) => !seVe(s)).length);
const nombrePerfil = (id: string) => props.perfiles.find((p) => p.id === id)?.nombre ?? '';

// ---------- Comando ----------

const problemaTexto = computed(() => {
  if (borrador.formato !== 'hex' || !borrador.texto.trim()) return '';
  const bytes = leerHex(borrador.texto);
  return typeof bytes === 'string' ? bytes : '';
});
const vacio = computed(() => borrador.texto === '' && (borrador.fin === 'nada' || borrador.formato === 'hex'));
const cadaMs = computed(() => (borrador.cada.trim() ? Number(borrador.cada.trim().replace(/\./g, '')) : 0));
const problemaCada = computed(() => {
  const n = cadaMs.value;
  if (n === 0) return '';
  return Number.isInteger(n) && n >= LIMITES_ENVIO.cadaMinimo && n <= LIMITES_ENVIO.ms
    ? ''
    : `Entre ${LIMITES_ENVIO.cadaMinimo} y ${entero(LIMITES_ENVIO.ms)} ms, o vacío para mandarlo una vez`;
});
/** Lo que se agrega al final en hex, para verlo antes de guardar: "C5 CD". */
const vistaSuma = computed(() => {
  if (borrador.formato !== 'hex' || borrador.suma === 'ninguna') return '';
  const bytes = leerHex(borrador.texto);
  return typeof bytes === 'string' || !bytes.length ? '' : textoHex(bytesDeSuma(borrador.suma, bytes));
});

// ---------- Secuencia ----------

const vueltasNumero = computed(() => (sinFin.value ? 0 : Number(vueltas.value)));
const problemaVueltas = computed(() => {
  if (sinFin.value) return '';
  const n = vueltasNumero.value;
  return Number.isInteger(n) && n >= 1 && n <= LIMITES_ENVIO.vueltas ? '' : `Entre 1 y ${entero(LIMITES_ENVIO.vueltas)} vueltas, o Sin fin`;
});
const problemaSecuencia = computed(() => problemaVueltas.value || problemaDeSecuencia({ pasos: pasos.value.map((x) => x.p), vueltas: vueltasNumero.value }));

/** Lo que está mal en un paso, sin avisar de lo que todavía está vacío: eso se ve solo. */
function problemaVisible(p: Paso): string {
  if (p.tipo === 'enviar' && !p.texto.trim()) return '';
  if (p.tipo === 'llega' && !p.patron) return '';
  return problemaDePaso(p);
}

/** Por qué no se puede guardar ('' si se puede). */
const impide = computed(() => {
  if (clase.value === 'secuencia') return problemaSecuencia.value;
  if (vacio.value) return 'Falta qué se manda';
  return problemaTexto.value || problemaCada.value;
});

function pasoNuevo(tipo: TipoPaso, anteriores: Paso[]): Paso {
  if (tipo === 'esperar') return { tipo, ms: 500 };
  if (tipo === 'llega') return { tipo, patron: '', limite: 2000 };
  // Un envío nuevo usa el formato y el fin del último envío
  const ultimo = [...anteriores].reverse().find((p) => p.tipo === 'enviar');
  if (ultimo?.tipo === 'enviar') return { tipo, texto: '', formato: ultimo.formato, fin: ultimo.fin, suma: ultimo.suma };
  return { tipo, texto: '', formato: 'texto', fin: 'lf', suma: 'ninguna' };
}

const enEditor = (p: Paso): PasoEnEditor => ({ k: siguienteClave++, p });

async function enfocar(selector: string): Promise<void> {
  await nextTick();
  const campo = lista.value?.querySelector<HTMLInputElement>(selector);
  campo?.focus();
  campo?.scrollIntoView({ block: 'nearest' });
}

function agregarPaso(): void {
  const anteriores = pasos.value.map((x) => x.p);
  // Después de un envío, lo natural es esperar la respuesta
  const tipo = anteriores.at(-1)?.tipo === 'enviar' ? 'llega' : 'enviar';
  pasos.value.push(enEditor(pasoNuevo(tipo, anteriores)));
  void enfocar('.paso:last-child input');
}

function cambiarTipo(i: number, tipo: TipoPaso): void {
  pasos.value[i] = enEditor(pasoNuevo(tipo, pasos.value.slice(0, i).map((x) => x.p)));
}

function mover(i: number, paso: -1 | 1): void {
  const a = pasos.value;
  const j = i + paso;
  if (j < 0 || j >= a.length) return;
  [a[i], a[j]] = [a[j], a[i]];
}

function quitar(i: number): void {
  pasos.value.splice(i, 1);
}

// ---------- Editor ----------

function cargarComando(c?: Comando): void {
  borrador.texto = c?.texto ?? '';
  borrador.fin = c?.fin ?? 'lf';
  borrador.formato = c?.formato ?? 'texto';
  borrador.suma = c?.suma ?? 'ninguna';
  borrador.cada = c?.cada ? String(c.cada) : '';
}

function cargarSecuencia(s?: Secuencia): void {
  const copia: Paso[] = s ? JSON.parse(JSON.stringify(s.pasos)) : [pasoNuevo('enviar', [])];
  pasos.value = copia.map(enEditor);
  vueltas.value = s && s.vueltas > 0 ? s.vueltas : 1;
  sinFin.value = s?.vueltas === 0;
}

function abrir(f: Fila): void {
  editando.value = f.id;
  if (f.clase === 'comando') {
    clase.value = 'comando';
    borrador.nombre = f.c.nombre;
    borrador.perfil = f.c.perfil ?? '';
    cargarComando(f.c);
  } else if (f.clase === 'secuencia') {
    clase.value = 'secuencia';
    borrador.nombre = f.s.nombre;
    borrador.perfil = f.s.perfil ?? '';
    cargarSecuencia(f.s);
  }
  void enfocar('.editor input');
}

function abrirNuevo(): void {
  editando.value = 'nuevo';
  clase.value = 'comando';
  borrador.nombre = '';
  borrador.perfil = '';
  // Los dos borradores quedan listos: se puede pasar de comando a secuencia sin perder el nombre
  cargarComando();
  cargarSecuencia();
  void enfocar('.editor input');
}

function guardar(): void {
  if (impide.value) return;
  const nuevo = editando.value === 'nuevo';
  const id = nuevo ? nuevoId() : editando.value!;
  const perfil = borrador.perfil ? { perfil: borrador.perfil } : {};
  if (clase.value === 'comando') {
    const nombre = borrador.nombre.trim() || borrador.texto.trim() || 'Sin nombre';
    const c: Comando = { id, nombre, texto: borrador.texto, fin: borrador.fin, formato: borrador.formato, suma: borrador.suma, cada: cadaMs.value, ...perfil };
    comandos.value = nuevo ? [...comandos.value, c] : comandos.value.map((x) => (x.id === id ? c : x));
  } else {
    const listos = pasos.value.map((x) => x.p);
    const primerEnvio = listos.find((p) => p.tipo === 'enviar');
    const nombre = borrador.nombre.trim() || (primerEnvio?.tipo === 'enviar' && primerEnvio.texto.trim()) || 'Secuencia';
    const s: Secuencia = { id, nombre, pasos: JSON.parse(JSON.stringify(listos)), vueltas: vueltasNumero.value, ...perfil };
    secuencias.value = nuevo ? [...secuencias.value, s] : secuencias.value.map((x) => (x.id === id ? s : x));
  }
  editando.value = null;
}

function borrar(): void {
  if (clase.value === 'comando') comandos.value = comandos.value.filter((c) => c.id !== editando.value);
  else secuencias.value = secuencias.value.filter((s) => s.id !== editando.value);
  editando.value = null;
}

/** La etiqueta de un comando: el fin de línea, o en hex la suma de control. */
function etiqueta(c: Comando): string {
  if (c.formato !== 'hex') return FINES[c.fin].texto;
  return c.suma === 'ninguna' ? 'HEX' : SUMAS[c.suma].texto;
}

function tituloComando(c: Comando): string {
  if (!props.conectado) return 'Conectá una placa para enviar';
  return c.cada ? `Manda ${c.nombre} cada ${duracion(c.cada)}, hasta que lo pares` : `Enviar ${c.nombre}`;
}
</script>

<template>
  <ul ref="lista" class="lista" role="tabpanel" aria-label="Comandos y secuencias">
    <li v-for="f in filas" :key="f.id" :class="editando === f.id ? '' : 'cmd'">
      <form v-if="editando === f.id" class="editor" @submit.prevent="guardar" @keydown.esc="editando = null">
        <div v-if="f.clase === 'nuevo'" class="control">Qué es<Segmentos v-model="clase" :opciones="CLASES" etiqueta="Qué es" chicos /></div>
        <label class="control">Nombre
          <input v-model="borrador.nombre" maxlength="80" autocomplete="off" :placeholder="clase === 'comando' ? 'Por ejemplo: Pedir estado' : 'Por ejemplo: Conectar al WiFi'" />
        </label>
        <label v-if="perfiles.length" class="control">Aparece
          <select v-model="borrador.perfil" title="Con un perfil, aparece solo en las pestañas que lo usan">
            <option value="">Siempre</option>
            <option v-for="p in perfiles" :key="p.id" :value="p.id">Con el perfil {{ p.nombre }}</option>
          </select>
        </label>

        <template v-if="clase === 'comando'">
          <label class="control">Qué se manda
            <input v-model="borrador.texto" class="mono" maxlength="4096" autocomplete="off" spellcheck="false" :aria-invalid="!!problemaTexto" />
          </label>
          <p v-if="problemaTexto" class="problema" role="alert">{{ problemaTexto }}</p>
          <p v-else-if="vistaSuma" class="ayuda">Al final se agrega <code>{{ vistaSuma }}</code>.</p>
          <div class="control">Formato<Segmentos v-model="borrador.formato" :opciones="OPCIONES_FORMATO" etiqueta="Formato" chicos /></div>
          <label v-if="borrador.formato === 'hex'" class="control">Suma de control al final
            <select v-model="borrador.suma" :title="SUMAS[borrador.suma].titulo">
              <option v-for="o in OPCIONES_SUMA" :key="o.valor" :value="o.valor" :title="o.titulo">{{ o.texto }}</option>
            </select>
          </label>
          <div v-else class="control">Fin de línea<Segmentos v-model="borrador.fin" :opciones="OPCIONES_FIN" etiqueta="Fin de línea" chicos /></div>
          <label class="control">Repetir cada
            <span class="con-unidad">
              <input v-model="borrador.cada" class="mono numero" inputmode="numeric" autocomplete="off" :aria-invalid="!!problemaCada" />ms
            </span>
          </label>
          <p v-if="problemaCada" class="problema" role="alert">{{ problemaCada }}</p>
          <p v-else class="ayuda">Vacío: se manda una vez. Con un tiempo, se repite hasta que lo parás.</p>
        </template>

        <template v-else>
          <div class="control">Pasos
            <ol class="pasos">
              <li v-for="(x, i) in pasos" :key="x.k" class="paso">
                <div class="paso-cabeza">
                  <span class="numero-paso" aria-hidden="true">{{ i + 1 }}</span>
                  <select :value="x.p.tipo" :aria-label="`Qué hace el paso ${i + 1}`" @change="cambiarTipo(i, ($event.target as HTMLSelectElement).value as TipoPaso)">
                    <option v-for="t in TIPOS_PASO" :key="t.valor" :value="t.valor">{{ t.texto }}</option>
                  </select>
                  <button type="button" class="mini" :disabled="i === 0" :aria-label="`Subir el paso ${i + 1}`" title="Subir" @click="mover(i, -1)">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg>
                  </button>
                  <button type="button" class="mini" :disabled="i === pasos.length - 1" :aria-label="`Bajar el paso ${i + 1}`" title="Bajar" @click="mover(i, 1)">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                  </button>
                  <button type="button" class="mini" :aria-label="`Quitar el paso ${i + 1}`" title="Quitar" @click="quitar(i)">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17" /></svg>
                  </button>
                </div>
                <template v-if="x.p.tipo === 'enviar'">
                  <input
                    v-model="x.p.texto"
                    class="mono"
                    maxlength="4096"
                    autocomplete="off"
                    spellcheck="false"
                    :placeholder="x.p.formato === 'hex' ? '01 03 00 00 00 0A' : 'AT'"
                    :aria-label="`Qué manda el paso ${i + 1}`"
                    :aria-invalid="!!problemaVisible(x.p)"
                  />
                  <div class="paso-fila">
                    <select v-model="x.p.formato" aria-label="Formato" :title="FORMATOS[x.p.formato].titulo">
                      <option v-for="o in OPCIONES_FORMATO" :key="o.valor" :value="o.valor">{{ o.texto }}</option>
                    </select>
                    <select v-if="x.p.formato === 'hex'" v-model="x.p.suma" aria-label="Suma de control al final" :title="SUMAS[x.p.suma].titulo">
                      <option v-for="o in OPCIONES_SUMA" :key="o.valor" :value="o.valor">{{ o.valor === 'ninguna' ? 'Sin suma' : o.texto }}</option>
                    </select>
                    <select v-else v-model="x.p.fin" aria-label="Fin de línea">
                      <option v-for="o in OPCIONES_FIN" :key="o.valor" :value="o.valor">{{ o.valor === 'nada' ? 'Sin fin de línea' : o.texto }}</option>
                    </select>
                  </div>
                </template>
                <div v-else-if="x.p.tipo === 'esperar'" class="paso-fila">
                  <input v-model.number="x.p.ms" class="mono numero" type="number" min="1" :max="LIMITES_ENVIO.ms" :aria-label="`Milisegundos que espera el paso ${i + 1}`" :aria-invalid="!!problemaVisible(x.p)" />ms
                </div>
                <template v-else>
                  <input
                    v-model="x.p.patron"
                    class="mono"
                    maxlength="500"
                    autocomplete="off"
                    spellcheck="false"
                    placeholder="OK, o /^\+IPD/"
                    :aria-label="`Qué tiene que llegar en el paso ${i + 1}`"
                    :aria-invalid="!!problemaVisible(x.p)"
                  />
                  <div class="paso-fila">
                    hasta
                    <input v-model.number="x.p.limite" class="mono numero" type="number" min="0" :max="LIMITES_ENVIO.ms" :aria-label="`Tiempo límite del paso ${i + 1}, en milisegundos`" />ms
                  </div>
                </template>
                <p v-if="problemaVisible(x.p)" class="problema" role="alert">{{ problemaVisible(x.p) }}</p>
              </li>
            </ol>
            <button type="button" class="boton boton-sec boton-mini agregar-paso" :disabled="pasos.length >= LIMITES_ENVIO.pasos" @click="agregarPaso">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              Paso
            </button>
          </div>
          <p class="ayuda">«Esperar que llegue» mira lo que llegó desde el último envío; con límite 0 espera lo que haga falta. Si no llega a tiempo, la secuencia se frena.</p>
          <div class="control">Vueltas
            <span class="con-unidad">
              <input v-model.number="vueltas" class="mono numero" type="number" min="1" :max="LIMITES_ENVIO.vueltas" :disabled="sinFin" aria-label="Cuántas vueltas da" :aria-invalid="!!problemaVueltas" />
              <Interruptor v-model="sinFin" class="chico" texto="Sin fin" titulo="Da vueltas hasta que la pares" />
            </span>
          </div>
          <p v-if="problemaVueltas" class="problema" role="alert">{{ problemaVueltas }}</p>
        </template>

        <div class="acciones">
          <button class="boton boton-chico" type="submit" :disabled="!!impide" :title="impide || undefined">Guardar</button>
          <button class="boton boton-sec boton-chico" type="button" @click="editando = null">Cancelar</button>
          <button v-if="f.clase !== 'nuevo'" class="boton boton-sec boton-chico borrar" type="button" @click="borrar">Borrar</button>
        </div>
      </form>

      <template v-else-if="f.clase === 'comando'">
        <button class="enviar" type="button" :disabled="!conectado || !!enCurso[f.id]" :title="tituloComando(f.c)" @click="emit('enviar', f.c)">
          <span v-if="enCurso[f.id]" class="led on" aria-hidden="true"></span>
          <svg v-else-if="f.c.cada" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3" /></svg>
          <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          <span class="nombre">{{ f.c.nombre }}</span>
          <span class="carga">
            <span v-if="enCurso[f.id]" class="texto en-curso" aria-live="polite">{{ enCurso[f.id] }}</span>
            <template v-else>
              <span class="texto">{{ f.c.texto || '(solo el fin de línea)' }}</span>
              <span v-if="f.c.perfil" class="etiqueta perfil" :title="`Del perfil ${nombrePerfil(f.c.perfil)}`">{{ nombrePerfil(f.c.perfil) }}</span>
              <span class="etiqueta">{{ etiqueta(f.c) }}</span>
              <span v-if="f.c.cada" class="etiqueta">{{ duracion(f.c.cada) }}</span>
            </template>
          </span>
        </button>
        <button v-if="enCurso[f.id]" class="editar parar" type="button" :aria-label="`Parar ${f.c.nombre}`" :title="`Parar ${f.c.nombre}`" @click="emit('parar', f.id)">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1" fill="currentColor" /></svg>
        </button>
        <button v-else class="editar" type="button" :aria-label="`Editar ${f.c.nombre}`" :title="`Editar ${f.c.nombre}`" @click="abrir(f)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4ZM13 7l4 4" /></svg>
        </button>
      </template>

      <template v-else-if="f.clase === 'secuencia'">
        <button
          class="enviar"
          type="button"
          :disabled="!conectado || !!enCurso[f.id] || !!problemaDeSecuencia(f.s)"
          :title="!conectado ? 'Conectá una placa para correrla' : `Corre ${f.s.nombre}: ${f.s.pasos.length} pasos en orden`"
          @click="emit('correr', f.s)"
        >
          <span v-if="enCurso[f.id]" class="led on" aria-hidden="true"></span>
          <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h10M4 12h7M4 18h10" /><path d="m15 10 5 3-5 3z" fill="currentColor" /></svg>
          <span class="nombre">{{ f.s.nombre }}</span>
          <span class="carga">
            <span v-if="enCurso[f.id]" class="texto en-curso" aria-live="polite">{{ enCurso[f.id] }}</span>
            <span v-else-if="problemaDeSecuencia(f.s)" class="texto error">{{ problemaDeSecuencia(f.s) }}</span>
            <span v-else class="texto">{{ resumenSecuencia(f.s) }}</span>
            <span v-if="f.s.perfil && !enCurso[f.id]" class="etiqueta perfil" :title="`Del perfil ${nombrePerfil(f.s.perfil)}`">{{ nombrePerfil(f.s.perfil) }}</span>
          </span>
        </button>
        <button v-if="enCurso[f.id]" class="editar parar" type="button" :aria-label="`Parar ${f.s.nombre}`" :title="`Parar ${f.s.nombre}`" @click="emit('parar', f.id)">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1" fill="currentColor" /></svg>
        </button>
        <button v-else class="editar" type="button" :aria-label="`Editar ${f.s.nombre}`" :title="`Editar ${f.s.nombre}`" @click="abrir(f)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4ZM13 7l4 4" /></svg>
        </button>
      </template>
    </li>

    <li v-if="!filas.length" class="lista-vacia">
      Guardá acá lo que mandás seguido. Después, un clic y se envía. También secuencias: mandar, esperar la respuesta, seguir.
    </li>
  </ul>

  <div class="panel-pie">
    <button v-if="hayEnCurso" class="boton boton-sec boton-chico parar-todo" type="button" title="Para todo lo que se está mandando solo" @click="emit('pararTodo')">
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1" fill="currentColor" /></svg>
      Parar todo
    </button>
    <span v-else-if="deOtros" :title="`${deOtros} ${deOtros === 1 ? 'es' : 'son'} de otro perfil: aparecen en las pestañas que lo usan`">
      Un clic y se envía · {{ deOtros }} de otros perfiles
    </span>
    <span v-else>Un clic y se envía.</span>
    <button class="boton boton-sec boton-chico" type="button" :disabled="editando === 'nuevo'" @click="abrirNuevo">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      Nuevo
    </button>
  </div>
</template>
