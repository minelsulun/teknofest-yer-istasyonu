// SpaceX tarzı görev zaman çizelgesi: geçilen düğüm dolar, aktif düğüm nabız atar.
// Kaynaklar: türetilmiş faz + firmware bitleri + kurtarma alanı (hangisi önce gelirse).

import { store } from '../store.js';

const NODES = [
  { key: 'ramp', label: 'RAMPA' },
  { key: 'launch', label: 'FIRLATMA' },
  { key: 'burnout', label: 'YANMA SONU' },
  { key: 'sep', label: 'AYRILMA + SÜRÜKLENME' },
  { key: 'main', label: 'ANA PARAŞÜT' },
  { key: 'landed', label: 'İNİŞ' },
];

let el, fill, nodeEls = [];

export function init() {
  el = document.getElementById('mission-bar');
  el.innerHTML = `
    <div class="mb-track"><div class="mb-fill" style="width:0%"></div></div>
    <div class="mb-nodes">${NODES.map((n) =>
      `<div class="mb-node"><div class="mb-dot"></div><span>${n.label}</span></div>`).join('')}</div>`;
  fill = el.querySelector('.mb-fill');
  nodeEls = [...el.querySelectorAll('.mb-node')];
}

function achieved(st) {
  const tel = st.tel;
  const rec = tel?.recovery ?? 0;
  const b = st.bits ?? {};
  return [
    true,
    st.phase >= 1 || b.launch,
    st.phase >= 2 || b.burnout,
    st.phase >= 3 || b.separation || b.drogue || rec >= 2,
    st.phase >= 4 || b.main || rec === 3 || rec === 4,
    st.phase >= 5 || b.landed,
  ];
}

export function render() {
  const st = store.selState();
  if (!st) return;
  const ach = achieved(st);
  let lastDone = 0;
  for (let i = 0; i < NODES.length; i++) if (ach[i]) lastDone = i;
  nodeEls.forEach((n, i) => {
    n.className = 'mb-node' + (i < lastDone ? ' done' : i === lastDone ? (lastDone === NODES.length - 1 ? ' done' : ' active') : '');
  });
  fill.style.width = `${(lastDone / (NODES.length - 1)) * 100}%`;
}
