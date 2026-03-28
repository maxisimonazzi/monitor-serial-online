// Cuenta las esperas del envío automático fuera de la página. Cuando la pestaña queda tapada por otra
// ventana o en segundo plano, el navegador frena los temporizadores de la página a uno por segundo; los
// de un worker siguen a tiempo.
//
// Recibe [id, ms] para esperar y [id, -1] para cancelar. Cuando se cumple una espera, contesta con su id.

const ambito = self as unknown as {
  onmessage: ((e: MessageEvent<[number, number]>) => void) | null;
  postMessage(id: number): void;
};

const esperas = new Map<number, ReturnType<typeof setTimeout>>();

ambito.onmessage = ({ data: [id, ms] }) => {
  clearTimeout(esperas.get(id));
  esperas.delete(id);
  if (ms < 0) return;
  esperas.set(
    id,
    setTimeout(() => {
      esperas.delete(id);
      ambito.postMessage(id);
    }, ms),
  );
};
