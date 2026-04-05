<script setup lang="ts">
// Perfiles: cómo se habla con cada placa (velocidad, bits, señales, reset, fin de línea), guardado con
// un nombre para volver a eso con un clic. El que se carga queda como el perfil de la pestaña: sus
// comandos y sus reglas valen ahí.
import { nextTick, ref } from 'vue';
import { perfilDe, perfilEnUso, type Ajustes, type Perfil } from '../lib/ajustes.ts';
import { FINES } from '../lib/envio.ts';
import { resumen } from '../lib/puerto.ts';
import { RESETS } from '../lib/reset.ts';

const perfiles = defineModel<Perfil[]>({ required: true });
/** El perfil de esta pestaña ('' si ninguno). */
const perfil = defineModel<string>('perfil', { required: true });
const props = defineProps<{ ajustes: Ajustes }>();
const emit = defineEmits<{ cargar: [perfil: Perfil] }>();

const editando = ref<string | null>(null);
const nombre = ref('');
const lista = ref<HTMLElement | null>(null);

function describir(p: Perfil): string {
  return `${resumen(p.opciones)} · ${RESETS[p.reset].nombre} · ${FINES[p.fin].texto}`;
}

async function abrirEditor(id: string, p?: Perfil): Promise<void> {
  editando.value = id;
  nombre.value = p?.nombre ?? '';
  await nextTick();
  const campo = lista.value?.querySelector<HTMLInputElement>('.editor input');
  campo?.focus();
  campo?.scrollIntoView({ block: 'nearest' });
}

function guardar(): void {
  const n = nombre.value.trim();
  if (!n) return;
  if (editando.value === 'nuevo') {
    // Lo recién guardado es cómo está la pestaña: queda como su perfil
    const nuevo = perfilDe(props.ajustes, n);
    perfiles.value = [...perfiles.value, nuevo];
    perfil.value = nuevo.id;
  } else perfiles.value = perfiles.value.map((p) => (p.id === editando.value ? { ...p, nombre: n } : p));
  editando.value = null;
}

/** Guarda en el perfil cómo está todo ahora. */
function actualizar(): void {
  const n = nombre.value.trim();
  perfiles.value = perfiles.value.map((p) => (p.id === editando.value ? perfilDe(props.ajustes, n || p.nombre, p.id) : p));
  editando.value = null;
}

function borrar(): void {
  if (perfil.value === editando.value) perfil.value = '';
  perfiles.value = perfiles.value.filter((p) => p.id !== editando.value);
  editando.value = null;
}
</script>

<template>
  <ul ref="lista" class="lista" role="tabpanel" aria-label="Perfiles">
    <li v-for="p in perfiles" :key="p.id" :class="editando === p.id ? '' : 'cmd'">
      <template v-if="editando !== p.id">
        <button class="enviar" type="button" :title="`Usar ${p.nombre}: ${describir(p)}`" @click="emit('cargar', p)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h10M4 12h16M4 17h7" /><circle cx="17" cy="7" r="2" /><circle cx="14" cy="17" r="2" /></svg>
          <span class="nombre">{{ p.nombre }}</span>
          <span class="carga">
            <span class="texto">{{ describir(p) }}</span>
            <span
              v-if="p.id === perfil"
              class="etiqueta en-uso"
              :title="perfilEnUso(p, ajustes) ? 'Es el perfil de esta pestaña' : 'Es el perfil de esta pestaña, con algo cambiado desde que se cargó'"
            >
              {{ perfilEnUso(p, ajustes) ? 'EN USO' : 'EN USO, CAMBIADO' }}
            </span>
          </span>
        </button>
        <button class="editar" type="button" :aria-label="`Editar ${p.nombre}`" :title="`Editar ${p.nombre}`" @click="abrirEditor(p.id, p)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4ZM13 7l4 4" /></svg>
        </button>
      </template>
      <form v-else class="editor" @submit.prevent="guardar" @keydown.esc="editando = null">
        <label class="control">Nombre<input v-model="nombre" maxlength="80" autocomplete="off" /></label>
        <p class="ayuda">Guardado: {{ describir(p) }}</p>
        <div class="acciones">
          <button class="boton boton-chico" type="submit" :disabled="!nombre.trim()">Guardar</button>
          <button class="boton boton-sec boton-chico" type="button" title="Reemplaza lo guardado por cómo está todo ahora" @click="actualizar">Usar lo de ahora</button>
          <button class="boton boton-sec boton-chico" type="button" @click="editando = null">Cancelar</button>
          <button class="boton boton-sec boton-chico borrar" type="button" @click="borrar">Borrar</button>
        </div>
      </form>
    </li>

    <li v-if="editando === 'nuevo'">
      <form class="editor" @submit.prevent="guardar" @keydown.esc="editando = null">
        <label class="control">Nombre<input v-model="nombre" maxlength="80" autocomplete="off" placeholder="Por ejemplo: ESP32 del horno" /></label>
        <p class="ayuda">Se guarda cómo está todo ahora: {{ resumen(ajustes.opciones) }} · {{ RESETS[ajustes.reset].nombre }} · {{ FINES[ajustes.fin].texto }}</p>
        <div class="acciones">
          <button class="boton boton-chico" type="submit" :disabled="!nombre.trim()">Guardar</button>
          <button class="boton boton-sec boton-chico" type="button" @click="editando = null">Cancelar</button>
        </div>
      </form>
    </li>

    <li v-if="!perfiles.length && editando !== 'nuevo'" class="lista-vacia">
      Guardá cómo hablás con cada placa (velocidad, bits, señales, reset y fin de línea) y volvé a eso con un clic. Cada perfil puede tener sus comandos y sus reglas.
    </li>
  </ul>

  <div class="panel-pie">
    <span>Un clic y se aplica.</span>
    <button class="boton boton-sec boton-chico" type="button" :disabled="editando === 'nuevo'" @click="abrirEditor('nuevo')">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      Nuevo
    </button>
  </div>
</template>
