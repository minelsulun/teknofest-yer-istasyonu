import { store } from '../store.js';

let body;

export function init() {
  body = document.getElementById('gps-body');
  body.innerHTML = `
    <div class="coords" id="gps-coords">— , —</div>
    <div class="meta">
      <span id="gps-fix" class="fix">FIX YOK</span>
      <span id="gps-sats">0 uydu</span>
      <span id="gps-hdop">HDOP —</span>
      <span id="gps-speed">— km/h</span>
      <span id="gps-age"></span>
    </div>
    <div style="margin-top:8px"><button class="btn small" id="gps-copy">KOORDİNATI KOPYALA</button></div>`;
  document.getElementById('gps-copy').onclick = () => {
    const g = store.selState()?.gps;
    if (g) navigator.clipboard?.writeText(`${g.lat.toFixed(6)}, ${g.lon.toFixed(6)}`).catch(() => {});
  };
}

const set = (id, text) => {
  const e = document.getElementById(id);
  if (e.textContent !== text) e.textContent = text;
};

export function render() {
  const st = store.selState();
  const g = st?.gps;
  if (!g) return;
  set('gps-coords', `${g.lat.toFixed(6)}, ${g.lon.toFixed(6)}`);
  const fixEl = document.getElementById('gps-fix');
  fixEl.textContent = g.gpsFix ? 'FIX' : 'FIX YOK';
  fixEl.className = `fix ${g.gpsFix ? 'ok' : 'bad'}`;
  set('gps-sats', `${g.satellites} uydu`);
  set('gps-hdop', `HDOP ${g.hdop.toFixed(1)}`);
  set('gps-speed', `${g.speedKmh.toFixed(1)} km/h`);
  const age = st.gpsAgeMs;
  set('gps-age', age == null ? '' : age > 5000 ? `son fix ${(age / 1000).toFixed(0)} sn önce` : '');
}
