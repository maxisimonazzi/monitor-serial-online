// Web Serial no da el nombre del puerto (COM3, ttyUSB0): solo los números USB del adaptador.
// Con esta tabla se muestra algo que se entienda. Si no está, se muestra el fabricante o "Puerto USB".

import { t } from '../idiomas/index.ts';

/** Los adaptadores y placas que se conocen, por su número USB (fabricante:producto), en el idioma elegido. */
function productos(): Record<string, string> {
  const a = t.adaptadores;
  return {
    '1a86:7523': a.usbSerie('CH340'),
    '1a86:5523': a.usbSerie('CH341'),
    '1a86:55d3': a.usbSerie('CH343'),
    '1a86:55d4': a.usbSerie('CH9102'),
    '10c4:ea60': a.usbSerie('CP210x'),
    '10c4:ea70': a.usbSerie('CP2105'),
    '0403:6001': a.usbSerie('FT232R'),
    '0403:6010': a.usbSerie('FT2232'),
    '0403:6011': a.usbSerie('FT4232'),
    '0403:6014': a.usbSerie('FT232H'),
    '0403:6015': a.usbSerie('FT231X'),
    '067b:2303': a.usbSerie('PL2303'),
    '303a:1001': a.esp32Nativo,
    '2e8a:000a': 'Raspberry Pi Pico',
    '2e8a:0005': a.picoMicroPython,
    '0483:5740': a.stm32Virtual,
    '0483:374b': 'ST-LINK/V2-1',
    '16c0:0483': 'Teensy',
  };
}

const FABRICANTES: Record<string, string> = {
  '2341': 'Arduino',
  '2a03': 'Arduino',
  '1a86': 'WCH',
  '10c4': 'Silicon Labs',
  '0403': 'FTDI',
  '067b': 'Prolific',
  '303a': 'Espressif',
  '2e8a': 'Raspberry Pi',
  '0483': 'STMicroelectronics',
  '239a': 'Adafruit',
  '1b4f': 'SparkFun',
  '1366': 'SEGGER J-Link',
  '1915': 'Nordic',
  '2886': 'Seeed',
  '1209': 'pid.codes',
};

const hex4 = (n: number) => n.toString(16).padStart(4, '0');

export function describirPuerto(info: SerialPortInfo | null): { nombre: string; id: string } {
  const a = t.adaptadores;
  if (!info) return { nombre: a.puertoSerie, id: '' };
  if (info.usbVendorId === undefined) {
    return { nombre: info.bluetoothServiceClassId !== undefined ? a.puertoBluetooth : a.puertoSerie, id: '' };
  }
  const vid = hex4(info.usbVendorId);
  const id = info.usbProductId === undefined ? vid : `${vid}:${hex4(info.usbProductId)}`;
  return { nombre: productos()[id] ?? (FABRICANTES[vid] ? a.porUsb(FABRICANTES[vid]) : a.puertoUsb), id };
}
