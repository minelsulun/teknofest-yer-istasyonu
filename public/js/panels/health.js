// Paket sağlığı: protokolde sıra sayacı yok → kayıp yerine ölçülen Hz + son paket yaşı.

import { store } from '../store.js';

let body;

export function init() {
  body = document.getElementById('health-body');
}

function ageCls(ms) {
  if (ms == null) return 'bad';
  if (ms < 500) return 'good';
  if (ms < 2000) return 'meh';
  return 'bad';
}

export function render() {
  if (!store.sources || !Object.keys(store.sources).length) return;
  let html = '<table><tr><th></th><th>Hz</th><th>Yaş</th><th>Paket</th><th>Resync</th></tr>';
  for (const [name, st] of Object.entries(store.sources)) {
    const s = st.stats;
    const ratio = Math.min(1, s.hz / (s.nominalHz * 1.5));
    const hzCls = s.hz >= s.nominalHz * 0.7 ? 'good' : s.hz > 0 ? 'meh' : 'bad';
    const barCls = hzCls === 'good' ? '' : hzCls === 'meh' ? ' meh' : ' bad';
    html += `<tr>
      <td><b>${st.label}</b></td>
      <td class="${hzCls}">${s.hz}<span class="hzbar${barCls}"><i style="width:${Math.round(ratio * 100)}%"></i></span></td>
      <td class="${ageCls(s.ageMs)}">${s.ageMs == null ? '—' : s.ageMs < 10000 ? s.ageMs + ' ms' : Math.round(s.ageMs / 1000) + ' sn'}</td>
      <td>${s.total}</td>
      <td class="${s.resyncBytes > 0 ? 'meh' : ''}">${s.resyncBytes} B</td>
    </tr>`;
  }
  html += '</table>';
  if (body.innerHTML !== html) body.innerHTML = html;
}
