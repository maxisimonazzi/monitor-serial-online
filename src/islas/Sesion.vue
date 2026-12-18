<script setup lang="ts">
// Una pestaña del monitor: un puerto con su barra, su consola, su envío y sus señales. Vue maneja los
// controles y lo que se ve cuatro veces por segundo (contadores, series); la consola, el gráfico y los
// LEDs los mueve Monitor (lib/monitor.ts) sin pasar por Vue. Los comandos, las reglas y los perfiles son
// de todas las pestañas (los trae Monitor.vue): cada una muestra los de siempre y los de su perfil.
import { computed, inject, nextTick, onBeforeUnmount, onMounted, reactive, ref, useId, watch } from 'vue';
import { formatoNumero, t } from '../idiomas/index.ts';
import { DURACIONES_BREAK, VELOCIDADES, velocidadValida, type Comando, type Perfil, type Vista } from '../lib/ajustes.ts';
import { PAUSAS, PEDAZOS } from '../lib/archivo.ts';
import { prepararEnvio } from '../lib/envio.ts';
import { duracion, entero, leerHora, tamano } from '../lib/formato.ts';
import { puedeGrabar } from '../lib/grabador.ts';
import { Monitor, type Estado } from '../lib/monitor.ts';
import { textoGga, textoRmc } from '../lib/nmea.ts';
import { LECTURAS, TAMANO, type Orden } from '../lib/numeros.ts';
import { resumen, type Entradas } from '../lib/puerto.ts';
import type { Cuenta } from '../lib/registro.ts';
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

