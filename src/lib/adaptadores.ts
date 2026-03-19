// Web Serial no da el nombre del puerto (COM3, ttyUSB0): solo los números USB del adaptador.
// Con esta tabla se muestra algo que se entienda. Si no está, se muestra el fabricante o "Puerto USB".

const PRODUCTOS: Record<string, string> = {
  '1a86:7523': 'USB-serie CH340',
  '1a86:5523': 'USB-serie CH341',
  '1a86:55d3': 'USB-serie CH343',
  '1a86:55d4': 'USB-serie CH9102',
  '10c4:ea60': 'USB-serie CP210x',
  '10c4:ea70': 'USB-serie CP2105',
  '0403:6001': 'USB-serie FT232R',
  '0403:6010': 'USB-serie FT2232',
  '0403:6011': 'USB-serie FT4232',
  '0403:6014': 'USB-serie FT232H',
  '0403:6015': 'USB-serie FT231X',
  '067b:2303': 'USB-serie PL2303',
  '303a:1001': 'ESP32 por USB nativo',
  '2e8a:000a': 'Raspberry Pi Pico',
  '2e8a:0005': 'Pico con MicroPython',
  '0483:5740': 'STM32, puerto virtual',
  '0483:374b': 'ST-LINK/V2-1',
  '16c0:0483': 'Teensy',
};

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
  if (!info) return { nombre: 'Puerto serie', id: '' };
  if (info.usbVendorId === undefined) {
    return { nombre: info.bluetoothServiceClassId !== undefined ? 'Puerto Bluetooth' : 'Puerto serie', id: '' };
  }
  const vid = hex4(info.usbVendorId);
  const id = info.usbProductId === undefined ? vid : `${vid}:${hex4(info.usbProductId)}`;
  return { nombre: PRODUCTOS[id] ?? (FABRICANTES[vid] ? `${FABRICANTES[vid]} por USB` : 'Puerto USB'), id };
}
