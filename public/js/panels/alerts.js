// Aktif hata kartları (E-kod, önem rengi, ACK) + terminal tarzı olay günlüğü.

import { store } from '../store.js';
import { apiPost } from '../api.js';

let alertsEl, logEl;
let renderedEvents = 0;
let hover = false;

export function init() {
  alertsEl = document.getElementById('alerts');
  logEl = document.getElementById('eventlog');
  logEl.addEventListener('mouseenter', () => { hover = true; });
  logEl.addEventListener('mouseleave', () => { hover = false; });
}

function alertsHtml() {
  if (!store.errors.length) {
    return '<div class="empty">Aktif hata yok</div>';
  }
  return store.errors.map((e) => {
    const ageS = e.since != null ? Math.max(0, Math.floor(store.now - e.since / 1000)) : null;
    const age = ageS == null ? '' : ageS < 60 ? `${ageS} sn` : `${Math.floor(ageS / 60)} dk`;
    return `
    <div class="alert ${e.severity}${e.acked ? ' acked' : ''}">
      <button class="btn small" data-code="${e.code}" data-src="${e.source}">ACK</button>
      <div class="head"><span class="code">${e.code}</span> ${e.title}
        <span class="src">${e.source}</span><span class="age">${age}</span></div>
      <div class="hint">${e.detail ?? e.hint}</div>
    </div>`;
  }).join('');
}

export function render() {
  const html = alertsHtml();
  if (alertsEl.innerHTML !== html) {
    alertsEl.innerHTML = html;
    for (const b of alertsEl.querySelectorAll('button[data-code]')) {
      b.onclick = () => apiPost('/api/ack', { code: b.dataset.code, source: b.dataset.src }).catch(() => {});
    }
  }

  // olay günlüğü: yalnız yeni olayları ekle
  if (store.eventsDirty || store.events.length < renderedEvents) {
    store.eventsDirty = false;
    if (store.events.length < renderedEvents) { // hello ile sıfırlandı
      logEl.innerHTML = '';
      renderedEvents = 0;
    }
    const frag = document.createDocumentFragment();
    for (let i = renderedEvents; i < store.events.length; i++) {
      const ev = store.events[i];
      const d = document.createElement('div');
      d.className = `ev ${ev.severity ?? 'INFO'}`;
      const ts = new Date().toTimeString().slice(0, 8);
      d.innerHTML = `<span class="t">[${ts}]</span> ${ev.code ? ev.code + ' ' : ''}${ev.message}`;
      frag.appendChild(d);
    }
    renderedEvents = store.events.length;
    logEl.appendChild(frag);
    while (logEl.childElementCount > 250) logEl.firstElementChild.remove();
    if (!hover) logEl.scrollTop = logEl.scrollHeight;
  }
}
