<script setup lang="ts">
// La barra de abajo: lo que se le manda a la placa. Texto, texto con escapes o bytes en hex.
import { computed, onMounted, ref } from 'vue';
import { guardar, leer, revisarHistorial } from '../lib/ajustes.ts';
import { FINES, FORMATOS, Historial, prepararEnvio, type Fin, type Formato } from '../lib/envio.ts';
import Interruptor from './Interruptor.vue';
import Segmentos from './Segmentos.vue';

const props = defineProps<{ conectado: boolean }>();
const modo = defineModel<Formato>('modo', { required: true });
const fin = defineModel<Fin>('fin', { required: true });
const eco = defineModel<boolean>('eco', { required: true });
const emit = defineEmits<{ enviar: [bytes: Uint8Array, eco: boolean] }>();

const MODOS = (Object.keys(FORMATOS) as Formato[]).map((valor) => ({ valor, ...FORMATOS[valor] }));
const OPCIONES_FIN = (Object.keys(FINES) as Fin[]).map((valor) => ({ valor, texto: FINES[valor].texto }));

const mensaje = ref('');
const campo = ref<HTMLInputElement | null>(null);
let historial = new Historial();

/** Lo que está mal escrito (solo en hex puede pasar). */
const problema = computed(() => {
  if (modo.value !== 'hex' || !mensaje.value.trim()) return '';
  return prepararEnvio(mensaje.value, fin.value, 'hex').error ?? '';
});
const ayuda = computed(() => {
  if (!props.conectado) return 'Conectá una placa para enviar';
  if (modo.value === 'hex') return 'Bytes en hex, por ejemplo 01 03 00 00 00 0A';
  if (modo.value === 'escapes') return 'Escribí y Enter   ·   \\r \\n \\t \\xFF se mandan como bytes';
  return 'Escribí y Enter para enviar   ·   ↑ ↓ para lo que mandaste antes';
});

onMounted(() => {
  historial = new Historial(leer('historial', revisarHistorial));
});

function enviarMensaje(): void {
  if (!props.conectado) return;
  const texto = mensaje.value;
  if (texto === '' && (fin.value === 'nada' || modo.value === 'hex')) return;
  const envio = prepararEnvio(texto, fin.value, modo.value);
  if (!envio.bytes) return;
  historial.agregar(texto);
  guardar('historial', historial.todos());
  mensaje.value = '';
  emit('enviar', envio.bytes, eco.value);
}

function tecla(e: KeyboardEvent): void {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  const texto = e.key === 'ArrowUp' ? historial.anterior(mensaje.value) : historial.siguiente();
  if (texto === null) return;
  e.preventDefault();
  mensaje.value = texto;
  const entrada = e.target as HTMLInputElement;
  requestAnimationFrame(() => entrada.setSelectionRange(texto.length, texto.length));
}

/** Para que el monitor pueda llevar el foco acá (por ejemplo, al elegir un comando). */
defineExpose({ enfocar: () => campo.value?.focus() });
</script>

<template>
  <form class="envio" @submit.prevent="enviarMensaje">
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
        :aria-invalid="!!problema"
        :aria-describedby="problema ? 'problema-envio' : undefined"
        @keydown="tecla"
      />
      <span v-if="problema" id="problema-envio" class="problema" role="alert">{{ problema }}</span>
    </div>
    <span class="rotulo">Fin</span>
    <Segmentos
      v-model="fin"
      :opciones="OPCIONES_FIN"
      etiqueta="Fin de línea"
      :desactivado="modo === 'hex'"
    />
    <Interruptor v-model="eco" texto="Eco" titulo="Mostrar en la consola lo que mandás. Apagalo si la placa ya lo repite." />
    <button class="boton" type="submit" :disabled="!conectado || !!problema">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
      Enviar
    </button>
  </form>
</template>
