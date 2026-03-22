<script setup lang="ts">
// Tu lista de comandos, como las "send sequences" de Docklight: cada fila se manda con un clic.
// El lápiz abre el editor en la misma fila; "Nuevo" agrega uno al final.
import { computed, nextTick, reactive, ref } from 'vue';
import { nuevoId, type Comando } from '../lib/ajustes.ts';
import { FINES, FORMATOS, prepararEnvio, type Fin, type Formato } from '../lib/envio.ts';
import Segmentos from './Segmentos.vue';

const comandos = defineModel<Comando[]>({ required: true });
defineProps<{ conectado: boolean }>();
const emit = defineEmits<{ enviar: [comando: Comando] }>();

const OPCIONES_FIN = (Object.keys(FINES) as Fin[]).map((valor) => ({ valor, texto: FINES[valor].texto }));
const OPCIONES_FORMATO = (Object.keys(FORMATOS) as Formato[]).map((valor) => ({ valor, ...FORMATOS[valor] }));

/** El id del comando que se está editando, 'nuevo' o null. */
const editando = ref<string | null>(null);
const borrador = reactive({ nombre: '', texto: '', fin: 'lf' as Fin, formato: 'texto' as Formato });
const lista = ref<HTMLElement | null>(null);

const problema = computed(() =>
  borrador.formato === 'hex' && borrador.texto.trim() ? (prepararEnvio(borrador.texto, borrador.fin, 'hex').error ?? '') : '',
);
const vacio = computed(() => borrador.texto === '' && (borrador.fin === 'nada' || borrador.formato === 'hex'));

async function abrirEditor(id: string, c?: Comando): Promise<void> {
  editando.value = id;
  borrador.nombre = c?.nombre ?? '';
  borrador.texto = c?.texto ?? '';
  borrador.fin = c?.fin ?? 'lf';
  borrador.formato = c?.formato ?? 'texto';
  await nextTick();
  const campo = lista.value?.querySelector<HTMLInputElement>('.editor input');
  campo?.focus();
  campo?.scrollIntoView({ block: 'nearest' });
}

function guardar(): void {
  if (vacio.value || problema.value) return;
  const nombre = borrador.nombre.trim() || borrador.texto.trim() || 'Sin nombre';
  const datos = { nombre, texto: borrador.texto, fin: borrador.fin, formato: borrador.formato };
  if (editando.value === 'nuevo') comandos.value = [...comandos.value, { id: nuevoId(), ...datos }];
  else comandos.value = comandos.value.map((c) => (c.id === editando.value ? { ...c, ...datos } : c));
  editando.value = null;
}

function borrar(): void {
  comandos.value = comandos.value.filter((c) => c.id !== editando.value);
  editando.value = null;
}
</script>

<template>
  <section class="huella comandos" data-ref="S1" aria-labelledby="t-comandos">
    <div class="panel-cabeza"><h2 id="t-comandos">Comandos</h2></div>

    <ul ref="lista" class="lista">
      <li v-for="c in comandos" :key="c.id" :class="editando === c.id ? '' : 'cmd'">
        <template v-if="editando !== c.id">
          <button
            class="enviar"
            type="button"
            :disabled="!conectado"
            :title="conectado ? `Enviar ${c.nombre}` : 'Conectá una placa para enviar'"
            @click="emit('enviar', c)"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
            <span class="nombre">{{ c.nombre }}</span>
            <span class="carga">
              <span class="texto">{{ c.texto || '(solo el fin de línea)' }}</span>
              <span v-if="c.formato === 'hex'" class="etiqueta">HEX</span>
              <span v-else class="etiqueta">{{ FINES[c.fin].texto }}</span>
            </span>
          </button>
          <button class="editar" type="button" :aria-label="`Editar ${c.nombre}`" :title="`Editar ${c.nombre}`" @click="abrirEditor(c.id, c)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4ZM13 7l4 4" /></svg>
          </button>
        </template>
        <form v-else class="editor" @submit.prevent="guardar" @keydown.esc="editando = null">
          <label class="control">Nombre<input v-model="borrador.nombre" maxlength="80" autocomplete="off" placeholder="Por ejemplo: Pedir estado" /></label>
          <label class="control">Qué se manda<input v-model="borrador.texto" class="mono" maxlength="4096" autocomplete="off" spellcheck="false" :aria-invalid="!!problema" /></label>
          <p v-if="problema" class="problema" role="alert">{{ problema }}</p>
          <div class="control">Formato<Segmentos v-model="borrador.formato" :opciones="OPCIONES_FORMATO" etiqueta="Formato" chicos /></div>
          <div class="control">Fin de línea<Segmentos v-model="borrador.fin" :opciones="OPCIONES_FIN" etiqueta="Fin de línea" chicos :desactivado="borrador.formato === 'hex'" /></div>
          <div class="acciones">
            <button class="boton boton-chico" type="submit" :disabled="vacio || !!problema">Guardar</button>
            <button class="boton boton-sec boton-chico" type="button" @click="editando = null">Cancelar</button>
            <button class="boton boton-sec boton-chico borrar" type="button" @click="borrar">Borrar</button>
          </div>
        </form>
      </li>

      <li v-if="editando === 'nuevo'">
        <form class="editor" @submit.prevent="guardar" @keydown.esc="editando = null">
          <label class="control">Nombre<input v-model="borrador.nombre" maxlength="80" autocomplete="off" placeholder="Por ejemplo: Pedir estado" /></label>
          <label class="control">Qué se manda<input v-model="borrador.texto" class="mono" maxlength="4096" autocomplete="off" spellcheck="false" :aria-invalid="!!problema" /></label>
          <p v-if="problema" class="problema" role="alert">{{ problema }}</p>
          <div class="control">Formato<Segmentos v-model="borrador.formato" :opciones="OPCIONES_FORMATO" etiqueta="Formato" chicos /></div>
          <div class="control">Fin de línea<Segmentos v-model="borrador.fin" :opciones="OPCIONES_FIN" etiqueta="Fin de línea" chicos :desactivado="borrador.formato === 'hex'" /></div>
          <div class="acciones">
            <button class="boton boton-chico" type="submit" :disabled="vacio || !!problema">Guardar</button>
            <button class="boton boton-sec boton-chico" type="button" @click="editando = null">Cancelar</button>
          </div>
        </form>
      </li>

      <li v-if="!comandos.length && editando !== 'nuevo'" class="lista-vacia">
        Guardá acá lo que mandás seguido. Después, un clic y se envía.
      </li>
    </ul>

    <div class="panel-pie">
      <span>Un clic y se envía.</span>
      <button class="boton boton-sec boton-chico" type="button" :disabled="editando === 'nuevo'" @click="abrirEditor('nuevo')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        Nuevo
      </button>
    </div>
  </section>
</template>
