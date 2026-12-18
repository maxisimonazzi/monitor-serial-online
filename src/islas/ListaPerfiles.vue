<script setup lang="ts">
// Perfiles: cómo se habla con cada placa (velocidad, bits, señales, reset, fin de línea), guardado con
// un nombre para volver a eso con un clic. El que se carga queda como el perfil de la pestaña: sus
// comandos y sus reglas valen ahí.
import { nextTick, ref } from 'vue';
import { t } from '../idiomas/index.ts';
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

/** Cómo habla: la velocidad y los bits, el reset y el fin de línea. De un perfil, o de cómo está la pestaña. */
function describir(p: Pick<Perfil, 'opciones' | 'reset' | 'fin'>): string {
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
  <ul ref="lista" class="lista" role="tabpanel" :aria-label="t.listaPerfiles.perfiles">
    <li v-for="p in perfiles" :key="p.id" :class="editando === p.id ? '' : 'cmd'">
      <template v-if="editando !== p.id">
        <button class="enviar" type="button" :title="t.listaPerfiles.usar(p.nombre, describir(p))" @click="emit('cargar', p)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h10M4 12h16M4 17h7" /><circle cx="17" cy="7" r="2" /><circle cx="14" cy="17" r="2" /></svg>
          <span class="nombre">{{ p.nombre }}</span>
          <span class="carga">
            <span class="texto">{{ describir(p) }}</span>
            <span
              v-if="p.id === perfil"
              class="etiqueta en-uso"
              :title="perfilEnUso(p, ajustes) ? t.listaPerfiles.ayudaEnUso : t.listaPerfiles.ayudaEnUsoCambiado"
            >
              {{ perfilEnUso(p, ajustes) ? t.listaPerfiles.enUso : t.listaPerfiles.enUsoCambiado }}
            </span>
          </span>
        </button>
        <button class="editar" type="button" :aria-label="t.listaPerfiles.editar(p.nombre)" :title="t.listaPerfiles.editar(p.nombre)" @click="abrirEditor(p.id, p)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4ZM13 7l4 4" /></svg>
        </button>
      </template>
      <form v-else class="editor" @submit.prevent="guardar" @keydown.esc="editando = null">
        <label class="control">{{ t.listaPerfiles.nombre }}<input v-model="nombre" maxlength="80" autocomplete="off" /></label>
        <p class="ayuda">{{ t.listaPerfiles.guardado(describir(p)) }}</p>
        <div class="acciones">
          <button class="boton boton-chico" type="submit" :disabled="!nombre.trim()">{{ t.listaPerfiles.guardar }}</button>
          <button class="boton boton-sec boton-chico" type="button" :title="t.listaPerfiles.ayudaUsarAhora" @click="actualizar">{{ t.listaPerfiles.usarAhora }}</button>
          <button class="boton boton-sec boton-chico" type="button" @click="editando = null">{{ t.listaPerfiles.cancelar }}</button>
          <button class="boton boton-sec boton-chico borrar" type="button" @click="borrar">{{ t.listaPerfiles.borrar }}</button>
        </div>
      </form>
    </li>

    <li v-if="editando === 'nuevo'">
      <form class="editor" @submit.prevent="guardar" @keydown.esc="editando = null">
        <label class="control">{{ t.listaPerfiles.nombre }}<input v-model="nombre" maxlength="80" autocomplete="off" :placeholder="t.listaPerfiles.ejemplo" /></label>
        <p class="ayuda">{{ t.listaPerfiles.seGuarda(describir(ajustes)) }}</p>
        <div class="acciones">
          <button class="boton boton-chico" type="submit" :disabled="!nombre.trim()">{{ t.listaPerfiles.guardar }}</button>
          <button class="boton boton-sec boton-chico" type="button" @click="editando = null">{{ t.listaPerfiles.cancelar }}</button>
        </div>
      </form>
    </li>

    <li v-if="!perfiles.length && editando !== 'nuevo'" class="lista-vacia">
      {{ t.listaPerfiles.vacia }}
    </li>
  </ul>

  <div class="panel-pie">
    <span>{{ t.listaPerfiles.unClic }}</span>
    <button class="boton boton-sec boton-chico" type="button" :disabled="editando === 'nuevo'" @click="abrirEditor('nuevo')">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      {{ t.listaPerfiles.nuevo }}
    </button>
  </div>
</template>
