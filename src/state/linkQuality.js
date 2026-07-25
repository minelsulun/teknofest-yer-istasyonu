// P1 packet_seq sürekliliğinden link / çekim kalitesi (%).
// Bkz. docs/Yer_Istasyonu_LoRa_Paket_v1.1_Sinyal_Kalitesi.md §5
// Pico alıcı da aynı hesabı yapıp metin satırında Link=% basabilir; orada hazır değer kullanılır.

import { linkQualityLabel } from '../protocol/packets.js';

export class LinkQuality {
  constructor() {
    this.lastSeq = null;
    this.rxOk = 0;
    this.rxLost = 0;
    this.lastGap = 0;
    this.pct = null;
    this.rssiDbm = null;
    this.rssiRaw = null;
  }

  /** Binary veya Seq= içeren P1: yer tarafında hesapla */
  noteSeq(seq) {
    seq = seq & 0xff;
    if (this.lastSeq === null) {
      this.lastSeq = seq;
      this.rxOk = 1;
      this.lastGap = 0;
      this.pct = 100;
      return this.snapshot();
    }
    const expected = (this.lastSeq + 1) & 0xff;
    const gap = (seq - expected) & 0xff;
    if (gap) this.rxLost += gap;
    this.rxOk += 1;
    this.lastSeq = seq;
    this.lastGap = gap;
    const total = this.rxOk + this.rxLost;
    this.pct = total ? Math.floor((100 * this.rxOk) / total) : 100;
    return this.snapshot();
  }

  /** Pico metin satırından hazır Link=% / lost_gap / RSSI */
  applyFromText({ pct, gap, rssiRaw, rssiDbm, seq } = {}) {
    if (seq != null) this.lastSeq = seq & 0xff;
    if (pct != null) this.pct = Math.max(0, Math.min(100, Math.round(pct)));
    if (gap != null) this.lastGap = gap;
    if (rssiRaw != null) {
      this.rssiRaw = rssiRaw;
      this.rssiDbm = rssiDbm ?? -(256 - (rssiRaw & 0xff));
    }
    return this.snapshot();
  }

  setRssi(rssiByte) {
    if (rssiByte == null) return;
    this.rssiRaw = rssiByte & 0xff;
    this.rssiDbm = -(256 - this.rssiRaw);
  }

  snapshot() {
    return {
      pct: this.pct,
      label: this.pct == null ? null : linkQualityLabel(this.pct),
      lastSeq: this.lastSeq,
      lostGap: this.lastGap,
      rxOk: this.rxOk,
      rxLost: this.rxLost,
      rssiDbm: this.rssiDbm,
      rssiRaw: this.rssiRaw,
    };
  }
}
