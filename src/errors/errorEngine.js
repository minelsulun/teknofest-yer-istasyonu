// Kural motoru: her kuralda debounce (koşul N tik sürmeli), histerezis (düşerken M tik)
// ve latch (CRIT uçuş anomalileri operatör onayına kadar ekranda kalır) — flapping yok.
// Tik aralığı: 200 ms (server kurar).
//
// İki hata kaynağı:
//   kural  — tick() içinde koşul değerlendirilir (zaman/veri tabanlı)
//   trigger — olay tabanlı (port koptu, log hatası): anında aktif + latch

import { CATALOG } from './errorCodes.js';

const s = (x) => x * 1000; // sn → ms

// ctx: { now, source, expected, tel, gps, flight, stats, framerStats, th }
const RULES = [
  { code: 'E101', up: 1, down: 1, latch: false,
    when: (c) => c.expected && c.stats.lastPacketAt !== null && (c.now - c.stats.lastPacketAt) > c.th.packetTimeoutMs },
  { code: 'E102', up: 5, down: 3, latch: false,
    when: (c) => c.expected && c.stats.lastPacketAt !== null
      && (c.now - c.stats.lastPacketAt) < c.th.packetTimeoutMs
      && c.stats.hz(c.now) < c.stats.nominalHz * c.th.rateLowFactor },
  { code: 'E103', up: 2, down: 5, latch: false,
    when: (c) => c.resyncRate > c.th.resyncBurstBytesPerSec },

  { code: 'E201', up: 1, down: 2, latch: false,
    when: (c) => c.inFlight && c.flight.lastPressureChange !== null
      && (c.now - c.flight.lastPressureChange) > s(c.th.frozenAltSec) },
  { code: 'E202', up: 1, down: 2, latch: false,
    when: (c) => (c.flight.phase === 1 || c.flight.phase === 2)
      && c.flight.lastAltChange !== null && (c.now - c.flight.lastAltChange) > s(c.th.frozenAltSec) },
  { code: 'E203', up: 1, down: 2, latch: false,
    when: (c) => c.inFlight && c.flight.lastImuChange !== null
      && (c.now - c.flight.lastImuChange) > s(c.th.frozenImuSec) },
  { code: 'E204', up: 1, down: 2, latch: false,
    when: (c) => c.gps !== null
      && (c.flight.lastFixAt === null || (c.now - c.flight.lastFixAt) > s(c.th.gpsNoFixSec)) },
  { code: 'E205', up: 10, down: 5, latch: false,
    when: (c) => c.gps !== null && c.gps.gpsFix === 1 && c.gps.satellites < c.th.minSatellites },
  { code: 'E206', up: 10, down: 5, latch: false,
    when: (c) => c.gps !== null && c.gps.gpsFix === 1 && c.gps.hdop > c.th.maxHdop },

  { code: 'E301', up: 3, down: 3, latch: false, sources: ['rocket'],
    when: (c) => c.flight.phase === 1 && c.tel !== null && c.tel.rocketAngle > c.th.boostMaxTiltDeg },
  { code: 'E302', up: 2, down: 1, latch: false, sources: ['rocket'],
    when: (c) => c.flight.t0 !== null && (c.flight.phase === 1 || c.flight.phase === 2)
      && (c.now - c.flight.t0) > s(c.th.burnoutBitDeadlineSec) && !c.flight.bits.burnout },
  { code: 'E303', up: 5, down: 999, latch: true, sources: ['rocket'],
    when: (c) => c.tel !== null && c.flight.maxAlt > 1000 && c.flight.vs < -5 && c.tel.recovery === 0 },
  { code: 'E304', up: 3, down: 999, latch: true, sources: ['rocket'],
    when: (c) => c.tel !== null && c.flight.maxAlt > 2000 && c.flight.vs < -3
      && c.tel.altitude < c.th.drogueWarnAltM && c.tel.recovery === 0 },
  { code: 'E305', up: 3, down: 999, latch: true, sources: ['rocket'],
    when: (c) => c.tel !== null && c.flight.maxAlt > 1000 && c.flight.vs < -3
      && c.tel.altitude < c.th.mainWarnAltM && c.tel.recovery !== 3 && c.tel.recovery !== 4 },
  { code: 'E306', up: 3, down: 999, latch: true,
    when: (c) => c.tel !== null && c.flight.maxAlt > 1000
      && c.tel.altitude < c.th.ballisticBelowAltM && c.flight.vs < -c.th.ballisticDescentMs },
  { code: 'E307', up: 10, down: 5, latch: false, sources: ['rocket'],
    when: (c) => c.tel !== null && c.tel.altitude > c.th.separationAltM
      && c.tel.rocketAngle >= (90 - c.th.separationAngleDeg) && !c.flight.bits.separation },
];

