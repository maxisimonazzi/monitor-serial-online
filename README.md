<div align="center">
  <h1>Monitor serie</h1>

  [![Estado](https://img.shields.io/badge/Estado-En_Desarrollo-orange?style=for-the-badge)]()
  [![Astro](https://img.shields.io/badge/_-Astro-BC52EE.svg?style=for-the-badge&logo=astro&logoColor=white)](https://astro.build/)
  [![Vue.js](https://img.shields.io/badge/_-Vue.js_3-4FC08D.svg?style=for-the-badge&logo=vuedotjs&logoColor=white)](https://vuejs.org/)
  [![TypeScript](https://img.shields.io/badge/_-TypeScript-3178C6.svg?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
  [![Web Serial](https://img.shields.io/badge/_-Web_Serial-005C84.svg?style=for-the-badge&logo=usb&logoColor=white)](https://developer.mozilla.org/en-US/docs/Web/API/Web_Serial_API)
  [![Docker](https://img.shields.io/badge/_-Docker-2496ED.svg?style=for-the-badge&logo=docker&logoColor=white)](https://www.docker.com/)
  [![nginx](https://img.shields.io/badge/_-nginx-009639.svg?style=for-the-badge&logo=nginx&logoColor=white)](https://nginx.org/)
  [![License](https://img.shields.io/badge/-MIT_LICENSE-yellow.svg?style=for-the-badge)](LICENSE)
</div>

<p align="center">Español · <a href="README.en.md">English</a></p>

Monitor y terminal serie que corre en el navegador. Se conecta por USB a una placa (Arduino, ESP32, Raspberry Pi Pico) o a cualquier adaptador USB-serie, muestra lo que llega y le manda texto, bytes o archivos. Usa la API Web Serial: no hay que instalar nada y los datos no salen de la computadora.

Está pensado para trabajar con microcontroladores: sigue el ritmo a 921600 baudios sin trabarse, entiende tramas binarias, Modbus RTU y NMEA, maneja varios puertos a la vez y se instala como app para usarlo sin internet.

## Qué hace

| | Para qué sirve |
|---|---|
| **Consola** | Muestra lo que llega en texto, hex, binario o como gráfico de los números, con la hora de cada línea. Respeta los colores ANSI y el retroceso de la terminal, y en modo Terminal el CR reescribe el renglón, como en las barras de progreso. Guarda hasta un millón de líneas sin trabarse. |
| **Búsqueda** | Busca un texto o una expresión regular en todo lo recibido y puede dejar solo las líneas que coinciden. Las líneas importantes se marcan con un clic, y se puede saltar a una hora. |
| **Envío** | Texto, texto con escapes (`\r`, `\n`, `\xFF`) o bytes en hex, con fin de línea a elección e historial. En hex agrega la suma de control al final (CRC-16, CRC-8, suma o XOR). En modo Teclas cada tecla sale en el momento, para un REPL o un menú. |
| **Automatización** | Comandos guardados que salen con un clic o se repiten cada tantos milisegundos, secuencias que mandan y esperan respuesta, y reglas que pintan la línea, pausan la consola o le contestan a la placa cuando llega un texto o una expresión regular. |
| **Protocolos** | Corta lo que llega por silencio o por largo fijo y lee los bytes como enteros o float32. Decodifica Modbus RTU y arma los pedidos con su CRC. En NMEA revisa el checksum y muestra la hora, la posición y la velocidad del GPS. |
| **Puertos y placas** | Hasta 6 puertos a la vez, cada uno en su pestaña. DTR, RTS y break a mano, reset de Arduino y ESP32 de un clic, perfiles con la configuración de cada placa y reconexión sola cuando la placa se reinicia o se vuelve a enchufar. |
| **Archivos** | Exporta a `.txt` con la hora de cada línea (también todos los puertos juntos, ordenados por hora), graba en un archivo mientras llega, baja el gráfico en CSV o PNG y manda archivos en pedazos, con su CRC-32. |
| **App** | Se instala desde el navegador y anda sin internet. Está en castellano y en inglés, y abre en el idioma del navegador. En pantallas chicas la consola se reacomoda, y en las táctiles el modo Teclas suma Esc, Tab y las flechas. |

## Cómo usarlo

Abrí https://monitorserial.maxisimonazzi.com.ar en un navegador con Web Serial, como Chrome o Edge en la computadora. Tocá **Conectar** y elegí el puerto de la placa en la lista que muestra el navegador. La versión en inglés está en https://monitorserial.maxisimonazzi.com.ar/en/, y el idioma se cambia arriba a la derecha.

Para probarlo sin placa está la demo, https://monitorserial.maxisimonazzi.com.ar/?simular, que cambia el puerto serie por placas simuladas y anda también en navegadores sin Web Serial.

Para correrlo en tu computadora hace falta [Node.js](https://nodejs.org/) 22.18 o más nuevo:

```bash
npm install
npm run dev
```

- **Sin placa:** con `?simular` en la dirección, como `http://localhost:4321/?simular`, el puerto se cambia por placas simuladas. La primera es un ESP32 que controla un horno y contesta algunos comandos; con `?simular=modbus` va primero un esclavo Modbus RTU, con `?simular=gps` un GPS, con `?simular=binario` un sensor que manda tramas binarias y con `?simular=terminal` una placa que reescribe el renglón con CR. Todas quedan enchufadas a la vez, para probar varios puertos. Con `?simular=rapido` manda unos 90 kB/s, para probar la carga. Lo que se cambia en la demo se guarda aparte de los ajustes de siempre.
- **Idiomas:** los textos están en `src/idiomas/`, un archivo por idioma. Para sumar uno se copia `en.ts` con el código del idioma, se traducen sus textos y se lo agrega en `IDIOMAS`, en `src/idiomas/index.ts`. Su página (`/código/`) se arma sola.
- **Para publicarlo:** `npm run build` deja el sitio estático en `dist/`. Con `BASE_PATH=/carpeta` se compila para una subcarpeta.
- **Con Docker:** copiá `.env.example` a `.env` y corré `docker compose up -d --build`. El sitio queda en `http://127.0.0.1:8084`, servido por nginx. Fuera de `localhost` Web Serial pide HTTPS, así que para usarlo desde otra máquina hace falta un proxy con HTTPS adelante.

## Pruebas

Desde la raíz del repositorio:

```bash
npm test
```

Corre las pruebas del núcleo con el `node --test` de Node, sin dependencias. Comparan las sumas de control con los valores de sus especificaciones y revisan Modbus RTU, NMEA, el corte en líneas y en tramas, los escapes de la terminal, el envío en hex, lo que se exporta y qué hace el monitor cuando se corta la lectura, con un puerto de mentira. No tocan el navegador ni un puerto de verdad: lo que se ve en pantalla se prueba con la placa simulada.

## Atribuciones

- [Astro](https://astro.build/) arma el sitio y [Vue](https://vuejs.org/) maneja la interfaz. Los dos tienen licencia MIT.
- Las tipografías [Archivo](https://github.com/Omnibus-Type/Archivo) y [Martian Mono](https://github.com/evilmartians/mono) tienen licencia SIL Open Font 1.1. Van en `src/fuentes/`, cada una con el texto de su licencia.

## Licencia

MIT. Ver [LICENSE](LICENSE).
