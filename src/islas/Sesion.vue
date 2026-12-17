<script setup lang="ts">
// Una pestaña del monitor: un puerto con su barra, su consola, su envío y sus señales. Vue maneja los
// controles y lo que se ve cuatro veces por segundo (contadores, series); la consola, el gráfico y los
// LEDs los mueve Monitor (lib/monitor.ts) sin pasar por Vue. Los comandos, las reglas y los perfiles son
// de todas las pestañas (los trae Monitor.vue): cada una muestra los de siempre y los de su perfil.
import { computed, inject, nextTick, onBeforeUnmount, onMounted, reactive, ref, useId, watch } from 'vue';
import { DURACIONES_BREAK, VELOCIDADES, velocidadValida, type Comando, type Perfil, type Vista } from '../lib/ajustes.ts';
import { PAUSAS, PEDAZOS } from '../lib/archivo.ts';
import { prepararEnvio } from '../lib/envio.ts';
import { duracion, entero, leerHora, tamano } from '../lib/formato.ts';
import { puedeGrabar } from '../lib/grabador.ts';
import { Monitor, type Estado } from '../lib/monitor.ts';
import { textoGga, textoRmc } from '../lib/nmea.ts';
import { LECTURAS, TAMANO, type Orden } from '../lib/numeros.ts';
import { resumen, type Entradas } from '../lib/puerto.ts';
import { RESETS } from '../lib/reset.ts';
import type { Secuencia } from '../lib/secuencias.ts';
import { LIMITES_TRAMAS, lecturasDe, MODOS_TRAMAS, silencioAutomatico } from '../lib/tramas.ts';
import type { Hora } from '../lib/vista-consola.ts';
import { estiloDeSerie } from '../lib/vista-grafico.ts';
import BarraEnvio from './BarraEnvio.vue';
import Interruptor from './Interruptor.vue';
import ListaComandos from './ListaComandos.vue';
import ListaPerfiles from './ListaPerfiles.vue';
import ListaReglas from './ListaReglas.vue';
import MenuMas from './MenuMas.vue';
import Segmentos from './Segmentos.vue';
import { COMUN, monitores, sesionesGuardadas, type SesionVista } from './comun.ts';

const VISTAS: { valor: Vista; texto: string }[] = [
  { valor: 'texto', texto: 'Texto' },
  { valor: 'hex', texto: 'Hex' },
  { valor: 'bin', texto: 'Bin' },
  { valor: 'grafico', texto: 'Gráfico' },
];
const HORAS: { valor: Hora; texto: string; titulo: string }[] = [
  { valor: 'no', texto: 'No', titulo: 'Sin hora' },
  { valor: 'reloj', texto: 'Reloj', titulo: 'La hora en que llegó cada línea' },
  { valor: 'delta', texto: 'Delta', titulo: 'Segundos desde la línea anterior' },
];
const DATOS = [
  { valor: 7 as const, texto: '7' },
  { valor: 8 as const, texto: '8' },
];
const PARADAS = [
  { valor: 1 as const, texto: '1' },
  { valor: 2 as const, texto: '2' },
];
const ENTRADAS = [
  { clave: 'cts', texto: 'CTS', titulo: 'Clear To Send' },
  { clave: 'dsr', texto: 'DSR', titulo: 'Data Set Ready' },
  { clave: 'dcd', texto: 'DCD', titulo: 'Data Carrier Detect' },
  { clave: 'ri', texto: 'RI', titulo: 'Ring Indicator' },
] as const;
const ORDENES: { valor: Orden; texto: string; titulo: string }[] = [
  { valor: 'le', texto: 'LE', titulo: 'Little endian: primero el byte menos significativo (Arduino, ESP32, STM32)' },
  { valor: 'be', texto: 'BE', titulo: 'Big endian: primero el byte más significativo (Modbus y los protocolos de red)' },
];
const AYUDA_SILENCIO =
  'Cuando la línea queda callada este tiempo, la trama se corta. Vacío es automático: 3,5 caracteres a la velocidad del puerto, y no menos de 5 ms (20 ms con Modbus) porque por USB los bytes llegan de a tandas.';
const PESTANAS = [
  { valor: 'comandos', texto: 'Comandos' },
  { valor: 'reglas', texto: 'Reglas' },
  { valor: 'perfiles', texto: 'Perfiles' },
] as const;

/** Los archivos más grandes que esto no se mandan: se leen enteros a la memoria antes de salir. */
const ARCHIVO_MAXIMO = 64e6;

const props = defineProps<{
  sesion: SesionVista;
  /** Es la pestaña de adelante: atiende Ctrl+F y cuenta como vistas las líneas que llegan. */
  activa: boolean;
  /** El lugar de la pestaña (P1, P2…). */
  numero: number;
}>();
// Los ajustes son de la pestaña (Monitor.vue los guarda); los comandos, las reglas y los perfiles, de todas
const ajustes = props.sesion.ajustes;
const { comandos, secuencias, reglas, perfiles } = inject(COMUN)!;
/** Para que los id del HTML no se repitan entre pestañas. */
const uid = useId();
/** Lo que se está mandando solo: id del comando o de la secuencia, y cómo va. */
const enCurso = ref<Record<string, string>>({});
const enBreak = ref(false);
const pestana = ref<(typeof PESTANAS)[number]['valor']>('comandos');
const estado = ref<Estado>('desconectado');
const puerto = reactive({ nombre: '', id: '' });
const error = ref('');
const siguiendo = ref(true);
const entradas = ref<Entradas | null>(null);
const contadores = reactive({ rx: 0, tx: 0, errores: 0, lineas: 0, descartadas: 0, nuevas: 0 });
const series = ref<{ nombre: string; visible: boolean; ultimo: string; color: string; variable: string; punteada: boolean }[]>([]);
const hayDatos = ref(false);
const velocidadTexto = ref(String(ajustes.opciones.baudios));
const velocidadMala = ref(false);
/** La velocidad va a mano cuando no es una de la lista o cuando se eligió «Otra…». */
const velocidadAMano = ref(!VELOCIDADES.includes(ajustes.opciones.baudios));
const campoVelocidad = ref<HTMLInputElement | null>(null);
/** Con ?simular la página es la demo, con placas de mentira en lugar del puerto serie. */
const enDemo = ref(false);
const rutaSinDemo = ref('');
const gps = reactive({ gga: null as ReturnType<typeof textoGga> | null, rmc: null as ReturnType<typeof textoRmc> | null, mal: 0 });
const cuentaModbus = reactive({ tramas: 0, malas: 0, excepciones: 0 });

const buscando = ref(false);
const textoBuscar = ref('');
const distinguir = ref(false);
const filtrar = ref(false);
const busqueda = reactive({ total: 0, actual: 0, alDia: true, error: '' });
const horaIr = ref('');
const avisoHora = ref('');
const marcadores = reactive({ total: 0, actual: 0 });
const grabacion = reactive({ activa: false, nombre: '', bytes: 0 });
const sePuedeGrabar = ref(false);
/** El archivo elegido que todavía no salió, y cómo va (o cómo terminó) el que se mandó. */
const archivoElegido = ref<File | null>(null);
const archivo = ref<Monitor['estadoArchivo']>(null);
const verArchivo = ref(false);
const campoArchivo = ref<HTMLInputElement | null>(null);

const salida = ref<HTMLElement | null>(null);
const lienzo = ref<HTMLCanvasElement | null>(null);
const ledRx = ref<HTMLElement | null>(null);
const ledTx = ref<HTMLElement | null>(null);
const campoBuscar = ref<HTMLInputElement | null>(null);

