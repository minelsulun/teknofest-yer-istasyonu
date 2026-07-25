// Metin seri akışları (Pico alıcı / UKB USB CDC):
//   1) HEX:  "P1 HEX (26): 01 … seq"
//   2) Alan: receiver-code.py v1.1 satırları (Seq, Link%, lost_gap, opsiyonel RSSI)
// Gerçek LoRa E32 transparent UART ham binary'dir (P1=26, P2=14).

import { PACKETS, RECOVERY_LABELS, rssiByteToDbm } from '../protocol/packets.js';
import { decode, violation } from '../protocol/decoder.js';

const HEX_LINE = /^P([12])\s+HEX\s*\((\d+)\)\s*:\s*((?:[0-9A-Fa-f]{2}[\s]*)+)$/i;

// v1.1 Pico: ... Bits=0x0000 Seq=3 Link=100% (Iyi) lost_gap=0 [RSSI=…]
const P1_TEXT = /^P1\s+P=(-?\d+(?:\.\d+)?)hPa\s+Alt=(-?\d+(?:\.\d+)?)m\s+Pitch=(-?\d+(?:\.\d+)?)\s+Roll=(-?\d+(?:\.\d+)?)\s+Yaw=(-?\d+(?:\.\d+)?)(?:\s+RAngle=(\d+))?\s+Rec=(\d+)(?:\([^)]*\))?\s+Bits=0x([0-9A-Fa-f]+)(?:\s+Seq=(\d+))?(?:\s+Link=(\d+)%\s*\(([^)]*)\))?(?:\s+lost_gap=(\d+))?(?:\s+RSSI=(\d+)(?:\s*\(~?(-?\d+)\s*dBm\))?)?\s*$/i;

const P2_TEXT = /^P2\s+Lat=(-?\d+(?:\.\d+)?)\s+Lon=(-?\d+(?:\.\d+)?)\s+Spd=(-?\d+(?:\.\d+)?)km\/h\s+Sats=(\d+)\s+HDOP=(-?\d+(?:\.\d+)?)\s+Fix=(\d+)(?:\s+RSSI=(\d+)(?:\s*\(~?(-?\d+)\s*dBm\))?)?\s*$/i;

