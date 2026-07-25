// Metin seri akışları — tek COM'da [UKB] + [GY] karışık gelebilir:
//   [UKB] P1/P2 …  → roket
//   [GY] No=…      → görev yükü (+ opsiyonel GPS: Lat Lon GpsAlt Sats Fix)
// Yapışık satırlar (…Pitch=-7.14[UKB] P1…) marker'da bölünür.
// Binary: P1=26 B, P2=14 B, P3(GY)=39 B.

import { PACKETS, RECOVERY_LABELS, rssiByteToDbm } from '../protocol/packets.js';
import { decode, violation } from '../protocol/decoder.js';

const HEX_LINE = /^(?:\[UKB\]\s+)?P([123])\s+HEX\s*\((\d+)\)\s*:\s*((?:[0-9A-Fa-f]{2}[\s]*)+)$/i;

const P1_TEXT = /^(?:\[UKB\]\s+)?P1\s+P=(-?\d+(?:\.\d+)?)hPa\s+Alt=(-?\d+(?:\.\d+)?)m\s+Pitch=(-?\d+(?:\.\d+)?)\s+Roll=(-?\d+(?:\.\d+)?)\s+Yaw=(-?\d+(?:\.\d+)?)(?:\s+RAngle=(\d+))?\s+Rec=(\d+)(?:\([^)]*\))?\s+Bits=0x([0-9A-Fa-f]+)(?:\s+Seq=(\d+))?(?:\s+Link=(\d+)%\s*\(([^)]*)\))?(?:\s+lost_gap=(\d+))?(?:\s+RSSI=(\d+)(?:\s*\(~?(-?\d+)\s*dBm\))?)?\s*$/i;

const P2_TEXT = /^(?:\[UKB\]\s+)?P2\s+Lat=(-?\d+(?:\.\d+)?)\s+Lon=(-?\d+(?:\.\d+)?)\s+Spd=(-?\d+(?:\.\d+)?)km\/h\s+Sats=(\d+)\s+HDOP=(-?\d+(?:\.\d+)?)\s+Fix=(\d+)(?:\s+RSSI=(\d+)(?:\s*\(~?(-?\d+)\s*dBm\))?)?\s*$/i;

// GPS kuyruğu isteğe bağlı (eski alıcı / yeni çift LoRa)
const GY_TEXT = /^\[GY\]\s+No=(\d+)\s+Alt=(-?\d+(?:\.\d+)?)m\s+P=(-?\d+(?:\.\d+)?)hPa\s+T=(-?\d+(?:\.\d+)?)C\s+RH=(-?\d+(?:\.\d+)?)%\s+Pitch=(-?\d+(?:\.\d+)?)\s+Roll=(-?\d+(?:\.\d+)?)\s+Acc=(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)\s+H2=(-?\d+(?:\.\d+)?)\s+CO2=(-?\d+(?:\.\d+)?)\s+NH3=(-?\d+(?:\.\d+)?)(?:\s+Lat=(-?\d+(?:\.\d+)?)\s+Lon=(-?\d+(?:\.\d+)?)\s+GpsAlt=(-?\d+(?:\.\d+)?)m\s+Sats=(\d+)\s+Fix=(\d+))?\s*$/i;