let monitor: Monitor | null = null;
let lineasAlPausar = 0;
/** Cuántas líneas había al pasar a otra pestaña: las que lleguen después son nuevas. */
let lineasAlSalir = 0;
let versionSeries = -1;
let versionGps = -1;
let reloj = 0;
let demoraBusqueda = 0;

const conectado = computed(() => estado.value === 'conectado');
const ocupado = computed(() => estado.value === 'abriendo' || estado.value === 'cerrando');
const esperando = computed(() => estado.value === 'esperando');
const hayEnCurso = computed(() => Object.keys(enCurso.value).length > 0);
const mandandoArchivo = computed(() => archivo.value?.fase === 'mandando');
/** Se puede mandar algo: conectado y sin un archivo saliendo. */
const libre = computed(() => conectado.value && !mandandoArchivo.value);
const vacio = computed(() => !hayDatos.value && !conectado.value && !esperando.value);
/** Se corta en tramas binarias: la consola cuenta tramas en lugar de líneas. */
const porTramas = computed(() => ['silencio', 'largo', 'modbus'].includes(ajustes.tramas.modo));
/** Se ven los bytes (en hex o en binario): hay columna de la derecha para leerlos como números. */
const vistaBytes = computed(() => ajustes.vista === 'hex' || ajustes.vista === 'bin');
/** Se corta en líneas, con o sin el CR de terminal. */
const enLineas = computed(() => ajustes.tramas.modo === 'lineas' || ajustes.tramas.modo === 'terminal');
/** Lo que se corta en líneas solo tiene algo para ajustar abajo de la barra si se ven los bytes. */
const hayBarraTramas = computed(() => !enLineas.value || vistaBytes.value);
const lecturas = computed(() => lecturasDe(ajustes.tramas.modo, LECTURAS));
const multibyte = computed(() => {
  const l = ajustes.tramas.leer;
  return l !== 'modbus' && TAMANO[l] > 1;
});
const unDecimal = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });
const silencioAuto = computed(() => unDecimal.format(silencioAutomatico(ajustes.tramas.modo, ajustes.opciones)));

/** Un número que se escribe en un campo: se aplica cuando es válido; vacío vale `vacio` (si se permite). */
function campoNumero(leer: () => number, poner: (n: number) => void, min: number, max: number, vacio: number | null) {
  const mostrar = (n: number) => (vacio !== null && n === vacio ? '' : String(n));
  const texto = ref(mostrar(leer()));
  const malo = ref(false);
  watch(texto, (t) => {
    const s = t.trim();
    const n = s === '' && vacio !== null ? vacio : /^\d{1,6}$/.test(s) ? Number(s) : NaN;
    malo.value = !(n === vacio || (n >= min && n <= max));
    if (!malo.value && n !== leer()) poner(n);
  });
  // Si cambia de afuera (al cargar un perfil), el campo lo muestra
  watch(leer, (n) => {
    if (!malo.value && mostrar(n) !== texto.value.trim()) texto.value = mostrar(n);
  });
  return { texto, malo };
}
const silencio = campoNumero(() => ajustes.tramas.silencio, (n) => (ajustes.tramas.silencio = n), 1, LIMITES_TRAMAS.silencio, 0);
const largo = campoNumero(() => ajustes.tramas.largo, (n) => (ajustes.tramas.largo = n), 1, LIMITES_TRAMAS.largo, null);

const titulo = computed(() => {
  switch (estado.value) {
    case 'sin-soporte':
      return 'Sin acceso al puerto serie';
    case 'abriendo':
      return 'Abriendo…';
    case 'cerrando':
      return 'Cerrando…';
    case 'esperando':
      return 'Esperando la placa…';
    default:
      return puerto.nombre || 'Sin puerto';
  }
});
const subtitulo = computed(() => {
  if (estado.value === 'sin-soporte') return 'usá Chrome o Edge';
  if (esperando.value) return 'cuando vuelva, se conecta sola';
  if (conectado.value) return puerto.id || resumen(ajustes.opciones);
  return puerto.nombre ? 'desconectado' : 'elegilo con Conectar';
});
const cuentaBusqueda = computed(() => {
  if (!textoBuscar.value) return '';
  if (busqueda.error) return 'Expresión mal escrita';
  const falta = busqueda.alDia ? '' : '…';
  if (busqueda.total === 0) return busqueda.alDia ? 'Ninguna' : 'Buscando…';
  if (busqueda.actual) return `${entero(busqueda.actual)} de ${entero(busqueda.total)}${falta}`;
  return `${entero(busqueda.total)} ${busqueda.total === 1 ? 'línea' : 'líneas'}${falta}`;
});

const numeroSerie = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 });

function actualizar(): void {
  if (!monitor) return;
  const r = monitor.registro;
  contadores.rx = r.bytesRx;
  contadores.tx = r.bytesTx;
  contadores.errores = r.errores;
  contadores.lineas = r.n;
  contadores.descartadas = r.descartadas;
  contadores.nuevas = siguiendo.value ? 0 : monitor.lineasTotales - lineasAlPausar;
  hayDatos.value = r.n > 0;
  if (buscando.value) Object.assign(busqueda, monitor.estadoBusqueda);
  if (marcadores.total) Object.assign(marcadores, monitor.estadoMarcadores);
  const g = monitor.grabador;
  grabacion.activa = g.activo;
  grabacion.nombre = g.nombre;
  grabacion.bytes = g.bytes;
  if (hayEnCurso.value) enCurso.value = monitor.estadoTareas;
  // Con la consola en pausa, los valores de las series quedan como en el gráfico
  if (siguiendo.value && monitor.series.version !== versionSeries) leerSeries();
  if (ajustes.tramas.modo === 'modbus') Object.assign(cuentaModbus, monitor.modbus);
  if (ajustes.tramas.modo === 'nmea' && monitor.nmea.version !== versionGps) leerGps();
  props.sesion.hayDatos = r.n > 0;
  if (!props.activa) props.sesion.nuevas = Math.max(0, monitor.lineasTotales - lineasAlSalir);
  if (verArchivo.value) archivo.value = monitor.estadoArchivo;
}

function leerGps(): void {
  if (!monitor) return;
  const n = monitor.nmea;
  versionGps = n.version;
  gps.gga = n.gga ? textoGga(n.gga) : null;
  gps.rmc = n.rmc ? textoRmc(n.rmc) : null;
  gps.mal = n.mal;
}

function leerSeries(): void {
  if (!monitor) return;
  const s = monitor.series;
  versionSeries = s.version;
  series.value = s.lista.map((x, i) => {
    const estilo = estiloDeSerie(i);
    const ultimo = s.ultimo(x);
    return {
      nombre: x.nombre,
      visible: x.visible,
      ultimo: Number.isFinite(ultimo) ? numeroSerie.format(ultimo) : '–',
      color: `var(${estilo.variable})`,
      variable: estilo.variable,
      punteada: estilo.punteada,
    };
  });
}

function alternarSerie(i: number): void {
  const serie = monitor?.series.lista[i];
  if (!serie) return;
  serie.visible = !serie.visible;
  leerSeries();
  monitor?.redibujarGrafico();
}

// ---------- Conexión ----------

function alternarConexion(): void {
  if (!monitor) return;
  if (conectado.value || esperando.value) void monitor.desconectar();
  else void monitor.conectar({ ...ajustes.opciones }, { ...ajustes.senales });
}

