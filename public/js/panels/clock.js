import { store } from '../store.js';

let el;

export function init() {
  el = document.getElementById('clock');
}

export function render() {
  const st = store.selState();
  let text = 'T− --:--.-';
  let neg = true;
  if (st?.t0 != null) {
    const dt = store.now - st.t0;
    const sign = dt < 0 ? 'T−' : 'T+';
    const a = Math.abs(dt);
    const mm = String(Math.floor(a / 60)).padStart(2, '0');
    const ss = String(Math.floor(a % 60)).padStart(2, '0');
    const d = Math.floor((a % 1) * 10);
    text = `${sign} ${mm}:${ss}.${d}`;
    neg = dt < 0;
  }
  if (el.textContent !== text) el.textContent = text;
  el.classList.toggle('neg', neg);
}
