// İki AYRI gerçek harita (Leaflet + OSM): ROKET (cyan) ve GÖREV YÜKÜ (amber).
// Karolar sunucudaki /tiles proxy'sinden gelir (yerel önbellek → yoksa OSM'den indirilip kaydedilir).
// Her harita kendi izini takip eder; koordinat kopyalama fix varken çalışır.
// Roket↔görev yükü arası mesafe roket haritasının köşesinde gösterilir.
//
// FIRLATMA NOKTASI: manuel lat/lon veya cihaz konumu. Mesafe/kerteriz bu noktaya göre.
// Öncelik: kayıtlı manuel/cihaz → tarayıcı geolocation → config launchSite → ilk GPS.

import { store } from '../store.js';

const COLORS = { rocket: '#5f9aa1', payload: '#c39a5c' };
const MAPS = {
  rocket: { mapEl: 'map-rocket', coordsEl: 'rk-coords', copyEl: 'rk-copy' },
  payload: { mapEl: 'map-payload', coordsEl: 'pl-coords', copyEl: 'pl-copy' },
};
const SRC_LABEL = { device: 'cihaz', manual: 'manuel', config: 'config', gps: 'ilk GPS' };
const DEFAULT_VIEW = [38.6841, 33.1936];

const M = {}; // name → { map, line, dot, launch, coords }
let distEl = null, followBtn, latIn, lonIn, srcEl;
let follow = true;
let lastOriginKey = '';

function makeMap(name) {
  const cfg = MAPS[name];
  const el = document.getElementById(cfg.mapEl);
  const map = L.map(el, { zoomControl: true, attributionControl: true });
  map.attributionControl.setPrefix(false);
  map.setView(DEFAULT_VIEW, 13);
  L.tileLayer('/tiles/{z}/{x}/{y}.png', { minZoom: 3, maxZoom: 17, attribution: '© OpenStreetMap' }).addTo(map);

  const color = COLORS[name];
  const line = L.polyline([], { color, weight: 3, opacity: 0.9 }).addTo(map);
  const dot = L.circleMarker([0, 0], {
    radius: 6, color: '#040506', weight: 2, fillColor: color, fillOpacity: 0.95, opacity: 0,
  }).addTo(map);
  const launch = L.circleMarker([0, 0], {
    radius: 5, color: '#040506', weight: 2, fillColor: '#e6ebed', fillOpacity: 0.9, opacity: 0,
  }).addTo(map).bindTooltip('Fırlatma', { direction: 'top' });

  M[name] = { map, line, dot, launch, coords: document.getElementById(cfg.coordsEl) };

  map.on('dragstart', () => setFollow(false));
  el.addEventListener('wheel', () => setFollow(false), { passive: true });
  new ResizeObserver(() => { if (el.clientWidth > 0) map.invalidateSize(); }).observe(el);

  document.getElementById(cfg.copyEl).onclick = () => {
    const g = store.sources[name]?.gps;
    if (g?.gpsFix === 1) navigator.clipboard?.writeText(`${g.lat.toFixed(6)}, ${g.lon.toFixed(6)}`).catch(() => {});
  };
}

export function init() {
  makeMap('rocket');
  makeMap('payload');

  // Roket haritasına roket↔görev yükü mesafe rozeti
  distEl = document.createElement('div');
  distEl.id = 'gps-dist';
  document.getElementById('mp-rocket').appendChild(distEl);

  // FIRLATMA NOKTASI kontrolleri
  followBtn = document.getElementById('drift-follow');
  latIn = document.getElementById('do-lat');
  lonIn = document.getElementById('do-lon');
  srcEl = document.getElementById('do-src');

  followBtn.onclick = () => setFollow(!follow);
  document.getElementById('do-apply').onclick = () => {
    if (store.setLaunchOrigin(latIn.value, lonIn.value, 'manual')) { syncInputs(); focusOrigin(); }
    else srcEl.textContent = 'geçersiz lat/lon';
  };
  const applyOnEnter = (e) => { if (e.key === 'Enter') document.getElementById('do-apply').click(); };
  latIn.addEventListener('keydown', applyOnEnter);
  lonIn.addEventListener('keydown', applyOnEnter);
  document.getElementById('do-geo').onclick = () => requestDeviceOrigin(true);

  // Kayıtlı orijin → yoksa cihaz konumu
  if (!store.loadLaunchOriginFromStorage()) requestDeviceOrigin(false);
  else { syncInputs(); focusOrigin(); }
}

