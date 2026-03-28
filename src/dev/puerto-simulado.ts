// Solo para desarrollo (npm run dev y abrir con ?simular): un puerto de mentira que se porta como un
// ESP32 que controla un horno con un PID. Con ?simular=rapido manda unos 90 kB/s para probar la carga.
// Ctrl+C lo pasa a un REPL como el de MicroPython (repite lo que se escribe) y Ctrl+D lo reinicia.
// También entiende algunos comandos AT (AT+CWJAP tarda en conectarse; AT+CIPSEND contesta con "> " y
// espera los bytes), contesta como esclavo Modbus RTU con la dirección 1 (si el CRC está bien) y avisa
// cuando le llega un break. No entra en la compilación de producción.
import { bytesDeSuma, valorSuma } from '../lib/crc.ts';

const cod = new TextEncoder();

export function instalar(modo: string): void {
  const rapido = modo === 'rapido';
  let controlador: ReadableStreamDefaultController<Uint8Array> | null = null;
  let reloj = 0;
  let sp = 50;
  let temp = 24;
  let integ = 0;
  let prev = 0;
  let pwm = 0;
  let ms = 0;
  let senales = { dtr: false, rts: false };
  let enchufado = true;
  let repl = false;
  let escape = 0;
  /** Las respuestas que llegan más tarde (el WiFi tarda en conectarse): se cancelan si se reinicia. */
  let demoradas: number[] = [];
  /** Los bytes que faltan de un AT+CIPSEND. */
  let cipsend = 0;
  let cipsendTotal = 0;
  let inicioBreak = 0;

  const emitir = (s: string) => controlador?.enqueue(cod.encode(s));
  /**
   * Una trama Modbus RTU para la dirección 1: lee registros (función 03) con setpoint ×10, temperatura
   * ×10, PWM y segundos desde que arrancó. Con el CRC mal se queda callado, como un esclavo de verdad.
   * Devuelve false si no parece Modbus (y entonces se lee como texto).
   */
  const tramaModbus = (t: Uint8Array): boolean => {
    if (t.length !== 8 || t[0] !== 1 || t[1] !== 3) return false;
    if (valorSuma('crc16-modbus', t.subarray(0, 6)) !== (t[6] | (t[7] << 8))) return true;
    const desde = (t[2] << 8) | t[3];
    const cuantos = Math.min(125, (t[4] << 8) | t[5]);
    const valores = [sp * 10, Math.round(temp * 10), pwm, Math.floor(ms / 1000)];
    const datos = [1, 3, cuantos * 2];
    for (let i = 0; i < cuantos; i++) {
      const v = (valores[desde + i] ?? 0) & 0xffff;
      datos.push(v >> 8, v & 0xff);
    }
    const respuesta = Uint8Array.from([...datos, ...bytesDeSuma('crc16-modbus', Uint8Array.from(datos))]);
    window.setTimeout(() => controlador?.enqueue(respuesta), 15);
    return true;
  };
  const paso = () => {
    const err = sp - temp;
    integ = Math.max(-40, Math.min(120, integ + err * 0.35));
    const u = Math.max(0, Math.min(100, 2.4 * err + 0.35 * integ + 0.8 * (err - prev)));
    prev = err;
    pwm = Math.round(u);
    temp += u * 0.06 - (temp - 25) * 0.035;
    ms += 500;
    return `setpoint:${sp} temp:${temp.toFixed(2)} pwm:${pwm}\r\n`;
  };
  const despues = (espera: number, texto: string) => demoradas.push(window.setTimeout(() => emitir(texto), espera));
  const olvidarDemoradas = () => {
    for (const d of demoradas) clearTimeout(d);
    demoradas = [];
    cipsend = 0;
  };
  /** Los comandos AT de un ESP con el firmware de Espressif. Devuelve false si no es uno de esos. */
  const comandoAt = (l: string): boolean => {
    if (l === 'AT') emitir('OK\r\n');
    else if (l === 'AT+RST') {
      emitir('OK\r\n');
      olvidarDemoradas();
      setTimeout(arrancar, 300);
    } else if (/^AT\+CWJAP="[^"]*","[^"]*"$/.test(l)) {
      if (l.endsWith(',""')) despues(800, '+CWJAP:1\r\n\r\nFAIL\r\n');
      else {
        despues(1200, 'WIFI CONNECTED\r\n');
        despues(2500, 'WIFI GOT IP\r\n\r\nOK\r\n');
      }
    } else if (/^AT\+CIPSEND=\d+$/.test(l)) {
      cipsend = cipsendTotal = Math.min(2048, Number(l.slice(11)));
      emitir('\r\nOK\r\n> ');
    } else if (l.startsWith('AT')) emitir('ERROR\r\n');
    else return false;
    return true;
  };

  const arrancar = () => {
    clearInterval(reloj);
    olvidarDemoradas();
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
      let crAntes = false;
      puerto.writable = new WritableStream<Uint8Array>({
        write(pedazo) {
          if (!repl && !cipsend && tramaModbus(pedazo)) return;
          for (const b of pedazo) {
            if (repl) {
              alRepl(b);
              continue;
            }
            // El LF de un CR LF no es otra línea
            if (b === 10 && crAntes) {
              crAntes = false;
              continue;
            }
            if (cipsend > 0) {
              // Los bytes de un AT+CIPSEND van tal cual, sin buscar fin de línea
              crAntes = false;
              if (--cipsend === 0) despues(20, `\r\nRecv ${cipsendTotal} bytes\r\n\r\nSEND OK\r\n`);
              continue;
            }
            crAntes = b === 13;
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
            } else if (comandoAt(l)) {
              // contestó como un ESP con firmware AT
            } else if (l) emitir(`\x1b[0;31mE (${ms}) consola: no conozco "${l}"\x1b[0m\r\n`);
          }
        },
      });
      arrancar();
    },
    async close() {
      clearInterval(reloj);
      olvidarDemoradas();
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
      olvidarDemoradas();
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
