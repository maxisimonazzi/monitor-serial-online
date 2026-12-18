<script setup lang="ts">
// Los campos de un pedido Modbus RTU, en la barra de envío: el esclavo, la función y, según la función,
// desde qué registro y cuántos, o lo que se escribe. Lo que se escribe mal queda como NaN en el pedido,
// así la barra muestra qué falta en lugar de la trama.
import { computed, ref, watch } from 'vue';
import { t } from '../idiomas/index.ts';
import { leerValores, type FuncionPedido, type Pedido } from '../lib/modbus.ts';

const pedido = defineModel<Pedido>({ required: true });
defineProps<{ desactivado: boolean }>();

const FUNCIONES: { valor: FuncionPedido; texto: string; titulo: string }[] = [
  { valor: 3, texto: t.camposModbus.leerRegistros, titulo: t.camposModbus.ayudaLeerRegistros },
  { valor: 4, texto: t.camposModbus.leerDeEntrada, titulo: t.camposModbus.ayudaLeerDeEntrada },
  { valor: 6, texto: t.camposModbus.escribirUno, titulo: t.camposModbus.ayudaEscribirUno },
  { valor: 16, texto: t.camposModbus.escribirVarios, titulo: t.camposModbus.ayudaEscribirVarios },
];

/** Un número en decimal o en hex con 0x; NaN si no es eso. */
function numero(texto: string): number {
  const s = texto.trim();
  if (/^\d{1,6}$/.test(s)) return Number(s);
  if (/^0x[0-9a-f]{1,4}$/i.test(s)) return parseInt(s.slice(2), 16);
  return NaN;
}

const esclavo = ref(String(pedido.value.esclavo));
const desde = ref(String(pedido.value.desde));
const cantidad = ref(String(pedido.value.cantidad));
const valores = ref(pedido.value.funcion === 6 ? String(pedido.value.valores[0] ?? 0) : pedido.value.valores.join(' '));
const funcion = computed({
  get: () => pedido.value.funcion,
  set: (f: FuncionPedido) => (pedido.value = { ...pedido.value, funcion: f }),
});
const lee = computed(() => pedido.value.funcion === 3 || pedido.value.funcion === 4);

watch([esclavo, desde, cantidad, valores], () => {
  const v = valores.value.trim() ? leerValores(valores.value) : [];
  pedido.value = {
    ...pedido.value,
    esclavo: numero(esclavo.value),
    desde: numero(desde.value),
    cantidad: numero(cantidad.value),
    valores: v ?? [NaN],
  };
});
</script>

<template>
  <div class="campos-modbus" role="group" :aria-label="t.camposModbus.pedido">
    <label :title="t.camposModbus.ayudaEsclavo">
      {{ t.camposModbus.esclavo }} <input v-model="esclavo" inputmode="numeric" autocomplete="off" size="3" :disabled="desactivado" :aria-invalid="Number.isNaN(pedido.esclavo)" />
    </label>
    <select v-model.number="funcion" :aria-label="t.camposModbus.funcion" :title="FUNCIONES.find((f) => f.valor === funcion)?.titulo" :disabled="desactivado">
      <option v-for="f in FUNCIONES" :key="f.valor" :value="f.valor">{{ f.texto }}</option>
    </select>
    <label :title="t.camposModbus.ayudaDesde">
      {{ pedido.funcion === 6 ? t.camposModbus.registro : t.camposModbus.desde }}
      <input v-model="desde" inputmode="numeric" autocomplete="off" size="5" :disabled="desactivado" :aria-invalid="Number.isNaN(pedido.desde)" />
    </label>
    <label v-if="lee" :title="t.camposModbus.ayudaCantidad">
      {{ t.camposModbus.cantidad }} <input v-model="cantidad" inputmode="numeric" autocomplete="off" size="3" :disabled="desactivado" :aria-invalid="Number.isNaN(pedido.cantidad)" />
    </label>
    <label v-else :class="{ valores: pedido.funcion === 16 }" :title="t.camposModbus.ayudaValores">
      {{ pedido.funcion === 6 ? t.camposModbus.valor : t.camposModbus.valores }}
      <input
        v-model="valores"
        autocomplete="off"
        spellcheck="false"
        :size="pedido.funcion === 6 ? 6 : undefined"
        :placeholder="pedido.funcion === 16 ? '100 200 0x1F4' : ''"
        :disabled="desactivado"
        :aria-invalid="pedido.valores.some((v) => Number.isNaN(v))"
      />
    </label>
    <slot />
  </div>
</template>
