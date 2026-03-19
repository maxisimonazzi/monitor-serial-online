<script setup lang="ts">
// Prendido o apagado (DTR, RTS). Se ve en oro cuando está prendido.
const prendido = defineModel<boolean>({ required: true });
defineProps<{ texto: string; titulo?: string; desactivado?: boolean }>();
</script>

<template>
  <button class="interruptor" type="button" :aria-pressed="prendido" :title="titulo" :disabled="desactivado" @click="prendido = !prendido">
    <span class="tecla" aria-hidden="true"></span>{{ texto }}
  </button>
</template>
