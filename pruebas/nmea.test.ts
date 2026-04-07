import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EstadoNmea, grados, leerGga, leerRmc, revisarSentencia, textoGga, textoRmc } from '../src/lib/nmea.ts';

// Sentencias de GPS de verdad (las de los manuales de siempre y de un u-blox)
const GGA = '$GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,*47';
const RMC = '$GPRMC,123519,A,4807.038,N,01131.000,E,022.4,084.4,230394,003.1,W*6A';
const OTRAS = [
  '$GPGSA,A,3,04,05,,09,12,,,24,,,,,2.5,1.3,2.1*39',
  '$GPGSV,2,1,08,01,40,083,46,02,17,308,41,12,07,344,39,14,22,228,45*75',
  '$GPVTG,054.7,T,034.4,M,005.5,N,010.2,K*48',
  '$GNRMC,001031.00,A,4404.13993,N,12118.86023,W,0.146,,100117,,,A*7B',
  '$PUBX,00,081350.00,4717.113210,N,00833.915187,E,546.589,G3,2.1,2.0,0.007,77.52,0.007,,0.92,1.19,0.77,9,0,0*5F',
  '!AIVDM,1,1,,B,177KQJ5000G?tO`K>RA1wUbN0TKH,0*5C',
];

test('el checksum de sentencias reales da bien', () => {
  for (const s of [GGA, RMC, ...OTRAS]) assert.equal(revisarSentencia(s)?.bien, true, s);
});

test('con un carácter cambiado o el checksum roto, da mal y dice cuál tendría que ser', () => {
  const r = revisarSentencia(GGA.replace('545.4', '545.5'));
  assert.equal(r?.bien, false);
  assert.equal(r?.esperado, '46');
  assert.equal(revisarSentencia(GGA.replace('*47', '*4G'))?.bien, false);
  assert.equal(revisarSentencia(GGA.replace('*47', '*'))?.bien, false);
});

test('ubica quién la manda, el tipo y dónde va el asterisco', () => {
  const r = revisarSentencia(GGA)!;
  assert.equal(r.talker, 'GP');
  assert.equal(r.tipo, 'GGA');
  assert.equal(r.finDireccion, 6);
  assert.equal(r.estrella, GGA.length - 3);
  assert.equal(revisarSentencia(OTRAS[4])?.tipo, 'PUBX', 'las de un fabricante llevan la dirección entera');
  assert.equal(revisarSentencia('$GPTXT,01,01,02,sin checksum')?.bien, null);
  for (const no of ['hola', 'setpoint:50 temp:24.5', '$', '$12345,1', '$gpgga,1*00']) assert.equal(revisarSentencia(no), null, no);
});

test('grados y minutos a grados con signo', () => {
  assert.ok(Math.abs(grados('4807.038', 'N') - 48.1173) < 1e-4);
  assert.ok(Math.abs(grados('01131.000', 'E') - 11.516667) < 1e-5);
  assert.ok(Math.abs(grados('3436.2240', 'S') + 34.6037333) < 1e-6);
  assert.ok(grados('05822.8946', 'W') < 0);
  assert.ok(Number.isNaN(grados('', 'N')));
  assert.ok(Number.isNaN(grados('4875.0', 'N')), 'los minutos no pasan de 60');
});

test('lee GGA y RMC para la tabla', () => {
  const g = textoGga(leerGga(revisarSentencia(GGA)!.campos));
  assert.deepEqual(g, { hora: '12:35:19', lat: '48,11730° N', lon: '11,51667° E', fix: 'GPS', satelites: '8', hdop: '0,9', altura: '545,4 m' });
  const r = textoRmc(leerRmc(revisarSentencia(RMC)!.campos));
  assert.deepEqual(r, { hora: '12:35:19', fecha: '23/03/2094', lat: '48,11730° N', lon: '11,51667° E', fix: 'Válida', velocidad: '41,5 km/h', rumbo: '84,4°' });
});

test('sin posición todavía, la tabla queda con rayitas', () => {
  const g = textoGga(leerGga(revisarSentencia('$GPGGA,,,,,,0,00,99.99,,,,,,*48')!.campos));
  assert.equal(g.lat, '–');
  assert.equal(g.fix, 'Sin posición');
  assert.equal(g.altura, '–');
  const r = textoRmc(leerRmc(revisarSentencia('$GPRMC,,V,,,,,,,,,,N*53')!.campos));
  assert.equal(r.fix, 'Todavía no');
  assert.equal(r.fecha, '–');
});

test('el estado cuenta las buenas y las malas, y se queda con lo último', () => {
  const e = new EstadoNmea();
  for (const s of [GGA, RMC, ...OTRAS, GGA.replace('*47', '*00'), 'no es nmea']) e.agregar(s);
  assert.equal(e.bien, 8);
  assert.equal(e.mal, 1);
  assert.equal(e.gga?.satelites, 8);
  assert.equal(e.rmc?.fecha, '10/01/2017', 'la última RMC es la del GN');
  const v = e.version;
  e.limpiar();
  assert.equal(e.bien, 0);
  assert.equal(e.gga, null);
  assert.ok(e.version > v);
});
