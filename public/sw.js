// Para que el monitor ande sin internet y se pueda instalar como app.
//
// Al compilar, la integración de integraciones/service-worker.mjs reemplaza VERSION y ARCHIVOS por
// la versión y la lista de lo que hay en dist. Este archivo, tal cual está, no guarda nada.
//
// La página se pide primero a la red (así se ve enseguida lo nuevo) y, sin red, sale de lo guardado.
// Lo demás tiene un nombre que cambia con su contenido: sale de lo guardado y, si falta, de la red.

const VERSION = '__VERSION__';
const ARCHIVOS = __ARCHIVOS__;
const GUARDADO = `monitor-serie-${VERSION}`;
const BASE = new URL('./', self.location).pathname;

self.addEventListener('install', (evento) => {
  evento.waitUntil(caches.open(GUARDADO).then((c) => c.addAll(ARCHIVOS.map((a) => BASE + a))));
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    (async () => {
      for (const nombre of await caches.keys()) {
        if (nombre.startsWith('monitor-serie-') && nombre !== GUARDADO) await caches.delete(nombre);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (evento) => {
  const pedido = evento.request;
  if (pedido.method !== 'GET') return;
  const url = new URL(pedido.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return;

  if (pedido.mode === 'navigate') {
    evento.respondWith(
      (async () => {
        try {
          const respuesta = await fetch(pedido);
          if (respuesta.ok) {
            const copia = respuesta.clone();
            caches.open(GUARDADO).then((c) => c.put(BASE, copia));
          }
          return respuesta;
        } catch {
          return (await caches.match(BASE)) ?? (await caches.match(pedido)) ?? Response.error();
        }
      })(),
    );
    return;
  }

  evento.respondWith(
    (async () => (await caches.match(pedido)) ?? fetch(pedido))(),
  );
});
