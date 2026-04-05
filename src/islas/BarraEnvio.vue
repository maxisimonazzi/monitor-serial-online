<script lang="ts">
import { Historial } from '../lib/envio.ts';
/** Lo que se mandó, uno para todas las pestañas: así ↑ trae lo último que se mandó a cualquier placa. */
let historialCompartido: Historial | null = null;
</script>

<script setup lang="ts">
// La barra de abajo: lo que se le manda a la placa. Texto, texto con escapes, bytes en hex (con su suma
// de control, si se elige una), tecla por tecla (para el REPL de MicroPython y los menús que esperan
// una tecla) o, cortando en tramas Modbus, un pedido armado con sus campos. Tecla por tecla, en un
// celular aparecen las teclas que su teclado no tiene (Esc, Tab, las flechas). El clip manda un archivo.
import { computed, onMounted, ref, useId, watch } from 'vue';
import { guardar, leer, revisarHistorial, type ModoEnvio } from '../lib/ajustes.ts';
import { bytesDeSuma, SUMAS, type Suma } from '../lib/crc.ts';
import { FINES, FORMATOS, leerHex, prepararEnvio, textoHex, type Fin } from '../lib/envio.ts';
import { armarPedido, type Pedido } from '../lib/modbus.ts';
import { bytesDePegado, bytesDeTecla } from '../lib/teclas.ts';
import CamposModbus from './CamposModbus.vue';
import Interruptor from './Interruptor.vue';
import Segmentos from './Segmentos.vue';

/** ocupado: por qué no se puede mandar aunque la placa esté conectada (por ejemplo, está saliendo un archivo). */
const props = defineProps<{ conectado: boolean; hayModbus: boolean; ocupado?: string }>();
const modo = defineModel<ModoEnvio>('modo', { required: true });
const fin = defineModel<Fin>('fin', { required: true });
const suma = defineModel<Suma>('suma', { required: true });
const eco = defineModel<boolean>('eco', { required: true });
const pedido = defineModel<Pedido>('pedido', { required: true });
const emit = defineEmits<{ enviar: [bytes: Uint8Array, eco: boolean]; archivo: [] }>();
const uid = useId();

const MODOS_BASE: { valor: ModoEnvio; texto: string; titulo: string }[] = [
  ...(Object.keys(FORMATOS) as (keyof typeof FORMATOS)[]).map((valor) => ({ valor, ...FORMATOS[valor] })),
  { valor: 'teclas', texto: 'Teclas', titulo: 'Cada tecla va en el momento, como en una terminal: para el REPL de MicroPython y los menús que esperan una tecla' },
];
const MODO_MODBUS = { valor: 'modbus' as const, texto: 'Modbus', titulo: 'Arma un pedido Modbus RTU (03, 04, 06 o 16) con su CRC' };
const MODOS = computed(() => (props.hayModbus ? [MODO_MODBUS, ...MODOS_BASE] : MODOS_BASE));
const OPCIONES_FIN = (Object.keys(FINES) as Fin[]).map((valor) => ({ valor, texto: FINES[valor].texto }));
const OPCIONES_SUMA = (Object.keys(SUMAS) as Suma[]).map((valor) => ({ valor, ...SUMAS[valor] }));
/** Las teclas que el teclado de un celular no tiene, para el modo Teclas. */
// Las flechas van dibujadas: en la letra mono ← y → salen más chicas que ↑ y ↓
const TECLAS_EXTRA = [
  { tecla: 'Escape', texto: 'Esc' },
  { tecla: 'Tab', texto: 'Tab' },
  { tecla: 'ArrowLeft', nombre: 'Flecha a la izquierda', trazo: 'M19 12H5M11 6l-6 6 6 6' },
  { tecla: 'ArrowUp', nombre: 'Flecha arriba', trazo: 'M12 19V5M6 11l6-6 6 6' },
  { tecla: 'ArrowDown', nombre: 'Flecha abajo', trazo: 'M12 5v14M6 13l6 6 6-6' },
  { tecla: 'ArrowRight', nombre: 'Flecha a la derecha', trazo: 'M5 12h14M13 6l6 6-6 6' },
];

const mensaje = ref('');
const campo = ref<HTMLInputElement | null>(null);
let historial = new Historial();

const teclas = computed(() => modo.value === 'teclas');
const modbus = computed(() => modo.value === 'modbus');
/** El pedido Modbus armado, o qué le falta. */
const armado = computed(() => armarPedido(pedido.value));
/** Lo que está mal escrito (en hex o en el pedido Modbus). */
const problema = computed(() => {
  if (modbus.value) return 'error' in armado.value ? armado.value.error : '';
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
  if (props.ocupado) return props.ocupado;
  if (!props.conectado) return 'Conectá una placa para enviar';
  if (teclas.value) return 'Cada tecla va directo a la placa   ·   Ctrl+C corta, Ctrl+D reinicia';
  if (modo.value === 'hex') return 'Bytes en hex, por ejemplo 01 03 00 00 00 0A';
  if (modo.value === 'escapes') return 'Escribí y Enter   ·   \\r \\n \\t \\xFF se mandan como bytes';
  return 'Escribí y Enter   ·   ↑ ↓ lo que mandaste antes';
});

