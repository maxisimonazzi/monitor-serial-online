// @ts-check
import { defineConfig } from 'astro/config';
import vue from '@astrojs/vue';
import serviceWorker from './integraciones/service-worker.mjs';

// BASE_PATH permite publicar la app en una subcarpeta (BASE_PATH=/monitor npm run build).
// Sin BASE_PATH queda en la raíz del dominio.
const base = process.env.BASE_PATH || '/';

export default defineConfig({
  base,
  integrations: [vue(), serviceWorker()],
  compressHTML: true,
  devToolbar: { enabled: false },
});
