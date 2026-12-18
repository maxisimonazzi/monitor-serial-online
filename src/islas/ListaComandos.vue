<script setup lang="ts">
// Tus comandos y secuencias, como las "send sequences" de Docklight.
// Un comando se manda con un clic; si tiene "Repetir cada", se manda solo cada tanto hasta que lo parás.
// Una secuencia hace sus pasos en orden: mandar, esperar un tiempo, esperar que llegue algo.
// Lo que está en curso muestra cómo va y se para con el cuadrado. El lápiz abre el editor en la misma fila.
// Cada uno puede ser de un perfil: aparece solo en las pestañas que usan ese perfil.
import { computed, nextTick, reactive, ref } from 'vue';
import { t } from '../idiomas/index.ts';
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
  { valor: 'comando', texto: t.listaComandos.comando, titulo: t.listaComandos.ayudaComando },
  { valor: 'secuencia', texto: t.listaComandos.secuencia, titulo: t.listaComandos.ayudaSecuencia },
];
const TIPOS_PASO: { valor: TipoPaso; texto: string }[] = [
  { valor: 'enviar', texto: t.listaComandos.enviar },
  { valor: 'esperar', texto: t.listaComandos.esperar },
  { valor: 'llega', texto: t.listaComandos.llega },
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
    : t.listaComandos.problemaCada(entero(LIMITES_ENVIO.cadaMinimo), entero(LIMITES_ENVIO.ms));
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
  return Number.isInteger(n) && n >= 1 && n <= LIMITES_ENVIO.vueltas ? '' : t.listaComandos.problemaVueltas(entero(LIMITES_ENVIO.vueltas));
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
  if (vacio.value) return t.listaComandos.faltaQueSeManda;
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
    const nombre = borrador.nombre.trim() || borrador.texto.trim() || t.listaComandos.sinNombre;
    const c: Comando = { id, nombre, texto: borrador.texto, fin: borrador.fin, formato: borrador.formato, suma: borrador.suma, cada: cadaMs.value, ...perfil };
    comandos.value = nuevo ? [...comandos.value, c] : comandos.value.map((x) => (x.id === id ? c : x));
  } else {
    const listos = pasos.value.map((x) => x.p);
    const primerEnvio = listos.find((p) => p.tipo === 'enviar');
    const nombre = borrador.nombre.trim() || (primerEnvio?.tipo === 'enviar' && primerEnvio.texto.trim()) || t.listaComandos.nombreSecuencia;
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
  return c.suma === 'ninguna' ? t.listaComandos.hex : SUMAS[c.suma].texto;
}

function tituloComando(c: Comando): string {
  if (!props.conectado) return t.listaComandos.conectaParaEnviar;
  return c.cada ? t.listaComandos.mandaCada(c.nombre, duracion(c.cada)) : t.listaComandos.enviarComando(c.nombre);
}
</script>

