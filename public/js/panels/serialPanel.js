// Bağlantı paneli: gerçek seri port seçimi (kaynak ataması!) + simülatör denetimi.
// Kaynak ataması kritiktir: protokolde kaynak ID'si olmadığından "hangi port hangi araç"
// bilgisini operatör verir.

import { store } from '../store.js';
import { apiGet, apiPost } from '../api.js';

let body, status;
const FAULTS = ['garbage', 'dropbytes', 'freeze', 'gpsdrop', 'silence'];

export function init() {
  body = document.getElementById('serial-body');
  body.innerHTML = `
    <div class="srow"><label>Kaynak</label><select id="sp-source"></select></div>
    <p style="margin:0 0 4px;font-size:11px;color:var(--dim);line-height:1.35">
      Tek COM yeter: <code>[UKB]</code> → roket, <code>[GY]</code> → görev yükü (otomatik).
      Kaynak seçimi yalnızca portun hangi adla açılacağını belirler.
    </p>
    <div class="srow"><label>Port</label><select id="sp-port"></select>
      <button class="btn small" id="sp-refresh" title="Portları yenile">↻</button></div>
    <div class="srow"><label>Baud</label><select id="sp-baud"></select></div>
    <div class="srow">
      <button class="btn" id="sp-connect">BAĞLAN</button>
      <button class="btn" id="sp-disconnect">KES</button>
    </div>
    <hr style="border-color:var(--border);margin:4px 0">
    <div class="srow"><label>Mock</label>
      <button class="btn" id="sp-mock-start">BAŞLAT</button>
      <button class="btn" id="sp-mock-stop">DURDUR</button></div>
    <div class="srow"><label>Hz / Hızı</label>
      <input id="sp-rate" type="number" value="10" min="1" max="200" style="width:70px">
      <input id="sp-scale" type="number" value="1" min="0.1" max="20" step="0.5" style="width:70px" title="zaman ölçeği"></div>
    <div class="faults" id="sp-faults">${FAULTS.map((f) =>
      `<label><input type="checkbox" value="${f}">${f}</label>`).join('')}</div>
    <div id="sp-status" style="color:var(--dim)"></div>`;
  status = document.getElementById('sp-status');

  const say = (msg, bad = false) => {
    status.textContent = msg;
    status.style.color = bad ? 'var(--red)' : 'var(--dim)';
  };

  document.getElementById('sp-refresh').onclick = loadPorts;
  document.getElementById('sp-connect').onclick = async () => {
    try {
      await apiPost('/api/connect', {
        source: val('sp-source'),
        path: val('sp-port'),
        baudRate: Number(val('sp-baud')),
      });
      say('bağlandı');
      pollHealth();
    } catch (e) { say(e.message, true); }
  };
  document.getElementById('sp-disconnect').onclick = async () => {
    await apiPost('/api/disconnect', { source: val('sp-source') }).catch(() => {});
    say('kesildi'); pollHealth();
  };
  document.getElementById('sp-mock-start').onclick = async () => {
    const faults = [...document.querySelectorAll('#sp-faults input:checked')].map((c) => c.value);
    try {
      await apiPost('/api/mock', {
        action: 'start',
        rateHz: Number(val('sp-rate')),
        timeScale: Number(val('sp-scale')),
        faults,
      });
      say('mock başladı'); pollHealth();
    } catch (e) { say(e.message, true); }
  };
  document.getElementById('sp-mock-stop').onclick = async () => {
    await apiPost('/api/mock', { action: 'stop' }).catch(() => {});
    say('mock durdu'); pollHealth();
  };

  loadPorts();
  pollHealth();
  setInterval(pollHealth, 4000);
}

const val = (id) => document.getElementById(id).value;

async function loadPorts() {
  try {
    const { ports, open } = await apiGet('/api/ports');
    const sel = document.getElementById('sp-port');
    sel.innerHTML = ports.length
      ? ports.map((p) => `<option value="${p.path}">${p.path}${p.manufacturer ? ` (${p.manufacturer})` : ''}</option>`).join('')
      : '<option value="">— port yok —</option>';
    maybeHighlight(open);
  } catch { /* sunucu yoksa sessiz */ }
}

// Seri moddayız ama hiç port bağlı değil → paneli görünür kıl ve dikkat çek (bir kez)
let highlighted = false;
function maybeHighlight(open) {
  if (highlighted || store.mode !== 'serial' || Object.keys(open ?? {}).length > 0) return;
  highlighted = true;
  const panel = document.getElementById('serial-panel');
  panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  panel.classList.add('attention');
  setTimeout(() => panel.classList.remove('attention'), 3600);
}

async function pollHealth() {
  try {
    const h = await apiGet('/api/health');
    store.mode = h.mode;
    store.dirty = true;
    if (!highlighted && store.mode === 'serial') loadPorts(); // mod netleşince vurgu şansı
  } catch { store.mode = null; }
}

export function render() {
  if (!store.cfg) return;
  const srcSel = document.getElementById('sp-source');
  if (srcSel.options.length === 0) {
    srcSel.innerHTML = Object.entries(store.cfg.sources)
      .map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
    const baudSel = document.getElementById('sp-baud');
    baudSel.innerHTML = store.cfg.bauds
      .map((b) => `<option ${b === store.cfg.defaultBaud ? 'selected' : ''}>${b}</option>`).join('');
  }
}
