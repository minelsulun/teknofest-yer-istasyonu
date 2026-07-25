// UI durum deposu: WS işleyicisi yalnız buraya yazar, paneller rAF döngüsünde okur.
// Seri veriler önceden ayrılmış Float64Array ring'lerde — 100 Hz'de bile GC baskısı yok.

class Series {
  constructor(cap = 65536) {
    this.cap = cap;
    this.t = new Float64Array(cap);
    this.alt = new Float64Array(cap);
    this.vs = new Float64Array(cap);
    this.n = 0;
  }
  push(t, alt, vs) {
    if (this.n === this.cap) { // dolarsa yarıya sıkıştır (tam uçuşta asla dolmaz)
      const h = this.cap >> 1;
      this.t.copyWithin(0, h); this.alt.copyWithin(0, h); this.vs.copyWithin(0, h);
      this.n = h;
    }
    this.t[this.n] = t; this.alt[this.n] = alt; this.vs[this.n] = vs;
    this.n++;
  }
  seed(o) {
    this.n = 0;
    for (let i = 0; i < o.t.length; i++) this.push(o.t[i], o.alt[i], o.vs[i]);
  }
  view() {
    return [this.t.subarray(0, this.n), this.alt.subarray(0, this.n), this.vs.subarray(0, this.n)];
  }
}

const LS_ORIGIN = 'yi-launch-origin';

export const store = {
  connected: false,
  cfg: null,
  mode: null,
  now: 0,          // sunucu monotonik saati (sn)
  sel: 'rocket',   // seçili kaynak (sekmeler)
  sources: {},     // kaynak → son durum anlık görüntüsü
  series: {},      // kaynak → Series
  maxPoint: {},    // kaynak → {t, alt} — apogee işareti için
  gpsTrack: {},    // kaynak → {origin, pts:[[x,y]…] m, last:{lat,lon,distM,bearingDeg}}
  // Mesafe/kerteriz ve harita "fırlatma" noktası. Öncelik: manuel/cihaz → config.
  launchOrigin: null, // { lat, lon, source: 'device'|'manual'|'config'|'gps' }
  events: [],
  errors: [],
  dirty: true,       // panel yeniden çizimi gerekli
  seriesDirty: true, // grafik yeniden çizimi gerekli
  eventsDirty: true,
  gpsDirty: true,    // sürüklenme izi yeniden çizimi

  ensureSeries(name) {
    if (!this.series[name]) this.series[name] = new Series();
    return this.series[name];
  },
  pushSample(name, t, alt, vs) {
    this.ensureSeries(name).push(t, alt, vs);
    const mp = this.maxPoint[name];
    if (!mp || alt > mp.alt) this.maxPoint[name] = { t, alt };
  },
  // Referans noktayı ayarla; mevcut GPS izlerini yeni orijine göre yeniden hesapla.
  // force=false iken cihaz/config, kullanıcı manuel girdiyse üzerine yazmaz.
  setLaunchOrigin(lat, lon, source = 'manual', { force = true } = {}) {
    lat = Number(lat); lon = Number(lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return false;
    if (!force && this.launchOrigin?.source === 'manual') return false;
    this.launchOrigin = { lat, lon, source };
    if (source === 'manual' || source === 'device') {
      try { localStorage.setItem(LS_ORIGIN, JSON.stringify({ lat, lon, source })); } catch { /* ignore */ }
    }
    for (const name of Object.keys(this.gpsTrack)) {
      const old = this.gpsTrack[name];
      if (!old) continue;
      const ll = old.ll ? [...old.ll] : [];
      this.gpsTrack[name] = { origin: { lat, lon }, pts: [], ll: [], last: null };
      for (const [la, lo] of ll) this.addGps(name, la, lo);
    }
    this.gpsDirty = true;
    this.dirty = true;
    return true;
  },
  loadLaunchOriginFromStorage() {
    try {
      const raw = localStorage.getItem(LS_ORIGIN);
      if (!raw) return false;
      const o = JSON.parse(raw);
      return this.setLaunchOrigin(o.lat, o.lon, o.source === 'device' ? 'device' : 'manual');
    } catch { return false; }
  },
  // lat/lon → fırlatma noktası merkezli metre düzlemi (eşit-dikdörtgen yaklaşımı)
  // ll: ham [lat,lon] geçmişi — gerçek harita (Leaflet) izi buradan çizilir
  addGps(name, lat, lon) {
    let tr = this.gpsTrack[name];
    if (!tr) {
      const o = this.launchOrigin ?? { lat, lon };
      if (!this.launchOrigin) this.launchOrigin = { lat, lon, source: 'gps' };
      tr = this.gpsTrack[name] = { origin: { lat: o.lat, lon: o.lon }, pts: [], ll: [], last: null };
    }
    const { origin } = tr;
    const x = (lon - origin.lon) * 111320 * Math.cos(origin.lat * Math.PI / 180);
    const y = (lat - origin.lat) * 110574;
    const prev = tr.pts[tr.pts.length - 1];
    if (!prev || Math.hypot(x - prev[0], y - prev[1]) > 1.5) {
      tr.pts.push([x, y]);
      tr.ll.push([lat, lon]);
      if (tr.pts.length > 8000) { tr.pts.splice(0, 1000); tr.ll.splice(0, 1000); }
    }
    const distM = Math.hypot(x, y);
    const bearingDeg = (Math.atan2(x, y) * 180 / Math.PI + 360) % 360; // 0=K, 90=D
    tr.last = { lat, lon, x, y, distM, bearingDeg };
    this.gpsDirty = true;
  },
  setSel(name) {
    this.sel = name;
    this.dirty = this.seriesDirty = this.gpsDirty = true;
  },
  /** Seçili kaynakta tel yoksa canlı telemetrisi olan kaynağa düş (tek COM GY vb.) */
  selState() {
    const preferred = this.sources[this.sel] ?? null;
    if (preferred?.tel) return preferred;
    for (const name of ['rocket', 'payload']) {
      const st = this.sources[name];
      if (st?.tel) return st;
    }
    for (const st of Object.values(this.sources)) {
      if (st?.tel) return st;
    }
    return preferred;
  },
};
