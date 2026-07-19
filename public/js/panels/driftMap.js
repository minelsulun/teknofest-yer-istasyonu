// Sürüklenme izi — GERÇEK HARİTA (Leaflet + OSM).
// Karolar sunucudaki /tiles proxy'sinden gelir: yerel önbellek → yoksa OSM'den indirilip
// kaydedilir (evde gezinti = otomatik önbellek). Sahada internetsiz: önbellek + vektörler.
// Roket izi cyan, görev yükü amber; altta kurtarma ekibi için mesafe @ kerteriz.
// TAKİP: harita son konumlara otomatik çerçevelenir; sürükleyince kapanır.
//
// Başlangıç (orijin): mesafe/kerteriz + "Fırlatma" işareti buradan.
// Öncelik: kayıtlı manuel/cihaz → tarayıcı geolocation → config launchSite → ilk GPS.

import { store } from '../store.js';

const COLORS = { rocket: '#4dd2ff', payload: '#ffb454' };
const SRC_LABEL = { device: 'cihaz', manual: 'manuel', config: 'config', gps: 'ilk GPS' };

let map, info, followBtn, latIn, lonIn, srcEl;
let lines = {}, dots = {};
let launchDot = null;
let follow = true;
let viewInit = false;
let lastOriginKey = '';

export function init() {
  const el = document.getElementById('drift-map');
  info = document.getElementById('drift-info');
  followBtn = document.getElementById('drift-follow');
  latIn = document.getElementById('do-lat');
  lonIn = document.getElementById('do-lon');
  srcEl = document.getElementById('do-src');

  map = L.map(el, { zoomControl: true, attributionControl: true });
  map.attributionControl.setPrefix(false);
  map.setView([38.6841, 33.1936], 13);
  L.tileLayer('/tiles/{z}/{x}/{y}.png', {
    minZoom: 3, maxZoom: 17, attribution: '© OpenStreetMap',
  }).addTo(map);

  for (const [name, color] of Object.entries(COLORS)) {
    lines[name] = L.polyline([], { color, weight: 3, opacity: 0.9 }).addTo(map);
    dots[name] = L.circleMarker([0, 0], {
      radius: 6, color: '#0a0f16', weight: 2, fillColor: color, fillOpacity: 0.95,
      opacity: 0,
    }).addTo(map);
  }
  launchDot = L.circleMarker([0, 0], {
    radius: 5, color: '#0a0f16', weight: 2, fillColor: '#e6edf5', fillOpacity: 0.9, opacity: 0,
  }).addTo(map).bindTooltip('Başlangıç', { direction: 'top' });

  map.on('dragstart', () => setFollow(false));
  el.addEventListener('wheel', () => setFollow(false), { passive: true });
  followBtn.onclick = () => setFollow(!follow);

  document.getElementById('do-apply').onclick = () => {
    if (store.setLaunchOrigin(latIn.value, lonIn.value, 'manual')) {
      syncInputs();
      focusOrigin();
    } else {
      srcEl.textContent = 'geçersiz lat/lon';
    }
  };
  const applyOnEnter = (e) => { if (e.key === 'Enter') document.getElementById('do-apply').click(); };
  latIn.addEventListener('keydown', applyOnEnter);
  lonIn.addEventListener('keydown', applyOnEnter);
  document.getElementById('do-geo').onclick = () => requestDeviceOrigin(true);

  new ResizeObserver(() => {
    if (el.clientWidth > 0) map.invalidateSize();
  }).observe(el);

  // Kayıtlı orijin → yoksa cihaz konumu
  if (!store.loadLaunchOriginFromStorage()) requestDeviceOrigin(false);
  else {
    syncInputs();
    focusOrigin();
  }
}

function requestDeviceOrigin(force) {
  if (!navigator.geolocation) {
    srcEl.textContent = 'konum API yok';
    return;
  }
  srcEl.textContent = 'konum alınıyor…';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      store.setLaunchOrigin(pos.coords.latitude, pos.coords.longitude, 'device', { force });
      syncInputs();
      focusOrigin();
    },
    () => {
      if (!store.launchOrigin && store.cfg?.launchSite) {
        store.setLaunchOrigin(store.cfg.launchSite.lat, store.cfg.launchSite.lon, 'config', { force: false });
        syncInputs();
        focusOrigin();
      }
      srcEl.textContent = store.launchOrigin
        ? (SRC_LABEL[store.launchOrigin.source] ?? store.launchOrigin.source)
        : 'konum reddedildi';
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
  if (!o || !map) return;
  launchDot.setLatLng([o.lat, o.lon]);
  launchDot.setStyle({ opacity: 1 });
  if (!viewInit || follow) {
    map.setView([o.lat, o.lon], Math.max(map.getZoom(), 13));
    viewInit = true;
  }
  store.gpsDirty = true;
}

function setFollow(on) {
  follow = on;
  followBtn.classList.toggle('armed', on);
  if (on) store.gpsDirty = true;
}

const fmtDist = (m) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`);

export function render() {
  // hello/config gecikmeli gelirse orijin hâlâ boşsa doldur
  if (!store.launchOrigin && store.cfg?.launchSite) {
    store.setLaunchOrigin(store.cfg.launchSite.lat, store.cfg.launchSite.lon, 'config', { force: false });
    syncInputs();
    focusOrigin();
  }

  if (!store.gpsDirty) return;
  const el = map.getContainer();
  if (!el.clientWidth) return;
  store.gpsDirty = false;

  const o = store.launchOrigin;
  if (o) {
    const key = `${o.lat},${o.lon}`;
    if (key !== lastOriginKey) syncInputs();
    launchDot.setLatLng([o.lat, o.lon]);
    launchDot.setStyle({ opacity: 1 });
    if (!viewInit) {
      viewInit = true;
      map.setView([o.lat, o.lon], 13);
    }
  }

  const boundPts = [];
  const infoParts = [];
  if (o) boundPts.push([o.lat, o.lon]);

  for (const [name, color] of Object.entries(COLORS)) {
    const tr = store.gpsTrack[name];
    if (!tr || !tr.ll.length) continue;
    lines[name].setLatLngs(tr.ll);
    const last = tr.ll[tr.ll.length - 1];
    dots[name].setLatLng(last);
    dots[name].setStyle({ opacity: 1 });
    boundPts.push(last);
    if (tr.last) {
      const lbl = store.sources[name]?.label ?? name;
      infoParts.push(
        `<span><b style="color:${color}">${lbl}</b> ${fmtDist(tr.last.distM)} @ ${Math.round(tr.last.bearingDeg)}°</span>`,
      );
    }
  }

  if (follow && boundPts.length) {
    map.fitBounds(L.latLngBounds(boundPts).pad(0.25), { animate: false, maxZoom: 15 });
  }

  const html = infoParts.join('') || '<span>GPS izi bekleniyor…</span>';
  if (info.innerHTML !== html) info.innerHTML = html;
}
