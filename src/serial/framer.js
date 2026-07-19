// Sync byte'sız binary akışta çerçeveleme + yeniden senkronizasyon.
//
// Protokolde başlık/CRC olmadığından sınır tespiti: ID byte'ı + bilinen uzunluk + sanity denetimi.
// Denetim geçmezse 1 byte kaydırılır (uzunluk kadar atlanmaz!): bozulma sonrası gerçek paket
// sınırı en fazla MAX_PACKET_LEN-1 byte ileridedir, bu yüzden kilitlenme garanti geri gelir.
// UART chunk'ları keyfî bölünüp birleşebilir (LoRa gerçeği) — kısmi paket tamponda bekletilir.
//
// UKB USB CDC debug (metin + "P1 HEX (25): …") otomatik algılanır → CdcHexParser'a geçer.
// LoRa E32 transparent UART her zaman ham binary kalır.

import { PACKETS } from '../protocol/packets.js';
import { decode, violation } from '../protocol/decoder.js';
import { CdcHexParser, looksLikeCdc } from './cdcHexParser.js';

const MAX_BUF = 4096;
const PEEK_MAX = 2048;

export class Framer {
  constructor() {
    this.buf = Buffer.alloc(0);
    this.peek = Buffer.alloc(0); // CDC işaretini yakalamak için kısa pencere
    this.stats = { packets: 0, resyncBytes: 0, droppedBytes: 0, lastViolation: null, mode: 'binary' };
    this.cdc = null;
  }

  // chunk: Buffer → kabul edilen çözülmüş paket dizisi (sıralı)
  push(chunk) {
    if (!chunk?.length) return [];

    if (this.cdc) {
      const out = this.cdc.push(chunk);
      this.#syncCdcStats();
      return out;
    }

    // CDC işaretini kaçırmamak için son baytları tut; algılanınca tüm pencereyi yeniden besle
    this.peek = this.peek.length ? Buffer.concat([this.peek, chunk]) : Buffer.from(chunk);
    if (this.peek.length > PEEK_MAX) this.peek = this.peek.subarray(this.peek.length - PEEK_MAX);

    if (looksLikeCdc(this.peek)) {
      this.cdc = new CdcHexParser();
      this.stats.mode = 'cdc-hex';
      this.buf = Buffer.alloc(0);
      const out = this.cdc.push(this.peek);
      this.peek = Buffer.alloc(0);
      this.#syncCdcStats();
      return out;
    }

    // Birkaç başarılı binary paketten sonra peek'i bırak (LoRa yolu)
    const out = this.#pushBinary(chunk);
    if (this.stats.packets >= 3) this.peek = Buffer.alloc(0);
    return out;
  }

  #syncCdcStats() {
    this.stats.packets = this.cdc.stats.packets;
    this.stats.resyncBytes = this.cdc.stats.resyncBytes;
    this.stats.droppedBytes = this.cdc.stats.droppedBytes;
    this.stats.lastViolation = this.cdc.stats.lastViolation;
  }

  #pushBinary(chunk) {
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
      if (this.buf.length < defn.length) break;
      const pkt = decode(defn, this.buf);
      const bad = violation(defn, pkt);
      if (bad) {
        this.#skip1(bad);
        continue;
      }
      pkt._rawHex = this.buf.subarray(0, defn.length).toString('hex'); // SERİPORT monitörü için ham byte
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
