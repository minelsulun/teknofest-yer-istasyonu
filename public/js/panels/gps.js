// GPS paneli: iki kaynak tek panelde (sekmeler kaldırıldı) — kurtarma ekibi
// hangi aracın koordinatına bakacağını satır renginden anlar.

import { store } from '../store.js';

const ROWS = [
  ['rocket', 'ROKET', 'r'],
  ['payload', 'G.YÜKÜ', 'p'],
];
let body;

export function init() {
  body = document.getElementById('gps-body');
  body.innerHTML = ROWS.map(([src, label, cls]) => `
    <div class="gps-row" id="gps-${src}">
      <span class="who ${cls}">${label}</span>
      <span class="coords">— , —</span>
      <button class="btn small" data-src="${src}" title="Koordinatı kopyala">⧉</button>
      <span class="fx bad">FIX YOK</span>
      <span class="meta2"></span>
    </div>`).join('');
  for (const b of body.querySelectorAll('button[data-src]')) {
    b.onclick = () => {
      const g = store.sources[b.dataset.src]?.gps;
      if (g) navigator.clipboard?.writeText(`${g.lat.toFixed(6)}, ${g.lon.toFixed(6)}`).catch(() => {});
    };
  }
}

export function render() {
  for (const [src] of ROWS) {
    const st = store.sources[src];
    const g = st?.gps;
    if (!g) continue;
    const row = document.getElementById(`gps-${src}`);
    const coords = row.querySelector('.coords');
    const fx = row.querySelector('.fx');
    const meta = row.querySelector('.meta2');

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
