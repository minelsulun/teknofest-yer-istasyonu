// Sync byte'sız binary akışta çerçeveleme + yeniden senkronizasyon (v1.1: P1=26 B).
//
// Opsiyonel E22/E220: payload ardına 1 bayt RSSI (config.serial.rssiAppend).
// Metin akışı (Pico print) → CdcHexParser.

import { PACKETS } from '../protocol/packets.js';
import { decode, violation } from '../protocol/decoder.js';
import { CdcHexParser, looksLikeCdc, enrichGyPacket } from './cdcHexParser.js';

const MAX_BUF = 4096;
const PEEK_MAX = 2048;

export class Framer {
  /**
   * @param {{ rssiAppend?: boolean }} [opts]
   *   rssiAppend: E22 RSSI enable — paket sonrası 1 bayt RSSI (pkt._rssi)
   */
  constructor(opts = {}) {
    this.rssiAppend = !!opts.rssiAppend;
    this.buf = Buffer.alloc(0);
    this.peek = Buffer.alloc(0);
    this.stats = { packets: 0, resyncBytes: 0, droppedBytes: 0, lastViolation: null, mode: 'binary' };
    this.cdc = null;
  }

  push(chunk) {
    if (!chunk?.length) return [];

    if (this.cdc) {
      const out = this.cdc.push(chunk);
      this.#syncCdcStats();
      return out;
    }

    this.peek = this.peek.length ? Buffer.concat([this.peek, chunk]) : Buffer.from(chunk);
    if (this.peek.length > PEEK_MAX) this.peek = this.peek.subarray(this.peek.length - PEEK_MAX);

    if (looksLikeCdc(this.peek)) {
      this.cdc = new CdcHexParser();
      this.stats.mode = 'text';
      this.buf = Buffer.alloc(0);
      const out = this.cdc.push(this.peek);
      this.peek = Buffer.alloc(0);
      this.#syncCdcStats();
      return out;
    }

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
      const need = defn.length + (this.rssiAppend ? 1 : 0);
      if (this.buf.length < need) break;
      const pkt = decode(defn, this.buf);
      const bad = violation(defn, pkt);
      if (bad) {
        this.#skip1(bad);
        continue;
      }
      if (this.rssiAppend) {
        pkt._rssi = this.buf[defn.length];
      }
      if (pkt._id === 3) enrichGyPacket(pkt);
      else if (pkt._id === 1 || pkt._id === 2) pkt._route = 'rocket';
      out.push(pkt);
      this.stats.packets++;
      this.buf = this.buf.subarray(need);
    }
    return out;
  }

  #skip1(reason) {
    this.stats.resyncBytes++;
    if (reason) this.stats.lastViolation = reason;
    this.buf = this.buf.subarray(1);
  }
}
