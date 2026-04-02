<script setup lang="ts">
// Un botón con un menú abajo (el "⋯" de la barra de la consola en el celular). Abrirlo, cerrarlo al tocar
// afuera o con Esc y devolver el foco al botón lo hace el navegador (popover). Acá va el resto: entrar al
// menú si se abrió con el teclado, moverse con las flechas, Inicio y Fin, ubicarlo si no hay anclas de CSS
// y cerrarlo al elegir algo. Las opciones de una sola elección (menuitemradio) no lo cierran: se ve el
// cambio y se puede seguir.
import { onMounted, ref, useId } from 'vue';

defineProps<{ etiqueta: string; titulo?: string }>();

const id = useId();
const boton = ref<HTMLButtonElement | null>(null);
const menu = ref<HTMLElement | null>(null);
const grupo = ref<HTMLElement | null>(null);
const abierto = ref(false);
/** Se abrió con el mouse o el dedo: el foco se queda en el botón. */
let porPuntero = false;
let conAnclas = true;

onMounted(() => {
  const b = boton.value!;
  const m = menu.value!;
  conAnclas = CSS.supports('position-area: block-end');
  // Sin commandfor, el popovertarget de antes
  if (!('commandForElement' in HTMLButtonElement.prototype) && 'popoverTargetElement' in b) b.popoverTargetElement = m;
  // Donde abrir un popover no lo ancla solo a su botón, el ancla se pone a mano
  if (conAnclas && !('source' in ToggleEvent.prototype)) {
    b.style.setProperty('anchor-name', `--ancla-${id}`);
    m.style.setProperty('position-anchor', `--ancla-${id}`);
  }
});

function opciones(): HTMLButtonElement[] {
  return [...grupo.value!.querySelectorAll<HTMLButtonElement>('button')].filter((o) => !o.disabled);
}

function alAlternar(e: Event): void {
  abierto.value = (e as ToggleEvent).newState === 'open';
  if (!abierto.value) return;
  // Las opciones llegan por el slot: las que no dicen su rol son opciones comunes
  for (const o of grupo.value!.querySelectorAll('button:not([role])')) o.setAttribute('role', 'menuitem');
  if (!conAnclas) ubicar();
  if (!porPuntero) opciones()[0]?.focus();
  porPuntero = false;
}

/** Sin anclas de CSS: abajo del botón, alineado a su derecha y adentro de la pantalla (arriba si no entra). */
function ubicar(): void {
  const b = boton.value!.getBoundingClientRect();
  const m = menu.value!;
  const r = m.getBoundingClientRect();
  const margen = 8;
  const izquierda = Math.max(margen, Math.min(b.right - r.width, innerWidth - r.width - margen));
  let arriba = b.bottom + 4;
  if (arriba + r.height > innerHeight - margen && b.top - 4 - r.height >= margen) arriba = b.top - 4 - r.height;
  m.style.left = `${izquierda}px`;
  m.style.top = `${arriba}px`;
}

function cerrar(): void {
  if (menu.value?.matches(':popover-open')) menu.value.hidePopover();
}

function teclaBoton(e: KeyboardEvent): void {
  // Enter o espacio abren con el teclado: se entra al menú
  porPuntero = false;
  if (e.key !== 'ArrowDown') return;
  e.preventDefault();
  if (abierto.value) opciones()[0]?.focus();
  else boton.value!.click();
}

function teclaMenu(e: KeyboardEvent): void {
  const lista = opciones();
  const i = lista.indexOf(document.activeElement as HTMLButtonElement);
  if (i < 0) return;
  let j = -1;
  if (e.key === 'Home') j = 0;
  else if (e.key === 'End') j = lista.length - 1;
  else if (e.key === 'ArrowDown') j = (i + 1) % lista.length;
  else if (e.key === 'ArrowUp') j = (i - 1 + lista.length) % lista.length;
  if (j < 0) return;
  e.preventDefault();
  lista[j].focus({ preventScroll: true });
}

/** Elegir algo cierra el menú (y el navegador devuelve el foco al botón); una opción de radio, no. */
function alElegir(e: MouseEvent): void {
  const opcion = (e.target as Element).closest('button');
  if (opcion && opcion.getAttribute('role') !== 'menuitemradio') cerrar();
}

/** El puntero arriba de una opción la elige para el teclado también. */
function seguirPuntero(e: PointerEvent): void {
  const opcion = (e.target as Element).closest('button');
  if (opcion && !opcion.disabled && document.activeElement !== opcion) opcion.focus({ preventScroll: true });
}

/** Con Tab el foco se va del menú: se cierra. */
function alSalir(e: FocusEvent): void {
  const destino = e.relatedTarget as Node | null;
  if (destino && !menu.value!.contains(destino) && destino !== boton.value) cerrar();
}
</script>

<template>
  <span class="menu-mas">
    <button
      :id="`boton-${id}`"
      ref="boton"
      class="boton boton-sec boton-chico mas"
      type="button"
      aria-haspopup="menu"
      :aria-expanded="abierto"
      :aria-label="etiqueta"
      :title="titulo"
      :commandfor="`menu-${id}`"
      command="toggle-popover"
      @pointerdown="porPuntero = true"
      @keydown="teclaBoton"
    >
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
    </button>
    <div :id="`menu-${id}`" ref="menu" class="menu" popover="auto" @toggle="alAlternar" @focusout="alSalir">
      <div ref="grupo" role="menu" :aria-labelledby="`boton-${id}`" @keydown="teclaMenu" @click="alElegir" @pointermove="seguirPuntero">
        <slot />
      </div>
    </div>
  </span>
</template>
