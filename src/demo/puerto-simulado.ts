// La demo (abrir la página con ?simular): un puerto de mentira que se porta como un ESP32 que controla
// un horno con un PID. Con ?simular=rapido manda unos 90 kB/s para probar la carga.
// Ctrl+C lo pasa a un REPL como el de MicroPython (repite lo que se escribe) y Ctrl+D lo reinicia.
// También entiende algunos comandos AT (AT+CWJAP tarda en conectarse; AT+CIPSEND contesta con "> " y
// espera los bytes), contesta como esclavo Modbus RTU con la dirección 1 (si el CRC está bien) y avisa
// cuando le llega un break.
//
// Con ?simular=modbus es solo el esclavo Modbus, callado hasta que le piden algo: funciones 01 a 06, 15
// y 16, con errores de verdad (función que no tiene, dirección fuera de rango). Con ?simular=gps es un
// GPS que manda NMEA cada segundo dando vueltas alrededor del Obelisco, y de vez en cuando una
// sentencia con el checksum mal. Con ?simular=binario es un sensor que manda 4 veces por segundo una
// trama de 16 bytes, como un struct de C: AA 55, un contador uint16, temperatura y humedad en float32,
// la batería en mV (uint16), un byte de estado y un XOR de todo lo anterior; todo en little endian.
// Con ?simular=terminal arranca con una barra de progreso y después muestra lo que mide en un renglón
// que se reescribe con CR (como esptool, pip o un firmware que no quiere llenar la pantalla); cada
// tanto ese renglón queda y abajo sale un aviso.
// Lo que contestan sale de a pedazos, al ritmo de la velocidad elegida, como lo entrega un adaptador
// USB, y lo que se les manda tarda en salir lo que tardaría por la línea.
//
// Hay varias placas enchufadas a la vez, para probar varios puertos: la del modo elegido y, detrás, las
// de los otros modos (cada una con otro adaptador USB). Conectar en otra pestaña agarra la primera libre.
// La del horno (y la de terminal) entienden "recibir 1048576": esperan esa cantidad de bytes sin
// buscar líneas y al final dicen cuántos llegaron, en cuánto tiempo y su CRC-32, para probar el envío
// de archivos. El navegador baja este archivo solo cuando la página se abre con ?simular.
// Lo que escriben para que lo lea una persona sale en el idioma de la página; los comandos valen en los dos.
import { t } from '../idiomas/index.ts';
import type { Ajustes } from '../lib/ajustes.ts';
import { conSuma, crc32, valorSuma } from '../lib/crc.ts';

const cod = new TextEncoder();

/** Los registros del esclavo Modbus (los que se leen y escriben con 03, 06 y 16). */
const REGISTROS = 256;
/** Bobinas (01, 05 y 15) y entradas (02). La bobina 0 prende el calefactor. */
const BOBINAS = 16;
const ENTRADAS = 8;

