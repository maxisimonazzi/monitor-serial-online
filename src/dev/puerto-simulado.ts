// Solo para desarrollo (npm run dev y abrir con ?simular): un puerto de mentira que se porta como un
// ESP32 que controla un horno con un PID. Con ?simular=rapido manda unos 90 kB/s para probar la carga.
// Ctrl+C lo pasa a un REPL como el de MicroPython (repite lo que se escribe) y Ctrl+D lo reinicia.
// No entra en la compilación de producción.

const cod = new TextEncoder();

export function instalar(modo: string): void {
  const rapido = modo === 'rapido';
  let controlador: ReadableStreamDefaultController<Uint8Array> | null = null;
  let reloj = 0;
  let sp = 50;
  let temp = 24;
  let integ = 0;
  let prev = 0;
  let ms = 0;
  let senales = { dtr: false, rts: false };
  let enchufado = true;
  let repl = false;
  let escape = 0;
  let inicioBreak = 0;

  const emitir = (s: string) => controlador?.enqueue(cod.encode(s));
  const paso = () => {
    const err = sp - temp;
    integ = Math.max(-40, Math.min(120, integ + err * 0.35));
    const u = Math.max(0, Math.min(100, 2.4 * err + 0.35 * integ + 0.8 * (err - prev)));
    prev = err;
    temp += u * 0.06 - (temp - 25) * 0.035;
    ms += 500;
    return `setpoint:${sp} temp:${temp.toFixed(2)} pwm:${Math.round(u)}\r\n`;
  };
  const arrancar = () => {
    clearInterval(reloj);
    ms = 0;
    repl = false;
    emitir('ets Jun  8 2016 00:22:57\r\n\r\nrst:0x1 (POWERON_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)\r\n');
    emitir('\x1b[0;32mI (31) boot: ESP-IDF v5.3.2 2nd stage bootloader\x1b[0m\r\n');
    emitir('\x1b[0;33mW (415) wifi: sin credenciales guardadas, sigo sin red\x1b[0m\r\n');
    reloj = window.setInterval(() => {
      if (rapido) for (let i = 0; i < 30; i++) emitir(paso());
      else emitir(paso());
    }, rapido ? 10 : 500);
  };

  const puerto = Object.assign(new EventTarget(), {
    readable: null as ReadableStream<Uint8Array> | null,
    writable: null as WritableStream<Uint8Array> | null,
    getInfo: () => ({ usbVendorId: 0x1a86, usbProductId: 0x7523 }),
    async open() {
      puerto.readable = nuevaLectura();
      if (!enchufado) throw new DOMException('Failed to open serial port.', 'NetworkError');
      puerto.readable = nuevaLectura();
      let pendiente = '';
      puerto.writable = new WritableStream<Uint8Array>({
        write(pedazo) {
          for (const b of pedazo) {
            if (repl) {
              alRepl(b);
              continue;
            }
            if (b === 3) {
              // Ctrl+C: se corta el programa y queda el REPL
              clearInterval(reloj);
              repl = true;
              pendiente = '';
              emitir('\r\nTraceback (most recent call last):\r\n  File "main.py", line 42, in <module>\r\nKeyboardInterrupt: \r\n>>> ');
              continue;
            }
            const c = String.fromCharCode(b);
            if (c !== '\r' && c !== '\n') {
              pendiente += c;
              continue;
            }
            const l = new TextDecoder().decode(Uint8Array.from(pendiente, (x) => x.charCodeAt(0))).trim();
            pendiente = '';
            const m = /^setpoint\s+(-?\d+(?:\.\d+)?)$/.exec(l);
            if (m) {
              sp = Number(m[1]);
              emitir(`\x1b[0;32mI (${ms}) pid: setpoint = ${sp.toFixed(1)} °C\x1b[0m\r\n`);
            } else if (l === 'AT') emitir('OK\r\n');
            else if (l) emitir(`\x1b[0;31mE (${ms}) consola: no conozco "${l}"\x1b[0m\r\n`);
          }
        },
      });
      arrancar();
    },
    async close() {
      clearInterval(reloj);
      puerto.readable = null;
      puerto.writable = null;
    },
    async setSignals(s: SerialOutputSignals) {
      if (s.break === true) inicioBreak = performance.now();
      else if (s.break === false && inicioBreak) {
        emitir(`\x1b[0;32mI (${ms}) uart: llegó un break de ${Math.round(performance.now() - inicioBreak)} ms\x1b[0m\r\n`);
        inicioBreak = 0;
      }
      const antes = senales;
      senales = { dtr: s.dataTerminalReady ?? senales.dtr, rts: s.requestToSend ?? senales.rts };
      // Reset de ESP32: RTS se suelta con DTR apagado
      if (antes.rts && !senales.rts && !senales.dtr) setTimeout(arrancar, 50);
    },
    async getSignals() {
      return { clearToSend: false, dataSetReady: true, dataCarrierDetect: false, ringIndicator: false };
    },
  });

  // El REPL: repite lo que llega, borra con \b y contesta al Enter
  let lineaRepl = '';
  const alRepl = (b: number) => {
    if (escape) {
      // Las flechas y compañía (ESC [ x) no se repiten
      escape = escape === 1 && b === 0x5b ? 2 : b >= 0x40 && b <= 0x7e ? 0 : escape;
      return;
    }
    if (b === 0x1b) escape = 1;
    else if (b === 4) {
      emitir('\r\nMPY: soft reboot\r\n');
      lineaRepl = '';
      setTimeout(arrancar, 300);
    } else if (b === 3) {
      lineaRepl = '';
      emitir('\r\nKeyboardInterrupt: \r\n>>> ');
    } else if (b === 8 || b === 0x7f) {
      if (lineaRepl) {
        lineaRepl = lineaRepl.slice(0, -1);
        emitir('\b \b');
      }
    } else if (b === 13 || b === 10) {
      const l = lineaRepl.trim();
      lineaRepl = '';
      const cuenta = /^(-?\d+)\s*([+\-*])\s*(-?\d+)$/.exec(l);
      let respuesta = '';
      if (cuenta) {
        const [x, y] = [Number(cuenta[1]), Number(cuenta[3])];
        respuesta = String(cuenta[2] === '+' ? x + y : cuenta[2] === '-' ? x - y : x * y);
      } else if (/^-?\d+$/.test(l)) respuesta = String(Number(l));
      else if (l === 'help()') respuesta = 'MicroPython simulado: probá 2+3, Ctrl+C o Ctrl+D';
      else if (l) respuesta = `Traceback (most recent call last):\r\n  File "<stdin>", line 1, in <module>\r\nNameError: name '${l.split(/\W/)[0] || l}' isn't defined`;
      emitir(`\r\n${respuesta ? `${respuesta}\r\n` : ''}>>> `);
    } else if (b >= 0x20) {
      lineaRepl += String.fromCharCode(b);
      emitir(String.fromCharCode(b));
    }
  };

  // Desde la consola del navegador: desenchufar(), enchufar() y errorDeTrama() prueban esos caminos sin placa
  const nuevaLectura = () =>
    new ReadableStream<Uint8Array>({
      start: (c) => void (controlador = c),
      cancel: () => void (controlador = null),
    });
  Object.assign(window, {
    desenchufar() {
      enchufado = false;
      clearInterval(reloj);
      controlador?.error(new DOMException('The device has been lost.', 'NetworkError'));
      puerto.readable = null;
      puerto.writable = null;
    },
    enchufar() {
      enchufado = true;
      serial.dispatchEvent(new Event('connect'));
    },
    errorDeTrama() {
      controlador?.error(new DOMException('Framing error.', 'FramingError'));
      puerto.readable = nuevaLectura();
    },
  });

  const serial = Object.assign(new EventTarget(), {
    getPorts: async () => (enchufado ? [puerto as unknown as SerialPort] : []),
    requestPort: async () => puerto as unknown as SerialPort,
  });
  Object.defineProperty(navigator, 'serial', { value: serial, configurable: true });
}
