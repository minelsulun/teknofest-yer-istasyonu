// GPS sürüklenme izi: fırlatma noktası merkezli, metre ölçekli çevrimdışı harita.
// Kurtarma ekibinin asıl sorusu "ne kadar uzakta, hangi yönde?" — mesafe + kerteriz altta.
// Roket izi cyan, görev yükü amber; pusula halkası + otomatik ölçekli menzil halkaları.

import { store } from '../store.js';

const COLORS = { rocket: '#4dd2ff', payload: '#ffb454' };
let canvas, ctx, info, dpr = 1;

export function init() {
  canvas = document.getElementById('drift-canvas');
  info = document.getElementById('drift-info');
  ctx = canvas.getContext('2d');
  new ResizeObserver(resize).observe(canvas);
  resize();
}

function resize() {
  dpr = Math.min(devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 320;
  const h = canvas.clientHeight || 210;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  store.gpsDirty = true;
}

// Otomatik ölçek: en uzak nokta güzelce sığsın (50 m tabanlı 1-2-5 dizisi)
function niceScale(maxDist) {
  const targets = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
  for (const t of targets) if (maxDist < t * 0.85) return t;
  return targets[targets.length - 1];
}

const fmtDist = (m) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`);

export function render() {
  if (!store.gpsDirty) return;
  if (!canvas.width || !canvas.clientWidth) return; // panel gizli (sunum modu)
  store.gpsDirty = false;

  const w = canvas.width, h = canvas.height;
  const cx = w / 2, cy = h / 2;
  ctx.clearRect(0, 0, w, h);

  let maxDist = 60;
  for (const tr of Object.values(store.gpsTrack)) {
    if (tr?.last) maxDist = Math.max(maxDist, tr.last.distM);
    for (const [x, y] of tr?.pts ?? []) maxDist = Math.max(maxDist, Math.hypot(x, y));
  }
  const range = niceScale(maxDist);           // dış halkanın temsil ettiği mesafe
  const rOut = Math.min(cx, cy) - 14 * dpr;   // dış halka yarıçapı (px)
  const s = rOut / range;                     // m → px
  const X = (x) => cx + x * s;
  const Y = (y) => cy - y * s;                // kuzey yukarı

  // menzil halkaları + pusula
  ctx.lineWidth = dpr;
  ctx.strokeStyle = 'rgba(40,54,72,.9)';
  ctx.fillStyle = 'rgba(98,115,138,.9)';
  ctx.font = `${9.5 * dpr}px JBMono, monospace`;
  ctx.textAlign = 'center';
  for (const f of [0.5, 1]) {
    ctx.beginPath();
    ctx.arc(cx, cy, rOut * f, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillText(fmtDist(range * f), cx, cy - rOut * f - 3 * dpr);
  }
  ctx.strokeStyle = 'rgba(40,54,72,.5)';
  ctx.beginPath();
  ctx.moveTo(cx - rOut, cy); ctx.lineTo(cx + rOut, cy);
  ctx.moveTo(cx, cy - rOut); ctx.lineTo(cx, cy + rOut);
  ctx.stroke();
  ctx.fillStyle = 'rgba(159,178,196,1)';
  ctx.fillText('K', cx, cy - rOut + 11 * dpr);

  // fırlatma noktası
  ctx.fillStyle = '#e6edf5';
  ctx.beginPath();
  ctx.arc(cx, cy, 2.5 * dpr, 0, Math.PI * 2);
  ctx.fill();

  // izler + son konum okları
  const infoParts = [];
  for (const [name, tr] of Object.entries(store.gpsTrack)) {
    if (!tr || tr.pts.length < 1) continue;
    const color = COLORS[name] ?? '#9fb2c4';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6 * dpr;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    tr.pts.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
    ctx.stroke();
    ctx.globalAlpha = 1;

    const L = tr.last;
    if (L) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(X(L.x), Y(L.y), 3.5 * dpr, 0, Math.PI * 2);
      ctx.fill();
      const lbl = store.sources[name]?.label ?? name;
      infoParts.push(`<span><b class="${name}">${lbl}</b> ${fmtDist(L.distM)} @ ${Math.round(L.bearingDeg)}°</span>`);
    }
  }
  const html = infoParts.join('') || '<span>GPS izi bekleniyor…</span>';
  if (info.innerHTML !== html) info.innerHTML = html;
}