<template>
  <ul ref="lista" class="lista" role="tabpanel" :aria-label="t.listaComandos.comandosYSecuencias">
    <li v-for="f in filas" :key="f.id" :class="editando === f.id ? '' : 'cmd'">
      <form v-if="editando === f.id" class="editor" @submit.prevent="guardar" @keydown.esc="editando = null">
        <div v-if="f.clase === 'nuevo'" class="control">{{ t.listaComandos.queEs }}<Segmentos v-model="clase" :opciones="CLASES" :etiqueta="t.listaComandos.queEs" chicos /></div>
        <label class="control">{{ t.listaComandos.nombre }}
          <input v-model="borrador.nombre" maxlength="80" autocomplete="off" :placeholder="clase === 'comando' ? t.listaComandos.ejemploComando : t.listaComandos.ejemploSecuencia" />
        </label>
        <label v-if="perfiles.length" class="control">{{ t.listaComandos.aparece }}
          <select v-model="borrador.perfil" :title="t.listaComandos.ayudaAparece">
            <option value="">{{ t.listaComandos.siempre }}</option>
            <option v-for="p in perfiles" :key="p.id" :value="p.id">{{ t.listaComandos.conPerfil(p.nombre) }}</option>
          </select>
        </label>

        <template v-if="clase === 'comando'">
          <label class="control">{{ t.listaComandos.queSeManda }}
            <input v-model="borrador.texto" class="mono" maxlength="4096" autocomplete="off" spellcheck="false" :aria-invalid="!!problemaTexto" />
          </label>
          <p v-if="problemaTexto" class="problema" role="alert">{{ problemaTexto }}</p>
          <p v-else-if="vistaSuma" class="ayuda">
            <!-- Los pedazos de lugar impar son la suma, que va como código -->
            <template v-for="(pedazo, i) in t.listaComandos.alFinal(vistaSuma)" :key="i">
              <code v-if="i % 2">{{ pedazo }}</code>
              <template v-else>{{ pedazo }}</template>
            </template>
          </p>
          <div class="control">{{ t.listaComandos.formato }}<Segmentos v-model="borrador.formato" :opciones="OPCIONES_FORMATO" :etiqueta="t.listaComandos.formato" chicos /></div>
          <label v-if="borrador.formato === 'hex'" class="control">{{ t.listaComandos.sumaAlFinal }}
            <select v-model="borrador.suma" :title="SUMAS[borrador.suma].titulo">
              <option v-for="o in OPCIONES_SUMA" :key="o.valor" :value="o.valor" :title="o.titulo">{{ o.texto }}</option>
            </select>
          </label>
          <div v-else class="control">{{ t.listaComandos.finDeLinea }}<Segmentos v-model="borrador.fin" :opciones="OPCIONES_FIN" :etiqueta="t.listaComandos.finDeLinea" chicos /></div>
          <label class="control">{{ t.listaComandos.repetirCada }}
            <span class="con-unidad">
              <input v-model="borrador.cada" class="mono numero" inputmode="numeric" autocomplete="off" :aria-invalid="!!problemaCada" />{{ t.listaComandos.ms }}
            </span>
          </label>
          <p v-if="problemaCada" class="problema" role="alert">{{ problemaCada }}</p>
          <p v-else class="ayuda">{{ t.listaComandos.ayudaRepetir }}</p>
        </template>

        <template v-else>
          <div class="control">{{ t.listaComandos.pasos }}
            <ol class="pasos">
              <li v-for="(x, i) in pasos" :key="x.k" class="paso">
                <div class="paso-cabeza">
                  <span class="numero-paso" aria-hidden="true">{{ i + 1 }}</span>
                  <select :value="x.p.tipo" :aria-label="t.listaComandos.queHacePaso(i + 1)" @change="cambiarTipo(i, ($event.target as HTMLSelectElement).value as TipoPaso)">
                    <option v-for="tipo in TIPOS_PASO" :key="tipo.valor" :value="tipo.valor">{{ tipo.texto }}</option>
                  </select>
                  <button type="button" class="mini" :disabled="i === 0" :aria-label="t.listaComandos.subirPaso(i + 1)" :title="t.listaComandos.subir" @click="mover(i, -1)">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg>
                  </button>
                  <button type="button" class="mini" :disabled="i === pasos.length - 1" :aria-label="t.listaComandos.bajarPaso(i + 1)" :title="t.listaComandos.bajar" @click="mover(i, 1)">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                  </button>
                  <button type="button" class="mini" :aria-label="t.listaComandos.quitarPaso(i + 1)" :title="t.listaComandos.quitar" @click="quitar(i)">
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
                    :aria-label="t.listaComandos.queMandaPaso(i + 1)"
                    :aria-invalid="!!problemaVisible(x.p)"
                  />
                  <div class="paso-fila">
                    <select v-model="x.p.formato" :aria-label="t.listaComandos.formato" :title="FORMATOS[x.p.formato].titulo">
                      <option v-for="o in OPCIONES_FORMATO" :key="o.valor" :value="o.valor">{{ o.texto }}</option>
                    </select>
                    <select v-if="x.p.formato === 'hex'" v-model="x.p.suma" :aria-label="t.listaComandos.sumaAlFinal" :title="SUMAS[x.p.suma].titulo">
                      <option v-for="o in OPCIONES_SUMA" :key="o.valor" :value="o.valor">{{ o.valor === 'ninguna' ? t.listaComandos.sinSuma : o.texto }}</option>
                    </select>
                    <select v-else v-model="x.p.fin" :aria-label="t.listaComandos.finDeLinea">
                      <option v-for="o in OPCIONES_FIN" :key="o.valor" :value="o.valor">{{ o.valor === 'nada' ? t.listaComandos.sinFinDeLinea : o.texto }}</option>
                    </select>
                  </div>
                </template>
                <div v-else-if="x.p.tipo === 'esperar'" class="paso-fila">
                  <input v-model.number="x.p.ms" class="mono numero" type="number" min="1" :max="LIMITES_ENVIO.ms" :aria-label="t.listaComandos.msPaso(i + 1)" :aria-invalid="!!problemaVisible(x.p)" />{{ t.listaComandos.ms }}
                </div>
                <template v-else>
                  <input
                    v-model="x.p.patron"
                    class="mono"
                    maxlength="500"
                    autocomplete="off"
                    spellcheck="false"
                    :placeholder="t.listaComandos.ejemploLlega"
                    :aria-label="t.listaComandos.queLlegaPaso(i + 1)"
                    :aria-invalid="!!problemaVisible(x.p)"
                  />
                  <div class="paso-fila">
                    {{ t.listaComandos.hasta }}
                    <input v-model.number="x.p.limite" class="mono numero" type="number" min="0" :max="LIMITES_ENVIO.ms" :aria-label="t.listaComandos.limitePaso(i + 1)" />{{ t.listaComandos.ms }}
                  </div>
                </template>
                <p v-if="problemaVisible(x.p)" class="problema" role="alert">{{ problemaVisible(x.p) }}</p>
              </li>
            </ol>
            <button type="button" class="boton boton-sec boton-mini agregar-paso" :disabled="pasos.length >= LIMITES_ENVIO.pasos" @click="agregarPaso">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              {{ t.listaComandos.paso }}
            </button>
          </div>
          <p class="ayuda">{{ t.listaComandos.ayudaLlega }}</p>
          <div class="control">{{ t.listaComandos.vueltas }}
            <span class="con-unidad">
              <input v-model.number="vueltas" class="mono numero" type="number" min="1" :max="LIMITES_ENVIO.vueltas" :disabled="sinFin" :aria-label="t.listaComandos.cuantasVueltas" :aria-invalid="!!problemaVueltas" />
              <Interruptor v-model="sinFin" class="chico" :texto="t.listaComandos.sinFin" :titulo="t.listaComandos.ayudaSinFin" />
            </span>
          </div>
          <p v-if="problemaVueltas" class="problema" role="alert">{{ problemaVueltas }}</p>
        </template>

        <div class="acciones">
          <button class="boton boton-chico" type="submit" :disabled="!!impide" :title="impide || undefined">{{ t.listaComandos.guardar }}</button>
          <button class="boton boton-sec boton-chico" type="button" @click="editando = null">{{ t.listaComandos.cancelar }}</button>
          <button v-if="f.clase !== 'nuevo'" class="boton boton-sec boton-chico borrar" type="button" @click="borrar">{{ t.listaComandos.borrar }}</button>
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
              <span class="texto">{{ f.c.texto || t.listaComandos.soloFin }}</span>
              <span v-if="f.c.perfil" class="etiqueta perfil" :title="t.listaComandos.delPerfil(nombrePerfil(f.c.perfil))">{{ nombrePerfil(f.c.perfil) }}</span>
              <span class="etiqueta">{{ etiqueta(f.c) }}</span>
              <span v-if="f.c.cada" class="etiqueta">{{ duracion(f.c.cada) }}</span>
            </template>
          </span>
        </button>
        <button v-if="enCurso[f.id]" class="editar parar" type="button" :aria-label="t.listaComandos.parar(f.c.nombre)" :title="t.listaComandos.parar(f.c.nombre)" @click="emit('parar', f.id)">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1" fill="currentColor" /></svg>
        </button>
        <button v-else class="editar" type="button" :aria-label="t.listaComandos.editar(f.c.nombre)" :title="t.listaComandos.editar(f.c.nombre)" @click="abrir(f)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4ZM13 7l4 4" /></svg>
        </button>
      </template>

      <template v-else-if="f.clase === 'secuencia'">
        <button
          class="enviar"
          type="button"
          :disabled="!conectado || !!enCurso[f.id] || !!problemaDeSecuencia(f.s)"
          :title="!conectado ? t.listaComandos.conectaParaCorrer : t.listaComandos.correSecuencia(f.s.nombre, f.s.pasos.length, entero(f.s.pasos.length))"
          @click="emit('correr', f.s)"
        >
          <span v-if="enCurso[f.id]" class="led on" aria-hidden="true"></span>
          <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h10M4 12h7M4 18h10" /><path d="m15 10 5 3-5 3z" fill="currentColor" /></svg>
          <span class="nombre">{{ f.s.nombre }}</span>
          <span class="carga">
            <span v-if="enCurso[f.id]" class="texto en-curso" aria-live="polite">{{ enCurso[f.id] }}</span>
            <span v-else-if="problemaDeSecuencia(f.s)" class="texto error">{{ problemaDeSecuencia(f.s) }}</span>
            <span v-else class="texto">{{ resumenSecuencia(f.s) }}</span>
            <span v-if="f.s.perfil && !enCurso[f.id]" class="etiqueta perfil" :title="t.listaComandos.delPerfil(nombrePerfil(f.s.perfil))">{{ nombrePerfil(f.s.perfil) }}</span>
          </span>
        </button>
        <button v-if="enCurso[f.id]" class="editar parar" type="button" :aria-label="t.listaComandos.parar(f.s.nombre)" :title="t.listaComandos.parar(f.s.nombre)" @click="emit('parar', f.id)">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1" fill="currentColor" /></svg>
        </button>
        <button v-else class="editar" type="button" :aria-label="t.listaComandos.editar(f.s.nombre)" :title="t.listaComandos.editar(f.s.nombre)" @click="abrir(f)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4ZM13 7l4 4" /></svg>
        </button>
      </template>
    </li>

    <li v-if="!filas.length" class="lista-vacia">
      {{ t.listaComandos.vacia }}
    </li>
  </ul>

  <div class="panel-pie">
    <button v-if="hayEnCurso" class="boton boton-sec boton-chico parar-todo" type="button" :title="t.listaComandos.ayudaPararTodo" @click="emit('pararTodo')">
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1" fill="currentColor" /></svg>
      {{ t.listaComandos.pararTodo }}
    </button>
    <span v-else-if="deOtros" :title="t.listaComandos.ayudaDeOtros(deOtros, entero(deOtros))">
      {{ t.listaComandos.unClicDeOtros(deOtros, entero(deOtros)) }}
    </span>
    <span v-else>{{ t.listaComandos.unClic }}</span>
    <button class="boton boton-sec boton-chico" type="button" :disabled="editando === 'nuevo'" @click="abrirNuevo">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      {{ t.listaComandos.nuevo }}
    </button>
  </div>
</template>
