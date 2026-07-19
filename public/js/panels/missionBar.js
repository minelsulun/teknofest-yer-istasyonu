// SpaceX tarzı görev zaman çizelgesi: ikonlu düğümler, tamamlananın altında T+ damgası,
// aktif düğümde nabız. Kaynaklar: türetilmiş faz + firmware bitleri + kurtarma alanı.
// T+ damgaları backend faz/kurtarma olaylarındaki tPlus alanından gelir (hello backfill dahil).

import { store } from '../store.js';

const ICONS = {
  ramp: '<path d="M6.5 14V6l1.5-3 1.5 3v8M4 14h8M10.5 9h1.8M3.7 9h1.8"/>',
  launch: '<path d="M8 1.5c1.8 1.8 2.3 4.5 2.3 6.5L8 10 5.7 8c0-2 .5-4.7 2.3-6.5zM8 10v2.5M6.3 13.4c.6 1 2.8 1 3.4 0"/>',
  burnout: '<path d="M5.4 8.6c0-2.6 2.6-6 2.6-6s2.6 3.4 2.6 6a2.6 2.6 0 11-5.2 0z" opacity=".5"/><path d="M3 13.5L13 2.5"/>',
  sep: '<path d="M4 7.5a4 4 0 018 0M4 7.5l4 4.5 4-4.5M8 12v2"/>',
  main: '<path d="M2.5 8a5.5 5.5 0 0111 0M2.5 8L8 14l5.5-6M8 14v.5M5.2 8L8 14M10.8 8L8 14"/>',
  landed: '<path d="M2.5 13.5h11M5.5 9.5l2 2 3.5-4"/>',
};

const NODES = [
  { key: 'ramp', label: 'RAMPA' },
  { key: 'launch', label: 'FIRLATMA' },
  { key: 'burnout', label: 'YANMA SONU' },
  { key: 'sep', label: 'AYRILMA + SÜRÜKLENME' },
  { key: 'main', label: 'ANA PARAŞÜT' },
  { key: 'landed', label: 'İNİŞ' },
];

let el, fill, nodeEls = [], timeEls = [];

export function init() {
  el = document.getElementById('mission-bar');
  el.innerHTML = `
    <div class="mb-track"><div class="mb-fill" style="width:0%"></div></div>
    <div class="mb-nodes">${NODES.map((n) => `
      <div class="mb-node">
        <div class="mb-dot"><svg viewBox="0 0 16 16">${ICONS[n.key]}</svg></div>
        <span>${n.label}</span>
        <div class="mb-time"></div>
      </div>`).join('')}</div>`;
  fill = el.querySelector('.mb-fill');
  nodeEls = [...el.querySelectorAll('.mb-node')];
  timeEls = [...el.querySelectorAll('.mb-time')];
}

function achieved(st) {
  const rec = st.tel?.recovery ?? 0;
  const b = st.bits ?? {};
  return [
    true,
    st.phase >= 1 || b.launch,
    st.phase >= 2 || b.burnout,
    st.phase >= 3 || b.drogue || (b.minAltitude && b.angleCondition) || rec >= 2,
    st.phase >= 4 || b.main || b.mainThreshold || rec === 3 || rec === 4,
    st.phase >= 5,
  ];
}

// Olay geçmişinden düğüm → en erken T+ eşlemesi (seçili kaynak)
function nodeTimes() {
  const src = store.sel;
  const t = {};
  const take = (key, tPlus) => {
    if (tPlus == null) return;
    if (t[key] === undefined || tPlus < t[key]) t[key] = tPlus;
  };
  for (const ev of store.events) {
    if (ev.source !== src || ev.tPlus == null) continue;
    if (ev.kind === 'phase') {
      if (ev.phase === 1) take('launch', ev.tPlus);
      else if (ev.phase === 2) take('burnout', ev.tPlus);
      else if (ev.phase === 3) take('sep', ev.tPlus);
      else if (ev.phase === 4) take('main', ev.tPlus);
      else if (ev.phase === 5) take('landed', ev.tPlus);
    } else if (ev.kind === 'recovery') {
      if (ev.recovery === 2) take('sep', ev.tPlus);
      else if (ev.recovery === 3 || ev.recovery === 4) take('main', ev.tPlus);
    }
  }
  return t;
}

const fmtT = (s) => `T+${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function render() {
  const st = store.selState();
  if (!st) return;
  const ach = achieved(st);
  let lastDone = 0;
  for (let i = 0; i < NODES.length; i++) if (ach[i]) lastDone = i;

  const times = nodeTimes();
  nodeEls.forEach((n, i) => {
    const cls = 'mb-node' + (i < lastDone ? ' done' : i === lastDone ? (lastDone === NODES.length - 1 ? ' done' : ' active') : '');
    if (n.className !== cls) n.className = cls;
    const tv = ach[i] && times[NODES[i].key] !== undefined ? fmtT(times[NODES[i].key]) : '';
    if (timeEls[i].textContent !== tv) timeEls[i].textContent = tv;
  });
  fill.style.width = `${(lastDone / (NODES.length - 1)) * 100}%`;
}
