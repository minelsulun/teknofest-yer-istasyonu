import { store } from './store.js';

const MAX_EVENTS = 400;

export function connectWS() {
  const ws = new WebSocket(`ws://${location.host}/ws`);

  ws.onopen = () => { store.connected = true; store.dirty = true; };

  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'hello') {
      store.cfg = m.config;
      store.sources = m.sources_state;
      store.now = m.now;
      store.events = m.events ?? [];
      store.errors = m.errors ?? [];
      // Orijin yoksa config fırlatma sahası (cihaz/manuel tercih edilirse üzerine yazılmaz)
      if (!store.launchOrigin && m.config?.launchSite) {
        store.setLaunchOrigin(m.config.launchSite.lat, m.config.launchSite.lon, 'config', { force: false });
      }
      for (const [name, s] of Object.entries(m.series ?? {})) {
        store.ensureSeries(name).seed(s);
        for (let i = 0; i < s.t.length; i++) {
          const mp = store.maxPoint[name];
          if (!mp || s.alt[i] > mp.alt) store.maxPoint[name] = { t: s.t[i], alt: s.alt[i] };
        }
      }
      for (const [name, tr] of Object.entries(m.gpsTrack ?? {})) {
        store.gpsTrack[name] = undefined; // taze başla (hello = tam durum)
        for (let i = 0; i < tr.lat.length; i++) store.addGps(name, tr.lat[i], tr.lon[i]);
      }
      store.dirty = store.seriesDirty = store.eventsDirty = store.gpsDirty = true;
      return;
    }
    // frame
    store.sources = m.sources_state;
    store.now = m.now;
    store.errors = m.errors ?? [];
    if (m.deltas) {
      for (const [name, rows] of Object.entries(m.deltas)) {
        for (const [t, alt, vs] of rows) store.pushSample(name, t, alt, vs);
      }
      store.seriesDirty = true;
    }
    if (m.gpsDeltas) {
      for (const [name, rows] of Object.entries(m.gpsDeltas)) {
        for (const [lat, lon] of rows) store.addGps(name, lat, lon);
      }
    }
    if (m.events?.length) {
      store.events.push(...m.events);
      if (store.events.length > MAX_EVENTS) store.events.splice(0, store.events.length - MAX_EVENTS);
      store.eventsDirty = true;
    }
    if (m.pktLog?.length) for (const e of m.pktLog) store.pushSerial(e);
    store.dirty = true;
  };

  ws.onclose = () => {
    store.connected = false;
    store.dirty = true;
    setTimeout(connectWS, 1000); // otomatik yeniden bağlan
  };
  ws.onerror = () => ws.close();
}
