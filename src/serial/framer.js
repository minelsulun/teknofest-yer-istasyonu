// Sync byte'sız binary akışta çerçeveleme + yeniden senkronizasyon.
//
// Protokolde başlık/CRC olmadığından sınır tespiti: ID byte'ı + bilinen uzunluk + sanity denetimi.
// Denetim geçmezse 1 byte kaydırılır (uzunluk kadar atlanmaz!): bozulma sonrası gerçek paket
// sınırı en fazla MAX_PACKET_LEN-1 byte ileridedir, bu yüzden kilitlenme garanti geri gelir.
// UART chunk'ları keyfî bölünüp birleşebilir (LoRa gerçeği) — kısmi paket tamponda bekletilir.

import { PACKETS } from '../protocol/packets.js';
import { decode, violation } from '../protocol/decoder.js';

const MAX_BUF = 4096; // taşarsa en eskiyi at (radyo fırtınasında bellek sınırı)

export class Framer {
  constructor() {
    this.buf = Buffer.alloc(0);
    this.stats = { packets: 0, resyncBytes: 0, droppedBytes: 0, lastViolation: null };
  }

  // chunk: Buffer → kabul edilen çözülmüş paket dizisi (sıralı)
  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    if (this.buf.length > MAX_BUF) {
      this.stats.droppedBytes += this.buf.length - MAX_BUF;
      this.buf = this.buf.subarray(this.buf.length - MAX_BUF);
    }
    const out = [];
    while (this.buf.length > 0) {
      const defn = PACKETS.get(this.buf[0]);
      if (!defn) {
        this.#skip1(null);
        continue;
      }
      if (this.buf.length < defn.length) break; // kısmi paket — sonraki chunk'ı bekle
      const pkt = decode(defn, this.buf);
      const bad = violation(defn, pkt);
      if (bad) {
        this.#skip1(bad);
        continue;
      }
      out.push(pkt);
      this.stats.packets++;
      this.buf = this.buf.subarray(defn.length);
    }
    return out;
  }

  #skip1(reason) {
    this.stats.resyncBytes++;
    if (reason) this.stats.lastViolation = reason;
    this.buf = this.buf.subarray(1);
  }
}
