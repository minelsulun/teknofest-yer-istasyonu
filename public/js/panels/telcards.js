// Sol sütun: ROKET ve GÖREV YÜKÜ telemetrisi ayrı bölümlerde.
// Roket kartları yalnız UKB; GY kartları yalnız görev yükü — birbirine karışmaz.

import { store } from '../store.js';
import { makeTween } from '../lib/tween.js';
import { signalBarsHtml } from '../lib/signalBars.js';

const RECOVERY = { 0: 'AÇILMADI', 2: 'SÜRÜKLENME', 3: 'ANA', 4: 'İKİSİ DE' };
const C = {}; // key → { val, trend, tween, root, labelEl, card }

function section(parent, { id, title, tone }) {
  const wrap = document.createElement('div');
  wrap.className = `tel-section ${tone}`;
  wrap.id = id;
  wrap.innerHTML = `<div class="tel-head"><span class="tel-dot"></span>${title}<span class="tel-live" hidden>CANLI</span></div>
    <div class="cards"></div>`;
  parent.appendChild(wrap);
  return wrap.querySelector('.cards');
}

function card(grid, key, label, { unit = '', wide = false, tween = null, cls = '' } = {}) {
  const d = document.createElement('div');
  d.className = `card${wide ? ' wide' : ''}${cls ? ` ${cls}` : ''}`;
  d.innerHTML = `<div class="k">${label}</div>
    <div class="v"><span class="val">—</span>${unit ? `<small> ${unit}</small>` : ''}<span class="trend"></span></div>`;
  grid.appendChild(d);
  const val = d.querySelector('.val');
  C[key] = {
    card: d,
    root: d.querySelector('.v'),
    val,
    trend: d.querySelector('.trend'),
    labelEl: d.querySelector('.k'),
    tween: tween ? makeTween((v) => { val.textContent = tween(v); }) : null,
  };
}

export function init() {
  const root = document.getElementById('tel-cards');
  root.className = 'tel-stack';
  root.innerHTML = '';

  const rGrid = section(root, { id: 'tel-rocket', title: 'ROKET', tone: 'tone-rocket' });
  card(rGrid, 'r.alt', 'İRTİFA', { unit: 'm', tween: (v) => v.toFixed(1) });
  card(rGrid, 'r.vs', 'DİKEY HIZ', { unit: 'm/s', tween: (v) => (v > 0 ? '+' : '') + v.toFixed(1) });
  card(rGrid, 'r.pressure', 'BASINÇ', { unit: 'hPa', tween: (v) => v.toFixed(1) });
  card(rGrid, 'r.angle', 'ROKET AÇISI', { unit: '° dikeyden' });
  card(rGrid, 'r.maxAlt', 'MAKS. İRTİFA', { unit: 'm', tween: (v) => v.toFixed(0) });
  card(rGrid, 'r.recovery', 'KURTARMA');
  card(rGrid, 'r.link', 'ÇEKİM');
  card(rGrid, 'r.phase', 'FAZ', { wide: true });

  const pGrid = section(root, { id: 'tel-payload', title: 'GÖREV YÜKÜ', tone: 'tone-payload' });
  card(pGrid, 'p.alt', 'İRTİFA', { unit: 'm', tween: (v) => v.toFixed(1), cls: 'hi' });
  card(pGrid, 'p.vs', 'DİKEY HIZ', { unit: 'm/s', tween: (v) => (v > 0 ? '+' : '') + v.toFixed(1) });
  card(pGrid, 'p.pressure', 'BASINÇ', { unit: 'hPa', tween: (v) => v.toFixed(1) });
  card(pGrid, 'p.attitude', 'PITCH / ROLL');
  card(pGrid, 'p.temp', 'SICAKLIK', { unit: '°C', tween: (v) => v.toFixed(1), cls: 'hi' });
  card(pGrid, 'p.humidity', 'NEM', { unit: '%', tween: (v) => v.toFixed(0), cls: 'hi' });
  card(pGrid, 'p.h2', 'H₂', { tween: (v) => String(Math.round(v)), cls: 'gas' });
  card(pGrid, 'p.co2', 'CO₂', { tween: (v) => String(Math.round(v)), cls: 'gas' });
  card(pGrid, 'p.nh3', 'NH₃', { tween: (v) => String(Math.round(v)), cls: 'gas' });
  card(pGrid, 'p.acc', 'İVME', { wide: true, cls: 'hi' });
  card(pGrid, 'p.link', 'ÇEKİM');
  card(pGrid, 'p.meta', 'PAKET', { wide: true });
}

