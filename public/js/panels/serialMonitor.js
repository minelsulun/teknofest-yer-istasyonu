// SERİPORT monitörü: gerçek gelen paketlerin çözülmüş satırı + ham hex (canlı terminal).
// Veri kaynağı: backend Hub.pktLog → WS frame.pktLog → store.serialLog.
// Başlık meta'sı (#sm-meta) mod + toplam paket; paket sağlık tablosu health.js'te (#health-body).

import { store } from '../store.js';

let body, meta;

export function init() {
  body = document.getElementById('serial-monitor');
  meta = document.getElementById('sm-meta');
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const shortTime = (line) => line.replace(/^\[(\d\d:\d\d:\d\d)\.\d+\]\s*/, '$1 ');
const spaceHex = (h) => (h ? h.toUpperCase().match(/../g).join(' ') : '');

export function render() {
  if (store.serialDirty) {
    store.serialDirty = false;
    const log = store.serialLog;
    if (!log.length) {
      body.innerHTML = '<div class="sm-empty">SERİ VERİ BEKLENİYOR…</div>';
    } else {
      const recent = log.slice(-8);
      const rows = [];
      recent.forEach((e, i) => {
        const p = e.id === 2 ? ' p' : '';
        const last = i === recent.length - 1;
        rows.push(`<div class="sm-line"><span class="tag${p}">[RX]</span> <span class="txt">${esc(shortTime(e.line))}</span></div>`);
        rows.push(`<div class="sm-line"><span class="tag${p}">P${e.id} HEX(${e.hex.length / 2})</span> <span class="hex">${spaceHex(e.hex)}</span>${last ? '<span class="sm-cursor"></span>' : ''}</div>`);
      });
      body.innerHTML = rows.join('');
      body.scrollTop = body.scrollHeight;
    }
  }

  // meta: mod + toplam paket sayısı
  if (meta) {
    let total = 0;
    for (const st of Object.values(store.sources)) total += st.stats?.total ?? 0;
    const mode = { sim: 'SİM', serial: 'SERİ', replay: 'REPLAY' }[store.mode] ?? '—';
    const txt = `${mode} · ${total} PKT`;
    if (meta.textContent !== txt) meta.textContent = txt;
  }
}