onMounted(() => {
  historial = historialCompartido ??= new Historial(leer('historial', revisarHistorial));
});

// En modo Teclas el campo queda vacío: lo que se escribe se va en el momento
watch(teclas, (si) => {
  if (si) mensaje.value = '';
});

function enviarMensaje(): void {
  if (!props.conectado || teclas.value) return;
  if (modbus.value) {
    if ('bytes' in armado.value) emit('enviar', armado.value.bytes, eco.value);
    return;
  }
  const texto = mensaje.value;
  if (texto === '' && (fin.value === 'nada' || modo.value === 'hex')) return;
  const envio = prepararEnvio(texto, fin.value, modo.value as Exclude<ModoEnvio, 'teclas' | 'modbus'>, suma.value);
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

/** Una de las teclas de pantalla: se manda como si se hubiera apretado. */
function mandarTecla(tecla: string): void {
  const bytes = bytesDeTecla({ key: tecla, ctrlKey: false, altKey: false, metaKey: false }, fin.value);
  if (bytes) emit('enviar', bytes, false);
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
      <CamposModbus v-if="modbus" v-model="pedido" :desactivado="!conectado">
        <span v-if="problema" class="trama mal" role="alert">{{ problema }}</span>
        <span v-else-if="'bytes' in armado" class="trama" :title="`La trama que se manda: ${textoHex(armado.bytes)}. Los dos últimos bytes son el CRC.`">
          <span class="cuerpo">{{ textoHex(armado.bytes.subarray(0, -2)) }}</span>
          <span class="crc">{{ textoHex(armado.bytes.subarray(-2)) }}</span>
        </span>
      </CamposModbus>
      <label v-if="!modbus" class="solo-lector" :for="`${uid}-mensaje`">Mensaje para enviar</label>
      <input
        v-if="!modbus"
        :id="`${uid}-mensaje`"
        ref="campo"
        v-model="mensaje"
        autocomplete="off"
        spellcheck="false"
        autocapitalize="off"
        autocorrect="off"
        enterkeyhint="send"
        :class="{ mono: modo !== 'texto' }"
        :disabled="!conectado"
        :placeholder="ayuda"
        :title="teclas ? 'Cada tecla va a la placa, también Tab y Esc. Shift+Tab sale del campo.' : undefined"
        :aria-invalid="!!problema"
        :aria-describedby="problema ? `${uid}-problema` : undefined"
        @keydown="tecla"
        @input="alEscribir"
        @paste="pegar"
      />
      <span v-if="problema && !modbus" :id="`${uid}-problema`" class="problema" role="alert">{{ problema }}</span>
      <span v-else-if="vistaSuma" class="extra" :title="`${SUMAS[suma].texto} de lo escrito: va al final`">{{ vistaSuma }}</span>
    </div>
    <template v-if="modo === 'hex'">
      <label class="rotulo" :for="`${uid}-suma`">Suma</label>
      <select :id="`${uid}-suma`" v-model="suma" class="suma" :title="SUMAS[suma].titulo">
        <option v-for="o in OPCIONES_SUMA" :key="o.valor" :value="o.valor">{{ o.texto }}</option>
      </select>
    </template>
    <template v-else-if="!modbus">
      <span class="rotulo">Fin</span>
      <Segmentos v-model="fin" :opciones="OPCIONES_FIN" :etiqueta="teclas ? 'Lo que manda Enter' : 'Fin de línea'" />
    </template>
    <template v-if="!teclas">
      <Interruptor v-model="eco" texto="Eco" titulo="Mostrar en la consola lo que mandás. Apagalo si la placa ya lo repite." />
      <button
        class="boton boton-sec archivo solo-ancho"
        type="button"
        :disabled="!conectado"
        aria-label="Mandar un archivo"
        title="Manda un archivo a la placa, en pedazos (también lo podés soltar sobre la consola)"
        @click="emit('archivo')"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7" /></svg>
      </button>
      <button class="boton" type="submit" :disabled="!conectado || !!problema">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        Enviar
      </button>
    </template>
    <template v-else>
      <!-- Apretarlas no le saca el foco al campo: el teclado del celular no se cierra -->
      <div class="teclas-extra" role="group" aria-label="Teclas que el teclado del celular no tiene">
        <button
          v-for="t in TECLAS_EXTRA"
          :key="t.tecla"
          class="boton boton-sec"
          type="button"
          :disabled="!conectado"
          :aria-label="t.nombre"
          @mousedown.prevent
          @click="mandarTecla(t.tecla)"
        >
          <svg v-if="t.trazo" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="t.trazo" /></svg>
          <template v-else>{{ t.texto }}</template>
        </button>
      </div>
      <button class="boton boton-sec" type="button" :disabled="!conectado" title="Manda Ctrl+C: corta lo que está corriendo" @mousedown.prevent @click="control(3)">Ctrl+C</button>
      <button class="boton boton-sec" type="button" :disabled="!conectado" title="Manda Ctrl+D: en MicroPython, reinicia" @mousedown.prevent @click="control(4)">Ctrl+D</button>
    </template>
  </form>
</template>
