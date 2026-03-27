<script setup lang="ts">
// La barra de abajo: lo que se le manda a la placa. Texto, texto con escapes, bytes en hex (con su suma
// de control, si se elige una), o tecla por tecla (para el REPL de MicroPython y los menús que esperan
// una tecla).
import { computed, onMounted, ref, watch } from 'vue';
import { guardar, leer, revisarHistorial, type ModoEnvio } from '../lib/ajustes.ts';
import { bytesDeSuma, SUMAS, type Suma } from '../lib/crc.ts';
import { FINES, FORMATOS, Historial, leerHex, prepararEnvio, textoHex, type Fin } from '../lib/envio.ts';
import { bytesDePegado, bytesDeTecla } from '../lib/teclas.ts';
import Interruptor from './Interruptor.vue';
import Segmentos from './Segmentos.vue';

const props = defineProps<{ conectado: boolean }>();
const modo = defineModel<ModoEnvio>('modo', { required: true });
const fin = defineModel<Fin>('fin', { required: true });
const suma = defineModel<Suma>('suma', { required: true });
const eco = defineModel<boolean>('eco', { required: true });
const emit = defineEmits<{ enviar: [bytes: Uint8Array, eco: boolean] }>();

const MODOS: { valor: ModoEnvio; texto: string; titulo: string }[] = [
  ...(Object.keys(FORMATOS) as (keyof typeof FORMATOS)[]).map((valor) => ({ valor, ...FORMATOS[valor] })),
  { valor: 'teclas', texto: 'Teclas', titulo: 'Cada tecla va en el momento, como en una terminal: para el REPL de MicroPython y los menús que esperan una tecla' },
];
const OPCIONES_FIN = (Object.keys(FINES) as Fin[]).map((valor) => ({ valor, texto: FINES[valor].texto }));
const OPCIONES_SUMA = (Object.keys(SUMAS) as Suma[]).map((valor) => ({ valor, ...SUMAS[valor] }));

const mensaje = ref('');
const campo = ref<HTMLInputElement | null>(null);
let historial = new Historial();

const teclas = computed(() => modo.value === 'teclas');
/** Lo que está mal escrito (solo en hex puede pasar). */
const problema = computed(() => {
  if (modo.value !== 'hex' || !mensaje.value.trim()) return '';
  return prepararEnvio(mensaje.value, fin.value, 'hex').error ?? '';
});
/** En hex, la suma que se va a agregar al final, para verla antes de mandar: "+ C5 CD". */
const vistaSuma = computed(() => {
  if (modo.value !== 'hex' || suma.value === 'ninguna' || problema.value) return '';
  const bytes = leerHex(mensaje.value);
  return typeof bytes === 'string' || !bytes.length ? '' : `+ ${textoHex(bytesDeSuma(suma.value, bytes))}`;
});
const ayuda = computed(() => {
  if (!props.conectado) return 'Conectá una placa para enviar';
  if (teclas.value) return 'Cada tecla va directo a la placa   ·   Ctrl+C corta, Ctrl+D reinicia';
  if (modo.value === 'hex') return 'Bytes en hex, por ejemplo 01 03 00 00 00 0A';
  if (modo.value === 'escapes') return 'Escribí y Enter   ·   \\r \\n \\t \\xFF se mandan como bytes';
  return 'Escribí y Enter para enviar   ·   ↑ ↓ para lo que mandaste antes';
});

onMounted(() => {
  historial = new Historial(leer('historial', revisarHistorial));
});

// En modo Teclas el campo queda vacío: lo que se escribe se va en el momento
watch(teclas, (si) => {
  if (si) mensaje.value = '';
});

function enviarMensaje(): void {
  if (!props.conectado || teclas.value) return;
  const texto = mensaje.value;
  if (texto === '' && (fin.value === 'nada' || modo.value === 'hex')) return;
  const envio = prepararEnvio(texto, fin.value, modo.value as Exclude<ModoEnvio, 'teclas'>, suma.value);
  if (!envio.bytes) return;
  historial.agregar(texto);
  guardar('historial', historial.todos());
  mensaje.value = '';
  emit('enviar', envio.bytes, eco.value);
}