export class ErrorEngine {
  constructor(cfg, { onEvent = () => {} } = {}) {
    this.cfg = cfg;
    this.onEvent = onEvent;
    this.state = new Map(); // `${code}|${source}` → {count, active, since, latched, acked, detail}
    this.lastResync = new Map();
  }

  #entry(code, source) {
    const k = `${code}|${source}`;
    if (!this.state.has(k)) {
      this.state.set(k, { code, source, count: 0, active: false, since: null, latched: false, acked: false, detail: null });
    }
    return this.state.get(k);
  }

  // ctxBySource: { rocket: {...}, payload: {...} } — bkz. server.js
  tick(ctxBySource, now) {
    for (const [source, ctx] of Object.entries(ctxBySource)) {
      // resync hızı (byte/sn) — E103 için delta
      const k = `rs|${source}`;
      const prev = this.lastResync.get(k) ?? { bytes: ctx.framerStats.resyncBytes, t: now };
      const dtSec = Math.max(0.05, (now - prev.t) / 1000);
      ctx.resyncRate = (ctx.framerStats.resyncBytes - prev.bytes) / dtSec;
      this.lastResync.set(k, { bytes: ctx.framerStats.resyncBytes, t: now });
      ctx.inFlight = ctx.flight.phase >= 1 && ctx.flight.phase <= 4;
      ctx.now = now;
      ctx.th = this.cfg.thresholds;

      for (const rule of RULES) {
        if (rule.sources && !rule.sources.includes(source)) continue;
        const e = this.#entry(rule.code, source);
        let cond = false;
        try { cond = !!rule.when(ctx); } catch { cond = false; }
        if (cond) {
          e.count = Math.min(rule.up, e.count + 1);
          if (!e.active && e.count >= rule.up) this.#raise(e, rule.latch, now, null);
        } else {
          e.count = Math.max(0, e.count - 1);
          if (e.active && e.count === 0 && (!e.latched || e.acked)) this.#clear(e, now);
        }
      }
    }
  }

  // Olay tabanlı hata (port koptu, log hatası...) — anında aktif + latch
  trigger(code, source, detail = null) {
    const e = this.#entry(code, source);
    e.detail = detail;
    if (!e.active) this.#raise(e, true, performance.now(), detail);
  }

  clearTrigger(code, source) {
    const e = this.#entry(code, source);
    if (e.active) this.#clear(e, performance.now());
  }

  ack(code, source) {
    const e = this.state.get(`${code}|${source}`);
    if (!e || !e.active) return false;
    e.acked = true;
    if (e.latched && e.count === 0) this.#clear(e, performance.now());
    return true;
  }

  #raise(e, latch, now, detail) {
    e.active = true; e.since = now; e.latched = latch; e.acked = false;
    const c = CATALOG[e.code];
    this.onEvent({ kind: 'error', code: e.code, source: e.source, severity: c.sev,
      message: `${c.title}${detail ? ` — ${detail}` : ''}` });
  }

  #clear(e, now) {
    e.active = false; e.count = 0; e.latched = false; e.acked = false; e.detail = null;
    const c = CATALOG[e.code];
    this.onEvent({ kind: 'error-clear', code: e.code, source: e.source, severity: 'INFO',
      message: `${c.title} — düzeldi` });
  }

  active() {
    const out = [];
    for (const e of this.state.values()) {
      if (!e.active) continue;
      const c = CATALOG[e.code];
      out.push({ code: e.code, source: e.source, severity: c.sev, title: c.title,
        hint: c.hint, since: e.since, acked: e.acked, detail: e.detail });
    }
    const rank = { CRIT: 0, WARN: 1, INFO: 2 };
    return out.sort((a, b) => rank[a.severity] - rank[b.severity] || a.code.localeCompare(b.code));
  }
}
