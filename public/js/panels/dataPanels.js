// Sol sütun veri kartları: ROKET ve GÖREV YÜKÜ.
// YALNIZCA gerçek telemetri alanları gösterilir (ivme/batarya/RSSI/sıcaklık/nem YOK).
// Roket kartında yaw ile sürülen dekoratif pusula. Gaz/ek alanlar geldiğinde grid'e satır eklemek yeter.

import { store } from '../store.js';

const RECOVERY = { 0: 'AÇILMADI', 2: 'SÜRÜKLENME', 3: 'ANA', 4: 'İKİSİ DE' };
const num = (v, d = 1) => (v == null || Number.isNaN(v) ? '—' : v.toFixed(d));

// Kart tanımları: her satır [etiket, birim, seçici(st)->değer, sınıf?]
const ROCKET_ROWS = [
  ['DİKEY HIZ', 'm/s', (st) => (st.vs > 0 ? '+' : '') + num(st.vs, 1), 'am'],
  ['BASINÇ', 'hPa', (st) => num(st.tel?.pressure, 1)],
  ['PITCH / ROLL', '°', (st) => `${num(st.tel?.pitch, 1)} / ${num(st.tel?.roll, 1)}`],
  ['YAW', '°', (st) => num(st.tel?.yaw, 1)],
  ['ROKET AÇISI', '° dikeyden', (st) => (st.tel ? String(st.tel.rocketAngle) : '—')],
  ['MAKS. İRTİFA', 'm', (st) => num(st.maxAlt, 0)],
  ['KURTARMA', '', (st) => RECOVERY[st.tel?.recovery] ?? '—'],
];

const PAYLOAD_ROWS = [
  ['DİKEY HIZ', 'm/s', (st) => (st.vs > 0 ? '+' : '') + num(st.vs, 1), 'am'],
  ['HIZ', 'km/h', (st) => num(st.gps?.speedKmh, 0)],
  ['ENLEM', '°', (st) => (st.gps ? st.gps.lat.toFixed(5) : '—')],
  ['BOYLAM', '°', (st) => (st.gps ? st.gps.lon.toFixed(5) : '—')],
  ['GPS UYDU', '', (st) => (st.gps ? String(st.gps.satellites) : '—')],
  ['HDOP', '', (st) => num(st.gps?.hdop, 1)],
  ['KURTARMA', '', (st) => RECOVERY[st.tel?.recovery] ?? '—'],
];

const COMPASS = `
  <svg class="compass" viewBox="0 0 80 80">
    <circle class="ring" cx="40" cy="40" r="37"/>
    <circle class="ring2" cx="40" cy="40" r="30" stroke-dasharray="3 4"/>
    <circle class="ring" cx="40" cy="40" r="21"/>
    <path class="tick" d="M40 4v7 M40 76v-7 M4 40h7 M76 40h-7"/>
    <circle class="hub" cx="40" cy="40" r="2.5"/>
    <line class="needle" x1="40" y1="40" x2="40" y2="16" transform="rotate(0 40 40)"/>
  </svg>`;

const cards = []; // {st-source, els}

function build(containerId, source, rows, withCompass) {
  const el = document.getElementById(containerId);
  const rowsHtml = rows.map((_, i) =>
    `<span class="k"></span><span class="v" data-i="${i}"></span>`).join('');
  el.innerHTML = `
    <div class="dpanel-top">
      ${withCompass ? COMPASS : ''}
      <div class="dpanel-big">
        <span class="lbl">İRTİFA${withCompass ? ' (BARO)' : ''}</span>
        <span class="val${withCompass ? '' : ' plain'}"><span class="alt">—</span><small>m</small></span>
        <span class="dpanel-status${withCompass ? '' : ' am'}"><span class="dot ${withCompass ? 'gr' : 'am'}"></span><span class="stxt">—</span></span>
      </div>
    </div>
    <div class="ddiv"></div>
    <div class="dgrid">${rowsHtml}</div>`;

  const ks = el.querySelectorAll('.dgrid .k');
  rows.forEach((r, i) => { ks[i].textContent = r[0]; });

  cards.push({
    source, rows, withCompass,
    alt: el.querySelector('.alt'),
    stxt: el.querySelector('.stxt'),
    needle: withCompass ? el.querySelector('.needle') : null,
    vals: [...el.querySelectorAll('.dgrid .v')],
  });
}

export function init() {
  build('data-rocket', 'rocket', ROCKET_ROWS, true);
  build('data-payload', 'payload', PAYLOAD_ROWS, false);
}

function set(el, txt) { if (el.textContent !== txt) el.textContent = txt; }

export function render() {
  for (const c of cards) {
    const st = store.sources[c.source];
    if (!st) continue;
    set(c.alt, num(st.tel?.altitude, 1));
    set(c.stxt, `DURUM: ${st.phaseName ?? '—'}`);
    if (c.needle && st.tel) {
      const rot = `rotate(${st.tel.yaw.toFixed(0)} 40 40)`;
      if (c.needle.getAttribute('transform') !== rot) c.needle.setAttribute('transform', rot);
    }
    c.rows.forEach((r, i) => {
      const v = c.vals[i];
      const unit = r[1];
      const txt = r[2](st);
      const want = unit ? `${txt} <u>${unit}</u>` : txt;
      if (v.innerHTML !== want) v.innerHTML = want;
      const cls = `v${r[3] ? ' ' + r[3] : ''}`;
      if (v.className !== cls) v.className = cls;
    });
  }
}
