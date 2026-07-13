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
      if (g) navigator.clipboard?.writeText(`${g.lat.toFixed(6)}, ${g.lon.toFixed(6)}`).catch(() => {});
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

    const ctext = `${g.lat.toFixed(6)}, ${g.lon.toFixed(6)}`;
    if (coords.textContent !== ctext) coords.textContent = ctext;

    fx.textContent = g.gpsFix ? 'FIX' : 'FIX YOK';
    fx.className = `fx ${g.gpsFix ? 'ok' : 'bad'}`;

    const age = st.gpsAgeMs;
    const ageTxt = age != null && age > 5000 ? ` · ${(age / 1000).toFixed(0)} sn önce` : '';
    const mtext = `${g.satellites} uydu · HDOP ${g.hdop.toFixed(1)} · ${g.speedKmh.toFixed(0)} km/h${ageTxt}`;
    if (meta.textContent !== mtext) meta.textContent = mtext;
  }
}
