// SVG dairesel göstergeler: degrade yay + uç parlak nokta + eşik çentikleri.
// DPI'dan bağımsız keskin; değerler tween'li. HIZ = barodan türetilen dikey hız (dürüst etiket).

import { store } from '../store.js';
import { makeTween } from '../lib/tween.js';

const CX = 75, CY = 78, R = 54;
const START = -210, SWEEP = 240; // derece; yay üstten geçer, alt taraf açık
const d2r = Math.PI / 180;
const pol = (deg, r = R) => [CX + r * Math.cos(deg * d2r), CY + r * Math.sin(deg * d2r)];

let gSpeed, gAlt;

function mkGauge(mount, { max, unit, label, gradId, c1, c2, thresholds = [] }) {
  const [sx, sy] = pol(START);
  const [ex, ey] = pol(START + SWEEP);
  const arc = `M ${sx.toFixed(2)} ${sy.toFixed(2)} A ${R} ${R} 0 1 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`;

  const ticks = Array.from({ length: 7 }, (_, i) => {
    const a = START + (SWEEP * i) / 6;
    const [x1, y1] = pol(a, R - 11); const [x2, y2] = pol(a, R - 6);
    return `<line class="g-tick" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke-width="1.5"/>`;
  }).join('');

  const thr = thresholds.map((v) => {
    const a = START + SWEEP * Math.min(1, v / max);
    const [x1, y1] = pol(a, R + 4); const [x2, y2] = pol(a, R + 9);
    return `<line class="g-thresh" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke-width="2"/>`;
  }).join('');

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 150 150');
  svg.setAttribute('class', 'gauge');
  svg.innerHTML = `
    <defs><linearGradient id="${gradId}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/>
    </linearGradient></defs>
    <path class="g-track" d="${arc}" fill="none" stroke-width="9" stroke-linecap="round"/>
    ${ticks}${thr}
    <path class="g-val" d="${arc}" fill="none" stroke="url(#${gradId})" stroke-width="9"
      stroke-linecap="round" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"/>
    <circle class="g-dot" r="4.5" fill="${c2}" opacity="0"/>
    <text class="g-value" x="${CX}" y="${CY + 2}" text-anchor="middle">0</text>
    <text class="g-unit" x="${CX}" y="${CY + 17}" text-anchor="middle">${unit}</text>
    <text class="g-label" x="${CX}" y="${CY + 45}" text-anchor="middle">${label}</text>`;
  mount.appendChild(svg);

  const valPath = svg.querySelector('.g-val');
  const dot = svg.querySelector('.g-dot');
  const txt = svg.querySelector('.g-value');
  const set = makeTween((v) => {
    const frac = Math.max(0, Math.min(1, v / max));
    valPath.setAttribute('stroke-dashoffset', String(100 - frac * 100));
    const [dx, dy] = pol(START + SWEEP * frac);
    dot.setAttribute('cx', dx.toFixed(1));
    dot.setAttribute('cy', dy.toFixed(1));
    dot.setAttribute('opacity', frac > 0.004 ? '0.95' : '0');
    txt.textContent = String(Math.round(v));
  });
  return { set };
}

export function init() {
  const wrap = document.querySelector('.gaugewrap');
  wrap.innerHTML = ''; // eski canvas'ların yerine SVG
  gSpeed = mkGauge(wrap, {
    max: 1200, unit: 'km/h', label: 'DİKEY HIZ', gradId: 'gg-speed',
    c1: '#2596c4', c2: '#7fe3ff',
  });
  gAlt = mkGauge(wrap, {
    max: 7000, unit: 'm', label: 'İRTİFA', gradId: 'gg-alt',
    c1: '#c47f2a', c2: '#ffd08a',
    thresholds: [550, 5500], // ana paraşüt + ayrılma eşikleri
  });
}

export function render() {
  // Göstergeler: roket öncelikli; yoksa görev yükü
  const st = store.sources.rocket?.tel
    ? store.sources.rocket
    : (store.sources.payload?.tel ? store.sources.payload : null);
  if (!st?.tel) return;
  gSpeed.set(Math.abs(st.vs) * 3.6);
  gAlt.set(st.tel.altitude);
}