function requestDeviceOrigin(force) {
  if (!navigator.geolocation) { srcEl.textContent = 'konum API yok'; return; }
  srcEl.textContent = 'konum alınıyor…';
  navigator.geolocation.getCurrentPosition(
    (pos) => { store.setLaunchOrigin(pos.coords.latitude, pos.coords.longitude, 'device', { force }); syncInputs(); focusOrigin(); },
    () => {
      if (!store.launchOrigin && store.cfg?.launchSite) {
        store.setLaunchOrigin(store.cfg.launchSite.lat, store.cfg.launchSite.lon, 'config', { force: false });
        syncInputs(); focusOrigin();
      }
      srcEl.textContent = store.launchOrigin ? (SRC_LABEL[store.launchOrigin.source] ?? store.launchOrigin.source) : 'konum reddedildi';
    },
    { enableHighAccuracy: true, timeout: 8000, maximumAge: 60_000 },
  );
}

function syncInputs() {
  const o = store.launchOrigin;
  if (!o) return;
  if (document.activeElement !== latIn) latIn.value = o.lat.toFixed(6);
  if (document.activeElement !== lonIn) lonIn.value = o.lon.toFixed(6);
  srcEl.textContent = SRC_LABEL[o.source] ?? o.source;
  lastOriginKey = `${o.lat},${o.lon}`;
}

function focusOrigin() {
  const o = store.launchOrigin;
  if (!o) return;
  for (const rec of Object.values(M)) {
    rec.launch.setLatLng([o.lat, o.lon]);
    rec.launch.setStyle({ opacity: 1 });
    if (follow) rec.map.setView([o.lat, o.lon], Math.max(rec.map.getZoom(), 13));
  }
  store.gpsDirty = true;
}

function setFollow(on) {
  follow = on;
  followBtn.classList.toggle('armed', on);
  if (on) store.gpsDirty = true;
}

const fmtDist = (m) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`);

// Haversine (m) — iki aracın anlık konumu arası
function haversine(a, b) {
  const R = 6371000, toRad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toRad, dLon = (b.lon - a.lon) * toRad;
  const la1 = a.lat * toRad, la2 = b.lat * toRad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function render() {
  // hello/config gecikmeli gelirse orijin hâlâ boşsa config'ten doldur
  if (!store.launchOrigin && store.cfg?.launchSite) {
    store.setLaunchOrigin(store.cfg.launchSite.lat, store.cfg.launchSite.lon, 'config', { force: false });
    syncInputs(); focusOrigin();
  }

  if (!store.gpsDirty) return;
  const anyReady = Object.values(M).some((r) => r.map.getContainer().clientWidth > 0);
  if (!anyReady) return;
  store.gpsDirty = false;

  const o = store.launchOrigin;
  if (o) {
    const key = `${o.lat},${o.lon}`;
    if (key !== lastOriginKey) syncInputs();
  }

  for (const [name, rec] of Object.entries(M)) {
    if (!rec.map.getContainer().clientWidth) continue;
    const tr = store.gpsTrack[name];
    const st = store.sources[name];
    const g = st?.gps;
    const bounds = [];
    if (o) { rec.launch.setLatLng([o.lat, o.lon]); rec.launch.setStyle({ opacity: 1 }); bounds.push([o.lat, o.lon]); }

    if (tr && tr.ll.length) {
      rec.line.setLatLngs(tr.ll);
      const last = tr.ll[tr.ll.length - 1];
      rec.dot.setLatLng(last);
      rec.dot.setStyle({ opacity: 1 });
      bounds.push(last);
    }
    if (follow && bounds.length) {
      if (bounds.length > 1) rec.map.fitBounds(L.latLngBounds(bounds).pad(0.3), { animate: false, maxZoom: 16 });
      else rec.map.setView(bounds[0], Math.max(rec.map.getZoom(), 14));
    }

    const hasFix = g?.gpsFix === 1;
    let ctext = hasFix
      ? `${g.lat.toFixed(6)}° · ${g.lon.toFixed(6)}° · SAT ${String(g.satellites).padStart(2, '0')}`
      : 'FIX YOK';
    if (hasFix && tr?.last) ctext += ` · ${fmtDist(tr.last.distM)} @ ${Math.round(tr.last.bearingDeg)}°`;
    if (rec.coords.textContent !== ctext) rec.coords.textContent = ctext;
  }

  // Roket ↔ görev yükü mesafesi (ikisinde de fix varsa)
  const gr = store.sources.rocket?.gps, gp = store.sources.payload?.gps;
  const dtxt = (gr?.gpsFix === 1 && gp?.gpsFix === 1) ? `ARADAKİ MESAFE ${fmtDist(haversine(gr, gp))}` : '';
  if (distEl && distEl.textContent !== dtxt) distEl.textContent = dtxt;
}
