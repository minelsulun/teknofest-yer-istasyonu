// GPS panelleri: roket ve görev yükü AYRI kutularda (kullanıcı yerleşim tercihi).

import { store } from '../store.js';

const ROWS = [
  ['rocket', 'gps-rocket'],
  ['payload', 'gps-payload'],
];

export function init() {
  for (const [src, elId] of ROWS) {
    const el = document.getElementById(elId);
    el.innerHTML = `
      <div class="gps-row">
        <span class="coords">— , —</span>
        <button class="btn small" data-src="${src}" title="Koordinatı kopyala">⧉</button>
      </div>
      <div class="gps-row"><span class="fx bad">FIX YOK</span><span class="meta2"></span></div>`;
    el.querySelector('button').onclick = () => {
      const g = store.sources[src]?.gps;
      if (g?.gpsFix === 1) navigator.clipboard?.writeText(`${g.lat.toFixed(6)}, ${g.lon.toFixed(6)}`).catch(() => {});
    };
  }
}

export function render() {
  for (const [src, elId] of ROWS) {
    const st = store.sources[src];
    const g = st?.gps;
    if (!g) continue;
    const el = document.getElementById(elId);
    const coords = el.querySelector('.coords');
    const fx = el.querySelector('.fx');
    const meta = el.querySelector('.meta2');

    const hasFix = g.gpsFix === 1;
    const hasCoords = Number.isFinite(g.lat) && Number.isFinite(g.lon) && (g.lat !== 0 || g.lon !== 0);
    const ctext = hasFix || hasCoords
      ? `${g.lat.toFixed(6)}, ${g.lon.toFixed(6)}`
      : 'geçersiz (fix yok)';
    if (coords.textContent !== ctext) coords.textContent = ctext;

    fx.textContent = hasFix ? 'FIX' : 'FIX YOK';
    fx.className = `fx ${hasFix ? 'ok' : 'bad'}`;

    const age = st.gpsAgeMs;
    const ageTxt = age != null && age > 5000 ? ` · ${(age / 1000).toFixed(0)} sn önce` : '';
    let mtext;
    if (g.gpsAlt != null && Number.isFinite(g.gpsAlt)) {
      mtext = `${g.satellites} uydu · GPS irt ${g.gpsAlt.toFixed(1)} m${ageTxt}`;
    } else {
      mtext = `${g.satellites} uydu · HDOP ${(g.hdop ?? 0).toFixed(1)} · ${(g.speedKmh ?? 0).toFixed(0)} km/h${ageTxt}`;
    }
    if (meta.textContent !== mtext) meta.textContent = mtext;
  }
}
