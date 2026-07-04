// uPlot grafikleri: seçili kaynağın irtifa ve dikey hızı.
// Veri, store'daki Float64Array ring'lerin subarray görünümüdür — kopya yok.
// rAF başına en fazla bir setData; pencere: son 2 dk ↔ tüm uçuş.

import { store } from '../store.js';

let uAlt, uVs;
let winMode = '2m'; // '2m' | 'full'
let btn;

const AXIS = {
  stroke: '#7a8794',
  grid: { stroke: '#1c242e', width: 1 },
  ticks: { stroke: '#1c242e' },
  font: '11px -apple-system, sans-serif',
};

function fmtX(u, vals) {
  const st = store.selState();
  const t0 = st?.t0 ?? null;
  return vals.map((v) => {
    const t = t0 != null ? v - t0 : v;
    const sign = t < 0 ? '−' : '';
    const a = Math.abs(t);
    return `${sign}${Math.floor(a / 60)}:${String(Math.floor(a % 60)).padStart(2, '0')}`;
  });
}

function mkChart(elId, color, fill) {
  const el = document.getElementById(elId);
  const u = new uPlot({
    width: el.clientWidth || 320,
    height: 150,
    scales: { x: { time: false } },
    axes: [
      { ...AXIS, values: fmtX },
      { ...AXIS, size: 52 },
    ],
    series: [{}, { stroke: color, width: 2, fill, points: { show: false } }],
    cursor: { show: false },
    legend: { show: false },
  }, [[], []], el);
  new ResizeObserver(() => u.setSize({ width: el.clientWidth || 320, height: 150 })).observe(el);
  return u;
}

export function init() {
  uAlt = mkChart('chart-alt', '#ffb454', 'rgba(255,180,84,.08)');
  uVs = mkChart('chart-vs', '#4dd2ff', 'rgba(77,210,255,.08)');
  btn = document.getElementById('btn-win');
  btn.onclick = () => {
    winMode = winMode === '2m' ? 'full' : '2m';
    btn.textContent = winMode === '2m' ? 'SON 2 DK' : 'TÜM UÇUŞ';
    store.seriesDirty = true;
  };
}

export function render() {
  const ser = store.series[store.sel];
  if (!ser || ser.n < 2) return;
  const [t, alt, vs] = ser.view();
  const tMax = t[t.length - 1];
  const tMin = winMode === '2m' ? Math.max(t[0], tMax - 120) : t[0];

  uAlt.setData([t, alt], false);
  uAlt.setScale('x', { min: tMin, max: tMax });
  uVs.setData([t, vs], false);
  uVs.setScale('x', { min: tMin, max: tMax });
}
