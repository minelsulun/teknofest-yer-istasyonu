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
      for (const [name, s] of Object.entries(m.series ?? {})) {
        store.ensureSeries(name).seed(s);
      }
      store.dirty = store.seriesDirty = store.eventsDirty = true;
      return;
    }
    // frame
    store.sources = m.sources_state;
    store.now = m.now;
    store.errors = m.errors ?? [];
    if (m.deltas) {
      for (const [name, rows] of Object.entries(m.deltas)) {
        const ser = store.ensureSeries(name);
        for (const [t, alt, vs] of rows) ser.push(t, alt, vs);
      }
      store.seriesDirty = true;
    }
    if (m.events?.length) {
      store.events.push(...m.events);
      if (store.events.length > MAX_EVENTS) store.events.splice(0, store.events.length - MAX_EVENTS);
      store.eventsDirty = true;
    }
    store.dirty = true;
  };

  ws.onclose = () => {
    store.connected = false;
    store.dirty = true;
    setTimeout(connectWS, 1000); // otomatik yeniden bağlan
  };
  ws.onerror = () => ws.close();
}