function aplicarVelocidad(): void {
  const n = Number(velocidadTexto.value.trim().replace(/\./g, ''));
  if (!velocidadValida(n)) {
    velocidadMala.value = true;
    return;
  }
  velocidadMala.value = false;
  velocidadTexto.value = String(n);
  ajustes.opciones.baudios = n;
}

/** Lo que muestra el desplegable: la velocidad si está en la lista, u «Otra…» si va a mano. */
const velocidadElegida = computed({
  get: () => (velocidadAMano.value || !VELOCIDADES.includes(ajustes.opciones.baudios) ? 'otra' : String(ajustes.opciones.baudios)),
  set: (v: string) => {
    velocidadMala.value = false;
    if (v === 'otra') {
      // Aparece el campo con la velocidad de ahora, listo para escribir encima
      velocidadAMano.value = true;
      velocidadTexto.value = String(ajustes.opciones.baudios);
      void nextTick(() => {
        campoVelocidad.value?.focus();
        campoVelocidad.value?.select();
      });
      return;
    }
    velocidadAMano.value = false;
    velocidadTexto.value = v;
    ajustes.opciones.baudios = Number(v);
  },
});

/** Pone en pantalla la velocidad de los ajustes, al cargar un perfil o lo guardado. */
function mostrarVelocidad(): void {
  velocidadTexto.value = String(ajustes.opciones.baudios);
  velocidadAMano.value = !VELOCIDADES.includes(ajustes.opciones.baudios);
  velocidadMala.value = false;
}

function resetear(): void {
  void monitor?.resetear(ajustes.reset, { ...ajustes.senales });
}

async function mandarBreak(): Promise<void> {
  if (!monitor || enBreak.value) return;
  enBreak.value = true;
  try {
    await monitor.mandarBreak(ajustes.duracionBreak);
  } finally {
    enBreak.value = false;
  }
}

function cargarPerfil(p: Perfil): void {
  Object.assign(ajustes.opciones, p.opciones);
  Object.assign(ajustes.senales, p.senales);
  ajustes.reset = p.reset;
  ajustes.fin = p.fin;
  ajustes.envio = p.envio;
  ajustes.suma = p.suma;
  ajustes.eco = p.eco;
  Object.assign(ajustes.tramas, p.tramas);
  mostrarVelocidad();
  // Desde ahora, en esta pestaña valen los comandos y las reglas de este perfil
  props.sesion.perfil = p.id;
}

/** Las reglas que valen en esta pestaña: las de siempre y las de su perfil. */
function reglasDeAca() {
  return reglas.value.filter((r) => !r.perfil || r.perfil === props.sesion.perfil);
}

// ---------- Consola ----------

function pausar(): void {
  monitor?.pausar();
}

function seguir(): void {
  monitor?.seguir();
}

function limpiar(): void {
  monitor?.limpiar();
  versionSeries = -1;
  actualizar();
}

function exportar(): void {
  monitor?.exportar(ajustes.hora);
}

function exportarCsv(): void {
  if (monitor && !monitor.exportarCsv()) error.value = 'Todavía no llegaron números para exportar';
}

function guardarImagen(): void {
  void monitor?.guardarImagen(series.value.filter((s) => s.visible));
}

function alternarGrabacion(): void {
  if (!monitor) return;
  if (monitor.grabador.activo) void monitor.pararGrabacion().then(actualizar);
  else void monitor.grabar().then(actualizar);
}

// ---------- Búsqueda ----------

function abrirBusqueda(): void {
  buscando.value = true;
  requestAnimationFrame(() => {
    campoBuscar.value?.focus();
    campoBuscar.value?.select();
  });
}

function cerrarBusqueda(): void {
  buscando.value = false;
  textoBuscar.value = '';
  filtrar.value = false;
  avisoHora.value = '';
  monitor?.buscar('', distinguir.value);
  monitor?.filtrar(false);
}

function irA(paso: 1 | -1): void {
  if (!monitor) return;
  clearTimeout(demoraBusqueda);
  monitor.buscar(textoBuscar.value, distinguir.value);
  monitor.irACoincidencia(paso);
  leerPosicion();
}

/** Después de saltar: en qué coincidencia y en qué marcador quedó la consola. */
function leerPosicion(): void {
  if (!monitor) return;
  Object.assign(busqueda, monitor.estadoBusqueda);
  Object.assign(marcadores, monitor.estadoMarcadores);
}

function irAHora(): void {
  if (!monitor || !horaIr.value) return;
  const ms = leerHora(horaIr.value);
  if (Number.isNaN(ms)) {
    avisoHora.value = 'Escribí una hora, como 14:03:21';
    return;
  }
  const r = monitor.irAHora(ms);
  // Se va igual a la punta que corresponde, y se dice por qué
  avisoHora.value = r === 'antes' ? 'Antes de lo primero' : r === 'despues' ? 'Después de lo último' : '';
  leerPosicion();
}

// ---------- Marcadores ----------

function irAMarcador(paso: 1 | -1): void {
  monitor?.irAMarcador(paso);
  leerPosicion();
}

function quitarMarcadores(): void {
  monitor?.quitarMarcadores();
}

function teclaBuscar(e: KeyboardEvent): void {
  if (e.key === 'Enter') {
    e.preventDefault();
    irA(e.shiftKey ? -1 : 1);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    cerrarBusqueda();
  }
}

/** Ctrl+F busca en la consola: el buscador del navegador no ve las líneas que no están en pantalla. */
function teclaGlobal(e: KeyboardEvent): void {
  // En modo Teclas, Ctrl+F ya se fue a la placa; y lo atiende solo la pestaña de adelante
  if (e.defaultPrevented || !props.activa) return;
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f' && ajustes.vista !== 'grafico' && !vacio.value) {
    e.preventDefault();
    abrirBusqueda();
  }
}

// ---------- Envío ----------

function enviarBytes(bytes: Uint8Array, eco: boolean): void {
  void monitor?.enviar(bytes, eco);
}

function enviarComando(c: Comando): void {
  const envio = prepararEnvio(c.texto, c.fin, c.formato, c.suma);
  if (!envio.bytes) return;
  if (c.cada > 0) monitor?.repetir(c, envio.bytes, c.cada);
  else void monitor?.enviar(envio.bytes, ajustes.eco);
}

function correrSecuencia(s: Secuencia): void {
  monitor?.correr(s);
}

function parar(id: string): void {
  monitor?.parar(id);
}

function pararTodo(): void {
  monitor?.pararTodo();
}

// ---------- Archivos ----------

function pedirArchivo(): void {
  campoArchivo.value?.click();
}

function alElegirArchivo(): void {
  const f = campoArchivo.value?.files?.[0];
  if (f) elegirArchivo(f);
  // Así se puede volver a elegir el mismo archivo
  if (campoArchivo.value) campoArchivo.value.value = '';
}

function elegirArchivo(f: File): void {
  if (mandandoArchivo.value) return;
  error.value = f.size > ARCHIVO_MAXIMO ? `«${f.name}» es muy grande: se mandan hasta ${tamano(ARCHIVO_MAXIMO)}` : f.size ? '' : `«${f.name}» está vacío`;
  if (error.value) return;
  archivoElegido.value = f;
  verArchivo.value = true;
}

async function mandarArchivo(): Promise<void> {
  const f = archivoElegido.value;
  if (!f || !monitor || !libre.value) return;
  let datos: Uint8Array;
  try {
    datos = new Uint8Array(await f.arrayBuffer());
  } catch {
    error.value = `No se pudo leer «${f.name}»`;
    return;
  }
  archivoElegido.value = null;
  const envio = monitor.enviarArchivo(f.name, datos, { ...ajustes.archivo });
  actualizar();
  await envio;
  actualizar();
}

