// CRIT hata bildirimleri: sağ üstte toast + (arm edilmişse) sesli alarm.
// Tetik: yeni gelen olaylar arasında kind='error' & severity='CRIT'.

import { store } from '../store.js';
import { beep } from '../lib/alarm.js';

let box;
let scanned = 0;

export function init() {
  box = document.getElementById('toasts');
}

function show(ev) {
  const d = document.createElement('div');
  d.className = 'toast';
  d.innerHTML = `${ev.code ?? 'KRİTİK'} — ${ev.message}<small>kapatmak için tıkla</small>`;
  d.onclick = () => dismiss(d);
  box.appendChild(d);
  setTimeout(() => dismiss(d), 8000);
  while (box.childElementCount > 4) box.firstElementChild.remove();
}

function dismiss(d) {
  if (!d.isConnected) return;
  d.classList.add('gone');
  setTimeout(() => d.remove(), 320);
}

export function render() {
  if (scanned > store.events.length) scanned = 0; // hello ile sıfırlandı
  let crit = 0;
  for (; scanned < store.events.length; scanned++) {
    const ev = store.events[scanned];
    if (ev.kind === 'error' && ev.severity === 'CRIT') { show(ev); crit++; }
  }
  if (crit) beep(3);
}
