// uPlot grafikleri: degrade dolgu, eşik çizgileri (5500 ayrılma / 550 ana), apogee işareti,
// canlı değer rozeti, crosshair. Veri: store ring'lerinin subarray görünümleri (kopya yok).

import { store } from '../store.js';

let uAlt, uVs, btn, badgeAlt, badgeVs;
let winMode = '2m';

const AXIS = {
  stroke: '#62738a',
  grid: { stroke: '#1a2330', width: 1 },
  ticks: { stroke: '#1a2330' },
  font: '10.5px JBMono, monospace',
};

function fmtX(u, vals) {
  const t0 = store.selState()?.t0 ?? null;
  return vals.map((v) => {
    const t = t0 != null ? v - t0 : v;
    const sign = t < 0 ? '−' : '';
    const a = Math.abs(t);
    return `${sign}${Math.floor(a / 60)}:${String(Math.floor(a % 60)).padStart(2, '0')}`;
  });
}

function gradFill(rgb) {
  return (u) => {
    const g = u.ctx.createLinearGradient(0, u.bbox.top, 0, u.bbox.top + u.bbox.height);
    g.addColorStop(0, `rgba(${rgb},.26)`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    return g;
  };
}

// Yatay eşik çizgileri + etiketleri (canvas piksel uzayında, draw hook)
function hlines(lines) {
  return (u) => {
    const { ctx, bbox } = u;
    ctx.save();
    ctx.font = `${10 * devicePixelRatio}px JBMono, monospace`;
    ctx.textAlign = 'right';
    ctx.setLineDash([4 * devicePixelRatio, 4 * devicePixelRatio]);
    for (const { y, label, color } of lines) {
      const py = u.valToPos(y, 'y', true);
      if (py < bbox.top || py > bbox.top + bbox.height) continue;
      ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = devicePixelRatio;
      ctx.beginPath();
      ctx.moveTo(bbox.left, py);
      ctx.lineTo(bbox.left + bbox.width, py);
      ctx.stroke();
      ctx.fillText(label, bbox.left + bbox.width - 4 * devicePixelRatio, py - 4 * devicePixelRatio);
    }
    ctx.restore();
  };
}

// Apogee (tepe) noktası işareti — store.maxPoint'ten
function apogeeMark(u) {
  const mp = store.maxPoint[store.sel];
  if (!mp || mp.alt < 500) return;
  const { ctx, bbox } = u;
  const px = u.valToPos(mp.t, 'x', true);
  const py = u.valToPos(mp.alt, 'y', true);
  if (px < bbox.left || px > bbox.left + bbox.width || py < bbox.top) return;
  ctx.save();
  ctx.fillStyle = '#ffd08a';
  ctx.beginPath();
  ctx.arc(px, py, 3.5 * devicePixelRatio, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = `700 ${10 * devicePixelRatio}px JBMono, monospace`;
  ctx.textAlign = 'center';
  ctx.fillText(`TEPE ${Math.round(mp.alt)}`, px, py - 7 * devicePixelRatio);
  ctx.restore();
}

function mkChart(elId, { stroke, rgb, hooks = [] }) {
  const el = document.getElementById(elId);
  const u = new uPlot({
    width: el.clientWidth || 320,
    height: 150,
    scales: { x: { time: false } },
    axes: [
      { ...AXIS, values: fmtX },
      { ...AXIS, size: 52 },
    ],
    series: [{}, { stroke, width: 2, fill: gradFill(rgb), points: { show: false } }],
    cursor: { show: true, points: { show: false }, drag: { x: false, y: false } },
    legend: { show: false },
    hooks: { draw: hooks },
  }, [[], []], el);
  new ResizeObserver(() => {
    if (el.clientWidth > 0) u.setSize({ width: el.clientWidth, height: 150 });
  }).observe(el);
  return u;
}

export function init() {
  badgeAlt = document.getElementById('badge-alt');
  badgeVs = document.getElementById('badge-vs');
  uAlt = mkChart('chart-alt', {
    stroke: '#ffb454', rgb: '255,180,84',
    hooks: [hlines([
      { y: 5500, label: 'AYRILMA 5500', color: 'rgba(248,113,113,.55)' },
      { y: 550, label: 'ANA 550', color: 'rgba(248,113,113,.55)' },
    ]), apogeeMark],
  });
  uVs = mkChart('chart-vs', {
    stroke: '#4dd2ff', rgb: '77,210,255',
    hooks: [hlines([{ y: 0, label: '', color: 'rgba(98,115,138,.4)' }])],
  });
  btn = document.getElementById('btn-win');
  btn.onclick = () => {
    winMode = winMode === '2m' ? 'full' : '2m';
    btn.textContent = winMode === '2m' ? 'SON 2 DK' : 'TÜM UÇUŞ';
    store.seriesDirty = true;
  };
}

export function render() {
  if (!uAlt.root.clientWidth) return; // panel gizli (sunum modu)
  const ser = store.series[store.sel];
  if (!ser || ser.n < 2) return;
  const [t, alt, vs] = ser.view();
  const n = t.length;
  const tMax = t[n - 1];
  const tMin = winMode === '2m' ? Math.max(t[0], tMax - 120) : t[0];

  uAlt.setData([t, alt], false);
  uAlt.setScale('x', { min: tMin, max: tMax });
  uVs.setData([t, vs], false);
  uVs.setScale('x', { min: tMin, max: tMax });

  const la = alt[n - 1], lv = vs[n - 1];
  const at = `${la.toFixed(1)} m`;
  const vt = `${lv > 0 ? '+' : ''}${lv.toFixed(1)} m/s`;
  if (badgeAlt.textContent !== at) badgeAlt.textContent = at;
  if (badgeVs.textContent !== vt) badgeVs.textContent = vt;
}