const TEXT_MARK = /P[12]\s+HEX\s*\(|===\s*LoRa\s+TX|^P1\s+P=|^P2\s+Lat=/im;

const REC_SHORT = { 0: 'yok', 2: 'drogue', 3: 'ana', 4: 'ikisi' };

export function looksLikeCdc(chunk) {
  if (!chunk?.length) return false;
  let printable = 0;
  for (let i = 0; i < chunk.length; i++) {
    const b = chunk[i];
    if (b === 0x09 || b === 0x0a || b === 0x0d || (b >= 0x20 && b <= 0x7e)) printable++;
  }
  if (printable / chunk.length < 0.85) return false;
  return TEXT_MARK.test(chunk.toString('latin1'));
}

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

/** Pico / CDC alan satırı → paket (+ opsiyonel _link meta) */
export function parseTextPacketLine(line) {
  const s = line.trim();
  let m = s.match(P1_TEXT);
  if (m) {
    const pkt = {
      _id: 1,
      _name: 'telemetry',
      pressure: Number(m[1]),
      altitude: Number(m[2]),
      pitch: Number(m[3]),
      roll: Number(m[4]),
      yaw: Number(m[5]),
      rocketAngle: m[6] !== undefined ? Number(m[6]) : 0,
      recovery: Number(m[7]),
      statusBits: parseInt(m[8], 16),
      packetSeq: m[9] !== undefined ? Number(m[9]) : 0,
    };
    const link = {};
    if (m[9] !== undefined) link.seq = Number(m[9]);
    if (m[10] !== undefined) link.pct = Number(m[10]);
    if (m[12] !== undefined) link.gap = Number(m[12]);
    if (m[13] !== undefined) {
      link.rssiRaw = Number(m[13]);
      link.rssiDbm = m[14] !== undefined ? Number(m[14]) : rssiByteToDbm(link.rssiRaw);
    }
    if (Object.keys(link).length) pkt._link = link;
    return pkt;
  }
  m = s.match(P2_TEXT);
  if (m) {
    const pkt = {
      _id: 2,
      _name: 'gps',
      lat: Number(m[1]),
      lon: Number(m[2]),
      speedKmh: Number(m[3]),
      satellites: Number(m[4]),
      hdop: Number(m[5]),
      gpsFix: Number(m[6]),
    };
    if (m[7] !== undefined) {
      const rssiRaw = Number(m[7]);
      pkt._link = {
        rssiRaw,
        rssiDbm: m[8] !== undefined ? Number(m[8]) : rssiByteToDbm(rssiRaw),
      };
    }
    return pkt;
  }
  return null;
}

function accept(pkt) {
  const defn = PACKETS.get(pkt._id);
  if (!defn) return null;
  // _link meta violation dışı
  const { _link, ...fields } = pkt;
  const bad = violation(defn, { ...fields, _id: pkt._id, _name: pkt._name });
  if (bad) return { bad };
  return { pkt };
}

export class CdcHexParser {
  constructor() {
    this.lineBuf = '';
    this.stats = { packets: 0, resyncBytes: 0, droppedBytes: 0, lastViolation: null, lines: 0 };
  }

  push(chunk) {
    this.lineBuf += chunk.toString('utf8');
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

      const hexBuf = hexLineToBuffer(line);
      if (hexBuf) {
        const defn = PACKETS.get(hexBuf[0]);
        const pkt = decode(defn, hexBuf);
        const bad = violation(defn, pkt);
        if (bad) {
          this.stats.resyncBytes++;
          this.stats.lastViolation = bad;
          continue;
        }
        this.stats.packets++;
        out.push(pkt);
        continue;
      }

      const textPkt = parseTextPacketLine(line);
      if (textPkt) {
        const r = accept(textPkt);
        if (r.bad) {
          this.stats.resyncBytes++;
          this.stats.lastViolation = r.bad;
          continue;
        }
        this.stats.packets++;
        out.push(r.pkt);
      }
    }
    return out;
  }
}

/** Terminal basımı — Pico receiver-code.py ile uyumlu v1.1 */
export function formatWireTextLine(pkt, link = null) {
  if (pkt._id === 1) {
    const rec = REC_SHORT[pkt.recovery] ?? RECOVERY_LABELS[pkt.recovery] ?? String(pkt.recovery);
    let line = `P1 P=${pkt.pressure.toFixed(2)}hPa Alt=${pkt.altitude.toFixed(2)}m ` +
      `Pitch=${pkt.pitch.toFixed(2)} Roll=${pkt.roll.toFixed(2)} Yaw=${pkt.yaw.toFixed(2)} ` +
      `RAngle=${pkt.rocketAngle} Rec=${pkt.recovery}(${rec}) Bits=0x${pkt.statusBits.toString(16).padStart(4, '0')} ` +
      `Seq=${pkt.packetSeq ?? 0}`;
    if (link?.pct != null) {
      line += ` Link=${link.pct}% (${link.label ?? ''}) lost_gap=${link.lostGap ?? 0}`;
    }
    if (link?.rssiRaw != null) {
      line += ` RSSI=${link.rssiRaw} (~${link.rssiDbm} dBm)`;
    }
    return line;
  }
  if (pkt._id === 2) {
    let line = `P2 Lat=${pkt.lat.toFixed(6)} Lon=${pkt.lon.toFixed(6)} ` +
      `Spd=${pkt.speedKmh.toFixed(1)}km/h Sats=${pkt.satellites} HDOP=${pkt.hdop.toFixed(1)} Fix=${pkt.gpsFix}`;
    if (link?.rssiRaw != null) {
      line += ` RSSI=${link.rssiRaw} (~${link.rssiDbm} dBm)`;
    }
    return line;
  }
  return null;
}
