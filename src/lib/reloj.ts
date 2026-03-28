// La hora y las esperas del envío automático (envío periódico, secuencias y break).
//
// Con la pestaña tapada o en segundo plano, el navegador frena los setTimeout de la página a uno por
// segundo, o menos. Un envío cada 100 ms pasaría a uno por segundo justo cuando mirás el código en otra
// ventana. Por eso las esperas se cuentan en un worker (reloj.worker.ts), que no se frena, y acá llega
// solo el aviso. Si el worker no arranca, se usa setTimeout y anda igual, con ese límite.

export interface Reloj {
  /** Milisegundos, con decimales. */
  ahora(): number;
  /** Llama a `fn` dentro de `ms` milisegundos. Devuelve con qué cancelarlo. */
  despues(ms: number, fn: () => void): () => void;
}

interface Pendiente {
  fn: () => void;
  vence: number;
  timeout: ReturnType<typeof setTimeout> | 0;
}

/** El reloj de la página, con las esperas en un worker. Se crea uno solo, la primera vez que se pide. */
let compartido: Reloj | null = null;

export function relojDelNavegador(): Reloj {
  compartido ??= crearReloj();
  return compartido;
}

function crearReloj(): Reloj {
  const pendientes = new Map<number, Pendiente>();
  let siguienteId = 1;
  let trabajador: Worker | null = null;
  const ahora = () => performance.now();

  const conTimeout = (id: number, p: Pendiente) => {
    p.timeout = setTimeout(() => cumplir(id), Math.max(0, p.vence - ahora()));
  };

  const cumplir = (id: number) => {
    const p = pendientes.get(id);
    if (!p) return;
    pendientes.delete(id);
    p.fn();
  };

  try {
    trabajador = new Worker(new URL('./reloj.worker.ts', import.meta.url), { type: 'module' });
    trabajador.onmessage = (e: MessageEvent<number>) => cumplir(e.data);
    // Si el worker no carga, lo que estaba esperando pasa a setTimeout
    trabajador.onerror = () => {
      trabajador?.terminate();
      trabajador = null;
      for (const [id, p] of pendientes) if (!p.timeout) conTimeout(id, p);
    };
  } catch {
    trabajador = null;
  }

  return {
    ahora,
    despues(ms, fn) {
      const id = siguienteId++;
      const p: Pendiente = { fn, vence: ahora() + ms, timeout: 0 };
      pendientes.set(id, p);
      if (trabajador) trabajador.postMessage([id, ms]);
      else conTimeout(id, p);
      return () => {
        const q = pendientes.get(id);
        if (!q) return;
        pendientes.delete(id);
        if (q.timeout) clearTimeout(q.timeout);
        else trabajador?.postMessage([id, -1]);
      };
    },
  };
}

/** Una espera como promesa, con el reloj que se use. */
export function esperar(reloj: Reloj, ms: number): Promise<void> {
  return new Promise((listo) => reloj.despues(ms, listo));
}