const TEXT_MARK = /P[123]\s+HEX\s*\(|===\s*LoRa\s+TX|\[UKB\]|\[GY\]|^P1\s+P=|^P2\s+Lat=/im;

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

/** Yapışık [UKB]/[GY] kayıtlarını satır sınırına ayır */
export function splitTaggedRecords(text) {
  return text.replace(/(?!^)(\[(?:UKB|GY)\])/gi, '\n$1');
}

/** Binary/metin GY paketini hub/UI için tamamla */
export function enrichGyPacket(pkt) {
  pkt._route = 'payload';
  pkt._name = 'gy';
  if (pkt.packetNo == null && pkt.packetSeq != null) pkt.packetNo = pkt.packetSeq;
  pkt.packetSeq = (pkt.packetNo ?? 0) & 0xff;
  pkt.yaw ??= 0;
  pkt.rocketAngle = Math.min(180, Math.round(Math.hypot(pkt.pitch ?? 0, pkt.roll ?? 0)));
  pkt.recovery ??= 0;
  pkt.statusBits ??= 0;
  pkt.accY ??= 0;
  pkt.accZ ??= 0;
  pkt.speedKmh ??= 0;
  pkt.hdop ??= 0;
  if (pkt.gpsAlt === undefined) pkt.gpsAlt = null;
  pkt._link = { seq: pkt.packetSeq };
  return pkt;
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

/** Metin satırı → paket; _route: 'rocket' | 'payload' */
export function parseTextPacketLine(line) {
  const s = line.trim();
  if (!s) return null;

  let m = s.match(P1_TEXT);
  if (m) {
    const pkt = {
      _id: 1,
      _name: 'telemetry',
      _route: 'rocket',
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
      _route: 'rocket',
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

  m = s.match(GY_TEXT);
  if (m) {
    const no = Number(m[1]);
    const pitch = Number(m[6]);
    const roll = Number(m[7]);
    const pkt = {
      _id: 3,
      packetNo: no,
      altitude: Number(m[2]),
      pressure: Number(m[3]),
      tempC: Number(m[4]),
      humidity: Number(m[5]),
      pitch,
      roll,
      accX: Number(m[8]),
      accY: Number(m[9]),
      accZ: Number(m[10]),
      h2: Number(m[11]),
      co2: Number(m[12]),
      nh3: Number(m[13]),
    };
    if (m[14] !== undefined) {
      pkt.lat = Number(m[14]);
      pkt.lon = Number(m[15]);
      pkt.gpsAlt = Number(m[16]);
      pkt.satellites = Number(m[17]);
      pkt.gpsFix = Number(m[18]);
    }
    return enrichGyPacket(pkt);
  }
  return null;
}

function accept(pkt) {
  if (pkt._id === 3) {
    for (const k of ['altitude', 'pressure', 'pitch', 'roll', 'tempC', 'humidity']) {
      if (!Number.isFinite(pkt[k])) return { bad: `${k} sonlu değil` };
    }
    if (pkt.altitude < -500 || pkt.altitude > 12000) return { bad: `altitude=${pkt.altitude} aralık dışı` };
    if (pkt.pressure < 0 || pkt.pressure > 1200) return { bad: `pressure=${pkt.pressure} aralık dışı` };
    if (pkt.lat != null) {
      if (!Number.isFinite(pkt.lat) || pkt.lat < -90 || pkt.lat > 90) return { bad: `lat=${pkt.lat} aralık dışı` };
      if (!Number.isFinite(pkt.lon) || pkt.lon < -180 || pkt.lon > 180) return { bad: `lon=${pkt.lon} aralık dışı` };
      if (pkt.gpsFix != null && pkt.gpsFix !== 0 && pkt.gpsFix !== 1) return { bad: `gpsFix=${pkt.gpsFix}` };
    }
    return { pkt };
  }
  const defn = PACKETS.get(pkt._id);
  if (!defn) return null;
  const { _link, _route, ...fields } = pkt;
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
    this.lineBuf = splitTaggedRecords(this.lineBuf);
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
        let pkt = decode(defn, hexBuf);
        const bad = violation(defn, pkt);
        if (bad) {
          this.stats.resyncBytes++;
          this.stats.lastViolation = bad;
          continue;
        }
        if (pkt._id === 3) pkt = enrichGyPacket(pkt);
        else pkt._route = 'rocket';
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

export function formatWireTextLine(pkt, link = null) {
  if (pkt._id === 1) {
    const rec = REC_SHORT[pkt.recovery] ?? RECOVERY_LABELS[pkt.recovery] ?? String(pkt.recovery);
    let line = `[UKB] P1 P=${pkt.pressure.toFixed(2)}hPa Alt=${pkt.altitude.toFixed(2)}m ` +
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
    let line = `[UKB] P2 Lat=${pkt.lat.toFixed(6)} Lon=${pkt.lon.toFixed(6)} ` +
      `Spd=${pkt.speedKmh.toFixed(1)}km/h Sats=${pkt.satellites} HDOP=${pkt.hdop.toFixed(1)} Fix=${pkt.gpsFix}`;
    if (link?.rssiRaw != null) {
      line += ` RSSI=${link.rssiRaw} (~${link.rssiDbm} dBm)`;
    }
    return line;
  }
  if (pkt._id === 3) {
    let line = `[GY] No=${pkt.packetNo ?? pkt.packetSeq} Alt=${pkt.altitude.toFixed(1)}m ` +
      `P=${pkt.pressure.toFixed(1)}hPa T=${pkt.tempC.toFixed(2)}C RH=${pkt.humidity.toFixed(2)}% ` +
      `Pitch=${pkt.pitch.toFixed(2)} Roll=${pkt.roll.toFixed(2)} ` +
      `Acc=${pkt.accX.toFixed(2)}/${pkt.accY.toFixed(2)}/${pkt.accZ.toFixed(2)} ` +
      `H2=${pkt.h2} CO2=${pkt.co2} NH3=${pkt.nh3}`;
    if (pkt.lat != null && pkt.lon != null) {
      line += ` Lat=${pkt.lat.toFixed(6)} Lon=${pkt.lon.toFixed(6)}` +
        ` GpsAlt=${(pkt.gpsAlt ?? 0).toFixed(1)}m Sats=${pkt.satellites ?? 0} Fix=${pkt.gpsFix ?? 0}`;
    }
    return line;
  }
  return null;
}
