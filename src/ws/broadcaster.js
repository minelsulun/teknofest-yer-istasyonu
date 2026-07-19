// WS yayını: hat hızı kaç olursa olsun UI'a 20 Hz toplu frame gider.
// Yeni istemci 'hello' ile tam durum + seri backfill alır (uçuşun ortasında açılsa bile grafik dolu).
// Backpressure: istemci tamponu şişmişse (arka plan sekmesi) seri delta atlanır, yalnız son durum gider.

import { WebSocketServer } from 'ws';

export class Broadcaster {
  constructor({ httpServer, hub, engine, config }) {
    this.hub = hub;
    this.engine = engine;
    this.cfg = config;
    this.wss = new WebSocketServer({ server: httpServer, path: '/ws' });
    this.wss.on('connection', (ws) => this.#hello(ws));
    this.timer = setInterval(() => this.#frame(), config.broadcast.intervalMs);
  }

  clientCount() { return this.wss.clients.size; }

  #hello(ws) {
    const labels = {};
    for (const [k, v] of Object.entries(this.cfg.sources)) labels[k] = v.label;
    ws.send(JSON.stringify({
      type: 'hello',
      now: this.hub.now() / 1000,
      config: {
        sources: labels,
        flightBits: this.cfg.flightBits,
        thresholds: this.cfg.thresholds,
        bauds: this.cfg.serial.bauds,
        defaultBaud: this.cfg.serial.defaultBaud,
        mission: this.cfg.mission ?? null,
        launchSite: this.cfg.sim.launchSite,
      },
      sources_state: this.hub.snapshot(),
      series: this.hub.backfill(),
      gpsTrack: this.hub.backfillGps(),
      events: this.hub.events.slice(-100),
      errors: this.engine.active(),
    }));
  }

  #frame() {
    const deltas = this.hub.drainDeltas();
    const gpsDeltas = this.hub.drainGpsDeltas();
    const events = this.hub.drainEvents();
    const pktLog = this.hub.drainPktLog();
    if (this.wss.clients.size === 0) return; // seri tam geçmişte duruyor; delta kaybı sorun değil
    const base = {
      type: 'frame',
      now: this.hub.now() / 1000,
      sources_state: this.hub.snapshot(),
      events,
      errors: this.engine.active(),
    };
    const full = JSON.stringify({ ...base, deltas, gpsDeltas, pktLog });
    const lite = JSON.stringify(base); // tampon şişmiş istemciye deltasız anlık durum
    for (const ws of this.wss.clients) {
      if (ws.readyState !== ws.OPEN) continue;
      ws.send(ws.bufferedAmount > this.cfg.broadcast.maxBufferedBytes ? lite : full);
    }
  }

  close() {
    clearInterval(this.timer);
    this.wss.close();
  }
}