// Las listas de opciones se arman con cada pestaña, ya con el idioma puesto
const VISTAS: { valor: Vista; texto: string }[] = [
  { valor: 'texto', texto: t.sesion.consola.vistas.texto },
  { valor: 'hex', texto: t.sesion.consola.vistas.hex },
  { valor: 'bin', texto: t.sesion.consola.vistas.bin },
  { valor: 'grafico', texto: t.sesion.consola.vistas.grafico },
];
const HORAS: { valor: Hora; texto: string; titulo: string }[] = [
  { valor: 'no', texto: t.sesion.consola.horas.no, titulo: t.sesion.consola.ayudaHoras.no },
  { valor: 'reloj', texto: t.sesion.consola.horas.reloj, titulo: t.sesion.consola.ayudaHoras.reloj },
  { valor: 'delta', texto: t.sesion.consola.horas.delta, titulo: t.sesion.consola.ayudaHoras.delta },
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
  { valor: 'le', texto: 'LE', titulo: t.sesion.tramas.ayudaLe },
  { valor: 'be', texto: 'BE', titulo: t.sesion.tramas.ayudaBe },
];
const PESTANAS = [
  { valor: 'comandos', texto: t.sesion.paneles.comandos },
  { valor: 'reglas', texto: t.sesion.paneles.reglas },
  { valor: 'perfiles', texto: t.sesion.paneles.perfiles },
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
/** Cuánto había al pausar y al pasar a otra pestaña: lo que llegue después es nuevo. */
let alPausar: Cuenta = { lineas: 0, renglones: 0 };
let alSalir: Cuenta = { lineas: 0, renglones: 0 };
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
/** Se ven renglones de terminal, y eso se cuenta: en hex y en binario cada vuelta tiene su fila. */
const porRenglones = computed(() => ajustes.tramas.modo === 'terminal' && !vistaBytes.value);
/** Se corta en líneas, con o sin el CR de terminal. */
const enLineas = computed(() => ajustes.tramas.modo === 'lineas' || ajustes.tramas.modo === 'terminal');
/** Lo que se corta en líneas solo tiene algo para ajustar abajo de la barra si se ven los bytes. */
const hayBarraTramas = computed(() => !enLineas.value || vistaBytes.value);
const lecturas = computed(() => lecturasDe(ajustes.tramas.modo, LECTURAS));
const multibyte = computed(() => {
  const l = ajustes.tramas.leer;
  return l !== 'modbus' && TAMANO[l] > 1;
});
const unDecimal = formatoNumero({ maximumFractionDigits: 1 });
const silencioAuto = computed(() => unDecimal(silencioAutomatico(ajustes.tramas.modo, ajustes.opciones)));

/** Un número que se escribe en un campo: se aplica cuando es válido; vacío vale `vacio` (si se permite). */
function campoNumero(leer: () => number, poner: (n: number) => void, min: number, max: number, vacio: number | null) {
  const mostrar = (n: number) => (vacio !== null && n === vacio ? '' : String(n));
  const texto = ref(mostrar(leer()));
  const malo = ref(false);
  watch(texto, (escrito) => {
    const s = escrito.trim();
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
      return t.sesion.puerto.sinAcceso;
    case 'abriendo':
      return t.sesion.puerto.abriendo;
    case 'cerrando':
      return t.sesion.puerto.cerrando;
    case 'esperando':
      return t.sesion.puerto.esperando;
    default:
      return puerto.nombre || t.sesion.puerto.sinPuerto;
  }
});
const subtitulo = computed(() => {
  if (estado.value === 'sin-soporte') return t.sesion.puerto.usaChrome;
  if (esperando.value) return t.sesion.puerto.vuelveSola;
  if (conectado.value) return puerto.id || resumen(ajustes.opciones);
  return puerto.nombre ? t.sesion.puerto.desconectado : t.sesion.puerto.elegilo;
});
const cuentaBusqueda = computed(() => {
  if (!textoBuscar.value) return '';
  if (busqueda.error) return t.sesion.buscar.malEscrita;
  // Los puntos suspensivos dicen que todavía está buscando
  const falta = busqueda.alDia ? '' : '…';
  if (busqueda.total === 0) return busqueda.alDia ? t.sesion.buscar.ninguna : t.sesion.buscar.buscando;
  if (busqueda.actual) return `${t.sesion.deTotal(entero(busqueda.actual), entero(busqueda.total))}${falta}`;
  return `${t.sesion.buscar.lineas(busqueda.total, entero(busqueda.total))}${falta}`;
});

const numeroSerie = formatoNumero({ maximumFractionDigits: 3 });

function actualizar(): void {
  if (!monitor) return;
  const r = monitor.registro;
  contadores.rx = r.bytesRx;
  contadores.tx = r.bytesTx;
  contadores.errores = r.errores;
  const cuenta = r.cuentaHasta();
  const que = porRenglones.value ? 'renglones' : 'lineas';
  contadores.descartadas = r.descartadas - (porRenglones.value ? r.vueltasDescartadas : 0);
  contadores.lineas = cuenta[que] - contadores.descartadas;
  contadores.nuevas = siguiendo.value ? 0 : cuenta[que] - alPausar[que];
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
  if (!props.activa) props.sesion.nuevas = Math.max(0, cuenta[que] - alSalir[que]);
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
      ultimo: Number.isFinite(ultimo) ? numeroSerie(ultimo) : '–',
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
  if (monitor && !monitor.exportarCsv()) error.value = t.sesion.consola.sinNumerosCsv;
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
    avisoHora.value = t.sesion.buscar.escribiHora;
    return;
  }
  const r = monitor.irAHora(ms);
  // Se va igual a la punta que corresponde, y se dice por qué
  avisoHora.value = r === 'antes' ? t.sesion.buscar.antesDeTodo : r === 'despues' ? t.sesion.buscar.despuesDeTodo : '';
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
  error.value = f.size > ARCHIVO_MAXIMO ? t.sesion.archivo.muyGrande(f.name, tamano(ARCHIVO_MAXIMO)) : f.size ? '' : t.sesion.archivo.vacio(f.name);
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
    error.value = t.sesion.archivo.noSeLeyo(f.name);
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
      if (!s && monitor) alPausar = vistas ?? monitor.registro.cuentaHasta();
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
      } else if (monitor) alSalir = monitor.registro.cuentaHasta();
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
    <section class="puerto" :aria-label="t.sesion.puerto.region">
      <button
        class="boton"
        :class="{ 'boton-sec': conectado || esperando }"
        type="button"
        :disabled="estado === 'sin-soporte' || ocupado"
        :title="esperando ? t.sesion.puerto.ayudaNoEsperar : undefined"
        @click="alternarConexion"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 7V3M15 7V3M7 7h10v5a5 5 0 0 1-10 0V7ZM12 17v4" /></svg>
        <span>{{ conectado ? t.sesion.puerto.desconectar : esperando ? t.sesion.puerto.noEsperar : t.sesion.puerto.conectar }}</span>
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
        <label :for="`${uid}-velocidad`">{{ t.sesion.puerto.velocidad }}</label>
        <div class="velocidad">
          <select
            :id="`${uid}-velocidad`"
            v-model="velocidadElegida"
            class="numero"
            :title="t.sesion.puerto.ayudaVelocidad"
            :disabled="ocupado"
          >
            <option v-for="v in VELOCIDADES" :key="v" :value="String(v)">{{ v }}</option>
            <option value="otra">{{ t.sesion.puerto.otra }}</option>
          </select>
          <input
            v-if="velocidadElegida === 'otra'"
            ref="campoVelocidad"
            v-model="velocidadTexto"
            class="numero"
            inputmode="numeric"
            autocomplete="off"
            :aria-label="t.sesion.puerto.otraVelocidad"
            :aria-invalid="velocidadMala"
            :title="velocidadMala ? t.sesion.puerto.velocidadMala : t.sesion.puerto.ayudaOtraVelocidad"
            :disabled="ocupado"
            @input="velocidadMala = false"
            @change="aplicarVelocidad"
            @keydown.enter.prevent="aplicarVelocidad"
          />
        </div>
      </div>

      <div class="control">
        {{ t.sesion.puerto.datos }}
        <Segmentos v-model="ajustes.opciones.datos" :opciones="DATOS" :etiqueta="t.sesion.puerto.bitsDatos" :desactivado="ocupado" />
      </div>

      <label class="control">
        {{ t.sesion.puerto.paridad }}
        <select v-model="ajustes.opciones.paridad" :disabled="ocupado">
          <option value="none">{{ t.sesion.puerto.ninguna }}</option>
          <option value="even">{{ t.sesion.puerto.par }}</option>
          <option value="odd">{{ t.sesion.puerto.impar }}</option>
        </select>
      </label>

      <div class="control">
        {{ t.sesion.puerto.parada }}
        <Segmentos v-model="ajustes.opciones.parada" :opciones="PARADAS" :etiqueta="t.sesion.puerto.bitsParada" :desactivado="ocupado" />
      </div>

      <label class="control">
        {{ t.sesion.puerto.flujo }}
        <select
          v-model="ajustes.opciones.flujo"
          :disabled="ocupado"
          :title="ajustes.opciones.flujo === 'hardware' ? t.sesion.puerto.ayudaFlujoHardware : t.sesion.puerto.ayudaSinFlujo"
        >
          <option value="none">{{ t.sesion.puerto.ninguno }}</option>
          <option value="hardware">RTS/CTS</option>
        </select>
      </label>

      <label class="control">
        {{ t.sesion.puerto.tramas }}
        <select v-model="ajustes.tramas.modo" :title="MODOS_TRAMAS.find((m) => m.valor === ajustes.tramas.modo)?.titulo">
          <option v-for="m in MODOS_TRAMAS" :key="m.valor" :value="m.valor" :title="m.titulo">{{ m.texto }}</option>
        </select>
      </label>

      <Interruptor
        v-model="ajustes.reconectar"
        class="reconectar"
        :texto="t.sesion.puerto.reconectar"
        :titulo="t.sesion.puerto.ayudaReconectar"
      />
    </section>

    <main class="trabajo" @dragover="alArrastrar" @drop="alSoltar">
      <div class="columna-consola">
        <section class="huella consola" data-ref="J1" :aria-label="t.sesion.consola.region">
          <!-- En el celular quedan la vista y buscar; lo demás va en el menú "⋯" -->
          <div v-show="!vacio" class="barra-consola">
            <div class="grupo">
              <span class="rotulo solo-ancho">{{ t.sesion.consola.vista }}</span>
              <Segmentos v-model="ajustes.vista" :opciones="VISTAS" :etiqueta="t.sesion.consola.vista" chicos />
            </div>
            <div v-show="ajustes.vista !== 'grafico'" class="grupo solo-ancho">
              <span class="rotulo">{{ t.sesion.consola.hora }}</span>
              <Segmentos v-model="ajustes.hora" :opciones="HORAS" :etiqueta="t.sesion.consola.horaDeCadaLinea" chicos />
            </div>
            <span class="empuje"></span>
            <button
              v-if="ajustes.vista !== 'grafico'"
              class="boton boton-sec boton-chico"
              type="button"
              :aria-label="t.sesion.consola.buscar"
              :aria-pressed="buscando"
              :title="t.sesion.consola.ayudaBuscar"
              @click="buscando ? cerrarBusqueda() : abrirBusqueda()"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6" /><path d="m20 20-4.5-4.5" /></svg>
              <span class="solo-ancho">{{ t.sesion.consola.buscar }}</span>
            </button>
            <template v-else>
              <button class="boton boton-sec boton-chico solo-ancho" type="button" :disabled="!series.length" :title="t.sesion.consola.ayudaCsv" @click="exportarCsv">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
                CSV
              </button>
              <button class="boton boton-sec boton-chico solo-ancho" type="button" :disabled="!series.length" :title="t.sesion.consola.ayudaPng" @click="guardarImagen">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="1" /><path d="m4 16 5-5 4 4 2-2 5 5" /></svg>
                PNG
              </button>
            </template>
            <button
              v-if="sePuedeGrabar"
              class="boton boton-sec boton-chico grabar solo-ancho"
              type="button"
              :aria-pressed="grabacion.activa"
              :title="grabacion.activa ? t.sesion.consola.ayudaParar(grabacion.nombre) : t.sesion.consola.ayudaGrabar"
              @click="alternarGrabacion"
            >
              <span class="punto" aria-hidden="true"></span>
              {{ grabacion.activa ? t.sesion.consola.parar : t.sesion.consola.grabar }}
            </button>
            <button class="boton boton-sec boton-chico solo-ancho" type="button" :title="t.sesion.consola.ayudaLimpiar" @click="limpiar">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
              <span class="leyenda">{{ t.sesion.consola.limpiar }}</span>
            </button>
            <button
              class="boton boton-sec boton-chico solo-ancho"
              type="button"
              :disabled="!hayDatos"
              :title="t.sesion.consola.ayudaExportar"
              @click="exportar"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
              <span class="leyenda">{{ t.sesion.consola.exportar }}</span>
            </button>
            <MenuMas
              class="solo-angosto"
              :etiqueta="t.sesion.consola.masOpciones"
              :titulo="ajustes.vista === 'grafico' ? t.sesion.consola.ayudaMasGrafico : t.sesion.consola.ayudaMas"
            >
              <template v-if="ajustes.vista !== 'grafico'">
                <div role="group" :aria-label="t.sesion.consola.horaDeCadaLinea">
                  <span class="menu-rotulo" aria-hidden="true">{{ t.sesion.consola.hora }}</span>
                  <button v-for="h in HORAS" :key="h.valor" type="button" role="menuitemradio" :aria-checked="ajustes.hora === h.valor" :title="h.titulo" @click="ajustes.hora = h.valor">
                    {{ h.texto }}
                  </button>
                </div>
                <hr aria-hidden="true" />
              </template>
              <template v-else>
                <button type="button" :disabled="!series.length" @click="exportarCsv">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
                  {{ t.sesion.consola.bajarCsv }}
                </button>
                <button type="button" :disabled="!series.length" @click="guardarImagen">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="1" /><path d="m4 16 5-5 4 4 2-2 5 5" /></svg>
                  {{ t.sesion.consola.guardarPng }}
                </button>
              </template>
              <button v-if="sePuedeGrabar" type="button" class="grabar" :class="{ activa: grabacion.activa }" @click="alternarGrabacion">
                <span class="icono" aria-hidden="true"><span class="punto"></span></span>
                {{ grabacion.activa ? t.sesion.consola.pararGrabacion : t.sesion.consola.grabarEnArchivo }}
              </button>
              <button type="button" :disabled="!hayDatos" @click="exportar">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
                {{ t.sesion.consola.exportar }}
              </button>
              <button type="button" :disabled="!libre" @click="pedirArchivo">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7" /></svg>
                {{ t.sesion.consola.mandarArchivo }}
              </button>
              <hr aria-hidden="true" />
              <button type="button" @click="limpiar">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
                {{ t.sesion.consola.limpiar }}
              </button>
            </MenuMas>
          </div>

          <div v-if="!vacio && ajustes.vista !== 'grafico' && hayBarraTramas" class="barra-tramas">
            <div v-if="ajustes.tramas.modo === 'nmea'" class="gps-caja">
              <table class="gps">
                <caption class="solo-lector">{{ t.sesion.gps.titulo }}</caption>
                <thead>
                  <tr>
                    <td></td>
                    <th scope="col">{{ t.sesion.gps.horaUtc }}</th>
                    <th scope="col">{{ t.sesion.gps.latitud }}</th>
                    <th scope="col">{{ t.sesion.gps.longitud }}</th>
                    <th scope="col">{{ t.sesion.gps.estado }}</th>
                    <th scope="col">{{ t.sesion.gps.satelites }}</th>
                    <th scope="col">HDOP</th>
                    <th scope="col">{{ t.sesion.gps.altura }}</th>
                    <th scope="col">{{ t.sesion.gps.fecha }}</th>
                    <th scope="col">{{ t.sesion.gps.velocidad }}</th>
                    <th scope="col">{{ t.sesion.gps.rumbo }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row" :title="t.sesion.gps.ayudaGga">GGA</th>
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
                    <th scope="row" :title="t.sesion.gps.ayudaRmc">RMC</th>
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
              <span v-if="enLineas" class="nota">{{ t.sesion.tramas.enLineas }}</span>
              <label v-else-if="ajustes.tramas.modo === 'largo'" class="dato">
                {{ t.sesion.tramas.cortaCada }}
                <input v-model="largo.texto.value" class="numero" inputmode="numeric" autocomplete="off" size="4" :aria-invalid="largo.malo.value" :title="t.sesion.tramas.ayudaLargo" />
                {{ t.sesion.tramas.bytes }}
              </label>
              <template v-else>
                <label class="dato" :title="t.sesion.tramas.ayudaSilencio">
                  {{ ajustes.tramas.modo === 'modbus' ? t.sesion.tramas.cortaModbus : t.sesion.tramas.cortaCon }}
                  <input
                    v-model="silencio.texto.value"
                    class="numero"
                    inputmode="numeric"
                    autocomplete="off"
                    size="4"
                    :placeholder="silencioAuto"
                    :aria-invalid="silencio.malo.value"
                  />
                  {{ t.sesion.tramas.msSilencio }}
                </label>
                <span v-if="!ajustes.tramas.silencio" class="nota" :title="t.sesion.tramas.ayudaSilencio">{{ t.sesion.tramas.automatico }}</span>
              </template>
              <span class="empuje"></span>
              <template v-if="vistaBytes">
                <label class="dato">
                  {{ t.sesion.tramas.leerComo }}
                  <select v-model="ajustes.tramas.leer" :title="lecturas.find((l) => l.valor === ajustes.tramas.leer)?.titulo">
                    <option v-for="l in lecturas" :key="l.valor" :value="l.valor" :title="l.titulo">{{ l.texto }}</option>
                  </select>
                </label>
                <Segmentos v-model="ajustes.tramas.orden" :opciones="ORDENES" :etiqueta="t.sesion.tramas.ordenBytes" chicos :desactivado="!multibyte" />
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
                :placeholder="t.sesion.buscar.buscarEnTodo"
                :aria-label="t.sesion.buscar.buscarEnConsola"
                :title="t.sesion.buscar.ayudaTexto"
                :aria-invalid="!!busqueda.error"
                @keydown="teclaBuscar"
              />
              <span class="cuenta" :class="{ mal: busqueda.error }" :title="busqueda.error || undefined" aria-live="polite">{{ cuentaBusqueda }}</span>
              <button
                class="boton boton-sec boton-mini"
                type="button"
                :disabled="!textoBuscar || !busqueda.total"
                :title="t.sesion.buscar.ayudaAnterior"
                :aria-label="t.sesion.buscar.anterior"
                @click="irA(-1)"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg>
              </button>
              <button
                class="boton boton-sec boton-mini"
                type="button"
                :disabled="!textoBuscar || !busqueda.total"
                :title="t.sesion.buscar.ayudaSiguiente"
                :aria-label="t.sesion.buscar.siguiente"
                @click="irA(1)"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
              <button
                class="boton boton-sec boton-mini aa"
                type="button"
                :aria-pressed="distinguir"
                :title="distinguir ? t.sesion.buscar.distingue : t.sesion.buscar.noDistingue"
                :aria-label="t.sesion.buscar.distinguir"
                @click="distinguir = !distinguir"
              >
                Aa
              </button>
              <Interruptor
                v-model="filtrar"
                class="chico"
                :texto="t.sesion.buscar.soloEsas"
                :titulo="t.sesion.buscar.ayudaSoloEsas"
                :desactivado="!textoBuscar"
              />
            </div>
            <div class="ir-hora">
              <label :for="`${uid}-hora`">{{ t.sesion.buscar.irA }}</label>
              <input :id="`${uid}-hora`" v-model="horaIr" type="time" step="1" :title="t.sesion.buscar.ayudaHora" @keydown.enter.prevent="irAHora" />
              <button
                class="boton boton-sec boton-mini"
                type="button"
                :disabled="!horaIr"
                :title="t.sesion.buscar.ayudaIrAEsaHora"
                :aria-label="t.sesion.buscar.irAEsaHora"
                @click="irAHora"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
              </button>
              <span v-if="avisoHora" class="aviso-hora" role="status">{{ avisoHora }}</span>
            </div>
            <button class="cerrar" type="button" :title="t.sesion.buscar.ayudaCerrar" :aria-label="t.sesion.buscar.cerrar" @click="cerrarBusqueda">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </div>

          <div
            v-show="!vacio && ajustes.vista !== 'grafico'"
            ref="salida"
            class="salida"
            role="log"
            :aria-label="t.sesion.consola.salida"
            tabindex="0"
          ></div>
          <p v-if="filtrar && textoBuscar && busqueda.alDia && busqueda.total === 0 && ajustes.vista !== 'grafico'" class="sin-coincidencias">
            {{ t.sesion.buscar.ningunaTiene(textoBuscar) }}
          </p>

          <div v-show="!vacio && ajustes.vista === 'grafico'" class="grafico">
            <div class="series">
              <button
                v-for="(s, i) in series"
                :key="s.nombre"
                class="serie"
                type="button"
                :aria-pressed="s.visible"
                :title="s.visible ? t.sesion.grafico.ocultar(s.nombre) : t.sesion.grafico.mostrar(s.nombre)"
                @click="alternarSerie(i)"
              >
                <span
                  class="muestra"
                  :style="{ background: s.punteada ? `repeating-linear-gradient(90deg, ${s.color} 0 4px, transparent 4px 7px)` : s.color }"
                ></span>
                {{ s.nombre }}<span class="valor">{{ s.ultimo }}</span>
              </button>
              <span v-if="series.length" class="nota">{{ t.sesion.grafico.ultimas }}</span>
            </div>
            <div class="lienzo">
              <canvas
                ref="lienzo"
                role="img"
                :aria-label="series.length ? t.sesion.grafico.graficoDe(series.map((s) => s.nombre).join(', ')) : t.sesion.grafico.vacio"
              ></canvas>
              <p v-if="!series.length" class="sin-datos">
                <span>{{ t.sesion.grafico.sinNumeros.antes }}<br />{{ t.sesion.grafico.sinNumeros.como }}<code>23.5 41</code>{{ t.sesion.grafico.sinNumeros.o }}<code>temp:23.5 hum:41</code>{{ t.sesion.grafico.sinNumeros.fin }}</span>
              </p>
            </div>
          </div>

          <div v-if="vacio" class="vacio">
            <!-- Los textos con algo en negrita o con un enlace vienen partidos: lo marcado va entre los pedazos -->
            <div v-if="estado === 'sin-soporte'" class="mensaje">
              <h2>{{ t.sesion.inicio.sinSoporte }}</h2>
              <p>{{ t.sesion.inicio.otroNavegador.antes }}<b>Chrome</b>{{ t.sesion.inicio.otroNavegador.entre }}<b>Edge</b>{{ t.sesion.inicio.otroNavegador.despues }}</p>
              <p>{{ t.sesion.inicio.paraVer.antes }}<a href="?simular">{{ t.sesion.inicio.paraVer.enlace }}</a>{{ t.sesion.inicio.paraVer.despues }}</p>
              <p class="nota">{{ t.sesion.inicio.safari }}</p>
            </div>
            <div v-else class="mensaje">
              <h2>{{ enDemo ? t.sesion.demo.titulo : t.sesion.inicio.conectaTuPlaca }}</h2>
              <!-- El «+» es el botón de la cabecera que abre otro puerto (Monitor.vue) -->
              <p v-if="enDemo">{{ t.sesion.demo.explicacion.antes }}<b>{{ t.sesion.puerto.conectar }}</b>{{ t.sesion.demo.explicacion.entre }}<b>+</b>{{ t.sesion.demo.explicacion.despues }}</p>
              <p v-else>{{ t.sesion.inicio.enchufala.antes }}<b>{{ t.sesion.puerto.conectar }}</b>{{ t.sesion.inicio.enchufala.despues }}</p>
              <button class="boton" type="button" :disabled="ocupado" @click="alternarConexion">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 7V3M15 7V3M7 7h10v5a5 5 0 0 1-10 0V7ZM12 17v4" /></svg>
                {{ t.sesion.puerto.conectar }}
              </button>
              <p v-if="error" class="error">{{ error }}</p>
              <div v-if="perfiles.length" class="perfiles-rapidos" role="group" :aria-label="t.sesion.inicio.usarPerfil">
                <span class="nota">{{ t.sesion.inicio.antesUnPerfil }}</span>
                <button
                  v-for="p in perfiles"
                  :key="p.id"
                  class="boton boton-sec boton-mini"
                  type="button"
                  :aria-pressed="p.id === sesion.perfil"
                  :title="t.sesion.inicio.ayudaPerfil(p.nombre)"
                  @click="cargarPerfil(p)"
                >
                  {{ p.nombre }}
                </button>
              </div>
              <p v-if="enDemo" class="nota">{{ t.sesion.demo.aparte }} <a :href="rutaSinDemo">{{ t.sesion.demo.salir }}</a></p>
              <template v-else>
                <p class="nota">{{ t.sesion.inicio.anda }}</p>
                <p class="nota">{{ t.sesion.inicio.sinPlaca.antes }}<a href="?simular">{{ t.sesion.inicio.sinPlaca.enlace }}</a>{{ t.sesion.inicio.sinPlaca.despues }}</p>
              </template>
            </div>
          </div>

          <div v-show="!vacio" class="pie-consola">
            <span>RX <b>{{ tamano(contadores.rx) }}</b></span>
            <span>TX <b>{{ tamano(contadores.tx) }}</b></span>
            <span>{{ t.sesion.pie.errores }} <b>{{ entero(contadores.errores) }}</b></span>
            <span><b>{{ entero(contadores.lineas) }}</b> {{ t.sesion.pie.lineas(contadores.lineas, porTramas) }}</span>
            <template v-if="ajustes.tramas.modo === 'modbus'">
              <span :class="{ mal: cuentaModbus.malas }" :title="t.sesion.pie.ayudaCrcMal">
                <b>{{ entero(cuentaModbus.malas) }}</b> {{ t.sesion.pie.crcMal }}
              </span>
              <span :title="t.sesion.pie.ayudaExcepciones">
                <b>{{ entero(cuentaModbus.excepciones) }}</b> {{ t.sesion.pie.excepciones(cuentaModbus.excepciones) }}
              </span>
            </template>
            <span v-else-if="ajustes.tramas.modo === 'nmea'" :class="{ mal: gps.mal }" :title="t.sesion.pie.ayudaChecksumMal">
              <b>{{ entero(gps.mal) }}</b> {{ t.sesion.pie.checksumMal }}
            </span>
            <span v-if="contadores.descartadas" :title="t.sesion.pie.ayudaDescartadas">
              {{ t.sesion.pie.descartadas(contadores.descartadas, entero(contadores.descartadas)) }}
            </span>
            <span v-if="marcadores.total" class="marcadores">
              <span class="pad" aria-hidden="true"></span>
              <span>
                <b>{{ marcadores.actual ? t.sesion.deTotal(entero(marcadores.actual), entero(marcadores.total)) : entero(marcadores.total) }}</b>
                {{ t.sesion.pie.marcadores(marcadores.total) }}
              </span>
              <button class="mini" type="button" :title="t.sesion.pie.marcadorAnterior" :aria-label="t.sesion.pie.marcadorAnterior" @click="irAMarcador(-1)">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg>
              </button>
              <button class="mini" type="button" :title="t.sesion.pie.marcadorSiguiente" :aria-label="t.sesion.pie.marcadorSiguiente" @click="irAMarcador(1)">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
              <button class="mini" type="button" :title="t.sesion.pie.quitarMarcadores" :aria-label="t.sesion.pie.quitarMarcadores" @click="quitarMarcadores">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button>
            </span>
            <span v-if="grabacion.activa" class="grabando" :title="t.sesion.pie.grabandoEn(grabacion.nombre)">
              <span class="punto" aria-hidden="true"></span>{{ t.sesion.pie.grabando }} <b>{{ tamano(grabacion.bytes) }}</b>
            </span>
            <span class="sigue">
              <template v-if="siguiendo">{{ t.sesion.pie.siguiendo }}</template>
              <span v-else class="pausada">{{ t.sesion.pie.enPausa(contadores.nuevas, entero(contadores.nuevas), porTramas) }}</span>
              <button v-if="siguiendo" class="boton boton-sec boton-mini" type="button" :title="t.sesion.pie.ayudaPausa" @click="pausar">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 5v14M15 5v14" /></svg>
                {{ t.sesion.pie.pausa }}
              </button>
              <button v-else class="boton boton-mini" type="button" :title="t.sesion.pie.ayudaSeguir" @click="seguir">
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5Z" /></svg>
                {{ t.sesion.pie.seguir }}
              </button>
            </span>
          </div>
        </section>

        <input ref="campoArchivo" type="file" class="solo-lector" tabindex="-1" aria-hidden="true" @change="alElegirArchivo" />
        <div v-if="verArchivo && (archivoElegido || archivo)" class="barra-archivo" role="group" :aria-label="t.sesion.consola.mandarArchivo">
          <template v-if="archivoElegido">
            <span class="archivo-nombre" :title="archivoElegido.name">
              <b>{{ archivoElegido.name }}</b> <span class="tam">{{ tamano(archivoElegido.size) }}</span>
            </span>
            <label class="dato">
              {{ t.sesion.archivo.deA }}
              <select v-model="ajustes.archivo.pedazo" :title="PEDAZOS.find((p) => p.valor === ajustes.archivo.pedazo)?.titulo">
                <option v-for="p in PEDAZOS" :key="p.valor" :value="p.valor" :title="p.titulo">{{ p.texto }}</option>
              </select>
            </label>
            <label class="dato" :title="t.sesion.archivo.ayudaPausa">
              {{ t.sesion.archivo.pausa }}
              <select v-model.number="ajustes.archivo.pausa">
                <option v-for="p in PAUSAS" :key="p" :value="p">{{ p ? duracion(p) : t.sesion.archivo.sinPausa }}</option>
              </select>
            </label>
            <span class="empuje"></span>
            <button
              class="boton boton-chico"
              type="button"
              :disabled="!libre"
              :title="libre ? t.sesion.archivo.ayudaMandar : t.sesion.archivo.conectaPlaca"
              @click="mandarArchivo"
            >
              {{ t.sesion.archivo.mandar }}
            </button>
            <button class="boton boton-sec boton-chico" type="button" @click="cerrarArchivo">{{ t.sesion.archivo.cancelar }}</button>
          </template>
          <template v-else-if="archivo">
            <progress :value="archivo.enviados" :max="archivo.total" :aria-label="t.sesion.archivo.cuantoSalio(archivo.nombre)"></progress>
            <span class="archivo-estado" role="status">
              <template v-if="archivo.fase === 'mandando'">
                <b>{{ t.sesion.archivo.porcentaje(entero(porcentaje)) }}</b> {{ t.sesion.archivo.saliendo(archivo.nombre, tamano(archivo.enviados), tamano(archivo.total)) }}
                <template v-if="frenadoPorPlaca"> · <span class="aviso">{{ ajustes.opciones.flujo === 'hardware' ? t.sesion.archivo.frenadoCts : t.sesion.archivo.noSale }}</span></template>
                <template v-else-if="faltaArchivo"> · {{ t.sesion.archivo.ritmo(tamano(Math.round(archivo.velocidad)), faltaArchivo) }}</template>
              </template>
              <template v-else-if="archivo.fase === 'listo'">
                {{ t.sesion.archivo.listo(archivo.nombre, tamano(archivo.total), duracion(archivo.duracion)) }} <span class="mono">{{ archivo.crc }}</span>
              </template>
              <template v-else>
                <span class="mal">{{ archivo.fase === 'cancelado' ? t.sesion.archivo.cortado : t.sesion.archivo.noTermino }}</span> {{ t.sesion.archivo.salieron(archivo.nombre, tamano(archivo.enviados), tamano(archivo.total)) }}
              </template>
            </span>
            <button
              v-if="archivo.fase === 'mandando'"
              class="boton boton-sec boton-chico"
              type="button"
              :title="t.sesion.archivo.ayudaCancelar"
              @click="cancelarArchivo"
            >
              {{ t.sesion.archivo.cancelar }}
            </button>
            <button v-else class="mini" type="button" :title="t.sesion.archivo.cerrar" :aria-label="t.sesion.archivo.cerrar" @click="cerrarArchivo">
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
          :ocupado="mandandoArchivo ? t.sesion.archivo.saliendoArchivo : ''"
          :hay-modbus="ajustes.tramas.modo === 'modbus'"
          @enviar="enviarBytes"
          @archivo="pedirArchivo"
        />
      </div>

      <div class="lateral">
        <section class="huella senales" data-ref="J2" :aria-labelledby="`${uid}-senales`">
          <div class="panel-cabeza">
            <h2 :id="`${uid}-senales`">{{ t.sesion.senales.titulo }}</h2>
            <span class="entradas" role="group" :aria-label="t.sesion.senales.entradas">
              <span v-for="e in ENTRADAS" :key="e.clave" :title="t.sesion.senales.entrada(e.titulo, !!entradas?.[e.clave])">
                {{ e.texto }} <span class="led" :class="{ on: entradas?.[e.clave] }"></span>
              </span>
            </span>
          </div>
          <div class="fila">
            <Interruptor v-model="ajustes.senales.dtr" texto="DTR" :titulo="t.sesion.senales.ayudaDtr" />
            <Interruptor
              v-model="ajustes.senales.rts"
              texto="RTS"
              :desactivado="ajustes.opciones.flujo === 'hardware'"
              :titulo="ajustes.opciones.flujo === 'hardware' ? t.sesion.senales.rtsDelAdaptador : t.sesion.senales.ayudaRts"
            />
            <span class="dividido">
              <button class="boton boton-sec" type="button" :disabled="!conectado" :title="RESETS[ajustes.reset].detalle" @click="resetear">
                {{ t.sesion.senales.botonReset }}
              </button>
              <select v-model="ajustes.reset" :aria-label="t.sesion.senales.comoResetea" :title="RESETS[ajustes.reset].detalle">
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
                :title="t.sesion.senales.ayudaBreak(String(ajustes.duracionBreak))"
                @click="mandarBreak"
              >
                {{ t.sesion.senales.botonBreak }}
              </button>
              <select v-model.number="ajustes.duracionBreak" :aria-label="t.sesion.senales.duracionBreak" :title="t.sesion.senales.duracionBreak">
                <option v-for="d in DURACIONES_BREAK" :key="d" :value="d">{{ d < 1000 ? `${d} ms` : `${d / 1000} s` }}</option>
              </select>
            </span>
          </div>
        </section>

        <section class="huella comandos" data-ref="S1" :aria-label="t.sesion.paneles.region">
          <div class="panel-cabeza pestanas" role="tablist" :aria-label="t.sesion.paneles.queMostrar">
            <button
              v-for="p in PESTANAS"
              :key="p.valor"
              type="button"
              role="tab"
              :aria-selected="pestana === p.valor"
              @click="pestana = p.valor"
            >
              {{ p.texto }}
              <span v-if="p.valor === 'comandos' && hayEnCurso" class="led on" :title="t.sesion.paneles.mandandoSolo"></span>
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
