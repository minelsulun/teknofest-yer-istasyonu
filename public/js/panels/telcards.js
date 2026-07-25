import { store } from '../store.js';
import { makeTween } from '../lib/tween.js';
import { signalBarsHtml } from '../lib/signalBars.js';

const RECOVERY = { 0: 'AÇILMADI', 2: 'SÜRÜKLENME', 3: 'ANA', 4: 'İKİSİ DE' };
let el;
const C = {}; // key → {val, trend, tween, root}

function card(key, label, { unit = '', wide = false, tween = null } = {}) {
  const d = document.createElement('div');
  d.className = `card${wide ? ' wide' : ''}`;
  d.innerHTML = `<div class="k">${label}</div>
    <div class="v"><span class="val">—</span>${unit ? `<small> ${unit}</small>` : ''}<span class="trend"></span></div>`;
  el.appendChild(d);
  const val = d.querySelector('.val');
  C[key] = {
    root: d.querySelector('.v'),
    val,
    trend: d.querySelector('.trend'),
    tween: tween ? makeTween((v) => { val.textContent = tween(v); }) : null,
  };
}

export function init() {
  el = document.getElementById('tel-cards');
  card('alt', 'İRTİFA', { unit: 'm', tween: (v) => v.toFixed(1) });
  card('vs', 'DİKEY HIZ', { unit: 'm/s', tween: (v) => (v > 0 ? '+' : '') + v.toFixed(1) });
  card('pressure', 'BASINÇ', { unit: 'hPa', tween: (v) => v.toFixed(1) });
  card('angle', 'ROKET AÇISI', { unit: '° dikeyden' });
  card('maxAlt', 'MAKS. İRTİFA', { unit: 'm', tween: (v) => v.toFixed(0) });
  card('recovery', 'KURTARMA');
  card('link', 'ÇEKİM');
  card('phase', 'FAZ', { wide: true });
  card('payload', 'GÖREV YÜKÜ', { wide: true });
  C.payload.root.parentElement.classList.add('payload');
}

function setPlain(key, html, cls = '') {
  const c = C[key];
  if (c.val.innerHTML !== html) c.val.innerHTML = html;
  const want = `v ${cls}`.trim();
  if (c.root.className !== want) c.root.className = want;
}

function setTrend(key, dir) {
  const c = C[key];
  const [ch, cls] = dir > 0 ? ['▲', 'trend up'] : dir < 0 ? ['▼', 'trend down'] : ['', 'trend flat'];
  if (c.trend.textContent !== ch) c.trend.textContent = ch;
  if (c.trend.className !== cls) c.trend.className = cls;
}

function linkCls(pct) {
  if (pct == null) return '';
  if (pct >= 90) return 'ok';
  if (pct >= 40) return '';
  return 'warn';
}

export function render() {
  const st = store.selState();
  if (!st?.tel) return;
  const t = st.tel;

  C.alt.tween(t.altitude);
  setTrend('alt', st.vs > 1.5 ? 1 : st.vs < -1.5 ? -1 : 0);
  C.vs.tween(st.vs);
  C.vs.root.className = `v${st.vs < -30 ? ' warn' : ''}`;
  C.pressure.tween(t.pressure);
  setPlain('angle', String(t.rocketAngle));
  C.maxAlt.tween(st.maxAlt);

  const rec = RECOVERY[t.recovery] ?? String(t.recovery);
  setPlain('recovery', `<span class="statdot${t.recovery >= 2 ? ' ok' : ''}"></span>${rec}`, t.recovery >= 2 ? 'ok' : '');

  const L = st.link;
  if (L?.pct != null) {
    const extra = [];
    if (L.rssiDbm != null) extra.push(`${L.rssiDbm} dBm`);
    const bars = signalBarsHtml(L.pct, { label: L.label, showPct: true });
    const tail = extra.length ? `<small class="sigextra"> · ${extra.join(' · ')}</small>` : '';
    setPlain('link', bars + tail, linkCls(L.pct));
  } else {
    setPlain('link', signalBarsHtml(null, { showPct: false }));
  }

  setPlain('phase', st.phaseName ?? '—');

  const p = store.sources.payload;
  if (p?.tel) {
    const pl = p.link?.pct != null
      ? ` · ${signalBarsHtml(p.link.pct, { compact: true, showPct: true, label: null })}`
      : '';
    setPlain('payload',
      `${p.tel.altitude.toFixed(0)}<small> m</small> · ${p.vs > 0 ? '+' : ''}${p.vs.toFixed(1)}<small> m/s</small> · ${p.phaseName}${pl}`);
  }
}
