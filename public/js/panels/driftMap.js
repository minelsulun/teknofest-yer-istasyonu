// Sürüklenme izi — GERÇEK HARİTA (Leaflet + OSM).
// Karolar sunucudaki /tiles proxy'sinden gelir: yerel önbellek → yoksa OSM'den indirilip
// kaydedilir (evde gezinti = otomatik önbellek). Sahada internetsiz: önbellek + vektörler.
// Roket izi cyan, görev yükü amber; altta kurtarma ekibi için mesafe @ kerteriz.
// TAKİP: harita son konumlara otomatik çerçevelenir; sürükleyince kapanır.

import { store } from '../store.js';

const COLORS = { rocket: '#4dd2ff', payload: '#ffb454' };
let map, info, followBtn;
let lines = {}, dots = {};
let launchDot = null;
let follow = true;
let viewInit = false;

export function init() {
  const el = document.getElementById('drift-map');
  info = document.getElementById('drift-info');
  followBtn = document.getElementById('drift-follow');

  map = L.map(el, { zoomControl: true, attributionControl: true });
  map.attributionControl.setPrefix(false);
  map.setView([38.6841, 33.1936], 13); // varsayılan; hello'daki launchSite ile güncellenir
  L.tileLayer('/tiles/{z}/{x}/{y}.png', {
    minZoom: 3, maxZoom: 17, attribution: '© OpenStreetMap',
  }).addTo(map);

  for (const [name, color] of Object.entries(COLORS)) {
    lines[name] = L.polyline([], { color, weight: 3, opacity: 0.9 }).addTo(map);
    dots[name] = L.circleMarker([0, 0], {
      radius: 6, color: '#0a0f16', weight: 2, fillColor: color, fillOpacity: 0.95,
      opacity: 0, // veri gelene dek görünmez
    }).addTo(map);
  }
  launchDot = L.circleMarker([0, 0], {
    radius: 5, color: '#0a0f16', weight: 2, fillColor: '#e6edf5', fillOpacity: 0.9, opacity: 0,
  }).addTo(map).bindTooltip('Fırlatma', { direction: 'top' });

  // kullanıcı müdahalesi otomatik takibi kapatır
  map.on('dragstart', () => setFollow(false));
  el.addEventListener('wheel', () => setFollow(false), { passive: true });
  followBtn.onclick = () => setFollow(!follow);

  new ResizeObserver(() => {
    if (el.clientWidth > 0) map.invalidateSize();
  }).observe(el);
}

function setFollow(on) {
  follow = on;
  followBtn.classList.toggle('armed', on);
  if (on) store.gpsDirty = true;
}

const fmtDist = (m) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`);

export function render() {
  if (!store.gpsDirty) return;
  const el = map.getContainer();
  if (!el.clientWidth) return; // panel gizli (sunum modu)
  store.gpsDirty = false;

  // ilk görünüm: config'teki fırlatma sahası
  if (!viewInit && store.cfg?.launchSite) {
    viewInit = true;
    map.setView([store.cfg.launchSite.lat, store.cfg.launchSite.lon], 13);
  }

  const boundPts = [];
  const infoParts = [];

  const rocketFirst = store.gpsTrack.rocket?.ll?.[0];
  if (rocketFirst) {
    launchDot.setLatLng(rocketFirst);
    launchDot.setStyle({ opacity: 1 });
    boundPts.push(rocketFirst);
  }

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
