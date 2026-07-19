// UKB USB CDC debug akışı: LoRa'ya giden binary'nin ASCII HEX dökümü.
// Örnek satır: "P1 HEX (25): 01 1E 74 78 44 ... 00"
// Gerçek LoRa E32 yolu ham binary'dir; bu parser yalnız USB test bağlantısı içindir.
// Bkz. docs/Yer_Istasyonu_LoRa_Telemetri_Spesifikasyonu.md §7.

import { PACKETS } from '../protocol/packets.js';
import { decode, violation } from '../protocol/decoder.js';

const HEX_LINE = /^P([12])\s+HEX\s*\((\d+)\)\s*:\s*((?:[0-9A-Fa-f]{2}[\s]*)+)$/i;
const CDC_MARK = /P[12]\s+HEX\s*\(|===\s*LoRa\s+TX/i;

export function looksLikeCdc(chunk) {
  // Yüksek oranda yazdırılabilir ASCII + tipik UKB işaretleri
  if (!chunk?.length) return false;
  let printable = 0;
  for (let i = 0; i < chunk.length; i++) {
    const b = chunk[i];
    if (b === 0x09 || b === 0x0a || b === 0x0d || (b >= 0x20 && b <= 0x7e)) printable++;
  }
  if (printable / chunk.length < 0.85) return false;
  return CDC_MARK.test(chunk.toString('latin1'));
}

/** Hex satırından Buffer üretir; uzunluk/ID uyuşmazsa null. */
export function hexLineToBuffer(line) {
  const m = line.trim().match(HEX_LINE);
  if (!m) return null;
  const id = Number(m[1]);
  const declaredLen = Number(m[2]);
  const hex = m[3].replace(/\s+/g, '');
  if (hex.length !== declaredLen * 2) return null;
  const buf = Buffer.from(hex, 'hex');
  if (buf.length !== declaredLen || buf[0] !== id) return null;
  const defn = PACKETS.get(id);
  if (!defn || defn.length !== declaredLen) return null;
  return buf;
}

export class CdcHexParser {
  constructor() {
    this.lineBuf = '';
    this.stats = { packets: 0, resyncBytes: 0, droppedBytes: 0, lastViolation: null, lines: 0 };
  }

  push(chunk) {
    this.lineBuf += chunk.toString('utf8');
    // bellek sınırı
    if (this.lineBuf.length > 16384) {
      this.stats.droppedBytes += this.lineBuf.length - 8192;
      this.lineBuf = this.lineBuf.slice(-8192);
    }
    const out = [];
    let nl;
    while ((nl = this.lineBuf.indexOf('\n')) >= 0) {
      let line = this.lineBuf.slice(0, nl);
      this.lineBuf = this.lineBuf.slice(nl + 1);
      if (line.endsWith('\r')) line = line.slice(0, -1);
      this.stats.lines++;
      const buf = hexLineToBuffer(line);
      if (!buf) continue;
      const defn = PACKETS.get(buf[0]);
      const pkt = decode(defn, buf);
      const bad = violation(defn, pkt);
      if (bad) {
        this.stats.resyncBytes++;
        this.stats.lastViolation = bad;
        continue;
      }
      pkt._rawHex = buf.toString('hex'); // SERİPORT monitörü için ham byte
      this.stats.packets++;
      out.push(pkt);
    }
    return out;
  }
}
