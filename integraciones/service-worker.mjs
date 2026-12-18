// Integración propia de Astro: al terminar de compilar, completa dist/sw.js con la lista de archivos
// para guardar y una versión que cambia si cambia cualquiera de ellos (así el navegador sabe que hay
// algo nuevo y lo baja).

import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Lo que no hace falta guardar para andar sin internet. */
const NO_GUARDAR = new Set(['sw.js']);

async function archivosDe(carpeta) {
  const lista = [];
  for (const entrada of await readdir(carpeta, { withFileTypes: true })) {
    const ruta = join(carpeta, entrada.name);
    if (entrada.isDirectory()) lista.push(...(await archivosDe(ruta)));
    else lista.push(ruta);
  }
  return lista;
}

export default function serviceWorker() {
  return {
    name: 'monitor-serie:service-worker',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const raiz = fileURLToPath(dir);
        const rutas = (await archivosDe(raiz))
          .map((r) => relative(raiz, r).split(sep).join('/'))
          .filter((r) => !NO_GUARDAR.has(r))
          .sort();
        const hash = createHash('sha256');
        for (const r of rutas) {
          hash.update(r);
          hash.update(await readFile(join(raiz, r)));
        }
        const version = hash.digest('hex').slice(0, 12);
        // Cada página (una por idioma) se pide por su carpeta ("./", "en/"), no por index.html
        const archivos = rutas.map((r) => (r === 'index.html' || r.endsWith('/index.html') ? r.slice(0, -'index.html'.length) : r));
        const sw = join(raiz, 'sw.js');
        const plantilla = await readFile(sw, 'utf8');
        if (!plantilla.includes('__ARCHIVOS__')) throw new Error('dist/sw.js no tiene la marca __ARCHIVOS__');
        await writeFile(sw, plantilla.replace("'__VERSION__'", JSON.stringify(version)).replace('__ARCHIVOS__', JSON.stringify(archivos)));
        logger.info(`sw.js: ${archivos.length} archivos, versión ${version}`);
      },
    },
  };
}
