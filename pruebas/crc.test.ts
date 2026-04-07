import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bytesDeSuma, conSuma, valorSuma, type Suma } from '../src/lib/crc.ts';
import { prepararEnvio, textoHex } from '../src/lib/envio.ts';

const nueve = new TextEncoder().encode('123456789');

test('cada suma da su valor de control con "123456789"', () => {
  // Los valores de control publicados de cada CRC
  const esperados: [Suma, number][] = [
    ['crc8', 0xf4],
    ['crc8-maxim', 0xa1],
    ['crc16-modbus', 0x4b37],
    ['crc16-ccitt', 0x29b1],
    ['crc16-xmodem', 0x31c3],
    ['suma8', 0xdd],
    ['xor8', 0x31],
  ];
  for (const [tipo, valor] of esperados) assert.equal(valorSuma(tipo, nueve), valor, tipo);
});

test('Modbus: los ejemplos de siempre, con el byte bajo primero', () => {
  // El de la especificación de Modbus: esclavo 0x11, leer 3 registros desde 0x006B
  assert.equal(textoHex(bytesDeSuma('crc16-modbus', Uint8Array.of(0x11, 0x03, 0x00, 0x6b, 0x00, 0x03))), '76 87');
  assert.equal(textoHex(conSuma('crc16-modbus', Uint8Array.of(1, 3, 0, 0, 0, 0x0a))), '01 03 00 00 00 0A C5 CD');
});

test('los CRC-16 de CCITT y XMODEM van con el byte alto primero', () => {
  assert.equal(textoHex(bytesDeSuma('crc16-ccitt', nueve)), '29 B1');
  assert.equal(textoHex(bytesDeSuma('crc16-xmodem', nueve)), '31 C3');
  assert.equal(textoHex(bytesDeSuma('crc8', nueve)), 'F4');
});

test('al mandar en hex la suma va al final; en texto no se agrega', () => {
  assert.equal(textoHex(prepararEnvio('01 03 00 00 00 0A', 'lf', 'hex', 'crc16-modbus').bytes!), '01 03 00 00 00 0A C5 CD');
  assert.equal(textoHex(prepararEnvio('AT', 'crlf', 'texto', 'crc16-modbus').bytes!), '41 54 0D 0A');
  assert.equal(textoHex(prepararEnvio('AT', 'nada', 'escapes', 'xor8').bytes!), '41 54');
  // Sin bytes no hay nada que mandar: tampoco suma
  assert.equal(prepararEnvio('', 'lf', 'hex', 'xor8').bytes!.length, 0);
  assert.equal(textoHex(conSuma('ninguna', Uint8Array.of(1, 2))), '01 02');
  assert.ok(prepararEnvio('01 0G', 'lf', 'hex', 'crc16-modbus').error);
});

test('la tabla de cada CRC sirve para muchas cuentas seguidas', () => {
  // Cada byte por separado contra la cuenta bit por bit
  const bitABit = (bytes: Uint8Array) => {
    let c = 0xffff;
    for (const b of bytes) {
      c ^= b;
      for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xa001 : c >>> 1;
    }
    return c;
  };
  for (let n = 0; n < 300; n++) {
    const bytes = Uint8Array.from({ length: n % 17 }, (_, i) => (n * 31 + i * 7) & 0xff);
    assert.equal(valorSuma('crc16-modbus', bytes), bitABit(bytes));
  }
});