function setPlain(key, html, cls = '') {
  const c = C[key];
  if (!c) return;
  if (c.val.innerHTML !== html) c.val.innerHTML = html;
  const want = `v ${cls}`.trim();
  if (c.root.className !== want) c.root.className = want;
}

function setTrend(key, dir) {
  const c = C[key];
  if (!c?.trend) return;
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

function setLink(key, link) {
  if (link?.pct != null) {
    const extra = [];
    if (link.rssiDbm != null) extra.push(`${link.rssiDbm} dBm`);
    const bars = signalBarsHtml(link.pct, { label: link.label, showPct: true });
    const tail = extra.length ? `<small class="sigextra"> · ${extra.join(' · ')}</small>` : '';
    setPlain(key, bars + tail, linkCls(link.pct));
  } else {
    setPlain(key, signalBarsHtml(null, { showPct: false }));
  }
}

function setLive(sectionId, on) {
  const live = document.querySelector(`#${sectionId} .tel-live`);
  const sec = document.getElementById(sectionId);
  if (live) live.hidden = !on;
  if (sec) sec.classList.toggle('is-live', !!on);
}

function isFresh(st, maxAgeMs = 5000) {
  const age = st?.stats?.ageMs;
  return st?.tel != null && age != null && age < maxAgeMs;
}

function isGy(t) {
  return t && (t._id === 3 || t._name === 'gy');
}

function renderRocket(st) {
  const live = isFresh(st);
  setLive('tel-rocket', live);
  if (!st?.tel) return;

  const t = st.tel;
  C['r.alt'].tween(t.altitude);
  setTrend('r.alt', st.vs > 1.5 ? 1 : st.vs < -1.5 ? -1 : 0);
  C['r.vs'].tween(st.vs);
  C['r.vs'].root.className = `v${st.vs < -30 ? ' warn' : ''}`;
  C['r.pressure'].tween(t.pressure);
  setPlain('r.angle', String(t.rocketAngle ?? '—'));
  C['r.maxAlt'].tween(st.maxAlt);
  const rec = RECOVERY[t.recovery] ?? String(t.recovery ?? '—');
  setPlain('r.recovery',
    `<span class="statdot${(t.recovery ?? 0) >= 2 ? ' ok' : ''}"></span>${rec}`,
    (t.recovery ?? 0) >= 2 ? 'ok' : '');
  setLink('r.link', st.link);
  setPlain('r.phase', st.phaseName ?? '—');
}

function renderPayload(st) {
  const live = isFresh(st);
  setLive('tel-payload', live);
  if (!st?.tel) return;

  const t = st.tel;
  C['p.alt'].tween(t.altitude);
  setTrend('p.alt', st.vs > 1.5 ? 1 : st.vs < -1.5 ? -1 : 0);
  C['p.vs'].tween(st.vs);
  C['p.pressure'].tween(t.pressure);
  setPlain('p.attitude', `${t.pitch.toFixed(1)}° / ${t.roll.toFixed(1)}°`);

  if (isGy(t) || t.tempC != null) {
    if (t.tempC != null) C['p.temp'].tween(t.tempC);
    if (t.humidity != null) C['p.humidity'].tween(t.humidity);
    if (t.h2 != null) C['p.h2'].tween(t.h2);
    if (t.co2 != null) C['p.co2'].tween(t.co2);
    if (t.nh3 != null) C['p.nh3'].tween(t.nh3);
    if (t.accX != null) {
      setPlain('p.acc',
        `${t.accX.toFixed(2)}<small> / </small>${t.accY.toFixed(2)}<small> / </small>${t.accZ.toFixed(2)}<small> g</small>`);
    }
  } else {
    const rec = RECOVERY[t.recovery] ?? String(t.recovery ?? '—');
    setPlain('p.attitude', String(t.rocketAngle ?? '—'));
    setPlain('p.temp', '—');
    setPlain('p.humidity', '—');
    setPlain('p.acc', rec);
  }

  setLink('p.link', st.link);
  const no = t.packetNo ?? t.packetSeq;
  const gps = st.gps;
  let meta = no != null ? `No ${no}` : (st.phaseName ?? '—');
  if (gps && (gps.lat || gps.lon)) {
    meta += ` · ${gps.gpsFix === 1 ? 'FIX' : 'NO FIX'}`;
    if (gps.satellites != null) meta += ` · ${gps.satellites} uydu`;
    if (gps.gpsAlt != null) meta += ` · GPS ${gps.gpsAlt.toFixed(0)} m`;
  }
  setPlain('p.meta', meta);
}

export function render() {
  renderRocket(store.sources.rocket);
  renderPayload(store.sources.payload);
}