function tecla(e: KeyboardEvent): void {
  if (teclas.value) {
    if (!props.conectado) return;
    const bytes = bytesDeTecla(e, fin.value);
    if (!bytes) return;
    e.preventDefault();
    emit('enviar', bytes, false);
    return;
  }
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  const texto = e.key === 'ArrowUp' ? historial.anterior(mensaje.value) : historial.siguiente();
  if (texto === null) return;
  e.preventDefault();
  mensaje.value = texto;
  const entrada = e.target as HTMLInputElement;
  requestAnimationFrame(() => entrada.setSelectionRange(texto.length, texto.length));
}

/**
 * Lo que llega al campo sin pasar por una tecla conocida (el teclado de pantalla de Android, las letras
 * con tilde que se arman con dos teclas): se manda y el campo vuelve a quedar vacío.
 */
function alEscribir(e: Event): void {
  if (!teclas.value) return;
  const entrada = e.target as HTMLInputElement;
  const texto = entrada.value;
  entrada.value = '';
  mensaje.value = '';
  if (texto && props.conectado) emit('enviar', bytesDePegado(texto, fin.value), false);
}

function pegar(e: ClipboardEvent): void {
  if (!teclas.value) return;
  e.preventDefault();
  const texto = e.clipboardData?.getData('text') ?? '';
  if (texto && props.conectado) emit('enviar', bytesDePegado(texto, fin.value), false);
}

function control(codigo: number): void {
  emit('enviar', Uint8Array.of(codigo), false);
  campo.value?.focus();
}

/** Para que el monitor pueda llevar el foco acá (por ejemplo, al elegir un comando). */
defineExpose({ enfocar: () => campo.value?.focus() });
</script>

<template>
  <form class="envio" :class="{ teclas }" @submit.prevent="enviarMensaje">
    <div class="campo-envio">
      <select v-model="modo" aria-label="Cómo se manda" :title="MODOS.find((m) => m.valor === modo)?.titulo">
        <option v-for="m in MODOS" :key="m.valor" :value="m.valor">{{ m.texto }}</option>
      </select>
      <label class="solo-lector" for="mensaje">Mensaje para enviar</label>
      <input
        id="mensaje"
        ref="campo"
        v-model="mensaje"
        autocomplete="off"
        spellcheck="false"
        :class="{ mono: modo !== 'texto' }"
        :disabled="!conectado"
        :placeholder="ayuda"
        :title="teclas ? 'Cada tecla va a la placa, también Tab y Esc. Shift+Tab sale del campo.' : undefined"
        :aria-invalid="!!problema"
        :aria-describedby="problema ? 'problema-envio' : undefined"
        @keydown="tecla"
        @input="alEscribir"
        @paste="pegar"
      />
      <span v-if="problema" id="problema-envio" class="problema" role="alert">{{ problema }}</span>
      <span v-else-if="vistaSuma" class="extra" :title="`${SUMAS[suma].texto} de lo escrito: va al final`">{{ vistaSuma }}</span>
    </div>
    <template v-if="modo === 'hex'">
      <label class="rotulo" for="suma-envio">Suma</label>
      <select id="suma-envio" v-model="suma" class="suma" :title="SUMAS[suma].titulo">
        <option v-for="o in OPCIONES_SUMA" :key="o.valor" :value="o.valor">{{ o.texto }}</option>
      </select>
    </template>
    <template v-else>
      <span class="rotulo">Fin</span>
      <Segmentos v-model="fin" :opciones="OPCIONES_FIN" :etiqueta="teclas ? 'Lo que manda Enter' : 'Fin de línea'" />
    </template>
    <template v-if="!teclas">
      <Interruptor v-model="eco" texto="Eco" titulo="Mostrar en la consola lo que mandás. Apagalo si la placa ya lo repite." />
      <button class="boton" type="submit" :disabled="!conectado || !!problema">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        Enviar
      </button>
    </template>
    <template v-else>
      <button class="boton boton-sec" type="button" :disabled="!conectado" title="Manda Ctrl+C: corta lo que está corriendo" @click="control(3)">Ctrl+C</button>
      <button class="boton boton-sec" type="button" :disabled="!conectado" title="Manda Ctrl+D: en MicroPython, reinicia" @click="control(4)">Ctrl+D</button>
    </template>
  </form>
</template>
