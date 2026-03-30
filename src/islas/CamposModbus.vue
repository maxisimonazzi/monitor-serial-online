<script setup lang="ts">
// Los campos de un pedido Modbus RTU, en la barra de envío: el esclavo, la función y, según la función,
// desde qué registro y cuántos, o lo que se escribe. Lo que se escribe mal queda como NaN en el pedido,
// así la barra muestra qué falta en lugar de la trama.
import { computed, ref, watch } from 'vue';
import { leerValores, type FuncionPedido, type Pedido } from '../lib/modbus.ts';

const pedido = defineModel<Pedido>({ required: true });
defineProps<{ desactivado: boolean }>();

const FUNCIONES: { valor: FuncionPedido; texto: string; titulo: string }[] = [
  { valor: 3, texto: '03 Leer registros', titulo: 'Read Holding Registers: lee de 1 a 125 registros' },
  { valor: 4, texto: '04 Leer de entrada', titulo: 'Read Input Registers: lee registros de entrada, los que solo se leen' },
  { valor: 6, texto: '06 Escribir uno', titulo: 'Write Single Register: escribe un registro' },
  { valor: 16, texto: '16 Escribir varios', titulo: 'Write Multiple Registers: escribe de 1 a 123 registros seguidos' },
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
  <div class="campos-modbus" role="group" aria-label="Pedido Modbus">
    <label title="La dirección del esclavo: de 1 a 247, o 0 para mandarle a todos (sin respuesta)">
      Esclavo <input v-model="esclavo" inputmode="numeric" autocomplete="off" size="3" :disabled="desactivado" :aria-invalid="Number.isNaN(pedido.esclavo)" />
    </label>
    <select v-model.number="funcion" aria-label="Función" :title="FUNCIONES.find((f) => f.valor === funcion)?.titulo" :disabled="desactivado">
      <option v-for="f in FUNCIONES" :key="f.valor" :value="f.valor">{{ f.texto }}</option>
    </select>
    <label title="El primer registro, como va en la trama: el 40001 de los manuales es el 0">
      {{ pedido.funcion === 6 ? 'Registro' : 'Desde' }}
      <input v-model="desde" inputmode="numeric" autocomplete="off" size="5" :disabled="desactivado" :aria-invalid="Number.isNaN(pedido.desde)" />
    </label>
    <label v-if="lee" title="Cuántos registros leer, de 1 a 125">
      Cantidad <input v-model="cantidad" inputmode="numeric" autocomplete="off" size="3" :disabled="desactivado" :aria-invalid="Number.isNaN(pedido.cantidad)" />
    </label>
    <label v-else :class="{ valores: pedido.funcion === 16 }" title="En decimal (de -32768 a 65535) o en hex con 0x; varios, separados por espacios">
      {{ pedido.funcion === 6 ? 'Valor' : 'Valores' }}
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
