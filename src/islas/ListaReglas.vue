<script setup lang="ts">
// Reglas: "si llega esto, hacé aquello". Pintan la línea, pausan la consola o le contestan a la placa
// (como las "receive sequences" de Docklight). Una regla de un perfil vale solo en las pestañas que lo usan.
import { computed, nextTick, reactive, ref } from 'vue';
import { t } from '../idiomas/index.ts';
import { nuevoId, type Perfil } from '../lib/ajustes.ts';
import { FINES, FORMATOS, prepararEnvio, type Fin, type Formato } from '../lib/envio.ts';
import { entero } from '../lib/formato.ts';
import { COLORES_REGLA, compilarPatron, resumenRegla, type ColorRegla, type Regla } from '../lib/reglas.ts';
import Interruptor from './Interruptor.vue';
import Segmentos from './Segmentos.vue';

const reglas = defineModel<Regla[]>({ required: true });
const props = defineProps<{ perfiles: Perfil[]; perfil: string }>();

const OPCIONES_FIN = (Object.keys(FINES) as Fin[]).map((valor) => ({ valor, texto: FINES[valor].texto }));
const OPCIONES_FORMATO = (Object.keys(FORMATOS) as Formato[]).map((valor) => ({ valor, ...FORMATOS[valor] }));
const COLORES = Object.entries(COLORES_REGLA) as [Exclude<ColorRegla, ''>, { nombre: string; numero: number }][];

const editando = ref<string | null>(null);
const borrador = reactive({ patron: '', color: '' as ColorRegla, pausar: false, responder: '', formato: 'texto' as Formato, fin: 'lf' as Fin, perfil: '' });
/** Se ven las de siempre y las del perfil de esta pestaña. */
const seVe = (r: Regla) => !r.perfil || r.perfil === props.perfil;
const visibles = computed(() => reglas.value.filter(seVe));
const deOtros = computed(() => reglas.value.length - visibles.value.length);
const nombrePerfil = (id: string) => props.perfiles.find((p) => p.id === id)?.nombre ?? '';
const lista = ref<HTMLElement | null>(null);

const problemaPatron = computed(() => (borrador.patron ? (compilarPatron(borrador.patron).error ?? '') : ''));
const problemaRespuesta = computed(() =>
  borrador.formato === 'hex' && borrador.responder.trim() ? (prepararEnvio(borrador.responder, borrador.fin, 'hex').error ?? '') : '',
);
const sePuedeGuardar = computed(() => !!borrador.patron && !problemaPatron.value && !problemaRespuesta.value);

/** Si el patrón está mal (una expresión rota), la regla no hace nada: se marca en la lista. */
function rota(r: Regla): boolean {
  return !!compilarPatron(r.patron).error;
}

async function abrirEditor(id: string, r?: Regla): Promise<void> {
  editando.value = id;
  borrador.patron = r?.patron ?? '';
  borrador.color = r?.color ?? 'rojo';
  borrador.pausar = r?.pausar ?? false;
  borrador.responder = r?.responder ?? '';
  borrador.formato = r?.formato ?? 'texto';
  borrador.fin = r?.fin ?? 'lf';
  borrador.perfil = r?.perfil ?? '';
  await nextTick();
  const campo = lista.value?.querySelector<HTMLInputElement>('.editor input');
  campo?.focus();
  campo?.scrollIntoView({ block: 'nearest' });
}

function guardar(): void {
  if (!sePuedeGuardar.value) return;
  const { perfil, ...datos } = borrador;
  const armar = (r: Omit<Regla, 'perfil'>): Regla => (perfil ? { ...r, perfil } : r);
  if (editando.value === 'nuevo') reglas.value = [...reglas.value, armar({ id: nuevoId(), activa: true, ...datos })];
  else reglas.value = reglas.value.map((r) => (r.id === editando.value ? armar({ ...r, ...datos }) : r));
  editando.value = null;
}

function borrar(): void {
  reglas.value = reglas.value.filter((r) => r.id !== editando.value);
  editando.value = null;
}

function alternar(r: Regla): void {
  reglas.value = reglas.value.map((x) => (x.id === r.id ? { ...x, activa: !x.activa } : x));
}
</script>

