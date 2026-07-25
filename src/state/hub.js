// Merkez: kaynak başına framer + istatistik + uçuş durumu; olay ve seri kuyrukları.
// Seri port da simülatör de replay de aynı ingest() yolundan girer.

import { Framer } from '../serial/framer.js';
import { SourceStats } from './stats.js';
import { FlightState, PHASES } from './flightState.js';
import { LinkQuality } from './linkQuality.js';
import { RECOVERY_LABELS } from '../protocol/packets.js';
import { formatPacketLine, formatEventLine } from '../log/formatter.js';

const MAX_SERIES = 200_000;
const MAX_EVENTS = 300;

export class Hub {
  constructor({ config, logger, onDecodeError = () => {} }) {
    this.cfg = config;
    this.logger = logger;
    this.onDecodeError = onDecodeError;
    this.sources = {};
    this.events = [];
    this.eventQueue = [];
    this.printCounter = 0;
    const rssiAppend = !!config.serial?.rssiAppend;
    for (const [name, sc] of Object.entries(config.sources)) {
      this.sources[name] = {
        label: sc.label,
        framer: new Framer({ rssiAppend }),
        stats: new SourceStats(sc.nominalHz),
        flight: new FlightState(config),
        link: new LinkQuality(),
        deltas: [],
        series: { t: [], alt: [], vs: [] },
        gpsTrack: { lat: [], lon: [] },
        gpsDeltas: [],
        lastTrackAt: 0, lastTrackLat: 0, lastTrackLon: 0,
      };
    }
  }

  now() { return performance.now(); }

  ingest(sourceName, chunk) {
    const entry = this.sources[sourceName];
    if (!entry) return;
    const now = this.now();
    this.logger?.rawChunk(sourceName, chunk, now);

    let packets = [];
    try {
      packets = entry.framer.push(chunk);
    } catch (e) {
      this.onDecodeError(sourceName, e);
      return;
    }

    for (const pkt of packets) {
      // Tek COM demux: [UKB]→rocket, [GY]→payload; yoksa bağlanan kaynak
      const targetName = (pkt._route && this.sources[pkt._route]) ? pkt._route : sourceName;
      const src = this.sources[targetName];
      src.stats.onPacket(now, pkt._id);
      if (pkt._rssi != null) src.link.setRssi(pkt._rssi);

      if (pkt._id === 1 || pkt._id === 3) {
        const prevPhase = src.flight.phase;
        const prevRecovery = src.flight.tel?.recovery ?? 0;
        if (pkt._link && (pkt._link.pct != null || pkt._link.rssiRaw != null)) {
          src.link.applyFromText(pkt._link);
        } else if (pkt.packetSeq != null) {
          src.link.noteSeq(pkt.packetSeq);
        }
        if (pkt._rssi != null) src.link.setRssi(pkt._rssi);

        src.flight.updateTel(pkt, now);
        this.#pushSeries(src, now, pkt.altitude, src.flight.vs);

        // P3/GY: telemetri satırında gömülü GPS
        if (pkt._id === 3 && pkt.lat != null && Number.isFinite(pkt.lat)) {
          const gps = {
            lat: pkt.lat,
            lon: pkt.lon,
            speedKmh: pkt.speedKmh ?? 0,
            satellites: pkt.satellites ?? 0,
            hdop: pkt.hdop ?? 0,
            gpsFix: pkt.gpsFix ?? 0,
            gpsAlt: pkt.gpsAlt ?? null,
          };
          src.flight.updateGps(gps, now);
          // Fix=0 olsa da geçerli koordinat varsa izle (GY sıkça fix flapping yapar)
          if (gps.gpsFix > 0 || (gps.lat !== 0 || gps.lon !== 0)) {
            this.#trackGps(src, gps, now);
          }
        }

        const tPlus = src.flight.t0 === null ? null : Math.round((now - src.flight.t0) / 100) / 10;
        if (src.flight.phase !== prevPhase) {
          this.event({ kind: 'phase', source: targetName, severity: 'INFO',
            phase: src.flight.phase, tPlus,
            message: `${src.label}: faz → ${PHASES[src.flight.phase]}` });
        }
        if (pkt._id === 1 && pkt.recovery !== prevRecovery) {
          this.event({ kind: 'recovery', source: targetName, severity: 'INFO',
            recovery: pkt.recovery, tPlus,
            message: `${src.label}: kurtarma → ${RECOVERY_LABELS[pkt.recovery] ?? pkt.recovery}` });
        }
      } else if (pkt._id === 2) {
        if (pkt._link?.rssiRaw != null) src.link.applyFromText(pkt._link);
        src.flight.updateGps(pkt, now);
        if (pkt.gpsFix > 0) this.#trackGps(src, pkt, now);
      }
      this.logger?.telemetry(targetName, pkt, now);
      const every = this.cfg.log.printEveryNth || 1;
      if (++this.printCounter % every === 0) {
        console.log(formatPacketLine(src.label, pkt, src.link.snapshot()));
      }
    }
  }

