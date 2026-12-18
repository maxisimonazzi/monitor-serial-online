<div align="center">
  <h1>Serial Monitor</h1>

  [![Status](https://img.shields.io/badge/Status-In_Development-orange?style=for-the-badge)]()
  [![Astro](https://img.shields.io/badge/_-Astro-BC52EE.svg?style=for-the-badge&logo=astro&logoColor=white)](https://astro.build/)
  [![Vue.js](https://img.shields.io/badge/_-Vue.js_3-4FC08D.svg?style=for-the-badge&logo=vuedotjs&logoColor=white)](https://vuejs.org/)
  [![TypeScript](https://img.shields.io/badge/_-TypeScript-3178C6.svg?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
  [![Web Serial](https://img.shields.io/badge/_-Web_Serial-005C84.svg?style=for-the-badge&logo=usb&logoColor=white)](https://developer.mozilla.org/en-US/docs/Web/API/Web_Serial_API)
  [![Docker](https://img.shields.io/badge/_-Docker-2496ED.svg?style=for-the-badge&logo=docker&logoColor=white)](https://www.docker.com/)
  [![nginx](https://img.shields.io/badge/_-nginx-009639.svg?style=for-the-badge&logo=nginx&logoColor=white)](https://nginx.org/)
  [![License](https://img.shields.io/badge/-MIT_LICENSE-yellow.svg?style=for-the-badge)](LICENSE)
</div>

<p align="center"><a href="README.md">Español</a> · English</p>

A serial monitor and terminal that runs in the browser. It connects over USB to a board (Arduino, ESP32, Raspberry Pi Pico) or to any USB-to-serial adapter, shows what comes in and sends it text, bytes or files. It uses the Web Serial API, so there is nothing to install and the data never leaves your computer.

It is made for working with microcontrollers. It keeps up at 921600 baud without stalling, understands binary frames, Modbus RTU and NMEA, handles several ports at once and installs as an app that works offline.

## What it does

| | What it is for |
|---|---|
| **Console** | Shows what comes in as text, hex, binary or as a chart of the numbers, with the time of each line. It follows ANSI colors and the terminal backspace, and in Terminal mode a CR rewrites the line, as progress bars do. It keeps up to a million lines without slowing down. |
| **Search** | Searches for text or a regular expression in everything received and can show only the matching lines. Important lines get a bookmark with a click, and you can jump to a time. |
| **Sending** | Text, text with escapes (`\r`, `\n`, `\xFF`) or hex bytes, with the line ending you choose and a history. In hex it appends the checksum (CRC-16, CRC-8, sum or XOR). In Keys mode each key goes out as you press it, for a REPL or a menu. |
| **Automation** | Saved commands that go out with a click or repeat every so many milliseconds, sequences that send and wait for a reply, and rules that color the line, pause the console or reply to the board when a text or a regular expression arrives. |
| **Protocols** | Splits what comes in by idle gap or by fixed length and reads the bytes as integers or float32. It decodes Modbus RTU and builds requests with their CRC. For NMEA it checks the checksum and shows the GPS time, position and speed. |
| **Ports and boards** | Up to 6 ports at once, each in its own tab. DTR, RTS and break by hand, one-click Arduino and ESP32 reset, profiles with each board’s settings, and auto-reconnect when the board restarts or is plugged back in. |
| **Files** | Exports to `.txt` with the time of each line (also all ports together, sorted by time), records to a file as data arrives, downloads the chart as CSV or PNG and sends files in chunks, with their CRC-32. |
| **App** | Installs from the browser and works offline. It comes in English and Spanish and opens in your browser’s language. On small screens the console rearranges itself, and on touch screens Keys mode adds Esc, Tab and the arrow keys. |

## How to use it

Open https://monitorserial.maxisimonazzi.com.ar/en/ in a browser with Web Serial, such as Chrome or Edge on a computer. Click **Connect** and pick your board’s port from the list the browser shows. The language switch is at the top right.

To try it without a board there is the demo, https://monitorserial.maxisimonazzi.com.ar/en/?simular, which swaps the serial port for simulated boards and also works in browsers without Web Serial.

To run it on your computer you need [Node.js](https://nodejs.org/) 22.18 or newer:

```bash
npm install
npm run dev
```

- **Without a board:** add `?simular` to the address, as in `http://localhost:4321/en/?simular`, and the port is replaced by simulated boards. The first one is an ESP32 that controls an oven and answers a few commands; with `?simular=modbus` a Modbus RTU slave comes first, with `?simular=gps` a GPS, with `?simular=binario` a sensor that sends binary frames and with `?simular=terminal` a board that rewrites its line with CR. They are all plugged in at once, to try several ports. With `?simular=rapido` it sends about 90 kB/s, to test the load. What you change in the demo is saved apart from your usual settings.
- **Languages:** the texts live in `src/idiomas/`, one file per language. To add one, copy `en.ts` with the new language code, translate its texts and add it to `IDIOMAS` in `src/idiomas/index.ts`. Its page (`/code/`) is built on its own.
- **To publish it:** `npm run build` leaves the static site in `dist/`. With `BASE_PATH=/folder` it is built for a subfolder.
- **With Docker:** copy `.env.example` to `.env` and run `docker compose up -d --build`. The site is served by nginx at `http://127.0.0.1:8084`. Outside `localhost` Web Serial needs HTTPS, so to use it from another machine you need an HTTPS proxy in front.

## Tests

From the root of the repository:

```bash
npm test
```

It runs the core tests with Node’s `node --test`, with no dependencies. They check the checksums against the values in their specifications and test Modbus RTU, NMEA, splitting into lines and frames, the terminal escapes, sending in hex, what gets exported and what the monitor does when reading stops, with a fake port. They don’t touch the browser or a real port: what you see on screen is tested with the simulated board.

## Credits

- [Astro](https://astro.build/) builds the site and [Vue](https://vuejs.org/) runs the interface. Both are MIT licensed.
- The [Archivo](https://github.com/Omnibus-Type/Archivo) and [Martian Mono](https://github.com/evilmartians/mono) typefaces are licensed under the SIL Open Font License 1.1. They are in `src/fuentes/`, each with its license text.

## License

MIT. See [LICENSE](LICENSE).
