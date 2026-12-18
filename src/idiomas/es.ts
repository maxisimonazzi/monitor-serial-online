// Todos los textos del monitor en castellano. Son la referencia: los demás idiomas tienen las mismas
// claves. Un texto con datos adentro es una función que los recibe ya escritos.

export default {
  idioma: {
    /** Para el <html lang>, los números y las fechas. */
    codigo: 'es-AR',
    /** Cómo se llama en su idioma, para el enlace de la cabecera. */
    nombre: 'Español',
  },

  pagina: {
    titulo: 'Monitor serie',
    descripcion: 'Monitor serie en el navegador: mirá y mandá datos por el puerto serie de tu placa, sin instalar nada.',
    nombreApp: 'Monitor serie',
    descripcionApp: 'Mirá y mandá datos por el puerto serie de tu placa, sin instalar nada.',
  },

  // Monitor.vue: la cabecera y las pestañas de los puertos
  app: {
    bajada: 'Mirá lo que dice tu placa por el puerto serie. Todo pasa en tu navegador.',
    puertos: 'Puertos',
    estados: {
      'sin-soporte': 'sin acceso al puerto serie',
      desconectado: 'desconectado',
      abriendo: 'abriendo',
      conectado: 'conectado',
      cerrando: 'cerrando',
      esperando: 'esperando la placa',
    },
    sinPuerto: 'Sin puerto',
    /** P1, P2…: cada puerto, por su número */
    ref: (n: number) => `P${n}`,
    lineasNuevas: (n: number, cuantas: string) => `${cuantas} ${n === 1 ? 'línea nueva' : 'líneas nuevas'}`,
    pestana: (ref: string, nombre: string, estado: string, opciones: string, nuevas: string) =>
      `${ref}: ${nombre}, ${estado} · ${opciones}${nuevas ? ` · ${nuevas}` : ''}. Supr la cierra.`,
    cerrarPestana: (ref: string) => `Cerrar ${ref}`,
    confirmarCerrar: (ref: string, abierta: boolean) =>
      `¿Cerrar ${ref}? ${abierta ? 'Se desconecta el puerto y se pierde' : 'Se pierde'} lo que hay en su consola.`,
    otroPuerto: 'Otro puerto',
    abrirOtroPuerto: 'Abrir otro puerto',
    ayudaOtroPuerto: 'Abre otro puerto en otra pestaña, con su consola y sus ajustes',
    hastaPuertos: (n: number) => `Hasta ${n} puertos a la vez`,
    exportarTodo: 'Exportar todo',
    ayudaExportarTodo: 'Baja lo de todos los puertos en un solo .txt, ordenado por hora y con el puerto en cada renglón',
    archivoTodos: 'monitor-serie-todos',
    idioma: 'Idioma',
    confirmarIdioma:
      'Cambiar el idioma vuelve a cargar la página: se cierran los puertos y se pierde lo que hay en las consolas. ¿Cambiar igual?',
  },

  // Sesion.vue: la pantalla de un puerto
  sesion: {
    /** En qué coincidencia o en qué marcador está la consola, de cuántos: «3 de 120» */
    deTotal: (actual: string, total: string) => `${actual} de ${total}`,

    // La barra del puerto: conectar y cómo se habla
    puerto: {
      region: 'Puerto',
      conectar: 'Conectar',
      desconectar: 'Desconectar',
      /** El botón Conectar mientras espera que vuelva la placa */
      noEsperar: 'No esperar',
      ayudaNoEsperar: 'Deja de esperar a la placa',
      // Lo que dice el estado, arriba (con un puerto, dice su nombre)
      sinAcceso: 'Sin acceso al puerto serie',
      abriendo: 'Abriendo…',
      cerrando: 'Cerrando…',
      esperando: 'Esperando la placa…',
      sinPuerto: 'Sin puerto',
      // Y abajo, en chico
      usaChrome: 'usá Chrome o Edge',
      vuelveSola: 'cuando vuelva, se conecta sola',
      desconectado: 'desconectado',
      elegilo: 'elegilo con Conectar',
      velocidad: 'Velocidad',
      ayudaVelocidad: 'Baudios. Cambiarla con el puerto abierto lo cierra y lo vuelve a abrir.',
      /** La última opción de la lista de velocidades, para escribirla a mano */
      otra: 'Otra…',
      otraVelocidad: 'Otra velocidad, en baudios',
      ayudaOtraVelocidad: 'Los baudios, a mano. Se usan al apretar Enter o al salir del campo.',
      velocidadMala: 'Escribí un número entero de baudios, por ejemplo 115200',
      datos: 'Datos',
      bitsDatos: 'Bits de datos',
      paridad: 'Paridad',
      ninguna: 'Ninguna',
      par: 'Par',
      impar: 'Impar',
      parada: 'Parada',
      bitsParada: 'Bits de parada',
      flujo: 'Control de flujo',
      /** Sin control de flujo, en la lista */
      ninguno: 'Ninguno',
      ayudaFlujoHardware: 'Por hardware: el adaptador maneja RTS y CTS',
      ayudaSinFlujo: 'Sin control de flujo',
      tramas: 'Tramas',
      reconectar: 'Reconectar sola',
      ayudaReconectar:
        'Si la placa se desenchufa o se reinicia por USB (ESP32-S3, RP2040, Leonardo), la espera y vuelve a conectar con la misma configuración',
    },

    // La barra de la consola y su menú "⋯" del celular
    consola: {
      region: 'Consola',
      vista: 'Vista',
      vistas: {
        texto: 'Texto',
        hex: 'Hex',
        bin: 'Bin',
        grafico: 'Gráfico',
      },
      hora: 'Hora',
      horaDeCadaLinea: 'Hora de cada línea',
      /** Las opciones de la hora de cada línea */
      horas: {
        no: 'No',
        reloj: 'Reloj',
        delta: 'Delta',
      },
      ayudaHoras: {
        no: 'Sin hora',
        reloj: 'La hora en que llegó cada línea',
        delta: 'Segundos desde la línea anterior',
      },
      buscar: 'Buscar',
      ayudaBuscar: 'Buscar en todo lo que llegó, o ir a una hora (Ctrl+F)',
      /** El botón CSV del gráfico */
      ayudaCsv: 'Baja todos los números que llegaron, para abrirlos en una planilla',
      /** El botón PNG del gráfico */
      ayudaPng: 'Guarda el gráfico como imagen',
      grabar: 'Grabar',
      /** El botón Grabar mientras graba */
      parar: 'Parar',
      ayudaGrabar: 'Graba en un archivo lo que hay en la consola y todo lo que llegue, mientras llega',
      ayudaParar: (archivo: string) => `Deja de grabar en ${archivo}`,
      limpiar: 'Limpiar',
      ayudaLimpiar: 'Borra la consola, el gráfico y los contadores',
      exportar: 'Exportar .txt',
      ayudaExportar: 'Baja todo lo que hay en la consola, con la hora como la estás viendo',
      masOpciones: 'Más opciones de la consola',
      /** El título del menú "⋯" con el gráfico a la vista */
      ayudaMasGrafico: 'Bajar, grabar y limpiar',
      /** El título del menú "⋯" con la consola a la vista */
      ayudaMas: 'Hora, grabar, limpiar y exportar',
      bajarCsv: 'Bajar los números (CSV)',
      guardarPng: 'Guardar el gráfico (PNG)',
      pararGrabacion: 'Parar la grabación',
      grabarEnArchivo: 'Grabar en un archivo',
      /** En el menú "⋯", y el nombre de la barra del archivo que se va a mandar */
      mandarArchivo: 'Mandar un archivo',
      /** Para los lectores de pantalla: la consola */
      salida: 'Lo que pasa por el puerto',
      sinNumerosCsv: 'Todavía no llegaron números para exportar',
    },

    // La barra de abajo de la consola: cómo se corta lo que llega y cómo se leen los bytes
    tramas: {
      enLineas: 'Se corta en líneas. Para tramas binarias, elegí otro corte en «Tramas».',
      /** Corta cada [16] bytes: lo que va antes y después del campo */
      cortaCada: 'Corta cada',
      bytes: 'bytes',
      ayudaLargo: 'De 1 a 4096 bytes',
      /** Corta con [5] ms de silencio: lo que va antes y después del campo */
      cortaCon: 'Corta con',
      cortaModbus: 'Corta en cada trama, o con',
      msSilencio: 'ms de silencio',
      /** Al lado del campo del silencio, si está vacío */
      automatico: 'automático',
      ayudaSilencio:
        'Cuando la línea queda callada este tiempo, la trama se corta. Vacío es automático: 3,5 caracteres a la velocidad del puerto, y no menos de 5 ms (20 ms con Modbus) porque por USB los bytes llegan de a tandas.',
      leerComo: 'Leer como',
      ordenBytes: 'Orden de los bytes',
      ayudaLe: 'Little endian: primero el byte menos significativo (Arduino, ESP32, STM32)',
      ayudaBe: 'Big endian: primero el byte más significativo (Modbus y los protocolos de red)',
    },

    // La tabla con lo último que dijo el GPS (tramas NMEA)
    gps: {
      titulo: 'Lo último que dijo el GPS',
      horaUtc: 'Hora UTC',
      latitud: 'Latitud',
      longitud: 'Longitud',
      estado: 'Estado',
      satelites: 'Satélites',
      altura: 'Altura',
      fecha: 'Fecha',
      velocidad: 'Velocidad',
      rumbo: 'Rumbo',
      ayudaGga: 'La posición y qué tan buena es (Global Positioning System Fix Data)',
      ayudaRmc: 'Lo mínimo recomendado: posición, velocidad, rumbo y fecha (Recommended Minimum)',
    },

    // La barra de buscar y de ir a una hora
    buscar: {
      buscarEnTodo: 'Buscar en todo lo que llegó',
      buscarEnConsola: 'Buscar en la consola',
      ayudaTexto: 'Un texto, o una expresión regular entre barras, como /error \\d+/',
      // La cuenta, al lado del campo
      malEscrita: 'Expresión mal escrita',
      ninguna: 'Ninguna',
      buscando: 'Buscando…',
      lineas: (n: number, cuantas: string) => `${cuantas} ${n === 1 ? 'línea' : 'líneas'}`,
      anterior: 'Anterior',
      ayudaAnterior: 'Anterior (Shift+Enter)',
      siguiente: 'Siguiente',
      ayudaSiguiente: 'Siguiente (Enter)',
      distinguir: 'Distinguir mayúsculas',
      distingue: 'Distingue mayúsculas de minúsculas',
      noDistingue: 'No distingue mayúsculas de minúsculas',
      soloEsas: 'Solo esas líneas',
      ayudaSoloEsas: 'Muestra solo las líneas que tienen lo buscado',
      ningunaTiene: (texto: string) => `Ninguna línea tiene «${texto}».`,
      irA: 'Ir a',
      ayudaHora: 'La hora a la que llegó lo que querés ver',
      irAEsaHora: 'Ir a esa hora',
      ayudaIrAEsaHora: 'Va a lo primero que llegó a esa hora (Enter)',
      escribiHora: 'Escribí una hora, como 14:03:21',
      // Cuando la hora queda antes o después de todo: va igual a la punta y dice por qué
      antesDeTodo: 'Antes de lo primero',
      despuesDeTodo: 'Después de lo último',
      cerrar: 'Cerrar la búsqueda',
      ayudaCerrar: 'Cerrar la búsqueda (Esc)',
    },

    // El gráfico
    grafico: {
      ocultar: (serie: string) => `Ocultar ${serie}`,
      mostrar: (serie: string) => `Mostrar ${serie}`,
      ultimas: 'Las últimas 400 muestras',
      /** Para los lectores de pantalla: las series, separadas por comas */
      graficoDe: (series: string) => `Gráfico de ${series}`,
      vacio: 'Gráfico vacío',
      /**
       * Sin números todavía. Va partido por un salto de línea (después de «antes») y por los dos
       * ejemplos, que son datos y quedan en la plantilla: antes / como 23.5 41 o temp:23.5 hum:41 fin
       */
      sinNumeros: {
        antes: 'Todavía no llegaron números. Se grafican las líneas que traen solo valores,',
        como: 'como ',
        o: ' o ',
        fin: '.',
      },
    },

    // La pantalla de antes de conectar
    inicio: {
      sinSoporte: 'Este navegador no llega al puerto serie',
      /** Partido por los nombres de los navegadores, que van en negrita: antes Chrome entre Edge despues */
      otroNavegador: {
        antes: 'Abrí esta página en un navegador con Web Serial, como ',
        entre: ' o ',
        despues: ' en la computadora.',
      },
      /** Partido por el enlace a la demo */
      paraVer: {
        antes: 'Para ver cómo anda, ',
        enlace: 'probá la demo con placas simuladas',
        despues: '.',
      },
      safari: 'Safari todavía no permite usar el puerto serie desde una página.',
      conectaTuPlaca: 'Conectá tu placa',
      /** Partido por el botón Conectar, que va en negrita */
      enchufala: {
        antes: 'Enchufala por USB, elegí la velocidad y tocá ',
        despues: '. El navegador te muestra los puertos y elegís cuál.',
      },
      usarPerfil: 'Usar un perfil',
      antesUnPerfil: 'O antes usá un perfil:',
      ayudaPerfil: (perfil: string) => `Pone la velocidad, las tramas y lo demás de ${perfil}`,
      anda: 'Anda en Chrome y Edge, y en los demás navegadores con Web Serial. Lo que llega no sale de tu computadora.',
      /** Partido por el enlace a la demo */
      sinPlaca: {
        antes: '¿Sin placa a mano? ',
        enlace: 'Probá la demo con placas simuladas',
        despues: '.',
      },
    },

    // La pantalla de antes de conectar, en la demo (?simular)
    demo: {
      titulo: 'Probalo con una placa simulada',
      /**
       * Partido por los botones, que van en negrita: antes Conectar entre + despues. El de otro puerto se
       * nombra por su ícono, porque en el celular y con varios puertos abiertos no tiene texto.
       */
      explicacion: {
        antes:
          'Es la demo: hay cinco placas de mentira enchufadas, un ESP32 que controla un horno, un GPS, un esclavo Modbus, un sensor que manda tramas binarias y una placa que reescribe el renglón. Tocá ',
        entre: ' y se abre la primera libre; con el ',
        despues: ' de arriba abrís otra.',
      },
      aparte: 'Lo que cambies en la demo se guarda aparte y no toca tus ajustes.',
      salir: 'Salir de la demo',
    },

    // El pie de la consola: contadores, marcadores, grabación y pausa
    pie: {
      errores: 'Errores',
      /** Lo que va después de la cuenta */
      lineas: (n: number, tramas: boolean): string => (tramas ? (n === 1 ? 'trama' : 'tramas') : n === 1 ? 'línea' : 'líneas'),
      crcMal: 'con CRC mal',
      ayudaCrcMal: 'Tramas recibidas que no cierran: el CRC no da o les faltan bytes',
      excepciones: (n: number): string => (n === 1 ? 'excepción' : 'excepciones'),
      ayudaExcepciones: 'Respuestas en las que el esclavo dice que no pudo (función o dirección que no tiene, valor no válido…)',
      checksumMal: 'con checksum mal',
      ayudaChecksumMal: 'Sentencias en las que el checksum (lo que va después del *) no coincide',
      descartadas: (n: number, cuantas: string) => `y ${cuantas} ${n === 1 ? 'vieja descartada' : 'viejas descartadas'}`,
      ayudaDescartadas: 'Para no llenar la memoria, se guardan las últimas líneas: las más viejas se descartaron',
      marcadores: (n: number): string => (n === 1 ? 'marcador' : 'marcadores'),
      marcadorAnterior: 'Marcador anterior',
      marcadorSiguiente: 'Marcador siguiente',
      quitarMarcadores: 'Quitar los marcadores',
      grabando: 'Grabando',
      grabandoEn: (archivo: string) => `Grabando en ${archivo}`,
      siguiendo: 'Siguiendo lo último',
      enPausa: (n: number, cuantas: string, tramas: boolean) =>
        `En pausa · ${cuantas} ${tramas ? (n === 1 ? 'trama nueva' : 'tramas nuevas') : n === 1 ? 'línea nueva' : 'líneas nuevas'}`,
      pausa: 'Pausa',
      ayudaPausa: 'Deja quieta la consola; lo que llega se sigue guardando',
      seguir: 'Seguir',
      ayudaSeguir: 'Vuelve a lo último y lo sigue',
    },

    // La barra del archivo que se va a mandar o que está saliendo
    archivo: {
      /** De a [1 kB]: los pedazos en que sale */
      deA: 'De a',
      pausa: 'Pausa',
      ayudaPausa: 'Lo que se espera entre un pedazo y el siguiente, para placas que tardan en procesar (las que graban en la flash)',
      sinPausa: 'Sin pausa',
      mandar: 'Mandar',
      ayudaMandar: 'Manda el archivo a la placa',
      conectaPlaca: 'Conectá una placa para mandarlo',
      cancelar: 'Cancelar',
      ayudaCancelar: 'Corta el envío; lo que ya salió, salió',
      cerrar: 'Cerrar',
      cuantoSalio: (archivo: string) => `Cuánto salió de ${archivo}`,
      // Mientras sale: «42 %» en negrita y lo demás
      porcentaje: (n: string) => `${n} %`,
      saliendo: (archivo: string, enviados: string, total: string) => `de «${archivo}» · ${enviados} de ${total}`,
      frenadoCts: 'la placa no deja mandar (CTS apagado)',
      noSale: 'no sale nada',
      ritmo: (porSegundo: string, falta: string) => `${porSegundo}/s · falta ${falta}`,
      /** Al terminar; después va el CRC-32 en letra de código */
      listo: (archivo: string, total: string, tiempo: string) => `Listo: «${archivo}», ${total} en ${tiempo} · CRC-32`,
      // Si no terminó: el motivo en rojo y lo que salió
      cortado: 'Se cortó',
      noTermino: 'No se pudo terminar',
      salieron: (archivo: string, enviados: string, total: string) => `«${archivo}»: salieron ${enviados} de ${total}`,
      /** Para la barra de envío, que no deja mandar otra cosa mientras tanto */
      saliendoArchivo: 'Está saliendo un archivo',
      muyGrande: (archivo: string, maximo: string) => `«${archivo}» es muy grande: se mandan hasta ${maximo}`,
      vacio: (archivo: string) => `«${archivo}» está vacío`,
      noSeLeyo: (archivo: string) => `No se pudo leer «${archivo}»`,
    },

    // El panel de las señales
    senales: {
      titulo: 'Señales',
      entradas: 'Señales que llegan de la placa',
      /** «Clear To Send: prendida» */
      entrada: (nombre: string, prendida: boolean) => `${nombre}: ${prendida ? 'prendida' : 'apagada'}`,
      ayudaDtr: 'Data Terminal Ready. Se aplica al conectar, y en el momento si ya estás conectado.',
      ayudaRts: 'Request To Send. Se aplica al conectar, y en el momento si ya estás conectado.',
      rtsDelAdaptador: 'Con control de flujo por hardware, RTS lo maneja el adaptador',
      botonReset: 'Reset',
      comoResetea: 'Cómo se resetea la placa',
      botonBreak: 'Break',
      /** Los milisegundos van como están, sin separador de miles */
      ayudaBreak: (ms: string) => `Deja la línea en cero (break) ${ms} ms, más o menos. Lo usan algunos bootloaders y la consola de Linux.`,
      duracionBreak: 'Cuánto dura el break',
    },

    // El panel de comandos, reglas y perfiles
    paneles: {
      region: 'Comandos, reglas y perfiles',
      queMostrar: 'Qué mostrar',
      comandos: 'Comandos',
      reglas: 'Reglas',
      perfiles: 'Perfiles',
      /** La luz de la pestaña Comandos */
      mandandoSolo: 'Se está mandando algo solo',
    },
  },
  // BarraEnvio.vue: la barra de abajo, con lo que se le manda a la placa
  barraEnvio: {
    /** El select del modo: texto, escapes, hex, Teclas o Modbus */
    comoSeManda: 'Cómo se manda',
    teclas: 'Teclas',
    ayudaTeclas: 'Cada tecla va en el momento, como en una terminal: para el REPL de MicroPython y los menús que esperan una tecla',
    modbus: 'Modbus',
    ayudaModbus: 'Arma un pedido Modbus RTU (03, 04, 06 o 16) con su CRC',
    /** Para el lector de pantalla: el campo donde se escribe */
    mensaje: 'Mensaje para enviar',
    // Lo que dice el campo vacío, según el modo
    conectaParaEnviar: 'Conectá una placa para enviar',
    ayudaCampoTeclas: 'Cada tecla va directo a la placa   ·   Ctrl+C corta, Ctrl+D reinicia',
    ayudaCampoHex: 'Bytes en hex, por ejemplo 01 03 00 00 00 0A',
    ayudaCampoEscapes: 'Escribí y Enter   ·   \\r \\n \\t \\xFF se mandan como bytes',
    ayudaCampoTexto: 'Escribí y Enter   ·   ↑ ↓ lo que mandaste antes',
    /** El título del campo en modo Teclas */
    tituloCampoTeclas: 'Cada tecla va a la placa, también Tab y Esc. Shift+Tab sale del campo.',
    /** El título de la trama Modbus armada: sus bytes, en hex */
    tramaModbus: (hex: string) => `La trama que se manda: ${hex}. Los dos últimos bytes son el CRC.`,
    /** El título de la suma que se ve al lado del campo en hex: CRC-16 Modbus, XOR… */
    sumaDeLoEscrito: (suma: string) => `${suma} de lo escrito: va al final`,
    /** El rótulo corto de la suma de control, en hex */
    suma: 'Suma',
    /** El rótulo corto del fin de línea */
    fin: 'Fin',
    finDeLinea: 'Fin de línea',
    /** En modo Teclas, el fin de línea es lo que manda Enter */
    loQueMandaEnter: 'Lo que manda Enter',
    eco: 'Eco',
    ayudaEco: 'Mostrar en la consola lo que mandás. Apagalo si la placa ya lo repite.',
    /** El botón del clip */
    mandarArchivo: 'Mandar un archivo',
    ayudaMandarArchivo: 'Manda un archivo a la placa, en pedazos (también lo podés soltar sobre la consola)',
    enviar: 'Enviar',
    // Modo Teclas: las teclas de pantalla que el teclado de un celular no tiene, y Ctrl+C y Ctrl+D
    teclasExtra: 'Teclas que el teclado del celular no tiene',
    esc: 'Esc',
    tab: 'Tab',
    flechaIzquierda: 'Flecha a la izquierda',
    flechaArriba: 'Flecha arriba',
    flechaAbajo: 'Flecha abajo',
    flechaDerecha: 'Flecha a la derecha',
    ctrlC: 'Ctrl+C',
    ayudaCtrlC: 'Manda Ctrl+C: corta lo que está corriendo',
    ctrlD: 'Ctrl+D',
    ayudaCtrlD: 'Manda Ctrl+D: en MicroPython, reinicia',
  },

  // CamposModbus.vue: los campos de un pedido Modbus, en la barra de envío
  camposModbus: {
    /** Para el lector de pantalla: el grupo de campos */
    pedido: 'Pedido Modbus',
    esclavo: 'Esclavo',
    ayudaEsclavo: 'La dirección del esclavo: de 1 a 247, o 0 para mandarle a todos (sin respuesta)',
    funcion: 'Función',
    // Las funciones que se pueden pedir: el código y qué hace; la ayuda empieza con su nombre en la norma
    leerRegistros: '03 Leer registros',
    ayudaLeerRegistros: 'Read Holding Registers: lee de 1 a 125 registros',
    leerDeEntrada: '04 Leer de entrada',
    ayudaLeerDeEntrada: 'Read Input Registers: lee registros de entrada, los que solo se leen',
    escribirUno: '06 Escribir uno',
    ayudaEscribirUno: 'Write Single Register: escribe un registro',
    escribirVarios: '16 Escribir varios',
    ayudaEscribirVarios: 'Write Multiple Registers: escribe de 1 a 123 registros seguidos',
    /** El primer registro, con la función 06 (que escribe uno solo) */
    registro: 'Registro',
    /** El primer registro, con las demás funciones */
    desde: 'Desde',
    ayudaDesde: 'El primer registro, como va en la trama: el 40001 de los manuales es el 0',
    cantidad: 'Cantidad',
    ayudaCantidad: 'Cuántos registros leer, de 1 a 125',
    /** Lo que se escribe con la función 06 */
    valor: 'Valor',
    /** Lo que se escribe con la función 16 */
    valores: 'Valores',
    ayudaValores: 'En decimal (de -32768 a 65535) o en hex con 0x; varios, separados por espacios',
  },

  // ListaComandos.vue: los comandos y las secuencias, con su editor
  listaComandos: {
    /** Para el lector de pantalla: la lista */
    comandosYSecuencias: 'Comandos y secuencias',
    /** La lista vacía */
    vacia: 'Guardá acá lo que mandás seguido. Después, un clic y se envía. También secuencias: mandar, esperar la respuesta, seguir.',
    unClic: 'Un clic y se envía.',
    /** Al pie, si hay comandos o secuencias de otros perfiles, que en esta pestaña no se ven */
    unClicDeOtros: (n: number, cuantos: string) => `Un clic y se envía · ${cuantos} de ${n === 1 ? 'otro perfil' : 'otros perfiles'}`,
    ayudaDeOtros: (n: number, cuantos: string) =>
      n === 1
        ? `${cuantos} es de otro perfil: aparece en las pestañas que lo usan`
        : `${cuantos} son de otros perfiles: aparecen en las pestañas que los usan`,
    nuevo: 'Nuevo',
    pararTodo: 'Parar todo',
    ayudaPararTodo: 'Para todo lo que se está mandando solo',

    // Cada fila de la lista
    conectaParaEnviar: 'Conectá una placa para enviar',
    enviarComando: (nombre: string) => `Enviar ${nombre}`,
    /** Un comando con Repetir cada: la duración ya viene escrita ("500 ms", "2 s") */
    mandaCada: (nombre: string, cada: string) => `Manda ${nombre} cada ${cada}, hasta que lo pares`,
    conectaParaCorrer: 'Conectá una placa para correrla',
    correSecuencia: (nombre: string, n: number, cuantos: string) =>
      n === 1 ? `Corre ${nombre}: ${cuantos} paso` : `Corre ${nombre}: ${cuantos} pasos en orden`,
    /** En lugar del texto, si el comando solo manda el fin de línea */
    soloFin: '(solo el fin de línea)',
    /** La etiqueta de un comando en hex sin suma de control */
    hex: 'HEX',
    /** El título de la etiqueta con el perfil de un comando o una secuencia */
    delPerfil: (perfil: string) => `Del perfil ${perfil}`,
    parar: (nombre: string) => `Parar ${nombre}`,
    editar: (nombre: string) => `Editar ${nombre}`,

    // El editor
    /** Al crear uno: si es un comando o una secuencia */
    queEs: 'Qué es',
    comando: 'Comando',
    ayudaComando: 'Algo que se manda con un clic, una vez o cada tanto',
    secuencia: 'Secuencia',
    ayudaSecuencia: 'Pasos en orden: mandar, esperar un tiempo, esperar que llegue algo',
    nombre: 'Nombre',
    ejemploComando: 'Por ejemplo: Pedir estado',
    ejemploSecuencia: 'Por ejemplo: Conectar al WiFi',
    /** El nombre que se guarda si no se escribió ninguno y no hay texto que usar */
    sinNombre: 'Sin nombre',
    /** El nombre que se guarda si no se escribió ninguno y ningún paso manda algo */
    nombreSecuencia: 'Secuencia',
    /** En qué pestañas aparece: Siempre, o Con el perfil… */
    aparece: 'Aparece',
    ayudaAparece: 'Con un perfil, aparece solo en las pestañas que lo usan',
    siempre: 'Siempre',
    conPerfil: (perfil: string) => `Con el perfil ${perfil}`,
    queSeManda: 'Qué se manda',
    /** Por qué no se puede guardar un comando que no manda nada */
    faltaQueSeManda: 'Falta qué se manda',
    /** La suma de control que se agrega en hex. Los pedazos de lugar impar (acá, el segundo) van como código */
    alFinal: (suma: string) => ['Al final se agrega ', suma, '.'],
    formato: 'Formato',
    sumaAlFinal: 'Suma de control al final',
    sinSuma: 'Sin suma',
    finDeLinea: 'Fin de línea',
    sinFinDeLinea: 'Sin fin de línea',
    repetirCada: 'Repetir cada',
    /** La unidad, después de los campos de tiempo */
    ms: 'ms',
    ayudaRepetir: 'Vacío: se manda una vez. Con un tiempo, se repite hasta que lo parás.',
    problemaCada: (minimo: string, maximo: string) => `Entre ${minimo} y ${maximo} ms, o vacío para mandarlo una vez`,

    // Los pasos de una secuencia
    pasos: 'Pasos',
    /** Lo que hace un paso */
    enviar: 'Enviar',
    esperar: 'Esperar',
    llega: 'Esperar que llegue',
    queHacePaso: (n: number) => `Qué hace el paso ${n}`,
    subir: 'Subir',
    subirPaso: (n: number) => `Subir el paso ${n}`,
    bajar: 'Bajar',
    bajarPaso: (n: number) => `Bajar el paso ${n}`,
    quitar: 'Quitar',
    quitarPaso: (n: number) => `Quitar el paso ${n}`,
    queMandaPaso: (n: number) => `Qué manda el paso ${n}`,
    msPaso: (n: number) => `Milisegundos que espera el paso ${n}`,
    /** Lo que tiene que llegar: un texto, o una expresión entre barras */
    ejemploLlega: 'OK, o /^\\+IPD/',
    queLlegaPaso: (n: number) => `Qué tiene que llegar en el paso ${n}`,
    /** Antes del tiempo límite de Esperar que llegue: "hasta 2000 ms" */
    hasta: 'hasta',
    limitePaso: (n: number) => `Tiempo límite del paso ${n}, en milisegundos`,
    /** El botón que agrega un paso */
    paso: 'Paso',
    ayudaLlega:
      '«Esperar que llegue» mira lo que llegó desde el último envío; con límite 0 espera lo que haga falta. Si no llega a tiempo, la secuencia se frena. Mientras espera con límite, lo demás que se manda solo hace fila, para no mezclar las respuestas.',
    vueltas: 'Vueltas',
    cuantasVueltas: 'Cuántas vueltas da',
    sinFin: 'Sin fin',
    ayudaSinFin: 'Da vueltas hasta que la pares',
    problemaVueltas: (maximo: string) => `Entre 1 y ${maximo} vueltas, o Sin fin`,
    guardar: 'Guardar',
    cancelar: 'Cancelar',
    borrar: 'Borrar',
  },

  // ListaPerfiles.vue: los perfiles, con su editor
  listaPerfiles: {
    /** Para el lector de pantalla: la lista */
    perfiles: 'Perfiles',
    /** La lista vacía */
    vacia: 'Guardá cómo hablás con cada placa (velocidad, bits, señales, reset y fin de línea) y volvé a eso con un clic. Cada perfil puede tener sus comandos y sus reglas.',
    unClic: 'Un clic y se aplica.',
    nuevo: 'Nuevo',
    /** El título de un perfil. El detalle: la velocidad y los bits, el reset y el fin de línea */
    usar: (nombre: string, detalle: string) => `Usar ${nombre}: ${detalle}`,
    /** La etiqueta del perfil de la pestaña */
    enUso: 'EN USO',
    ayudaEnUso: 'Es el perfil de esta pestaña',
    enUsoCambiado: 'EN USO, CAMBIADO',
    ayudaEnUsoCambiado: 'Es el perfil de esta pestaña, con algo cambiado desde que se cargó',
    editar: (nombre: string) => `Editar ${nombre}`,
    nombre: 'Nombre',
    ejemplo: 'Por ejemplo: ESP32 del horno',
    /** En el editor de un perfil, lo que tiene guardado */
    guardado: (detalle: string) => `Guardado: ${detalle}`,
    /** En el editor de uno nuevo, lo que se va a guardar */
    seGuarda: (detalle: string) => `Se guarda cómo está todo ahora: ${detalle}`,
    guardar: 'Guardar',
    usarAhora: 'Usar lo de ahora',
    ayudaUsarAhora: 'Reemplaza lo guardado por cómo está todo ahora',
    cancelar: 'Cancelar',
    borrar: 'Borrar',
  },

  // ListaReglas.vue: las reglas, con su editor
  listaReglas: {
    /** Para el lector de pantalla: la lista */
    reglas: 'Reglas',
    /** La lista vacía. Los pedazos de lugar impar (el segundo y el cuarto) van como código */
    vacia: ['Por ejemplo: si llega ', 'error', ', pintalo de rojo; si llega ', 'Guru Meditation Error', ', pausá.'],
    seAplican: 'Se aplican a cada línea.',
    /** Al pie, si hay reglas de otros perfiles, que en esta pestaña no valen */
    seAplicanDeOtros: (n: number, cuantas: string) => `Se aplican a cada línea · ${cuantas} de ${n === 1 ? 'otro perfil' : 'otros perfiles'}`,
    ayudaDeOtros: (n: number, cuantas: string) =>
      n === 1
        ? `${cuantas} es de otro perfil: vale en las pestañas que lo usan`
        : `${cuantas} son de otros perfiles: valen en las pestañas que los usan`,
    nueva: 'Nueva',

    // Cada regla de la lista
    apagarRegla: (patron: string) => `Apagar la regla ${patron}`,
    prenderRegla: (patron: string) => `Prender la regla ${patron}`,
    ayudaPrendida: 'Prendida: tocá para apagarla',
    ayudaApagada: 'Apagada: tocá para prenderla',
    editarRegla: (patron: string) => `Editar la regla ${patron}`,
    /** En lugar del resumen, si el patrón entre barras no es una expresión regular que sirva */
    expresionInvalida: 'la expresión no es válida',
    /** Después del resumen, si la regla es de un perfil: "pinta de rojo · con ESP32 del horno" */
    conPerfil: (perfil: string) => `con ${perfil}`,

    // El editor
    cuandoLlega: 'Cuando llega',
    ejemploPatron: 'error, o /^E \\(\\d+\\)/',
    ayudaPatron: 'Texto, sin importar mayúsculas. Entre barras, una expresión regular.',
    pintar: 'Pintar la línea',
    sinColor: 'Sin color',
    ademas: 'Además',
    pausar: 'Pausar la consola',
    ayudaPausar: 'Deja quieta la consola cuando llega, para leer tranquilo lo que vino',
    /** En qué pestañas vale: Siempre, o Con el perfil… */
    vale: 'Vale',
    ayudaVale: 'Con un perfil, vale solo en las pestañas que lo usan',
    siempre: 'Siempre',
    conElPerfil: (perfil: string) => `Con el perfil ${perfil}`,
    contestar: 'Contestar (vacío: no contesta)',
    formato: 'Formato',
    formatoRespuesta: 'Formato de la respuesta',
    finDeLinea: 'Fin de línea',
    finRespuesta: 'Fin de línea de la respuesta',
    guardar: 'Guardar',
    cancelar: 'Cancelar',
    borrar: 'Borrar',
  },
  // demo/puerto-simulado.ts: lo que escriben las placas simuladas para que lo lea una persona. Lo que
  // imita tal cual a un firmware de verdad (el arranque del ESP32, MicroPython, AT, NMEA, Modbus) queda
  // en el código. Los números van como los escribe un firmware: sin separador de miles y con punto.
  demo: {
    /** Lo que mide el horno dos veces por segundo; el gráfico toma cada nombre:valor */
    medicion: (setpoint: string, temp: string, pwm: string) => `setpoint:${setpoint} temp:${temp} pwm:${pwm}`,
    sinWifi: 'wifi: sin credenciales guardadas, sigo sin red',
    /** Cuando le cambian el setpoint con "setpoint 60" */
    setpoint: (grados: string) => `pid: setpoint = ${grados} °C`,
    /** Un comando que la placa no entiende */
    noConozco: (comando: string) => `consola: no conozco "${comando}"`,
    llegoBreak: (ms: string) => `uart: llegó un break de ${ms} ms`,
    /** "recibir N": la placa espera N bytes y dice cuántos llegaron, para probar el envío de archivos */
    recibir: {
      espero: (n: number) => `recibir: espero ${n} ${n === 1 ? 'byte' : 'bytes'}`,
      llegaron: (n: number, segundos: string, crc: string) =>
        `recibir: ${n === 1 ? 'llegó 1 byte' : `llegaron ${n} bytes`} en ${segundos} s, CRC-32 ${crc}`,
      seCorto: (n: number, faltan: number) =>
        `recibir: se cortó, ${n === 1 ? 'llegó 1 byte' : `llegaron ${n} bytes`} y ${faltan === 1 ? 'falta' : 'faltan'} ${faltan}`,
      nada: 'recibir: no llegó nada',
    },
    /** La placa del modo terminal (?simular=terminal), que reescribe su renglón */
    terminal: {
      /** La barra del arranque, que se reescribe hasta llenarse: "[#####...............]  25" */
      cargando: (barra: string, avance: string) => `Cargando la configuración ${barra} ${avance} %`,
      listo: 'app: listo',
      medicion: (temp: string, pwm: string) => `temp: ${temp} °C  pwm: ${pwm} %`,
      enTemperatura: 'pid: en temperatura',
      calentando: 'pid: calentando',
    },
    /** help() en el REPL de MicroPython (al que se entra con Ctrl+C) */
    ayudaRepl: 'MicroPython simulado: probá 2+3, Ctrl+C o Ctrl+D',
  },

  // lib/ajustes.ts: los comandos y la secuencia de ejemplo, los que aparecen la primera vez
  ajustes: {
    comandos: {
      pruebaAt: 'Prueba AT',
      ayuda: 'Ayuda',
      leerRegistros: 'Leer 10 registros (Modbus)',
    },
    secuencia: {
      nombre: 'Conectar al WiFi (ESP-AT)',
      /** La red y la clave de ejemplo, para cambiarlas por las propias: AT+CWJAP="red","clave" */
      red: 'mi-red',
      clave: 'mi-clave',
    },
  },

  // lib/secuencias.ts: lo que tiene mal una secuencia, y cómo va y cómo termina lo que se manda solo
  secuencias: {
    /** Lo que tiene mal un paso o una secuencia */
    problemas: {
      faltanBytes: 'Faltan los bytes',
      faltaQueMandar: 'Falta qué mandar',
      tiempo: (maximo: string) => `El tiempo va de 1 a ${maximo} ms`,
      faltaQueLlega: 'Falta qué tiene que llegar',
      limite: (maximo: string) => `El límite va de 0 (sin límite) a ${maximo} ms`,
      sinPasos: 'Agregá al menos un paso',
      muchosPasos: (n: number) => `Puede tener hasta ${n} pasos`,
      /** Lo que tiene mal un paso, con su número: después de los dos puntos sigue en minúscula */
      enPaso: (n: number, problema: string) => `Paso ${n}: ${problema.charAt(0).toLowerCase()}${problema.slice(1)}`,
      vueltas: (maximo: string) => `Las vueltas van de 1 a ${maximo}`,
    },
    /** El resumen de una secuencia en la lista, con · entre las partes: "4 pasos · 3 vueltas" */
    resumen: {
      pasos: (n: number) => (n === 1 ? '1 paso' : `${n} pasos`),
      sinFin: 'sin fin',
      /** Solo con más de una */
      vueltas: (cuantas: string) => `${cuantas} vueltas`,
    },
    /** Una secuencia corriendo. Cómo va, con · entre las partes: "paso 2 de 4 · esperando «OK»" */
    corrida: {
      /** El aviso de la consola al empezar */
      empieza: (nombre: string) => `Empieza «${nombre}»`,
      paso: (paso: number, total: number) => `paso ${paso} de ${total}`,
      /** Sin total, da vueltas sin fin */
      vuelta: (vuelta: string, total: string) => (total ? `vuelta ${vuelta} de ${total}` : `vuelta ${vuelta}`),
      esperandoQueLlegue: (patron: string) => `esperando «${patron}»`,
      esperando: (tiempo: string) => `esperando ${tiempo}`,
      /** El aviso de la consola al terminar; las vueltas, solo si dio más de una */
      termino: (nombre: string, tiempo: string, vueltas: string) => `Terminó «${nombre}» (${vueltas ? `${vueltas} vueltas en ` : ''}${tiempo})`,
      /** Dónde estaba cuando se paró o se frenó; la vuelta, solo si da más de una */
      donde: (paso: number, vuelta: string) => (vuelta ? `en el paso ${paso} de la vuelta ${vuelta}` : `en el paso ${paso}`),
      /** La paró alguien, o se cerró el puerto; el motivo puede faltar */
      parada: (nombre: string, donde: string, motivo: string) => `Se paró «${nombre}» ${donde}${motivo ? `: ${motivo}` : ''}`,
      /** Falló un paso */
      frenada: (nombre: string, donde: string, motivo: string) => `«${nombre}» se frenó ${donde}: ${motivo}`,
      /** Por qué falló un paso */
      malEscrito: (error: string) => `está mal escrito (${error})`,
      noLlego: (patron: string, tiempo: string) => `no llegó «${patron}» en ${tiempo}`,
    },
    /** Por qué falló una secuencia o un comando que se repite */
    noSePudoEnviar: 'no se pudo enviar',
    /** Mientras otra secuencia habla con la placa: lo demás que se manda solo va después */
    esperaTurno: 'espera su turno',
    /** Un comando que se manda cada tanto. Cómo va, con · entre las partes: "cada 100 ms · 11 veces" */
    repeticion: {
      /** El aviso de la consola al empezar */
      empieza: (nombre: string, tiempo: string) => `Se manda «${nombre}» cada ${tiempo}`,
      cada: (tiempo: string) => `cada ${tiempo}`,
      veces: (n: number, cuantas: string) => `${cuantas} ${n === 1 ? 'vez' : 'veces'}`,
      /** Las veces que no salió porque el puerto todavía estaba mandando la anterior */
      noSalieron: (n: number, cuantos: string) => `${cuantos} no ${n === 1 ? 'salió' : 'salieron'}`,
      /** El aviso de la consola al pararlo; lo que no salió (`noSalieron`, o '') y el motivo pueden faltar */
      parada: (nombre: string, n: number, cuantas: string, noSalieron: string, motivo: string) =>
        `Se paró «${nombre}» después de ${cuantas} ${n === 1 ? 'vez' : 'veces'}${noSalieron ? `; ${noSalieron} porque el puerto no daba abasto` : ''}${motivo ? ` (${motivo})` : ''}`,
      /** Falló un envío */
      frenada: (nombre: string, n: number, cuantas: string, motivo: string) => `«${nombre}» se frenó después de ${cuantas} ${n === 1 ? 'vez' : 'veces'}: ${motivo}`,
    },
  },
  // monitor.ts: los avisos que escribe en la consola y los errores que se muestran al lado del estado
  monitor: {
    /** Los errores de la línea serie, que no cortan la conexión */
    erroresDeLinea: {
      paridad: 'Error de paridad: revisá que la paridad sea la misma que en la placa',
      trama: 'Error de trama: revisá la velocidad y los bits',
      desborde: 'Se perdieron datos: llegaron más rápido de lo que se podían leer',
      breakRecibido: 'La placa mandó una señal de break',
      /** Otro, con su nombre en Web Serial */
      otro: (nombre: string) => `Error en la línea (${nombre})`,
    },

    // Al pedir y abrir el puerto
    enOtraPestana: 'Ese puerto ya está abierto en otra pestaña del monitor',
    yaAbierto: 'El puerto ya está abierto en esta página',
    usadoPorOtro: 'No se pudo abrir el puerto: puede que lo esté usando otro programa (el IDE de Arduino, otra pestaña)',
    noSeAbrio: (detalle: string) => `No se pudo abrir el puerto (${detalle})`,
    noSePidio: (detalle: string) => `No se pudo pedir el puerto (${detalle})`,
    errorDesconocido: 'error desconocido',
    // Los avisos al abrir: `puerto` es el nombre del adaptador (con sus números USB) y `opciones`, algo como 115200 8N1
    conectado: (puerto: string, opciones: string) => `Conectado a ${puerto} · ${opciones}`,
    reabierto: (puerto: string, opciones: string) => `Reabierto a ${puerto} · ${opciones}`,
    reconectado: (puerto: string, opciones: string) => `Volvió la placa. Reconectado a ${puerto} · ${opciones}`,
    puertoCerrado: 'Puerto cerrado',

    // Señales, reset, break y envíos
    noCambioSenales: 'El adaptador no dejó cambiar DTR o RTS',
    /** `tipo` es el nombre del reset (Arduino, ESP32) */
    reset: (tipo: string) => `Reset (${tipo})`,
    noReseteo: 'El adaptador no dejó mover DTR o RTS para el reset',
    breakDe: (ms: string) => `Break de ${ms} ms`,
    noMandoBreak: 'El adaptador no dejó mandar el break',
    noSeEnvio: (detalle: string) => `No se pudo enviar (${detalle})`,

    // Mandar un archivo
    /** `pedazo` es el tamaño de cada pedazo (1 kB), o null si va línea por línea; `pausa`, la espera entre uno y otro ('' sin pausa) */
    mandandoArchivo: (nombre: string, tamano: string, pedazo: string | null, pausa: string) =>
      `Mandando «${nombre}» (${tamano}) ${pedazo === null ? 'línea por línea' : `en pedazos de ${pedazo}`}${pausa ? `, ${pausa} entre uno y otro` : ''}`,
    /** `n` es la cantidad de bytes y `bytes`, la misma ya escrita */
    archivoListo: (nombre: string, n: number, bytes: string, tiempo: string, velocidad: string, crc: string) =>
      `Listo: «${nombre}», ${bytes} ${n === 1 ? 'byte' : 'bytes'} en ${tiempo} (${velocidad}/s) · CRC-32 ${crc}`,
    /** Se cortó a pedido (sin motivo) o porque pasó algo (`motivo`, uno de `motivos`) */
    archivoCortado: (nombre: string, motivo: string, enviados: string, total: string) =>
      `Se cortó «${nombre}»${motivo ? ` (${motivo})` : ''}: salieron ${enviados} de ${total}`,
    archivoFallo: (nombre: string, motivo: string, enviados: string, total: string) =>
      `No se pudo terminar «${nombre}» (${motivo}): salieron ${enviados} de ${total}`,

    // Si la placa se desenchufa y vuelve. `detalle` es lo que pasó (puerto.seDesconecto, por ejemplo)
    esperandoQueVuelva: (detalle: string) => `${detalle}. Esperando que vuelva…`,
    yaNoSeEspera: 'Ya no se espera a la placa',

    // Reglas. `patron` es lo que busca la regla, como lo escribió el usuario
    pausaPorRegla: (patron: string) => `Pausa por la regla «${patron}»`,
    reglaFrenada: (patron: string, n: number, veces: string) =>
      `La regla «${patron}» se frenó: contestaba más de ${veces} ${n === 1 ? 'vez' : 'veces'} por segundo`,

    /**
     * Por qué se paró lo que se mandaba solo o el archivo. Van en minúscula: entre paréntesis o después de
     * dos puntos, en los avisos de las secuencias y del archivo.
     */
    motivos: {
      seCerroLaPestana: 'se cerró la pestaña',
      seCerroElPuerto: 'se cerró el puerto',
      seEmpezoUnArchivo: 'se empezó a mandar un archivo',
    },

    // Grabar y bajar archivos
    /** La primera línea del archivo que se graba; después van el puerto y las opciones */
    encabezadoGrabacion: (fecha: string) => `Monitor serie · ${fecha}`,
    grabandoEn: (nombre: string) => `Grabando en ${nombre}`,
    dejoDeGrabar: (nombre: string) => `Se dejó de grabar en ${nombre}`,
    // El principio del nombre de los archivos que se bajan (después van la fecha y la hora)
    archivoTexto: 'monitor-serie',
    archivoDatos: 'monitor-serie-datos',
    archivoGrafico: 'monitor-serie-grafico',
  },

  // vista-consola.ts: la consola
  vistaConsola: {
    /** El título de la hora de cada fila */
    ayudaHora: 'Tocá la hora para marcar la línea y volver a ella después',
    /** En hex y en bin, en la columna de la posición de lo que se mandó (no tiene posición) */
    enviado: 'enviado',
  },

  // puerto.ts: los errores al usar el puerto y por qué se perdió
  puerto: {
    enOtraPestana: 'Ese puerto ya está abierto en otra pestaña del monitor',
    noEstaAbierto: 'El puerto no está abierto',
    seDesconecto: 'Se desconectó la placa',
    /** `nombre` es el nombre del error en Web Serial */
    fallaLectura: (nombre: string) => `Falló la lectura (${nombre})`,
    // Cuando el navegador termina la lectura con la placa enchufada
    lecturaCortada: 'El navegador cortó la lectura con la placa enchufada',
    lecturaCortadaFirefox: 'Firefox cortó la lectura con la placa enchufada. Probá con Chrome o Edge',
    /** Firefox en Windows con un adaptador de WCH */
    lecturaCortadaWch:
      'Firefox cortó la lectura con la placa enchufada. Pasa en Windows con algunos drivers de WCH (CH340, CH9102): probá con Chrome o Edge, o actualizá el driver',
  },

  // grabador.ts: grabar en un archivo
  grabador: {
    /** El tipo de archivo, en la ventana para elegir dónde grabar */
    tipoTexto: 'Texto',
    // Los avisos que quedan en el archivo
    seLimpio: 'Se limpió la consola',
    /** `n` es la cantidad de líneas y `cuantas`, la misma ya escrita */
    lineasPerdidas: (n: number, cuantas: string) =>
      n === 1
        ? `(se perdió ${cuantas} línea: llegó más rápido de lo que se grababa)`
        : `(se perdieron ${cuantas} líneas: llegaron más rápido de lo que se grababan)`,
    seCorto: (detalle: string) => `Se cortó la grabación (${detalle})`,
    errorDesconocido: 'error desconocido',
  },

  // archivo.ts: cómo se manda un archivo (el selector de pedazos)
  archivo: {
    // El título de cada tamaño de pedazo
    ayuda64: 'De a 64 bytes: para placas con poco buffer',
    ayuda256: 'De a 256 bytes',
    ayuda1024: 'De a 1024 bytes',
    ayuda4096: 'De a 4096 bytes: lo más rápido',
    porLinea: 'Por línea',
    ayudaPorLinea: 'Cada línea por separado, con su fin de línea (para G-code o archivos de configuración)',
  },
  // lib/modbus.ts: lo que dice cada trama y lo que está mal al armar un pedido
  modbus: {
    /** El nombre de cada función, por su número. En minúscula: va en medio de una frase. */
    funciones: {
      1: 'leer bobinas',
      2: 'leer entradas',
      3: 'leer registros',
      4: 'leer registros de entrada',
      5: 'escribir una bobina',
      6: 'escribir un registro',
      7: 'leer el estado',
      8: 'diagnóstico',
      11: 'contador de eventos',
      12: 'registro de eventos',
      15: 'escribir bobinas',
      16: 'escribir registros',
      17: 'identificarse',
      20: 'leer un archivo',
      21: 'escribir un archivo',
      22: 'escribir con máscara',
      23: 'leer y escribir registros',
      24: 'leer la cola',
    },
    /** Una función que no está en la lista, por su número */
    funcion: (n: string) => `función ${n}`,
    /** Qué quiere decir cada código de error (las excepciones de Modbus) */
    excepciones: {
      1: 'función que no tiene',
      2: 'dirección fuera de rango',
      3: 'valor no válido',
      4: 'falla del esclavo',
      5: 'lo recibió, va a tardar',
      6: 'está ocupado',
      8: 'error de paridad en la memoria',
      10: 'la pasarela no encuentra el camino',
      11: 'el equipo detrás de la pasarela no contesta',
    },
    excepcionDesconocida: 'código que no conozco',
    /** Quién manda la trama o a quién va: un esclavo, o el 0, que es a todos */
    esclavo: (n: string) => `Esclavo ${n}`,
    aTodos: 'A todos',
    /** Lo que dice una trama: «Esclavo 17: leer 3 registros desde 107» */
    trama: (quien: string, que: string) => `${quien}: ${que}`,
    muyCorta: (n: number, cuantos: string) => `Muy corta para ser una trama (${cuantos} ${n === 1 ? 'byte' : 'bytes'})`,
    /** Una respuesta de error: «error 02, dirección fuera de rango (leer bobinas)» */
    excepcion: (codigo: string, cual: string, funcion: string) => `error ${codigo}, ${cual} (${funcion})`,
    funcionDesconocida: (n: string) => `función ${n}, no la conozco`,
    /** Una función conocida, pero la trama no mide lo que tendría que medir */
    noCierra: (funcion: string, n: number, cuantos: string) => `${funcion}, pero con ${cuantos} ${n === 1 ? 'byte' : 'bytes'} no cierra`,
    /** Lo que se agrega a lo que dice una trama con el CRC mal: el que tendría que tener */
    crcMal: (texto: string, esperado: string) => `${texto} · CRC mal, tendría que ser ${esperado}`,
    /**
     * Lo que leen o escriben las funciones: bobinas (01, 05 y 15), entradas (02), registros (03, 06, 16 y 23)
     * y registros de entrada (04). Con n, en singular o en plural según cuántos son; sin n, en plural.
     */
    bobinas: (n?: number): string => (n === 1 ? 'bobina' : 'bobinas'),
    entradas: (n?: number): string => (n === 1 ? 'entrada' : 'entradas'),
    registros: (n?: number): string => (n === 1 ? 'registro' : 'registros'),
    registrosDeEntrada: (n?: number): string => (n === 1 ? 'registro de entrada' : 'registros de entrada'),
    /** Cuántos son: «3 registros» (`cosas` es una de las de arriba, con la misma cantidad) */
    cantidad: (cuantos: string, cosas: string) => `${cuantos} ${cosas}`,
    /** De un registro (o bobina) a otro: «107 a 109» */
    rango: (desde: string, hasta: string) => `${desde} a ${hasta}`,
    /** Pedido de lectura (01 a 04): «leer 3 registros desde 107» */
    leer: (cantidad: string, desde: string) => `leer ${cantidad} desde ${desde}`,
    /** Lo leído, sin saber de dónde (no se vio el pedido): «3 registros: 44609 22098 17216» */
    leido: (cosas: string, valores: string) => `${cosas}: ${valores}`,
    /** Lo leído y de dónde: «registros 107 a 109: 44609 22098 17216» */
    leidoDe: (cosas: string, cuales: string, valores: string) => `${cosas} ${cuales}: ${valores}`,
    /** 05, el pedido o su respuesta: «poner la bobina 5 prendida» */
    ponerBobina: (pedido: boolean, bobina: string, prendida: boolean) =>
      `${pedido ? 'poner' : 'puso'} la bobina ${bobina} ${prendida ? 'prendida' : 'apagada'}`,
    /** 05 con un valor que no es ni FF00 (prendida) ni 0000 (apagada) */
    bobinaQueNoVale: (pedido: boolean, bobina: string, valor: string) => `${pedido ? 'poner' : 'puso'} la bobina ${bobina} con ${valor}, que no vale`,
    /** 06, el pedido o su respuesta: «escribir 3 en el registro 1» */
    escribirRegistro: (pedido: boolean, valor: string, registro: string) => `${pedido ? 'escribir' : 'escribió'} ${valor} en el registro ${registro}`,
    /** 15 y 16, el pedido: «escribir 2 registros desde 1: 10 258» */
    escribir: (cantidad: string, desde: string, valores: string) => `escribir ${cantidad} desde ${desde}: ${valores}`,
    /** 15 y 16, la respuesta: «escribió 2 registros desde 1» */
    escribio: (cantidad: string, desde: string) => `escribió ${cantidad} desde ${desde}`,
    /** 22, el pedido o su respuesta */
    conMascara: (pedido: boolean, registro: string, y: string, o: string) =>
      `${pedido ? 'escribir' : 'escribió'} en el registro ${registro} con máscara Y ${y} y O ${o}`,
    /** 23, el pedido: «leer 6 registros desde 3 y escribir 3 desde 14: 255 255 255» */
    leerYEscribir: (cantidad: string, desde: string, escribe: string, desdeEscribe: string, valores: string) =>
      `leer ${cantidad} desde ${desde} y escribir ${escribe} desde ${desdeEscribe}: ${valores}`,
    /** La respuesta de una función que no se lee en detalle */
    respuesta: (funcion: string) => `${funcion}, respuesta`,
    // Lo que está mal al armar un pedido
    errorEsclavo: 'El esclavo va de 0 (a todos) a 247',
    errorRegistro: 'El registro va de 0 a 65535',
    errorLeer: 'Se pueden leer de 1 a 125 registros',
    errorPasaDelUltimo: 'Se pasa del último registro (65535)',
    errorValor: 'Escribí un valor de -32768 a 65535',
    errorEscribir: 'Se pueden escribir de 1 a 123 registros',
    errorValores: 'Cada valor va de -32768 a 65535',
  },

  // lib/nmea.ts: la tabla de lo que dice el GPS
  nmea: {
    /** La calidad de la posición que dice la GGA (la columna Fix), por su número */
    calidades: {
      0: 'Sin posición',
      1: 'GPS',
      2: 'Diferencial',
      3: 'PPS',
      4: 'RTK',
      5: 'RTK flotante',
      6: 'Estimada',
      7: 'Manual',
      8: 'Simulada',
    },
    /** Si la posición de la RMC ya es válida */
    valida: 'Válida',
    todaviaNo: 'Todavía no',
    /** Con los grados ya escritos: «48,11730° N» */
    latitud: (grados: string, sur: boolean) => `${grados}° ${sur ? 'S' : 'N'}`,
    longitud: (grados: string, oeste: boolean) => `${grados}° ${oeste ? 'O' : 'E'}`,
    /** La fecha que dice la RMC: «23/03/2094» */
    fecha: (dia: string, mes: string, anio: string) => `${dia}/${mes}/${anio}`,
  },

  // lib/tramas.ts: cómo se corta lo que llega
  tramas: {
    /** Los modos de cortar: el nombre en la lista y su ayuda */
    modos: {
      lineas: { texto: 'Líneas', titulo: 'Texto: corta en cada fin de línea (LF, CR LF o CR)' },
      terminal: {
        texto: 'Terminal',
        titulo:
          'Texto como en una terminal: el CR solo vuelve al principio del renglón, así las barras de progreso y los valores que se reescriben quedan en una sola línea',
      },
      silencio: { texto: 'Por silencio', titulo: 'Datos binarios: corta cuando la línea queda callada un rato' },
      largo: { texto: 'Largo fijo', titulo: 'Datos binarios: corta cada tantos bytes' },
      modbus: { texto: 'Modbus RTU', titulo: 'Corta en cada trama, revisa el CRC y dice qué pide o contesta cada una' },
      nmea: { texto: 'NMEA (GPS)', titulo: 'Líneas de un GPS: revisa el checksum, resalta el tipo y muestra la posición' },
    },
    /** La opción de «Leer como» que se suma con Modbus */
    leerModbus: { texto: 'Trama Modbus', titulo: 'Qué pide o contesta cada trama, y si el CRC está bien' },
  },

  // lib/envio.ts: cómo se manda lo escrito
  envio: {
    /** Los fines de línea que se pueden agregar a lo que se manda */
    fines: { nada: 'Nada', lf: 'LF', cr: 'CR', crlf: 'CRLF' },
    /** Cómo se lee lo que se escribe para mandar: el nombre y su ayuda */
    formatos: {
      texto: { texto: 'Texto', titulo: 'Se manda tal cual lo escribís, en UTF-8' },
      escapes: { texto: 'Escapes', titulo: '\\n, \\r, \\t, \\0, \\e y \\xFF se mandan como el byte que nombran; \\\\ para una barra' },
      hex: { texto: 'Hex', titulo: 'Bytes en hexadecimal: 48 6F 6C 61, 486F6C61 o 0x48,0x6F. No se agrega el fin de línea.' },
    },
    // Lo que está mal escrito en hex, con el pedazo tal como se escribió
    noEsHex: (pedazo: string) => `«${pedazo}» no es un número hexadecimal`,
    hexImpar: (pedazo: string) => `«${pedazo}» tiene una cantidad impar de dígitos`,
  },

  // lib/crc.ts
  crc: {
    /** Las sumas de control que se pueden agregar al final de lo que se manda en hex: el nombre y su ayuda */
    sumas: {
      ninguna: { texto: 'Nada', titulo: 'No se agrega nada al final' },
      suma8: { texto: 'Suma', titulo: 'La suma de todos los bytes, quedándose con el byte bajo (1 byte)' },
      xor8: { texto: 'XOR', titulo: 'El XOR de todos los bytes (1 byte)' },
      crc8: { texto: 'CRC-8', titulo: 'CRC-8 con polinomio 07, el de SMBus (1 byte)' },
      'crc8-maxim': { texto: 'CRC-8 Maxim', titulo: 'El CRC-8 de 1-Wire, el de los DS18B20 (1 byte)' },
      'crc16-modbus': { texto: 'CRC-16 Modbus', titulo: 'El de Modbus RTU: 2 bytes, primero el bajo' },
      'crc16-ccitt': { texto: 'CRC-16 CCITT', titulo: 'CCITT-FALSE, que arranca en FFFF: 2 bytes, primero el alto' },
      'crc16-xmodem': { texto: 'CRC-16 XMODEM', titulo: 'El de XMODEM, que arranca en 0000: 2 bytes, primero el alto' },
    },
  },

  // lib/adaptadores.ts: el nombre del puerto, por los números USB del adaptador
  adaptadores: {
    /** Un adaptador USB-serie, por su chip: «USB-serie CH340» */
    usbSerie: (chip: string) => `USB-serie ${chip}`,
    // Las placas conocidas que llevan palabras en el nombre
    esp32Nativo: 'ESP32 por USB nativo',
    picoMicroPython: 'Pico con MicroPython',
    stm32Virtual: 'STM32, puerto virtual',
    /** Uno de un fabricante conocido, sin saber cuál es: «Arduino por USB» */
    porUsb: (fabricante: string) => `${fabricante} por USB`,
    puertoUsb: 'Puerto USB',
    puertoBluetooth: 'Puerto Bluetooth',
    puertoSerie: 'Puerto serie',
  },

  // lib/numeros.ts
  numeros: {
    /** Cómo se leen los bytes en la columna de la derecha de la vista hex: el nombre y su ayuda */
    lecturas: {
      ascii: { texto: 'ASCII', titulo: 'Cada byte como letra; los que no se ven, como un punto' },
      u8: { texto: 'uint8', titulo: 'Cada byte como número de 0 a 255' },
      i8: { texto: 'int8', titulo: 'Cada byte como número de -128 a 127' },
      u16: { texto: 'uint16', titulo: 'De a 2 bytes, de 0 a 65535' },
      i16: { texto: 'int16', titulo: 'De a 2 bytes, de -32768 a 32767' },
      u32: { texto: 'uint32', titulo: 'De a 4 bytes, sin signo' },
      i32: { texto: 'int32', titulo: 'De a 4 bytes, con signo' },
      f32: { texto: 'float32', titulo: 'De a 4 bytes, coma flotante (el float de Arduino)' },
    },
  },

  // lib/reglas.ts
  reglas: {
    /** Los colores con que una regla puede pintar la línea */
    colores: { rojo: 'Rojo', amarillo: 'Amarillo', verde: 'Verde', azul: 'Azul', violeta: 'Violeta', gris: 'Gris' },
    /** Una expresión regular rota, con lo que dice el navegador */
    expresionNoValida: (error: string) => `La expresión no es válida (${error})`,
    faltaPatron: 'Falta lo que tiene que llegar',
    // Lo que hace una regla, para la lista: pinta rojo · pausa · contesta «OK»
    /** Con el nombre del color ya en minúscula */
    pinta: (color: string) => `pinta ${color}`,
    pausa: 'pausa',
    contesta: (respuesta: string) => `contesta «${respuesta}»`,
    nada: 'no hace nada',
  },

  // lib/busqueda.ts
  busqueda: {
    /** Una expresión regular rota, con lo que dice el navegador */
    expresionNoValida: (error: string) => `La expresión no es válida (${error})`,
  },

  // lib/reset.ts: cómo se resetea cada placa, el nombre en la lista y lo que hace
  reset: {
    arduino: { nombre: 'Arduino', detalle: 'Pulso en DTR, como hace el IDE de Arduino' },
    esp32: { nombre: 'ESP32', detalle: 'Pulso en RTS con DTR apagado: reinicia y arranca tu programa' },
  },

  // lib/exportar.ts: el .csv con los números del gráfico
  exportar: {
    /**
     * Lo que separa las columnas del .csv. En castellano, punto y coma: la coma es la decimal, y así lo
     * abre Excel en castellano. Una celda que lo tenga va entre comillas.
     */
    separador: ';',
    /** Los títulos de las dos primeras columnas */
    hora: 'hora',
    segundos: 'segundos',
  },

  // lib/vista-grafico.ts
  vistaGrafico: {
    /** El final del eje del tiempo, a la derecha */
    ahora: 'ahora',
  },
};