<template>
  <ul ref="lista" class="lista" role="tabpanel" :aria-label="t.listaReglas.reglas">
    <li v-for="r in visibles" :key="r.id" :class="editando === r.id ? '' : 'regla'">
      <template v-if="editando !== r.id">
        <button
          class="activa"
          type="button"
          :aria-pressed="r.activa"
          :aria-label="r.activa ? t.listaReglas.apagarRegla(r.patron) : t.listaReglas.prenderRegla(r.patron)"
          :title="r.activa ? t.listaReglas.ayudaPrendida : t.listaReglas.ayudaApagada"
          @click="alternar(r)"
        >
          <span class="tecla" aria-hidden="true"></span>
        </button>
        <button class="abrir" type="button" :title="t.listaReglas.editarRegla(r.patron)" @click="abrirEditor(r.id, r)">
          <span class="patron">
            <span v-if="r.color" class="muestra-color" :style="{ background: `var(--a${COLORES_REGLA[r.color].numero})` }" aria-hidden="true"></span>
            <span class="texto">{{ r.patron }}</span>
          </span>
          <span class="resumen" :class="{ error: rota(r) }">
            {{ rota(r) ? t.listaReglas.expresionInvalida : resumenRegla(r) }}<template v-if="r.perfil"> · {{ t.listaReglas.conPerfil(nombrePerfil(r.perfil)) }}</template>
          </span>
        </button>
      </template>
      <form v-else class="editor" @submit.prevent="guardar" @keydown.esc="editando = null">
        <label class="control">{{ t.listaReglas.cuandoLlega }}
          <input v-model="borrador.patron" class="mono" maxlength="500" autocomplete="off" spellcheck="false" :placeholder="t.listaReglas.ejemploPatron" :aria-invalid="!!problemaPatron" />
        </label>
        <p v-if="problemaPatron" class="problema" role="alert">{{ problemaPatron }}</p>
        <p v-else class="ayuda">{{ t.listaReglas.ayudaPatron }}</p>
        <div class="control">{{ t.listaReglas.pintar }}
          <div class="colores">
            <button type="button" class="color ninguno" :aria-pressed="borrador.color === ''" :title="t.listaReglas.sinColor" :aria-label="t.listaReglas.sinColor" @click="borrador.color = ''"></button>
            <button
              v-for="[clave, c] in COLORES"
              :key="clave"
              type="button"
              class="color"
              :aria-pressed="borrador.color === clave"
              :title="c.nombre"
              :aria-label="c.nombre"
              :style="{ '--muestra': `var(--a${c.numero})` }"
              @click="borrador.color = clave"
            ></button>
          </div>
        </div>
        <div class="control">{{ t.listaReglas.ademas }}
          <Interruptor v-model="borrador.pausar" :texto="t.listaReglas.pausar" :titulo="t.listaReglas.ayudaPausar" />
        </div>
        <label v-if="perfiles.length" class="control">{{ t.listaReglas.vale }}
          <select v-model="borrador.perfil" :title="t.listaReglas.ayudaVale">
            <option value="">{{ t.listaReglas.siempre }}</option>
            <option v-for="p in perfiles" :key="p.id" :value="p.id">{{ t.listaReglas.conElPerfil(p.nombre) }}</option>
          </select>
        </label>
        <label class="control">{{ t.listaReglas.contestar }}
          <input v-model="borrador.responder" class="mono" maxlength="4096" autocomplete="off" spellcheck="false" :aria-invalid="!!problemaRespuesta" />
        </label>
        <p v-if="problemaRespuesta" class="problema" role="alert">{{ problemaRespuesta }}</p>
        <template v-if="borrador.responder">
          <div class="control">{{ t.listaReglas.formato }}<Segmentos v-model="borrador.formato" :opciones="OPCIONES_FORMATO" :etiqueta="t.listaReglas.formatoRespuesta" chicos /></div>
          <div class="control">{{ t.listaReglas.finDeLinea }}<Segmentos v-model="borrador.fin" :opciones="OPCIONES_FIN" :etiqueta="t.listaReglas.finRespuesta" chicos :desactivado="borrador.formato === 'hex'" /></div>
        </template>
        <div class="acciones">
          <button class="boton boton-chico" type="submit" :disabled="!sePuedeGuardar">{{ t.listaReglas.guardar }}</button>
          <button class="boton boton-sec boton-chico" type="button" @click="editando = null">{{ t.listaReglas.cancelar }}</button>
          <button class="boton boton-sec boton-chico borrar" type="button" @click="borrar">{{ t.listaReglas.borrar }}</button>
        </div>
      </form>
    </li>

    <li v-if="editando === 'nuevo'">
      <form class="editor" @submit.prevent="guardar" @keydown.esc="editando = null">
        <label class="control">{{ t.listaReglas.cuandoLlega }}
          <input v-model="borrador.patron" class="mono" maxlength="500" autocomplete="off" spellcheck="false" :placeholder="t.listaReglas.ejemploPatron" :aria-invalid="!!problemaPatron" />
        </label>
        <p v-if="problemaPatron" class="problema" role="alert">{{ problemaPatron }}</p>
        <p v-else class="ayuda">{{ t.listaReglas.ayudaPatron }}</p>
        <div class="control">{{ t.listaReglas.pintar }}
          <div class="colores">
            <button type="button" class="color ninguno" :aria-pressed="borrador.color === ''" :title="t.listaReglas.sinColor" :aria-label="t.listaReglas.sinColor" @click="borrador.color = ''"></button>
            <button
              v-for="[clave, c] in COLORES"
              :key="clave"
              type="button"
              class="color"
              :aria-pressed="borrador.color === clave"
              :title="c.nombre"
              :aria-label="c.nombre"
              :style="{ '--muestra': `var(--a${c.numero})` }"
              @click="borrador.color = clave"
            ></button>
          </div>
        </div>
        <div class="control">{{ t.listaReglas.ademas }}
          <Interruptor v-model="borrador.pausar" :texto="t.listaReglas.pausar" :titulo="t.listaReglas.ayudaPausar" />
        </div>
        <label v-if="perfiles.length" class="control">{{ t.listaReglas.vale }}
          <select v-model="borrador.perfil" :title="t.listaReglas.ayudaVale">
            <option value="">{{ t.listaReglas.siempre }}</option>
            <option v-for="p in perfiles" :key="p.id" :value="p.id">{{ t.listaReglas.conElPerfil(p.nombre) }}</option>
          </select>
        </label>
        <label class="control">{{ t.listaReglas.contestar }}
          <input v-model="borrador.responder" class="mono" maxlength="4096" autocomplete="off" spellcheck="false" :aria-invalid="!!problemaRespuesta" />
        </label>
        <p v-if="problemaRespuesta" class="problema" role="alert">{{ problemaRespuesta }}</p>
        <template v-if="borrador.responder">
          <div class="control">{{ t.listaReglas.formato }}<Segmentos v-model="borrador.formato" :opciones="OPCIONES_FORMATO" :etiqueta="t.listaReglas.formatoRespuesta" chicos /></div>
          <div class="control">{{ t.listaReglas.finDeLinea }}<Segmentos v-model="borrador.fin" :opciones="OPCIONES_FIN" :etiqueta="t.listaReglas.finRespuesta" chicos :desactivado="borrador.formato === 'hex'" /></div>
        </template>
        <div class="acciones">
          <button class="boton boton-chico" type="submit" :disabled="!sePuedeGuardar">{{ t.listaReglas.guardar }}</button>
          <button class="boton boton-sec boton-chico" type="button" @click="editando = null">{{ t.listaReglas.cancelar }}</button>
        </div>
      </form>
    </li>

    <li v-if="!visibles.length && editando !== 'nuevo'" class="lista-vacia">
      <!-- Los pedazos de lugar impar son lo que llega, que va como código -->
      <template v-for="(pedazo, i) in t.listaReglas.vacia" :key="i">
        <code v-if="i % 2">{{ pedazo }}</code>
        <template v-else>{{ pedazo }}</template>
      </template>
    </li>
  </ul>

  <div class="panel-pie">
    <span v-if="deOtros" :title="t.listaReglas.ayudaDeOtros(deOtros, entero(deOtros))">
      {{ t.listaReglas.seAplicanDeOtros(deOtros, entero(deOtros)) }}
    </span>
    <span v-else>{{ t.listaReglas.seAplican }}</span>
    <button class="boton boton-sec boton-chico" type="button" :disabled="editando === 'nuevo'" @click="abrirEditor('nuevo')">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      {{ t.listaReglas.nueva }}
    </button>
  </div>
</template>
