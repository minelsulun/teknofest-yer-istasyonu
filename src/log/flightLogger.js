// Oturum kayıtları: logs/<oturum>/
//   raw-<kaynak>.bin       — ham byte akışı (çerçeveleme ÖNCESİ) → birebir replay kaynağı
//   raw-<kaynak>.idx.jsonl — her chunk için {t, len}: replay'de zamanlama buradan
//   telemetry.jsonl        — çözülmüş paketler
//   events.jsonl           — fazlar, hatalar, port olayları
// Yazımlar tamponlanır, flushMs'te bir diske iner (paket başına I/O yok).

import { createWriteStream, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export class FlightLogger {
  constructor(baseDir, { flushMs = 1000, onError = () => {} } = {}) {
    const d = new Date();
    const name = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-` +
      `${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
    this.dir = join(baseDir, name);
    mkdirSync(this.dir, { recursive: true });
    this.onError = onError;
    this.raw = {};      // source → {stream, idxLines, chunks}
    this.telLines = [];
    this.evLines = [];
    this.telStream = this.#stream('telemetry.jsonl');
    this.evStream = this.#stream('events.jsonl');
    this.timer = setInterval(() => this.flush(), flushMs);
    this.timer.unref();
  }

  #stream(file) {
    const s = createWriteStream(join(this.dir, file), { flags: 'a' });
    s.on('error', (e) => this.onError(e));
    return s;
  }

  #rawFor(source) {
    if (!this.raw[source]) {
      this.raw[source] = {
        bin: this.#stream(`raw-${source}.bin`),
        idx: this.#stream(`raw-${source}.idx.jsonl`),
        chunks: [],
        idxLines: [],
      };
    }
    return this.raw[source];
  }

  rawChunk(source, buf, tMono) {
    const r = this.#rawFor(source);
    r.chunks.push(buf);
    r.idxLines.push(JSON.stringify({ t: Math.round(tMono), len: buf.length }) + '\n');
  }

  telemetry(source, pkt, tMono) {
    this.telLines.push(JSON.stringify({ t: Math.round(tMono), src: source, ...pkt }) + '\n');
  }

  event(ev, tMono) {
    this.evLines.push(JSON.stringify({ t: Math.round(tMono), ...ev }) + '\n');
  }

  flush() {
    try {
      for (const r of Object.values(this.raw)) {
        if (r.chunks.length) { r.bin.write(Buffer.concat(r.chunks)); r.chunks = []; }
        if (r.idxLines.length) { r.idx.write(r.idxLines.join('')); r.idxLines = []; }
      }
      if (this.telLines.length) { this.telStream.write(this.telLines.join('')); this.telLines = []; }
      if (this.evLines.length) { this.evStream.write(this.evLines.join('')); this.evLines = []; }
    } catch (e) {
      this.onError(e);
    }
  }

  close() {
    clearInterval(this.timer);
    this.flush();
    for (const r of Object.values(this.raw)) { r.bin.end(); r.idx.end(); }
    this.telStream.end();
    this.evStream.end();
  }
}
