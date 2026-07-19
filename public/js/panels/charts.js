// uPlot grafikleri: ROKET (cyan) ve GÖREV YÜKÜ (amber) AYNI eksende.
// İki kaynağın örnek zamanları farklıdır → iki işaretçili birleşim (union) + null boşluk
// (spanGaps çizgiyi sürdürür). Birleşim 200 ms'de bir yeniden kurulur (GC baskısı düşük).
// Eşik çizgileri (5500 ayrılma / 550 ana), apogee işareti, canlı değer rozetleri, crosshair.

import { store } from '../store.js';

let uAlt, uVs, btn;
let badgeAltR, badgeAltP, badgeVsR, badgeVsP;
let winMode = '2m';
let lastJoin = 0;
let joined = null;

const AXIS = {
  stroke: '#6c777d',
  grid: { stroke: 'rgba(255,255,255,.06)', width: 1 },
  ticks: { stroke: 'rgba(255,255,255,.06)' },
  font: '10.5px JBMono, monospace',
};

function fmtX(u, vals) {
  const t0 = store.sources.rocket?.t0 ?? null;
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
    g.addColorStop(0, `rgba(${rgb},.22)`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    return g;
  };
}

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

function apogeeMark(u) {
  const mp = store.maxPoint.rocket;
  if (!mp || mp.alt < 500) return;
  const { ctx, bbox } = u;
  const px = u.valToPos(mp.t, 'x', true);
  const py = u.valToPos(mp.alt, 'y', true);
  if (px < bbox.left || px > bbox.left + bbox.width || py < bbox.top) return;
  ctx.save();
  ctx.fillStyle = '#c39a5c';
  ctx.beginPath();
  ctx.arc(px, py, 3.5 * devicePixelRatio, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = `700 ${10 * devicePixelRatio}px JBMono, monospace`;
  ctx.textAlign = 'center';
  ctx.fillText(`TEPE ${Math.round(mp.alt)}`, px, py - 7 * devicePixelRatio);
  ctx.restore();
}

function mkChart(elId, badgeId, { hooks = [] }) {
  const el = document.getElementById(elId);
  const u = new uPlot({
    width: el.clientWidth || 320,
    height: el.clientHeight || 150,
    scales: { x: { time: false } },
    axes: [
      { ...AXIS, values: fmtX },
      { ...AXIS, size: 52 },
    ],
    series: [
      {},
      { stroke: '#5f9aa1', width: 2, fill: gradFill('95,154,161'), points: { show: false }, spanGaps: true },
      { stroke: '#c39a5c', width: 2, points: { show: false }, spanGaps: true },
    ],
    cursor: { show: true, points: { show: false }, drag: { x: false, y: false } },
    legend: { show: false },
    hooks: { draw: hooks },
  }, [[], [], []], el);
  new ResizeObserver(() => {
    if (el.clientWidth > 0) u.setSize({ width: el.clientWidth, height: el.clientHeight || 150 });
  }).observe(el);
  const badge = document.getElementById(badgeId);
  badge.innerHTML = '<span class="b-r"></span><span class="b-p"></span>';
  return { u, br: badge.querySelector('.b-r'), bp: badge.querySelector('.b-p') };
}

export function init() {
  const alt = mkChart('chart-alt', 'badge-alt', {
    hooks: [hlines([
      { y: 5500, label: 'AYRILMA 5500', color: 'rgba(168,90,82,.6)' },
      { y: 550, label: 'ANA 550', color: 'rgba(168,90,82,.6)' },
    ]), apogeeMark],
  });
  uAlt = alt.u; badgeAltR = alt.br; badgeAltP = alt.bp;

  const vs = mkChart('chart-vs', 'badge-vs', {
    hooks: [hlines([{ y: 0, label: '', color: 'rgba(108,119,125,.4)' }])],
  });
  uVs = vs.u; badgeVsR = vs.br; badgeVsP = vs.bp;

  btn = document.getElementById('btn-win');
  btn.onclick = () => {
    winMode = winMode === '2m' ? 'full' : '2m';
    btn.textContent = winMode === '2m' ? 'SON 2 DK' : 'TÜM UÇUŞ';
    lastJoin = 0;
    store.seriesDirty = true;
  };
}

// İki kaynağın zaman eksenlerini birleştir (two-pointer union, eksik tarafa null)
function joinSeries() {
  const A = store.series.rocket?.view() ?? [[], [], []];
  const B = store.series.payload?.view() ?? [[], [], []];
  const [ta, alta, vsa] = A;
  const [tb, altb, vsb] = B;
  const n = ta.length, m = tb.length;
  const x = [], aR = [], aP = [], vR = [], vP = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && Math.abs(ta[i] - tb[j]) < 1e-9) {
      x.push(ta[i]); aR.push(alta[i]); vR.push(vsa[i]); aP.push(altb[j]); vP.push(vsb[j]);
      i++; j++;
    } else if (j >= m || (i < n && ta[i] < tb[j])) {
      x.push(ta[i]); aR.push(alta[i]); vR.push(vsa[i]); aP.push(null); vP.push(null);
      i++;
    } else {
      x.push(tb[j]); aR.push(null); vR.push(null); aP.push(altb[j]); vP.push(vsb[j]);
      j++;
    }
  }
  return { x, aR, aP, vR, vP };
}

const setTxt = (el, s) => { if (el.textContent !== s) el.textContent = s; };
const fmtAlt = (ser) => (ser && ser.n ? `${ser.view()[1][ser.n - 1].toFixed(1)} m` : '');
const fmtVs = (ser) => {
  if (!ser || !ser.n) return '';
  const v = ser.view()[2][ser.n - 1];
  return `${v > 0 ? '+' : ''}${v.toFixed(1)} m/s`;
};

export function render() {
  if (!uAlt.root.clientWidth) return; // panel gizli (sunum modu)
  const now = performance.now();
  if (now - lastJoin > 200 || !joined) {
    lastJoin = now;
    joined = joinSeries();
  }
  if (joined.x.length < 2) return;

  const tMax = joined.x[joined.x.length - 1];
  const tMin = winMode === '2m' ? Math.max(joined.x[0], tMax - 120) : joined.x[0];

  uAlt.setData([joined.x, joined.aR, joined.aP], false);
  uAlt.setScale('x', { min: tMin, max: tMax });
  uVs.setData([joined.x, joined.vR, joined.vP], false);
  uVs.setScale('x', { min: tMin, max: tMax });

  setTxt(badgeAltR, fmtAlt(store.series.rocket));
  setTxt(badgeAltP, fmtAlt(store.series.payload));
  setTxt(badgeVsR, fmtVs(store.series.rocket));
  setTxt(badgeVsP, fmtVs(store.series.payload));
}
