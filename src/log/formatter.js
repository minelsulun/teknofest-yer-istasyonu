// TERMİNAL BASIM ŞABLONU — TEK YER.
// Hakemlerin/ekibin vereceği resmî basım formatı geldiğinde YALNIZ bu dosya değişir.

import { RECOVERY_LABELS } from '../protocol/packets.js';

const pad = (n, w = 2) => String(n).padStart(w, '0');

export function timeStr(d = new Date()) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

// Çözülmüş paket → tek satır (hem sunucu terminaline hem UI olay günlüğüne basılır)
export function formatPacketLine(sourceLabel, pkt) {
  if (pkt._id === 1) {
    return `[${timeStr()}] ${sourceLabel} TLM | İrtifa ${pkt.altitude.toFixed(1)} m | ` +
      `Basınç ${pkt.pressure.toFixed(1)} hPa | ` +
      `P/R/Y ${pkt.pitch.toFixed(1)}/${pkt.roll.toFixed(1)}/${pkt.yaw.toFixed(1)}° | ` +
      `Açı ${pkt.rocketAngle}° | ${RECOVERY_LABELS[pkt.recovery] ?? pkt.recovery} | ` +
      `Bits 0b${pkt.statusBits.toString(2).padStart(16, '0')}`;
  }
  if (pkt._id === 2) {
    return `[${timeStr()}] ${sourceLabel} GPS | ${pkt.lat.toFixed(6)}, ${pkt.lon.toFixed(6)} | ` +
      `${pkt.speedKmh.toFixed(1)} km/h | ${pkt.satellites} uydu | HDOP ${pkt.hdop.toFixed(1)} | ` +
      (pkt.gpsFix ? 'FIX' : 'FIX YOK');
  }
  return `[${timeStr()}] ${sourceLabel} 0x${pkt._id.toString(16)} | ${JSON.stringify(pkt)}`;
}

export function formatEventLine(ev) {
  return `[${timeStr()}] ${ev.severity ?? 'INFO'} ${ev.code ?? ''} ${ev.message}`.replace(/\s+/g, ' ');
}
