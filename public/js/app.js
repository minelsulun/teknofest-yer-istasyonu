import { connectWS } from './ws.js';
import { store } from './store.js';
import { apiPost } from './api.js';
import { arm, disarm, isArmed } from './lib/alarm.js';
import * as rocket3d from './panels/rocket3d.js';
import * as missionBar from './panels/missionBar.js';
import * as dataPanels from './panels/dataPanels.js';
import * as charts from './panels/charts.js';
import * as clock from './panels/clock.js';
import * as health from './panels/health.js';
import * as alerts from './panels/alerts.js';
import * as toast from './panels/toast.js';
import * as gpsMaps from './panels/gpsMaps.js';
import * as serialPanel from './panels/serialPanel.js';
import * as serialMonitor from './panels/serialMonitor.js';

// dirty olduğunda çizilen paneller (3D, grafikler ve gpsMaps ayrı bayraklarla ele alınır)
const PANELS = [missionBar, dataPanels, clock, health, alerts, toast, serialPanel, serialMonitor];

// ── üst bar ──────────────────────────────────────────────────
const led = document.getElementById('ws-led');
const badge = document.getElementById('mode-badge');
const missionBadge = document.getElementById('mission-badge');
function renderTopbar() {
  led.classList.toggle('on', store.connected);
  if (store.mode) {
    badge.textContent = { sim: 'SİMÜLASYON', serial: 'SERİ PORT', replay: 'REPLAY' }[store.mode] ?? store.mode;
    badge.className = `badge ${store.mode}`;
  } else if (!store.connected) {
    badge.textContent = 'SUNUCU YOK';
    badge.className = 'badge';
  }
  const mission = store.cfg?.mission?.name;
  if (mission && missionBadge.classList.contains('hidden')) {
    missionBadge.textContent = mission;
    missionBadge.classList.remove('hidden');
  }
}

// ── düğmeler + kısayollar ────────────────────────────────────
document.getElementById('btn-t0').onclick = () => apiPost('/api/t0').catch(() => {});

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
}
document.getElementById('btn-fs').onclick = toggleFullscreen;

const btnPresent = document.getElementById('btn-present');
function togglePresentation() {
  document.body.classList.toggle('presentation');
  btnPresent.classList.toggle('armed', document.body.classList.contains('presentation'));
  store.dirty = store.seriesDirty = store.gpsDirty = true;
}
btnPresent.onclick = togglePresentation;

const btnAudio = document.getElementById('btn-audio');
btnAudio.onclick = async () => {
  if (isArmed()) {
    disarm();
    btnAudio.textContent = '🔇 SES';
    btnAudio.classList.remove('armed');
  } else if (await arm()) {
    btnAudio.textContent = '🔊 SES AÇIK';
    btnAudio.classList.add('armed');
  }
};

document.addEventListener('keydown', (e) => {
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
  if (e.key === 'p' || e.key === 'P') togglePresentation();
  else if (e.key === 'f' || e.key === 'F') toggleFullscreen();
});

// Ekran uyumasın (Wake Lock — jest gerektirir, ilk tıklamada da dener)
let wakeLock = null;
async function requestWakeLock() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* izin yok */ }
}
requestWakeLock();
document.addEventListener('click', () => { if (!wakeLock) requestWakeLock(); }, { once: true });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') requestWakeLock();
});

// ── başlat ───────────────────────────────────────────────────
connectWS();
rocket3d.init();
charts.init();
serialPanel.init();
for (const p of PANELS) p.init?.();
gpsMaps.init();

// Duvar saati (üst bar sağ) — yerel saat, canlı
const wallEl = document.getElementById('wall-clock');
function tickWall() {
  if (!wallEl) return;
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset() / 60;
  wallEl.textContent = `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())} UTC${off >= 0 ? '+' : ''}${off}`;
}
tickWall();
setInterval(tickWall, 1000);

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  rocket3d.render(dt);   // her karede: slerp + orbit denetimi akıcılık ister
  gpsMaps.render();      // kendi gpsDirty bayrağıyla erken döner — ucuz

  if (store.dirty) {
    store.dirty = false;
    renderTopbar();
    for (const p of PANELS) p.render();
  }
  if (store.seriesDirty) {
    store.seriesDirty = false;
    charts.render();
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
