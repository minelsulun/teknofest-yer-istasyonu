import { store } from '../store.js';

const RECOVERY = { 0: 'AÇILMADI', 2: 'SÜRÜKLENME', 3: 'ANA', 4: 'İKİSİ DE' };
let el;
const cardEls = {};

function card(key, label, wide = false) {
  const d = document.createElement('div');
  d.className = `card${wide ? ' wide' : ''}`;
  d.innerHTML = `<div class="k">${label}</div><div class="v">—</div>`;
  cardEls[key] = d.querySelector('.v');
  el.appendChild(d);
}

export function init() {
  el = document.getElementById('tel-cards');
  card('alt', 'İRTİFA');
  card('vs', 'DİKEY HIZ');
  card('pressure', 'BASINÇ');
  card('angle', 'ROKET AÇISI');
  card('maxAlt', 'MAKS. İRTİFA');
  card('recovery', 'KURTARMA');
  card('phase', 'FAZ', true);
}

function set(key, html, cls = '') {
  const e = cardEls[key];
  if (e.innerHTML !== html) e.innerHTML = html;
  const want = `v ${cls}`.trim();
  if (e.className !== want) e.className = want;
}

export function render() {
  const st = store.selState();
  if (!st?.tel) return;
  const t = st.tel;
  set('alt', `${t.altitude.toFixed(1)} <small>m</small>`);
  set('vs', `${st.vs > 0 ? '+' : ''}${st.vs.toFixed(1)} <small>m/s</small>`, st.vs < -30 ? 'warn' : '');
  set('pressure', `${t.pressure.toFixed(1)} <small>hPa</small>`);
  set('angle', `${t.rocketAngle}<small>° (dikeyden)</small>`);
  set('maxAlt', `${st.maxAlt.toFixed(0)} <small>m</small>`);
  set('recovery', RECOVERY[t.recovery] ?? String(t.recovery), t.recovery >= 2 ? 'ok' : '');
  set('phase', st.phaseName ?? '—');
}