  // Sürüklenme izi: >2 m hareket veya >1 sn aralıkla seyreltilmiş konum kaydı
  #trackGps(src, pkt, now) {
    const first = src.gpsTrack.lat.length === 0;
    const dLatM = (pkt.lat - src.lastTrackLat) * 110574;
    const dLonM = (pkt.lon - src.lastTrackLon) * 111320;
    if (!first && now - src.lastTrackAt < 1000 && Math.hypot(dLatM, dLonM) < 2) return;
    src.lastTrackAt = now;
    src.lastTrackLat = pkt.lat;
    src.lastTrackLon = pkt.lon;
    const g = src.gpsTrack;
    g.lat.push(pkt.lat);
    g.lon.push(pkt.lon);
    if (g.lat.length > 20000) { g.lat.splice(0, 2000); g.lon.splice(0, 2000); }
    src.gpsDeltas.push([pkt.lat, pkt.lon]);
  }

  #pushSeries(src, now, alt, vs) {
    const t = now / 1000;
    src.deltas.push([Math.round(t * 100) / 100, Math.round(alt * 10) / 10, Math.round(vs * 10) / 10]);
    const s = src.series;
    s.t.push(t); s.alt.push(alt); s.vs.push(vs);
    if (s.t.length > MAX_SERIES) { s.t.shift(); s.alt.shift(); s.vs.shift(); }
  }

  event(ev) {
    const stamped = { ...ev, at: this.now() };
    this.events.push(stamped);
    if (this.events.length > MAX_EVENTS) this.events.shift();
    this.eventQueue.push(stamped);
    this.logger?.event(ev, stamped.at);
    console.log(formatEventLine(ev));
  }

  setT0All() {
    const now = this.now();
    for (const src of Object.values(this.sources)) src.flight.setT0(now);
    this.event({ kind: 'phase', severity: 'INFO', message: 'T0 manuel işaretlendi' });
  }

  drainDeltas() {
    const out = {};
    for (const [name, src] of Object.entries(this.sources)) {
      if (src.deltas.length) { out[name] = src.deltas; src.deltas = []; }
    }
    return out;
  }

  drainGpsDeltas() {
    const out = {};
    for (const [name, src] of Object.entries(this.sources)) {
      if (src.gpsDeltas.length) { out[name] = src.gpsDeltas; src.gpsDeltas = []; }
    }
    return out;
  }

  backfillGps(maxPoints = 3000) {
    const out = {};
    for (const [name, src] of Object.entries(this.sources)) {
      const n = src.gpsTrack.lat.length;
      const step = Math.max(1, Math.ceil(n / maxPoints));
      const lat = [], lon = [];
      for (let i = 0; i < n; i += step) {
        lat.push(src.gpsTrack.lat[i]);
        lon.push(src.gpsTrack.lon[i]);
      }
      out[name] = { lat, lon };
    }
    return out;
  }

  drainEvents() {
    const out = this.eventQueue;
    this.eventQueue = [];
    return out;
  }

  snapshot(now = this.now()) {
    const out = {};
    for (const [name, src] of Object.entries(this.sources)) {
      out[name] = {
        label: src.label,
        ...src.flight.snapshot(now),
        link: src.link.snapshot(),
        stats: src.stats.snapshot(now, src.framer.stats),
      };
    }
    return out;
  }

  // hello için seri backfill — nokta sayısı sınırlanır (adımlı seyreltme)
  backfill(maxPoints = 6000) {
    const out = {};
    for (const [name, src] of Object.entries(this.sources)) {
      const n = src.series.t.length;
      const step = Math.max(1, Math.ceil(n / maxPoints));
      const t = [], alt = [], vs = [];
      for (let i = 0; i < n; i += step) {
        t.push(Math.round(src.series.t[i] * 100) / 100);
        alt.push(Math.round(src.series.alt[i] * 10) / 10);
        vs.push(Math.round(src.series.vs[i] * 10) / 10);
      }
      out[name] = { t, alt, vs };
    }
    return out;
  }
}
