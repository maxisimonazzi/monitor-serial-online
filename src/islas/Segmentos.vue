<script setup lang="ts" generic="T extends string | number">
// Una opción entre pocas (8 o 7 bits, LF o CRLF…). Con las flechas se pasa de una a otra, como en un grupo de radios.
const valor = defineModel<T>({ required: true });
defineProps<{
  opciones: readonly { valor: T; texto: string; titulo?: string }[];
  etiqueta: string;
  chicos?: boolean;
  desactivado?: boolean;
}>();

function moverCon(evento: KeyboardEvent, opciones: readonly { valor: T }[], i: number): void {
  const paso = evento.key === 'ArrowRight' || evento.key === 'ArrowDown' ? 1 : evento.key === 'ArrowLeft' || evento.key === 'ArrowUp' ? -1 : 0;
  if (!paso) return;
  evento.preventDefault();
  const j = (i + paso + opciones.length) % opciones.length;
  valor.value = opciones[j].valor;
  const hermanos = (evento.currentTarget as HTMLElement).parentElement?.children;
  (hermanos?.[j] as HTMLElement | undefined)?.focus();
}
</script>

<template>
  <div class="segmentos" :class="{ chicos }" role="radiogroup" :aria-label="etiqueta">
    <button
      v-for="(o, i) in opciones"
      :key="String(o.valor)"
      type="button"
      role="radio"
      :aria-checked="o.valor === valor"
      :tabindex="o.valor === valor ? 0 : -1"
      :title="o.titulo"
      :disabled="desactivado"
      @click="valor = o.valor"
      @keydown="moverCon($event, opciones, i)"
    >
      {{ o.texto }}
    </button>
  </div>
</template>