function cancelarArchivo(): void {
  monitor?.cancelarArchivo();
}

function cerrarArchivo(): void {
  archivoElegido.value = null;
  verArchivo.value = false;
}

/** Soltar un archivo sobre la consola lo deja listo para mandar. */
function alArrastrar(e: DragEvent): void {
  if (!e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = libre.value ? 'copy' : 'none';
}

function alSoltar(e: DragEvent): void {
  const f = e.dataTransfer?.files[0];
  if (!f) return;
  e.preventDefault();
  if (libre.value) elegirArchivo(f);
}

const porcentaje = computed(() => (archivo.value?.total ? Math.floor((archivo.value.enviados * 100) / archivo.value.total) : 0));
const faltaArchivo = computed(() => {
  const a = archivo.value;
  if (!a || a.velocidad <= 0 || a.enviados < 1) return '';
  return duracion(((a.total - a.enviados) * 1000) / a.velocidad);
});
/** Con RTS/CTS, si hace rato que no sale nada es que la placa no está dejando mandar. */
const frenadoPorPlaca = computed(() => mandandoArchivo.value && (archivo.value?.quieto ?? 0) > 1500);

/** Solo en desarrollo con ?simular: el monitor de la pestaña de adelante, a mano desde la consola del navegador. */
function exponer(): void {
  if (import.meta.env.DEV && props.activa && monitor && new URLSearchParams(location.search).has('simular')) {
    (window as unknown as { monitor: Monitor }).monitor = monitor;
  }
}

// ---------- Arranque ----------

onMounted(async () => {
  // La primera pestaña ya viene en el HTML: sus ajustes guardados se ponen acá (las demás llegan con ellos)
  if (!props.sesion.cargada) {
    const g = sesionesGuardadas().lista[0];
    Object.assign(ajustes, structuredClone(g.ajustes));
    props.sesion.perfil = g.perfil;
    props.sesion.cargada = true;
  }
  mostrarVelocidad();
  sePuedeGrabar.value = puedeGrabar();

  // La demo: con ?simular hay placas de mentira en lugar del puerto serie, para probarlo sin placa
  // (también en un navegador sin Web Serial). La primera pestaña se acomoda para la placa elegida.
  const pedido = new URLSearchParams(location.search);
  if (pedido.has('simular')) {
    enDemo.value = true;
    rutaSinDemo.value = location.pathname;
    const simulador = await import('../demo/puerto-simulado.ts');
    const modo = pedido.get('simular') ?? '';
    simulador.instalar(modo);
    if (props.numero === 1 && simulador.preajustar(modo, ajustes)) mostrarVelocidad();
  }

  monitor = new Monitor({
    estado: (e) => {
      estado.value = e;
      props.sesion.estado = e;
      actualizar();
    },
    puerto: (nombre, id) => {
      puerto.nombre = nombre;
      puerto.id = id;
      props.sesion.puerto = nombre;
    },
    error: (texto) => (error.value = texto),
    seguimiento: (s, vistas) => {
      siguiendo.value = s;
      // Si una regla la pausó en su aviso, lo que vino detrás en el mismo pedazo también es nuevo
      if (!s && monitor) lineasAlPausar = vistas ?? monitor.lineasTotales;
      actualizar();
    },
    entradas: (e) => (entradas.value = e),
    tareas: (e) => (enCurso.value = e),
    marcadores: () => {
      if (monitor) Object.assign(marcadores, monitor.estadoMarcadores);
    },
  });
  monitor.montar(salida.value!, lienzo.value!, { rx: ledRx.value!, tx: ledTx.value! });
  monitores.set(props.sesion.clave, monitor);
  exponer();
  monitor.ponerReglas(reglasDeAca());
  monitor.ponerReconectar(ajustes.reconectar);
  monitor.ponerEco(ajustes.eco);
  monitor.ponerHora(ajustes.hora);
  monitor.ponerVista(ajustes.vista);
  monitor.ponerTramas({ ...ajustes.tramas }, { ...ajustes.opciones });
  reloj = window.setInterval(actualizar, 250);
  window.addEventListener('keydown', teclaGlobal);

  watch([reglas, () => props.sesion.perfil], () => monitor?.ponerReglas(reglasDeAca()), { deep: true });
  watch(
    () => props.activa,
    (si) => {
      if (si) {
        props.sesion.nuevas = 0;
        exponer();
        monitor?.redibujarGrafico();
      } else lineasAlSalir = monitor?.lineasTotales ?? 0;
    },
  );
  watch(
    () => JSON.stringify(ajustes.opciones),
    () => void monitor?.reabrir({ ...ajustes.opciones }, { ...ajustes.senales }),
  );
  watch(
    () => JSON.stringify([ajustes.tramas, ajustes.opciones]),
    () => monitor?.ponerTramas({ ...ajustes.tramas }, { ...ajustes.opciones }),
  );
  watch(
    () => ajustes.tramas.modo,
    (modo) => {
      versionGps = -1;
      if (modo === 'modbus') {
        // Modbus se mira en hex, con lo que dice cada trama a la derecha, y abajo se arman los pedidos
        if (ajustes.vista === 'texto') ajustes.vista = 'hex';
        ajustes.tramas.leer = 'modbus';
        ajustes.envio = 'modbus';
        return;
      }
      if (ajustes.tramas.leer === 'modbus') ajustes.tramas.leer = 'ascii';
      // Lo que no es Modbus se manda en hex si es binario y como texto si son líneas (los $PMTK de un GPS)
      const texto = modo === 'lineas' || modo === 'terminal' || modo === 'nmea';
      if (ajustes.envio === 'modbus') ajustes.envio = texto ? 'texto' : 'hex';
      // NMEA y Terminal son texto: el tipo y el checksum, o los renglones, se ven en la vista de texto
      if ((modo === 'nmea' || modo === 'terminal') && vistaBytes.value) ajustes.vista = 'texto';
    },
  );
  watch(
    () => [ajustes.senales.dtr, ajustes.senales.rts],
    () => void monitor?.senales({ ...ajustes.senales }),
  );
  watch(
    () => ajustes.vista,
    (v) => {
      if (v === 'grafico' && buscando.value) cerrarBusqueda();
      monitor?.ponerVista(v);
    },
  );
  watch(
    () => ajustes.hora,
    (h) => monitor?.ponerHora(h),
  );
  watch(
    () => ajustes.reconectar,
    (si) => monitor?.ponerReconectar(si),
  );
  watch(
    () => ajustes.eco,
    (si) => monitor?.ponerEco(si),
  );
  watch([textoBuscar, distinguir], ([texto, si]) => {
    // Se espera a que se termine de escribir: buscar en un millón de líneas lleva su tiempo
    clearTimeout(demoraBusqueda);
    demoraBusqueda = window.setTimeout(() => {
      monitor?.buscar(texto, si);
      if (monitor) Object.assign(busqueda, monitor.estadoBusqueda);
    }, 150);
  });
  watch(horaIr, () => (avisoHora.value = ''));
  watch(filtrar, (si) => monitor?.filtrar(si));
});

onBeforeUnmount(() => {
  clearInterval(reloj);
  clearTimeout(demoraBusqueda);
  window.removeEventListener('keydown', teclaGlobal);
  monitores.delete(props.sesion.clave);
  monitor?.destruir();
});
</script>

<template>
  <div class="app">
    <!-- Barra del puerto: conectar y cómo se habla -->
    <section class="puerto" aria-label="Puerto">
      <button
        class="boton"
        :class="{ 'boton-sec': conectado || esperando }"
        type="button"
        :disabled="estado === 'sin-soporte' || ocupado"
        :title="esperando ? 'Deja de esperar a la placa' : undefined"
        @click="alternarConexion"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 7V3M15 7V3M7 7h10v5a5 5 0 0 1-10 0V7ZM12 17v4" /></svg>
        <span>{{ conectado ? 'Desconectar' : esperando ? 'No esperar' : 'Conectar' }}</span>
      </button>

      <div class="estado" role="status">
        <div class="linea1">
          <span class="led" :class="{ on: conectado, parpadea: ocupado || esperando }" aria-hidden="true"></span>
          <span>{{ titulo }}</span>
        </div>
        <div class="linea2">
          <span v-if="error" class="error" :title="error">{{ error }}</span>
          <span v-show="!error">{{ subtitulo }}</span>
          <span v-show="!error && conectado" class="actividad">TX <span ref="ledTx" class="led" aria-hidden="true"></span></span>
          <span v-show="!error && conectado" class="actividad">RX <span ref="ledRx" class="led" aria-hidden="true"></span></span>
        </div>
      </div>

      <span class="separador" aria-hidden="true"></span>

      <div class="control">
        <label :for="`${uid}-velocidad`">Velocidad</label>
        <div class="velocidad">
          <select
            :id="`${uid}-velocidad`"
            v-model="velocidadElegida"
            class="numero"
            title="Baudios. Cambiarla con el puerto abierto lo cierra y lo vuelve a abrir."
            :disabled="ocupado"
          >
            <option v-for="v in VELOCIDADES" :key="v" :value="String(v)">{{ v }}</option>
            <option value="otra">Otra…</option>
          </select>
          <input
            v-if="velocidadElegida === 'otra'"
            ref="campoVelocidad"
            v-model="velocidadTexto"
            class="numero"
            inputmode="numeric"
            autocomplete="off"
            aria-label="Otra velocidad, en baudios"
            :aria-invalid="velocidadMala"
            :title="velocidadMala ? 'Escribí un número entero de baudios, por ejemplo 115200' : 'Los baudios, a mano. Se usan al apretar Enter o al salir del campo.'"
            :disabled="ocupado"
            @input="velocidadMala = false"
            @change="aplicarVelocidad"
            @keydown.enter.prevent="aplicarVelocidad"
          />
        </div>
      </div>

      <div class="control">
        Datos
        <Segmentos v-model="ajustes.opciones.datos" :opciones="DATOS" etiqueta="Bits de datos" :desactivado="ocupado" />
      </div>

      <label class="control">
        Paridad
        <select v-model="ajustes.opciones.paridad" :disabled="ocupado">
          <option value="none">Ninguna</option>
          <option value="even">Par</option>
          <option value="odd">Impar</option>
        </select>
      </label>

      <div class="control">
        Parada
        <Segmentos v-model="ajustes.opciones.parada" :opciones="PARADAS" etiqueta="Bits de parada" :desactivado="ocupado" />
      </div>

      <label class="control">
        Control de flujo
        <select
          v-model="ajustes.opciones.flujo"
          :disabled="ocupado"
          :title="ajustes.opciones.flujo === 'hardware' ? 'Por hardware: el adaptador maneja RTS y CTS' : 'Sin control de flujo'"
        >
          <option value="none">Ninguno</option>
          <option value="hardware">RTS/CTS</option>
        </select>
      </label>

      <label class="control">
        Tramas
        <select v-model="ajustes.tramas.modo" :title="MODOS_TRAMAS.find((m) => m.valor === ajustes.tramas.modo)?.titulo">
          <option v-for="m in MODOS_TRAMAS" :key="m.valor" :value="m.valor" :title="m.titulo">{{ m.texto }}</option>
        </select>
      </label>

      <Interruptor
        v-model="ajustes.reconectar"
        class="reconectar"
        texto="Reconectar sola"
        titulo="Si la placa se desenchufa o se reinicia por USB (ESP32-S3, RP2040, Leonardo), la espera y vuelve a conectar con la misma configuración"
      />
    </section>

    <main class="trabajo" @dragover="alArrastrar" @drop="alSoltar">
      <div class="columna-consola">
        <section class="huella consola" data-ref="J1" aria-label="Consola">
          <!-- En el celular quedan la vista y buscar; lo demás va en el menú "⋯" -->
          <div v-show="!vacio" class="barra-consola">
            <div class="grupo">
              <span class="rotulo solo-ancho">Vista</span>
              <Segmentos v-model="ajustes.vista" :opciones="VISTAS" etiqueta="Vista" chicos />
            </div>
            <div v-show="ajustes.vista !== 'grafico'" class="grupo solo-ancho">
              <span class="rotulo">Hora</span>
              <Segmentos v-model="ajustes.hora" :opciones="HORAS" etiqueta="Hora de cada línea" chicos />
            </div>
            <span class="empuje"></span>
            <button
              v-if="ajustes.vista !== 'grafico'"
              class="boton boton-sec boton-chico"
              type="button"
              aria-label="Buscar"
              :aria-pressed="buscando"
              title="Buscar en todo lo que llegó, o ir a una hora (Ctrl+F)"
              @click="buscando ? cerrarBusqueda() : abrirBusqueda()"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6" /><path d="m20 20-4.5-4.5" /></svg>
              <span class="solo-ancho">Buscar</span>
            </button>
            <template v-else>
              <button class="boton boton-sec boton-chico solo-ancho" type="button" :disabled="!series.length" title="Baja todos los números que llegaron, para abrirlos en una planilla" @click="exportarCsv">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
                CSV
              </button>
              <button class="boton boton-sec boton-chico solo-ancho" type="button" :disabled="!series.length" title="Guarda el gráfico como imagen" @click="guardarImagen">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="1" /><path d="m4 16 5-5 4 4 2-2 5 5" /></svg>
                PNG
              </button>
            </template>
            <button
              v-if="sePuedeGrabar"
              class="boton boton-sec boton-chico grabar solo-ancho"
              type="button"
              :aria-pressed="grabacion.activa"
              :title="grabacion.activa ? `Deja de grabar en ${grabacion.nombre}` : 'Graba en un archivo lo que hay en la consola y todo lo que llegue, mientras llega'"
              @click="alternarGrabacion"
            >
              <span class="punto" aria-hidden="true"></span>
              {{ grabacion.activa ? 'Parar' : 'Grabar' }}
            </button>
            <button class="boton boton-sec boton-chico solo-ancho" type="button" title="Borra la consola, el gráfico y los contadores" @click="limpiar">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
              <span class="leyenda">Limpiar</span>
            </button>
            <button
              class="boton boton-sec boton-chico solo-ancho"
              type="button"
              :disabled="!hayDatos"
              title="Baja todo lo que hay en la consola, con la hora como la estás viendo"
              @click="exportar"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
              <span class="leyenda">Exportar .txt</span>
            </button>
            <MenuMas class="solo-angosto" etiqueta="Más opciones de la consola" :titulo="ajustes.vista === 'grafico' ? 'Bajar, grabar y limpiar' : 'Hora, grabar, limpiar y exportar'">
              <template v-if="ajustes.vista !== 'grafico'">
                <div role="group" aria-label="Hora de cada línea">
                  <span class="menu-rotulo" aria-hidden="true">Hora</span>
                  <button v-for="h in HORAS" :key="h.valor" type="button" role="menuitemradio" :aria-checked="ajustes.hora === h.valor" :title="h.titulo" @click="ajustes.hora = h.valor">
                    {{ h.texto }}
                  </button>
                </div>
                <hr aria-hidden="true" />
              </template>
              <template v-else>
                <button type="button" :disabled="!series.length" @click="exportarCsv">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
                  Bajar los números (CSV)
                </button>
                <button type="button" :disabled="!series.length" @click="guardarImagen">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="1" /><path d="m4 16 5-5 4 4 2-2 5 5" /></svg>
                  Guardar el gráfico (PNG)
                </button>
              </template>
              <button v-if="sePuedeGrabar" type="button" class="grabar" :class="{ activa: grabacion.activa }" @click="alternarGrabacion">
                <span class="icono" aria-hidden="true"><span class="punto"></span></span>
                {{ grabacion.activa ? 'Parar la grabación' : 'Grabar en un archivo' }}
              </button>
              <button type="button" :disabled="!hayDatos" @click="exportar">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
                Exportar .txt
              </button>
              <button type="button" :disabled="!libre" @click="pedirArchivo">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7" /></svg>
                Mandar un archivo
              </button>
              <hr aria-hidden="true" />
              <button type="button" @click="limpiar">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
                Limpiar
              </button>
            </MenuMas>
          </div>

          <div v-if="!vacio && ajustes.vista !== 'grafico' && hayBarraTramas" class="barra-tramas">
            <div v-if="ajustes.tramas.modo === 'nmea'" class="gps-caja">
              <table class="gps">
                <caption class="solo-lector">Lo último que dijo el GPS</caption>
                <thead>
                  <tr>
                    <td></td>
                    <th scope="col">Hora UTC</th>
                    <th scope="col">Latitud</th>
                    <th scope="col">Longitud</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Satélites</th>
                    <th scope="col">HDOP</th>
                    <th scope="col">Altura</th>
                    <th scope="col">Fecha</th>
                    <th scope="col">Velocidad</th>
                    <th scope="col">Rumbo</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row" title="La posición y qué tan buena es (Global Positioning System Fix Data)">GGA</th>
                    <td>{{ gps.gga?.hora ?? '–' }}</td>
                    <td>{{ gps.gga?.lat ?? '–' }}</td>
                    <td>{{ gps.gga?.lon ?? '–' }}</td>
                    <td>{{ gps.gga?.fix ?? '–' }}</td>
                    <td>{{ gps.gga?.satelites ?? '–' }}</td>
                    <td>{{ gps.gga?.hdop ?? '–' }}</td>
                    <td>{{ gps.gga?.altura ?? '–' }}</td>
                    <td></td>
                    <td></td>
                    <td></td>
                  </tr>
                  <tr>
                    <th scope="row" title="Lo mínimo recomendado: posición, velocidad, rumbo y fecha (Recommended Minimum)">RMC</th>
                    <td>{{ gps.rmc?.hora ?? '–' }}</td>
                    <td>{{ gps.rmc?.lat ?? '–' }}</td>
                    <td>{{ gps.rmc?.lon ?? '–' }}</td>
                    <td>{{ gps.rmc?.fix ?? '–' }}</td>
                    <td></td>
                    <td></td>
                    <td></td>
                    <td>{{ gps.rmc?.fecha ?? '–' }}</td>
                    <td>{{ gps.rmc?.velocidad ?? '–' }}</td>
                    <td>{{ gps.rmc?.rumbo ?? '–' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <template v-else>
              <span v-if="enLineas" class="nota">Se corta en líneas. Para tramas binarias, elegí otro corte en «Tramas».</span>
              <label v-else-if="ajustes.tramas.modo === 'largo'" class="dato">
                Corta cada
                <input v-model="largo.texto.value" class="numero" inputmode="numeric" autocomplete="off" size="4" :aria-invalid="largo.malo.value" title="De 1 a 4096 bytes" />
                bytes
              </label>
              <template v-else>
                <label class="dato" :title="AYUDA_SILENCIO">
                  {{ ajustes.tramas.modo === 'modbus' ? 'Corta en cada trama, o con' : 'Corta con' }}
                  <input
                    v-model="silencio.texto.value"
                    class="numero"
                    inputmode="numeric"
                    autocomplete="off"
                    size="4"
                    :placeholder="silencioAuto"
                    :aria-invalid="silencio.malo.value"
                  />
                  ms de silencio
                </label>
                <span v-if="!ajustes.tramas.silencio" class="nota" :title="AYUDA_SILENCIO">automático</span>
              </template>
              <span class="empuje"></span>
              <template v-if="vistaBytes">
                <label class="dato">
                  Leer como
                  <select v-model="ajustes.tramas.leer" :title="lecturas.find((l) => l.valor === ajustes.tramas.leer)?.titulo">
                    <option v-for="l in lecturas" :key="l.valor" :value="l.valor" :title="l.titulo">{{ l.texto }}</option>
                  </select>
                </label>
                <Segmentos v-model="ajustes.tramas.orden" :opciones="ORDENES" etiqueta="Orden de los bytes" chicos :desactivado="!multibyte" />
              </template>
            </template>
          </div>

          <div v-if="buscando && !vacio" class="barra-buscar" role="search">
            <div class="buscar-texto">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6" /><path d="m20 20-4.5-4.5" /></svg>
              <input
                ref="campoBuscar"
                v-model="textoBuscar"
                type="search"
                autocomplete="off"
                autocapitalize="off"
                spellcheck="false"
                enterkeyhint="search"
                placeholder="Buscar en todo lo que llegó"
                aria-label="Buscar en la consola"
                title="Un texto, o una expresión regular entre barras, como /error \d+/"
                :aria-invalid="!!busqueda.error"
                @keydown="teclaBuscar"
              />
              <span class="cuenta" :class="{ mal: busqueda.error }" :title="busqueda.error || undefined" aria-live="polite">{{ cuentaBusqueda }}</span>
              <button class="boton boton-sec boton-mini" type="button" :disabled="!textoBuscar || !busqueda.total" title="Anterior (Shift+Enter)" aria-label="Anterior" @click="irA(-1)">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg>
              </button>
              <button class="boton boton-sec boton-mini" type="button" :disabled="!textoBuscar || !busqueda.total" title="Siguiente (Enter)" aria-label="Siguiente" @click="irA(1)">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
              <button
                class="boton boton-sec boton-mini aa"
                type="button"
                :aria-pressed="distinguir"
                :title="distinguir ? 'Distingue mayúsculas de minúsculas' : 'No distingue mayúsculas de minúsculas'"
                aria-label="Distinguir mayúsculas"
                @click="distinguir = !distinguir"
              >
                Aa
              </button>
              <Interruptor v-model="filtrar" class="chico" texto="Solo esas líneas" titulo="Muestra solo las líneas que tienen lo buscado" :desactivado="!textoBuscar" />
            </div>
            <div class="ir-hora">
              <label for="hora-ir">Ir a</label>
              <input id="hora-ir" v-model="horaIr" type="time" step="1" title="La hora a la que llegó lo que querés ver" @keydown.enter.prevent="irAHora" />
              <button class="boton boton-sec boton-mini" type="button" :disabled="!horaIr" title="Va a lo primero que llegó a esa hora (Enter)" aria-label="Ir a esa hora" @click="irAHora">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
              </button>
              <span v-if="avisoHora" class="aviso-hora" role="status">{{ avisoHora }}</span>
            </div>
            <button class="cerrar" type="button" title="Cerrar la búsqueda (Esc)" aria-label="Cerrar la búsqueda" @click="cerrarBusqueda">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </div>

          <div
            v-show="!vacio && ajustes.vista !== 'grafico'"
            ref="salida"
            class="salida"
            role="log"
            aria-label="Lo que pasa por el puerto"
            tabindex="0"
          ></div>
          <p v-if="filtrar && textoBuscar && busqueda.alDia && busqueda.total === 0 && ajustes.vista !== 'grafico'" class="sin-coincidencias">
            Ninguna línea tiene «{{ textoBuscar }}».
          </p>

          <div v-show="!vacio && ajustes.vista === 'grafico'" class="grafico">
            <div class="series">
              <button
                v-for="(s, i) in series"
                :key="s.nombre"
                class="serie"
                type="button"
                :aria-pressed="s.visible"
                :title="s.visible ? `Ocultar ${s.nombre}` : `Mostrar ${s.nombre}`"
                @click="alternarSerie(i)"
              >
                <span
                  class="muestra"
                  :style="{ background: s.punteada ? `repeating-linear-gradient(90deg, ${s.color} 0 4px, transparent 4px 7px)` : s.color }"
                ></span>
                {{ s.nombre }}<span class="valor">{{ s.ultimo }}</span>
              </button>
              <span v-if="series.length" class="nota">Las últimas 400 muestras</span>
            </div>
            <div class="lienzo">
              <canvas ref="lienzo" role="img" :aria-label="series.length ? `Gráfico de ${series.map((s) => s.nombre).join(', ')}` : 'Gráfico vacío'"></canvas>
              <p v-if="!series.length" class="sin-datos">
                <span>Todavía no llegaron números. Se grafican las líneas que traen solo valores,<br />como <code>23.5 41</code> o <code>temp:23.5 hum:41</code>.</span>
              </p>
            </div>
          </div>

          <div v-if="vacio" class="vacio">
            <div v-if="estado === 'sin-soporte'" class="mensaje">
              <h2>Este navegador no llega al puerto serie</h2>
              <p>Abrí esta página en un navegador con Web Serial, como <b>Chrome</b> o <b>Edge</b> en la computadora.</p>
              <p>Para ver cómo anda, <a href="?simular">probá la demo con placas simuladas</a>.</p>
              <p class="nota">Safari todavía no permite usar el puerto serie desde una página.</p>
            </div>
            <div v-else class="mensaje">
              <h2>{{ enDemo ? 'Probalo con una placa simulada' : 'Conectá tu placa' }}</h2>
              <p v-if="enDemo">
                Es la demo: hay cinco placas de mentira enchufadas, un ESP32 que controla un horno, un GPS, un esclavo Modbus, un sensor que
                manda tramas binarias y una placa que reescribe el renglón. Tocá <b>Conectar</b> y se abre la primera libre; con
                <b>Otro puerto</b> abrís otra.
              </p>
              <p v-else>Enchufala por USB, elegí la velocidad y tocá <b>Conectar</b>. El navegador te muestra los puertos y elegís cuál.</p>
              <button class="boton" type="button" :disabled="ocupado" @click="alternarConexion">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 7V3M15 7V3M7 7h10v5a5 5 0 0 1-10 0V7ZM12 17v4" /></svg>
                Conectar
              </button>
              <p v-if="error" class="error">{{ error }}</p>
              <div v-if="perfiles.length" class="perfiles-rapidos" role="group" aria-label="Usar un perfil">
                <span class="nota">O antes usá un perfil:</span>
                <button
                  v-for="p in perfiles"
                  :key="p.id"
                  class="boton boton-sec boton-mini"
                  type="button"
                  :aria-pressed="p.id === sesion.perfil"
                  :title="`Pone la velocidad, las tramas y lo demás de ${p.nombre}`"
                  @click="cargarPerfil(p)"
                >
                  {{ p.nombre }}
                </button>
              </div>
              <p v-if="enDemo" class="nota">Lo que cambies en la demo se guarda aparte y no toca tus ajustes. <a :href="rutaSinDemo">Salir de la demo</a></p>
              <template v-else>
                <p class="nota">Anda en Chrome y Edge, y en los demás navegadores con Web Serial. Lo que llega no sale de tu computadora.</p>
                <p class="nota">¿Sin placa a mano? <a href="?simular">Probá la demo con placas simuladas</a>.</p>
              </template>
            </div>
          </div>

          <div v-show="!vacio" class="pie-consola">
            <span>RX <b>{{ tamano(contadores.rx) }}</b></span>
            <span>TX <b>{{ tamano(contadores.tx) }}</b></span>
            <span>Errores <b>{{ entero(contadores.errores) }}</b></span>
            <span><b>{{ entero(contadores.lineas) }}</b> {{ porTramas ? 'tramas' : 'líneas' }}</span>
            <template v-if="ajustes.tramas.modo === 'modbus'">
              <span :class="{ mal: cuentaModbus.malas }" title="Tramas recibidas que no cierran: el CRC no da o les faltan bytes">
                <b>{{ entero(cuentaModbus.malas) }}</b> con CRC mal
              </span>
              <span title="Respuestas en las que el esclavo dice que no pudo (función o dirección que no tiene, valor no válido…)">
                <b>{{ entero(cuentaModbus.excepciones) }}</b> {{ cuentaModbus.excepciones === 1 ? 'excepción' : 'excepciones' }}
              </span>
            </template>
            <span v-else-if="ajustes.tramas.modo === 'nmea'" :class="{ mal: gps.mal }" title="Sentencias en las que el checksum (lo que va después del *) no coincide">
              <b>{{ entero(gps.mal) }}</b> con checksum mal
            </span>
            <span v-if="contadores.descartadas" title="Para no llenar la memoria, se guardan las últimas líneas: las más viejas se descartaron">
              y {{ entero(contadores.descartadas) }} viejas descartadas
            </span>
            <span v-if="marcadores.total" class="marcadores">
              <span class="pad" aria-hidden="true"></span>
              <span>
                <b>{{ marcadores.actual ? `${entero(marcadores.actual)} de ${entero(marcadores.total)}` : entero(marcadores.total) }}</b>
                {{ marcadores.total === 1 ? 'marcador' : 'marcadores' }}
              </span>
              <button class="mini" type="button" title="Marcador anterior" aria-label="Marcador anterior" @click="irAMarcador(-1)">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg>
              </button>
              <button class="mini" type="button" title="Marcador siguiente" aria-label="Marcador siguiente" @click="irAMarcador(1)">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
              <button class="mini" type="button" title="Quitar los marcadores" aria-label="Quitar los marcadores" @click="quitarMarcadores">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button>
            </span>
            <span v-if="grabacion.activa" class="grabando" :title="`Grabando en ${grabacion.nombre}`">
              <span class="punto" aria-hidden="true"></span>Grabando <b>{{ tamano(grabacion.bytes) }}</b>
            </span>
            <span class="sigue">
              <template v-if="siguiendo">Siguiendo lo último</template>
              <span v-else class="pausada">
                En pausa · {{ entero(contadores.nuevas) }}
                {{ porTramas ? (contadores.nuevas === 1 ? 'trama nueva' : 'tramas nuevas') : contadores.nuevas === 1 ? 'línea nueva' : 'líneas nuevas' }}
              </span>
              <button v-if="siguiendo" class="boton boton-sec boton-mini" type="button" title="Deja quieta la consola; lo que llega se sigue guardando" @click="pausar">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 5v14M15 5v14" /></svg>
                Pausa
              </button>
              <button v-else class="boton boton-mini" type="button" title="Vuelve a lo último y lo sigue" @click="seguir">
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5Z" /></svg>
                Seguir
              </button>
            </span>
          </div>
        </section>

        <input ref="campoArchivo" type="file" class="solo-lector" tabindex="-1" aria-hidden="true" @change="alElegirArchivo" />
        <div v-if="verArchivo && (archivoElegido || archivo)" class="barra-archivo" role="group" aria-label="Mandar un archivo">
          <template v-if="archivoElegido">
            <span class="archivo-nombre" :title="archivoElegido.name">
              <b>{{ archivoElegido.name }}</b> <span class="tam">{{ tamano(archivoElegido.size) }}</span>
            </span>
            <label class="dato">
              De a
              <select v-model="ajustes.archivo.pedazo" :title="PEDAZOS.find((p) => p.valor === ajustes.archivo.pedazo)?.titulo">
                <option v-for="p in PEDAZOS" :key="p.valor" :value="p.valor" :title="p.titulo">{{ p.texto }}</option>
              </select>
            </label>
            <label class="dato" title="Lo que se espera entre un pedazo y el siguiente, para placas que tardan en procesar (las que graban en la flash)">
              Pausa
              <select v-model.number="ajustes.archivo.pausa">
                <option v-for="p in PAUSAS" :key="p" :value="p">{{ p ? duracion(p) : 'Sin pausa' }}</option>
              </select>
            </label>
            <span class="empuje"></span>
            <button class="boton boton-chico" type="button" :disabled="!libre" :title="libre ? 'Manda el archivo a la placa' : 'Conectá una placa para mandarlo'" @click="mandarArchivo">Mandar</button>
            <button class="boton boton-sec boton-chico" type="button" @click="cerrarArchivo">Cancelar</button>
          </template>
          <template v-else-if="archivo">
            <progress :value="archivo.enviados" :max="archivo.total" :aria-label="`Cuánto salió de ${archivo.nombre}`"></progress>
            <span class="archivo-estado" role="status">
              <template v-if="archivo.fase === 'mandando'">
                <b>{{ porcentaje }} %</b> de «{{ archivo.nombre }}» · {{ tamano(archivo.enviados) }} de {{ tamano(archivo.total) }}
                <template v-if="frenadoPorPlaca"> · <span class="aviso">{{ ajustes.opciones.flujo === 'hardware' ? 'la placa no deja mandar (CTS apagado)' : 'no sale nada' }}</span></template>
                <template v-else-if="faltaArchivo"> · {{ tamano(Math.round(archivo.velocidad)) }}/s · falta {{ faltaArchivo }}</template>
              </template>
              <template v-else-if="archivo.fase === 'listo'">
                Listo: «{{ archivo.nombre }}», {{ tamano(archivo.total) }} en {{ duracion(archivo.duracion) }} · CRC-32 <span class="mono">{{ archivo.crc }}</span>
              </template>
              <template v-else>
                <span class="mal">{{ archivo.fase === 'cancelado' ? 'Se cortó' : 'No se pudo terminar' }}</span> «{{ archivo.nombre }}»: salieron {{ tamano(archivo.enviados) }} de {{ tamano(archivo.total) }}
              </template>
            </span>
            <button v-if="archivo.fase === 'mandando'" class="boton boton-sec boton-chico" type="button" title="Corta el envío; lo que ya salió, salió" @click="cancelarArchivo">Cancelar</button>
            <button v-else class="mini" type="button" title="Cerrar" aria-label="Cerrar" @click="cerrarArchivo">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </template>
        </div>

        <BarraEnvio
          v-model:modo="ajustes.envio"
          v-model:fin="ajustes.fin"
          v-model:suma="ajustes.suma"
          v-model:eco="ajustes.eco"
          v-model:pedido="ajustes.modbus"
          :conectado="libre"
          :ocupado="mandandoArchivo ? 'Está saliendo un archivo' : ''"
          :hay-modbus="ajustes.tramas.modo === 'modbus'"
          @enviar="enviarBytes"
          @archivo="pedirArchivo"
        />
      </div>

      <div class="lateral">
        <section class="huella senales" data-ref="J2" :aria-labelledby="`${uid}-senales`">
          <div class="panel-cabeza">
            <h2 :id="`${uid}-senales`">Señales</h2>
            <span class="entradas" role="group" aria-label="Señales que llegan de la placa">
              <span v-for="e in ENTRADAS" :key="e.clave" :title="`${e.titulo}: ${entradas?.[e.clave] ? 'prendida' : 'apagada'}`">
                {{ e.texto }} <span class="led" :class="{ on: entradas?.[e.clave] }"></span>
              </span>
            </span>
          </div>
          <div class="fila">
            <Interruptor v-model="ajustes.senales.dtr" texto="DTR" titulo="Data Terminal Ready. Se aplica al conectar, y en el momento si ya estás conectado." />
            <Interruptor
              v-model="ajustes.senales.rts"
              texto="RTS"
              :desactivado="ajustes.opciones.flujo === 'hardware'"
              :titulo="ajustes.opciones.flujo === 'hardware' ? 'Con control de flujo por hardware, RTS lo maneja el adaptador' : 'Request To Send. Se aplica al conectar, y en el momento si ya estás conectado.'"
            />
            <span class="dividido">
              <button class="boton boton-sec" type="button" :disabled="!conectado" :title="RESETS[ajustes.reset].detalle" @click="resetear">Reset</button>
              <select v-model="ajustes.reset" aria-label="Cómo se resetea la placa" :title="RESETS[ajustes.reset].detalle">
                <option value="arduino">Arduino</option>
                <option value="esp32">ESP32</option>
              </select>
            </span>
            <span class="dividido">
              <button
                class="boton boton-sec"
                type="button"
                :disabled="!conectado || enBreak"
                :aria-pressed="enBreak"
                :title="`Deja la línea en cero (break) ${ajustes.duracionBreak} ms, más o menos. Lo usan algunos bootloaders y la consola de Linux.`"
                @click="mandarBreak"
              >
                Break
              </button>
              <select v-model.number="ajustes.duracionBreak" aria-label="Cuánto dura el break" title="Cuánto dura el break">
                <option v-for="d in DURACIONES_BREAK" :key="d" :value="d">{{ d < 1000 ? `${d} ms` : `${d / 1000} s` }}</option>
              </select>
            </span>
          </div>
        </section>

        <section class="huella comandos" data-ref="S1" aria-label="Comandos, reglas y perfiles">
          <div class="panel-cabeza pestanas" role="tablist" aria-label="Qué mostrar">
            <button
              v-for="p in PESTANAS"
              :key="p.valor"
              type="button"
              role="tab"
              :aria-selected="pestana === p.valor"
              @click="pestana = p.valor"
            >
              {{ p.texto }}
              <span v-if="p.valor === 'comandos' && hayEnCurso" class="led on" title="Se está mandando algo solo"></span>
            </button>
          </div>
          <ListaComandos
            v-if="pestana === 'comandos'"
            v-model="comandos"
            v-model:secuencias="secuencias"
            :conectado="libre"
            :en-curso="enCurso"
            :perfiles="perfiles"
            :perfil="sesion.perfil"
            @enviar="enviarComando"
            @correr="correrSecuencia"
            @parar="parar"
            @parar-todo="pararTodo"
          />
          <ListaReglas v-else-if="pestana === 'reglas'" v-model="reglas" :perfiles="perfiles" :perfil="sesion.perfil" />
          <ListaPerfiles v-else v-model="perfiles" v-model:perfil="sesion.perfil" :ajustes="ajustes" @cargar="cargarPerfil" />
        </section>
      </div>
    </main>
  </div>
</template>
