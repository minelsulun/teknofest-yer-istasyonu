// TERMİNAL BASIM ŞABLONU — Pico receiver-code.py v1.1 ile uyumlu.

import { formatWireTextLine } from '../serial/cdcHexParser.js';

const pad = (n, w = 2) => String(n).padStart(w, '0');

export function timeStr(d = new Date()) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

export function formatPacketLine(sourceLabel, pkt, link = null) {
  const wire = formatWireTextLine(pkt, link);
  if (wire) return `[${timeStr()}] ${sourceLabel} ${wire}`;
  return `[${timeStr()}] ${sourceLabel} 0x${pkt._id.toString(16)} | ${JSON.stringify(pkt)}`;
}

export function formatEventLine(ev) {
  return `[${timeStr()}] ${ev.severity ?? 'INFO'} ${ev.code ?? ''} ${ev.message}`.replace(/\s+/g, ' ');
}