/** Una placa de mentira con su puerto. `info` son los números USB de su adaptador. */
function crearPlaca(modo: string, info: SerialPortInfo, serial: EventTarget) {
  const rapido = modo === 'rapido';
  const soloModbus = modo === 'modbus';
  const gps = modo === 'gps';
  const binario = modo === 'binario';
  const terminal = modo === 'terminal';
  /** Lo que tarda un byte en la línea, según cómo se abrió el puerto. */
  let msPorByte = 10_000 / 115_200;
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
  const registros = new Uint16Array(REGISTROS);
  let bobinas = 1;
  /** Hasta cuándo está ocupada la línea con lo que ya se mandó: lo nuevo sale después. */
  let ocupadaHasta = 0;
  /** Para probar: la próxima respuesta Modbus sale con un bit cambiado. */
  let romperProxima = false;
  /** Con "recibir N": los bytes que faltan, los que llegaron, su CRC-32 y desde cuándo. */
  let porRecibir = 0;
  let recibidos = 0;
  let crcRecibido = 0;
  let inicioRecibir = 0;
  let relojRecibir = 0;
  let abierto = false;
  let escritura: WritableStream<Uint8Array> | null = null;
  let crearEscritura: (() => WritableStream<Uint8Array>) | null = null;

  const emitir = (s: string) => controlador?.enqueue(cod.encode(s));
  /**
   * Entrega los bytes de a pedazos, cada uno cuando terminaría de pasar por la línea: así llegan las
   * respuestas por un adaptador USB, y se prueba que las tramas partidas se vuelvan a juntar.
   */
  const entregar = (bytes: Uint8Array, demora: number, pedazo: number) => {
    const ahora = performance.now();
    let t = Math.max(demora, ocupadaHasta - ahora);
    for (let i = 0; i < bytes.length; i += pedazo) {
      const parte = bytes.slice(i, i + pedazo);
      t += parte.length * msPorByte;
      demoradas.push(window.setTimeout(() => controlador?.enqueue(parte), t));
    }
    ocupadaHasta = ahora + t;
  };

  // ---------- Esclavo Modbus RTU, dirección 1 ----------

  /** Lo que cambia solo: setpoint ×10, temperatura ×10, PWM y segundos desde que arrancó. */
  const registrosVivos = () => {
    registros[0] = Math.round(sp * 10);
    registros[1] = Math.round(temp * 10);
    registros[2] = pwm;
    registros[3] = Math.floor(ms / 1000) & 0xffff;
  };
  const registrosDeEntrada = () => Uint16Array.of(Math.round(temp * 10), pwm, Math.floor(ms / 1000) & 0xffff, 3300, Math.round(sp * 10), 0, 0, 0, 0, 0);
  /** Llegó a temperatura, se pasó 5 °C, el calefactor está prendido. */
  const entradas = () => (Math.abs(temp - sp) < 1 ? 1 : 0) | (temp > sp + 5 ? 2 : 0) | (bobinas & 1 ? 4 : 0);
  const escribirRegistro = (i: number, v: number) => {
    registros[i] = v;
    if (i === 0) sp = v / 10;
  };
  const ponerBobina = (i: number, prendida: boolean) => {
    bobinas = prendida ? bobinas | (1 << i) : bobinas & ~(1 << i);
  };

  /** La respuesta a un pedido, o null si no contesta (CRC mal, otro esclavo, a todos o mal armado). */
  const responderModbus = (t: Uint8Array): Uint8Array | null => {
    const n = t.length;
    if (n < 4 || valorSuma('crc16-modbus', t.subarray(0, n - 2)) !== (t[n - 2] | (t[n - 1] << 8))) return null;
    if (t[0] !== 1 && t[0] !== 0) return null;
    const f = t[1];
    // Un pedido que no tiene el largo de su función se ignora, como en un esclavo de verdad
    if (n !== (f >= 1 && f <= 6 ? 8 : f === 15 || f === 16 ? 9 + (t[6] ?? 0) : n)) return null;
    const palabra = (i: number) => (t[i] << 8) | t[i + 1];
    const error = (codigo: number) => [1, f | 0x80, codigo];
    const eco = () => Array.from(t.subarray(0, 6));
    const desde = palabra(2);
    const cuantos = palabra(4);
    let r: number[];
    registrosVivos();
    if (f === 1 || f === 2) {
      const total = f === 1 ? BOBINAS : ENTRADAS;
      const fuente = f === 1 ? bobinas : entradas();
      if (cuantos < 1 || cuantos > 2000) r = error(3);
      else if (desde + cuantos > total) r = error(2);
      else {
        const bytes = Math.ceil(cuantos / 8);
        r = [1, f, bytes];
        for (let b = 0; b < bytes; b++) {
          let v = 0;
          for (let k = 0; k < 8 && b * 8 + k < cuantos; k++) if ((fuente >> (desde + b * 8 + k)) & 1) v |= 1 << k;
          r.push(v);
        }
      }
    } else if (f === 3 || f === 4) {
      const tabla = f === 3 ? registros : registrosDeEntrada();
      if (cuantos < 1 || cuantos > 125) r = error(3);
      else if (desde + cuantos > tabla.length) r = error(2);
      else {
        r = [1, f, cuantos * 2];
        for (let i = 0; i < cuantos; i++) r.push(tabla[desde + i] >> 8, tabla[desde + i] & 0xff);
      }
    } else if (f === 5) {
      if (cuantos !== 0 && cuantos !== 0xff00) r = error(3);
      else if (desde >= BOBINAS) r = error(2);
      else {
        ponerBobina(desde, cuantos !== 0);
        r = eco();
      }
    } else if (f === 6) {
      if (desde >= REGISTROS) r = error(2);
      else {
        escribirRegistro(desde, cuantos);
        r = eco();
      }
    } else if (f === 15) {
      if (cuantos < 1 || cuantos > 1968 || t[6] !== Math.ceil(cuantos / 8)) r = error(3);
      else if (desde + cuantos > BOBINAS) r = error(2);
      else {
        for (let k = 0; k < cuantos; k++) ponerBobina(desde + k, ((t[7 + (k >> 3)] >> (k & 7)) & 1) === 1);
        r = eco();
      }
    } else if (f === 16) {
      if (cuantos < 1 || cuantos > 123 || t[6] !== cuantos * 2) r = error(3);
      else if (desde + cuantos > REGISTROS) r = error(2);
      else {
        for (let i = 0; i < cuantos; i++) escribirRegistro(desde + i, palabra(7 + 2 * i));
        r = eco();
      }
    } else r = error(1);
    // A la dirección 0 (a todos) se obedece sin contestar
    if (t[0] === 0) return null;
    const respuesta = conSuma('crc16-modbus', Uint8Array.from(r));
    if (romperProxima) {
      romperProxima = false;
      respuesta[Math.floor(respuesta.length / 2)] ^= 0x10;
    }
    return respuesta;
  };
  /**
   * Si lo que llegó es Modbus, contesta (después de pensarlo 10 ms, como un esclavo de verdad) y
   * devuelve true. Con el CRC mal se queda callado. En el modo de siempre, el texto sigue de largo.
   */
  const tramaModbus = (t: Uint8Array): boolean => {
    const n = t.length;
    const crcBien = n >= 4 && valorSuma('crc16-modbus', t.subarray(0, n - 2)) === (t[n - 2] | (t[n - 1] << 8));
    const pareceModbus = n === 8 && t[0] === 1 && t[1] < 0x20;
    if (!soloModbus && !crcBien && !pareceModbus) return false;
    const respuesta = responderModbus(t);
    if (respuesta) entregar(respuesta, 10, 8);
    return true;
  };

  // ---------- GPS ----------

  let gpsDesde = 0;
  let sentencias = 0;
  const dos = (n: number) => String(n).padStart(2, '0');
  const nmea = (cuerpo: string) => {
    let x = 0;
    for (let i = 0; i < cuerpo.length; i++) x ^= cuerpo.charCodeAt(i);
    return `$${cuerpo}*${x.toString(16).toUpperCase().padStart(2, '0')}\r\n`;
  };
  /** Cambia un número del medio y deja el checksum que tenía: como si el ruido hubiera tocado un bit. */
  const romper = (s: string) => {
    const estrella = s.indexOf('*');
    let j = Math.floor(estrella / 2);
    while (j < estrella && !/\d/.test(s[j])) j++;
    return j < estrella ? s.slice(0, j) + String((Number(s[j]) + 1) % 10) + s.slice(j + 1) : s;
  };
  const coordenada = (v: number, ancho: number) => {
    const a = Math.abs(v);
    const g = Math.floor(a);
    return `${String(g).padStart(ancho, '0')}${((a - g) * 60).toFixed(5).padStart(8, '0')}`;
  };
  const segundoGps = () => {
    const t = (performance.now() - gpsDesde) / 1000;
    const d = new Date();
    const hora = `${dos(d.getUTCHours())}${dos(d.getUTCMinutes())}${dos(d.getUTCSeconds())}.00`;
    const fecha = `${dos(d.getUTCDate())}${dos(d.getUTCMonth() + 1)}${dos(d.getUTCFullYear() % 100)}`;
    // Los primeros segundos todavía no tiene posición
    const fijo = t > 3;
    // Da vueltas de 30 m de radio alrededor del Obelisco, una cada 10 minutos
    const angulo = (t / 600) * 2 * Math.PI;
    const lat = -34.603722 + (30 * Math.sin(angulo)) / 111_320;
    const lon = -58.381592 + (30 * Math.cos(angulo)) / (111_320 * Math.cos((34.6 * Math.PI) / 180));
    const rumbo = (((Math.atan2(-Math.sin(angulo), Math.cos(angulo)) * 180) / Math.PI + 360) % 360).toFixed(1);
    const nudos = '0.61';
    const satelites = 8 + Math.round(Math.sin(t / 37) + 1);
    const hdop = (0.9 + 0.2 * Math.sin(t / 23)).toFixed(1);
    const altura = (25 + 1.5 * Math.sin(t / 11)).toFixed(1);
    const posicion = fijo ? `${coordenada(lat, 2)},S,${coordenada(lon, 3)},W` : ',,,';
    const lista = [
      nmea(`GPGGA,${hora},${posicion},${fijo ? 1 : 0},${dos(fijo ? satelites : 0)},${fijo ? hdop : '99.99'},${fijo ? `${altura},M,14.2,M` : ',,,'},,`),
      nmea(`GPGSA,A,${fijo ? 3 : 1},04,05,09,12,24,25,29,31,,,,,1.8,${hdop},1.5`),
      nmea(`GPRMC,${hora},${fijo ? 'A' : 'V'},${posicion},${fijo ? nudos : ''},${fijo ? rumbo : ''},${fecha},,,${fijo ? 'A' : 'N'}`),
      nmea(`GPVTG,${fijo ? rumbo : ''},T,,M,${fijo ? nudos : ''},N,${fijo ? '1.13' : ''},K,${fijo ? 'A' : 'N'}`),
    ];
    if (Math.floor(t) % 5 === 0) {
      lista.splice(2, 0, nmea('GPGSV,3,1,10,04,45,123,42,05,30,056,38,09,12,300,30,12,67,210,45'));
      lista.splice(3, 0, nmea('GPGSV,3,2,10,24,22,045,40,25,51,301,44,29,08,180,28,31,35,090,41'));
      lista.splice(4, 0, nmea('GPGSV,3,3,10,02,05,010,,20,03,250,'));
    }
    let texto = '';
    for (const s of lista) texto += ++sentencias % 17 === 0 ? romper(s) : s;
    entregar(cod.encode(texto), 0, 32);
  };
  /** Los comandos PMTK de los GPS MediaTek: los acepta todos. */
  const comandoGps = (l: string) => {
    const m = /^\$PMTK(\d{3})/.exec(l);
    if (m) entregar(cod.encode(nmea(`PMTK001,${m[1]},3`)), 20, 32);
  };

  // ---------- Sensor binario ----------

  let cuenta = 0;
  const tramaBinaria = () => {
    const t = new Uint8Array(16);
    const v = new DataView(t.buffer);
    const s = ms / 1000;
    t[0] = 0xaa;
    t[1] = 0x55;
    v.setUint16(2, cuenta++ & 0xffff, true);
    v.setFloat32(4, 24.5 + 1.5 * Math.sin(s / 20) + (Math.random() - 0.5) * 0.1, true);
    v.setFloat32(8, 61 + 4 * Math.sin(s / 33) + (Math.random() - 0.5) * 0.4, true);
    v.setUint16(12, Math.round(4100 - s * 0.5) & 0xffff, true);
    t[14] = 0x01;
    t[15] = t.subarray(0, 15).reduce((x, b) => x ^ b, 0);
    ms += 250;
    entregar(t, 0, 16);
  };

  const paso = () => {
    const err = sp - temp;
    integ = Math.max(-40, Math.min(120, integ + err * 0.35));
    // La bobina 0 de Modbus prende y apaga el calefactor
    const u = bobinas & 1 ? Math.max(0, Math.min(100, 2.4 * err + 0.35 * integ + 0.8 * (err - prev))) : 0;
    prev = err;
    pwm = Math.round(u);
    temp += u * 0.06 - (temp - 25) * 0.035;
    ms += 500;
    return `${t.demo.medicion(String(sp), temp.toFixed(2), String(pwm))}\r\n`;
  };
  const despues = (espera: number, texto: string) => demoradas.push(window.setTimeout(() => emitir(texto), espera));
  const olvidarDemoradas = () => {
    for (const d of demoradas) clearTimeout(d);
    demoradas = [];
    cipsend = 0;
    ocupadaHasta = 0;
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

  /** Lo que tarda en salir por la línea: la escritura termina recién entonces, como con un adaptador. */
  const esperarLinea = (n: number) => new Promise<void>((listo) => setTimeout(listo, n * msPorByte));
  const terminarRecibir = (texto: string) => {
    clearTimeout(relojRecibir);
    porRecibir = 0;
    emitir(texto);
  };
  const recibirBytes = (b: Uint8Array) => {
    const n = Math.min(b.length, porRecibir);
    crcRecibido = crc32(b.subarray(0, n), crcRecibido);
    recibidos += n;
    porRecibir -= n;
    clearTimeout(relojRecibir);
    if (porRecibir === 0) {
      const s = ((performance.now() - inicioRecibir) / 1000).toFixed(1);
      const crc = crcRecibido.toString(16).toUpperCase().padStart(8, '0');
      terminarRecibir(`\x1b[0;32mI (${ms}) ${t.demo.recibir.llegaron(String(recibidos), s, crc)}\x1b[0m\r\n`);
    } else relojRecibir = window.setTimeout(() => terminarRecibir(`\x1b[0;31mE (${ms}) ${t.demo.recibir.seCorto(String(recibidos), String(porRecibir))}\x1b[0m\r\n`), 3000);
  };
  const empezarRecibir = (n: number) => {
    porRecibir = n;
    recibidos = 0;
    crcRecibido = 0;
    inicioRecibir = performance.now();
    emitir(`\x1b[0;32mI (${ms}) ${t.demo.recibir.espero(String(n))}\x1b[0m\r\n`);
    relojRecibir = window.setTimeout(() => terminarRecibir(`\x1b[0;31mE (${ms}) ${t.demo.recibir.nada}\x1b[0m\r\n`), 30_000);
  };

  const arrancar = () => {
    clearInterval(reloj);
    olvidarDemoradas();
    ms = 0;
    repl = false;
    if (gps) {
      gpsDesde = performance.now();
      reloj = window.setInterval(segundoGps, 1000);
      return;
    }
    if (soloModbus) {
      // El horno sigue andando (es lo que se lee por Modbus), pero no escribe nada
      reloj = window.setInterval(paso, 500);
      return;
    }
    if (binario) {
      reloj = window.setInterval(tramaBinaria, 250);
      return;
    }
    if (terminal) {
      emitir('ets Jun  8 2016 00:22:57\r\n\r\nrst:0x1 (POWERON_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)\r\n');
      let avance = 0;
      let vueltas = 0;
      reloj = window.setInterval(() => {
        if (porRecibir) return;
        if (avance <= 100) {
          // La barra vuelve al principio del renglón y lo escribe de nuevo, más llena
          const lleno = Math.round(avance / 5);
          emitir(`\r${t.demo.terminal.cargando(`[${'#'.repeat(lleno)}${'.'.repeat(20 - lleno)}]`, String(avance).padStart(3))}`);
          avance += 5;
          if (avance > 100) emitir(`\r\n\x1b[0;32mI (812) ${t.demo.terminal.listo}\x1b[0m\r\n`);
          return;
        }
        // Lo que mide, en un renglón que se reescribe; cada tanto queda y sale un aviso abajo
        paso();
        emitir(`\r${t.demo.terminal.medicion(temp.toFixed(2), String(pwm).padStart(3))}`);
        if (++vueltas % 12 === 0) emitir(`\r\n\x1b[0;32mI (${ms}) ${Math.abs(temp - sp) < 1 ? t.demo.terminal.enTemperatura : t.demo.terminal.calentando}\x1b[0m\r\n`);
      }, 250);
      return;
    }
    emitir('ets Jun  8 2016 00:22:57\r\n\r\nrst:0x1 (POWERON_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)\r\n');
    emitir('\x1b[0;32mI (31) boot: ESP-IDF v5.3.2 2nd stage bootloader\x1b[0m\r\n');
    emitir(`\x1b[0;33mW (415) ${t.demo.sinWifi}\x1b[0m\r\n`);
    reloj = window.setInterval(() => {
      // Mientras recibe un archivo no escribe nada más
      if (porRecibir) return;
      if (rapido) for (let i = 0; i < 30; i++) emitir(paso());
      else emitir(paso());
    }, rapido ? 10 : 500);
  };

  const puerto = Object.assign(new EventTarget(), {
    readable: null as ReadableStream<Uint8Array> | null,
    getInfo: () => info,
    async open(op: SerialOptions) {
      if (abierto) throw new DOMException('The port is already open.', 'InvalidStateError');
      puerto.readable = nuevaLectura();
      if (!enchufado) throw new DOMException('Failed to open serial port.', 'NetworkError');
      const bits = 1 + (op.dataBits ?? 8) + (op.parity && op.parity !== 'none' ? 1 : 0) + (op.stopBits ?? 1);
      msPorByte = (bits * 1000) / op.baudRate;
      puerto.readable = nuevaLectura();
      let pendiente = '';
      let crAntes = false;
      // Como en Web Serial: si se corta una escritura (abort), el puerto da otra nueva
      crearEscritura = () =>
        new WritableStream<Uint8Array>({
          write: (pedazo) => escribir(pedazo),
          abort: () => void (escritura = null),
        });
      escritura = null;
      abierto = true;
      const escribir = (pedazo: Uint8Array) => {
        const linea = esperarLinea(pedazo.length);
        if (porRecibir) {
          recibirBytes(pedazo);
          return linea;
        }
        if (binario) return linea;
        if (!repl && !cipsend && !gps && tramaModbus(pedazo)) return linea;
        for (let i = 0; i < pedazo.length; i++) {
          // Lo que viene después de "recibir N" en la misma tanda ya es el archivo
          if (porRecibir) {
            recibirBytes(pedazo.subarray(i));
            break;
          }
          const b = pedazo[i];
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
          if (b === 3 && !gps) {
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
          if (gps) {
            comandoGps(l);
            continue;
          }
          const m = /^setpoint\s+(-?\d+(?:\.\d+)?)$/.exec(l);
          // "recibir N" o, en inglés, "receive N"
          const r = /^(?:recibir|receive)\s+(\d{1,9})$/.exec(l);
          if (r) empezarRecibir(Math.max(1, Math.min(64e6, Number(r[1]))));
          else if (m) {
            sp = Number(m[1]);
            emitir(`\x1b[0;32mI (${ms}) ${t.demo.setpoint(sp.toFixed(1))}\x1b[0m\r\n`);
          } else if (comandoAt(l)) {
            // contestó como un ESP con firmware AT
          } else if (l) emitir(`\x1b[0;31mE (${ms}) ${t.demo.noConozco(l)}\x1b[0m\r\n`);
        }
        return linea;
      };
      arrancar();
    },
    async close() {
      clearInterval(reloj);
      clearTimeout(relojRecibir);
      porRecibir = 0;
      olvidarDemoradas();
      abierto = false;
      escritura = null;
      puerto.readable = null;
    },
    async setSignals(s: SerialOutputSignals) {
      if (s.break === true) inicioBreak = performance.now();
      else if (s.break === false && inicioBreak) {
        emitir(`\x1b[0;32mI (${ms}) ${t.demo.llegoBreak(String(Math.round(performance.now() - inicioBreak)))}\x1b[0m\r\n`);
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
      else if (l === 'help()') respuesta = t.demo.ayudaRepl;
      else if (l) respuesta = `Traceback (most recent call last):\r\n  File "<stdin>", line 1, in <module>\r\nNameError: name '${l.split(/\W/)[0] || l}' isn't defined`;
      emitir(`\r\n${respuesta ? `${respuesta}\r\n` : ''}>>> `);
    } else if (b >= 0x20) {
      lineaRepl += String.fromCharCode(b);
      emitir(String.fromCharCode(b));
    }
  };

  // Desde la consola del navegador: desenchufar(), enchufar() y errorDeTrama() prueban esos caminos sin
  // placa; cortarLectura() termina la lectura con la placa enchufada, como Firefox con algunos drivers de
  // WCH; ruido() manda unos bytes sueltos y romperRespuesta() hace que la próxima respuesta Modbus llegue
  // con un bit cambiado
  const nuevaLectura = () =>
    new ReadableStream<Uint8Array>({
      start: (c) => void (controlador = c),
      cancel: () => void (controlador = null),
    });
  Object.defineProperty(puerto, 'writable', {
    get: () => (abierto && crearEscritura ? (escritura ??= crearEscritura()) : null),
  });
  const ayudas = {
    desenchufar() {
      enchufado = false;
      clearInterval(reloj);
      clearTimeout(relojRecibir);
      porRecibir = 0;
      olvidarDemoradas();
      controlador?.error(new DOMException('The device has been lost.', 'NetworkError'));
      abierto = false;
      escritura = null;
      puerto.readable = null;
    },
    enchufar() {
      enchufado = true;
      serial.dispatchEvent(new Event('connect'));
    },
    errorDeTrama() {
      controlador?.error(new DOMException('Framing error.', 'FramingError'));
      puerto.readable = nuevaLectura();
    },
    cortarLectura() {
      // La placa sigue enchufada y mandando: lo que mande hasta que se cierre el puerto se pierde
      const c = controlador;
      controlador = null;
      c?.close();
    },
    ruido(n = 3) {
      entregar(Uint8Array.from({ length: n }, () => Math.floor(Math.random() * 256)), 0, n);
    },
    romperRespuesta() {
      romperProxima = true;
    },
  };
  return { modo, puerto: puerto as unknown as SerialPort, ayudas, enchufada: () => enchufado, abierta: () => abierto };
}

/** Las placas que se pueden simular, con el adaptador USB de cada una. */
const PLACAS: { modo: string; info: SerialPortInfo }[] = [
  { modo: '', info: { usbVendorId: 0x1a86, usbProductId: 0x7523 } },
  { modo: 'gps', info: { usbVendorId: 0x10c4, usbProductId: 0xea60 } },
  { modo: 'modbus', info: { usbVendorId: 0x0403, usbProductId: 0x6001 } },
  { modo: 'binario', info: { usbVendorId: 0x2e8a, usbProductId: 0x000a } },
  { modo: 'terminal', info: { usbVendorId: 0x1a86, usbProductId: 0x55d4 } },
];

let instalado = false;

/**
 * Pone las placas de mentira en lugar del puerto serie. La primera es la del modo pedido (con el
 * adaptador de siempre, un CH340); las demás vienen detrás. Desde la consola del navegador:
 * desenchufar(2), enchufar(2), errorDeTrama(), cortarLectura(), ruido(5) y romperRespuesta() prueban esos
 * caminos sin placa (el número es la placa, en el orden en que se conectaron; sin número, la primera).
 */
export function instalar(modo: string): void {
  if (instalado) return;
  instalado = true;
  const serial = new EventTarget();
  const principal = modo === 'rapido' ? '' : modo;
  const orden = [{ modo, info: PLACAS[0].info }, ...PLACAS.filter((p) => p.modo !== principal).map((p, i) => ({ modo: p.modo, info: PLACAS[i + 1].info }))];
  const placas = orden.map((p) => crearPlaca(p.modo, p.info, serial));
  const placa = (n = 1) => placas[Math.max(0, Math.min(placas.length - 1, n - 1))].ayudas;
  Object.assign(window, {
    desenchufar: (n?: number) => placa(n).desenchufar(),
    enchufar: (n?: number) => placa(n).enchufar(),
    errorDeTrama: (n?: number) => placa(n).errorDeTrama(),
    cortarLectura: (n?: number) => placa(n).cortarLectura(),
    ruido: (cuantos?: number, n?: number) => placa(n).ruido(cuantos),
    romperRespuesta: (n?: number) => placa(n).romperRespuesta(),
    placas: placas.map((p, i) => `${i + 1}: ${p.modo || 'horno'}`),
  });
  Object.assign(serial, {
    getPorts: async () => placas.filter((p) => p.enchufada()).map((p) => p.puerto),
    // El navegador muestra la lista y se elige; acá se agarra la primera que no está abierta
    requestPort: async () => (placas.find((p) => p.enchufada() && !p.abierta()) ?? placas[0]).puerto,
  });
  Object.defineProperty(navigator, 'serial', { value: serial, configurable: true });
}

/**
 * Cómo se tiene que ver cada placa: al abrir con otro ?simular, la primera pestaña se acomoda sola
 * (Modbus en tramas Modbus y con el envío armado, el GPS en NMEA a 9600, el sensor binario en binario
 * con los float32 a la derecha). Se aplica solo cuando cambia el modo, para no pisar lo que se toque.
 */
export function preajustar(modo: string, a: Ajustes): boolean {
  const clave = 'monitor-serie-demo:simulador';
  try {
    if (localStorage.getItem(clave) === modo) return false;
    localStorage.setItem(clave, modo);
  } catch {
    return false;
  }
  const texto = () => {
    a.vista = 'texto';
    if (a.envio === 'modbus' || a.envio === 'hex') a.envio = 'texto';
    if (a.tramas.leer === 'modbus') a.tramas.leer = 'ascii';
  };
  if (modo === 'modbus') {
    Object.assign(a.opciones, { baudios: 9600, paridad: 'even' });
    Object.assign(a.tramas, { modo: 'modbus', leer: 'modbus' });
    a.vista = 'hex';
    a.envio = 'modbus';
  } else if (modo === 'gps') {
    Object.assign(a.opciones, { baudios: 9600, paridad: 'none' });
    a.tramas.modo = 'nmea';
    texto();
  } else if (modo === 'binario') {
    Object.assign(a.opciones, { baudios: 115200, paridad: 'none' });
    Object.assign(a.tramas, { modo: 'silencio', silencio: 0, leer: 'f32', orden: 'le' });
    a.vista = 'bin';
    a.envio = 'hex';
  } else {
    Object.assign(a.opciones, { baudios: 115200, paridad: 'none' });
    a.tramas.modo = modo === 'terminal' ? 'terminal' : 'lineas';
    texto();
  }
  return true;
}
