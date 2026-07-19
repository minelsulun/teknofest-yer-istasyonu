import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { ErrorEngine } from '../src/errors/errorEngine.js';

// Sahte bağlam üreticisi — kural koşullarının gördüğü arayüzün asgarisi
function mkCtx(over = {}) {
  return {
    source: 'rocket',
    expected: true,
    tel: null,
    gps: null,
    flight: {
      phase: 0, vs: 0, vsSlow: 0, maxAlt: 0, t0: null, bits: {},
      lastAltChange: null, lastPressureChange: null, lastImuChange: null, lastFixAt: null,
      ...over.flight,
    },
    stats: { lastPacketAt: null, nominalHz: 10, hz: () => 10, ...over.stats },
    framerStats: { resyncBytes: 0, ...over.framerStats },
    ...Object.fromEntries(Object.entries(over).filter(([k]) => !['flight', 'stats', 'framerStats'].includes(k))),
  };
}

function mkEngine() {
  const events = [];
  const engine = new ErrorEngine(CONFIG, { onEvent: (e) => events.push(e) });
  return { engine, events };
}

test('E101: paket zaman aşımı yükselir, veri gelince düşer', () => {
  const { engine } = mkEngine();
  let now = 100000;
  const timeout = CONFIG.thresholds.packetTimeoutMs;
  const stale = mkCtx({ stats: { lastPacketAt: now - timeout - 1, hz: () => 0 } });
  engine.tick({ rocket: stale }, now);
  assert.ok(engine.active().some((e) => e.code === 'E101'));

  now += 1000;
  const fresh = mkCtx({ stats: { lastPacketAt: now - 100, hz: () => 10 } });
  engine.tick({ rocket: fresh }, now);
  assert.ok(!engine.active().some((e) => e.code === 'E101'));
});

test('E306 latch: koşul geçse de aktif kalır, ancak ACK sonrası temizlenir', () => {
  const { engine } = mkEngine();
  let now = 200000;
  const ballistic = () => mkCtx({
    tel: { altitude: 800, recovery: 0, rocketAngle: 90 },
    flight: { phase: 3, vs: -60, maxAlt: 6000, bits: {} },
  });
  for (let i = 0; i < 3; i++) engine.tick({ rocket: ballistic() }, now += 200);
  assert.ok(engine.active().some((e) => e.code === 'E306'), 'E306 yükselmeli');

  // koşul düzeldi (paraşüt açıldı, hız yavaş) → latch nedeniyle hâlâ aktif
  const safe = () => mkCtx({
    tel: { altitude: 400, recovery: 4, rocketAngle: 170 },
    flight: { phase: 4, vs: -6, maxAlt: 6000, bits: {} },
  });
  for (let i = 0; i < 6; i++) engine.tick({ rocket: safe() }, now += 200);
  assert.ok(engine.active().some((e) => e.code === 'E306'), 'latch: ack olmadan silinmemeli');

  engine.ack('E306', 'rocket');
  assert.ok(!engine.active().some((e) => e.code === 'E306'), 'ack sonrası temizlenmeli');
});

test('debounce: koşul kesikli yanıp sönüyorsa E205 hiç yükselmez (flapping yok)', () => {
  const { engine } = mkEngine();
  let now = 300000;
  const low = () => mkCtx({ gps: { gpsFix: 1, satellites: 3, hdop: 1 }, flight: { lastFixAt: now } });
  const ok = () => mkCtx({ gps: { gpsFix: 1, satellites: 10, hdop: 1 }, flight: { lastFixAt: now } });
  for (let i = 0; i < 30; i++) {
    engine.tick({ rocket: i % 2 ? low() : ok() }, now += 200);
  }
  assert.ok(!engine.active().some((e) => e.code === 'E205'));
});

test('E205 kararlı düşük uyduda yükselir', () => {
  const { engine } = mkEngine();
  let now = 400000;
  for (let i = 0; i < 11; i++) {
    engine.tick({ rocket: mkCtx({ gps: { gpsFix: 1, satellites: 3, hdop: 1 }, flight: { lastFixAt: now } }) }, now += 200);
  }
  assert.ok(engine.active().some((e) => e.code === 'E205'));
});

test('trigger/clearTrigger: E104 port koptu anında aktif, düzelince silinir', () => {
  const { engine, events } = mkEngine();
  engine.trigger('E104', 'rocket', '/dev/cu.usbserial-1420');
  const act = engine.active().find((e) => e.code === 'E104');
  assert.ok(act);
  assert.match(act.detail, /usbserial/);
  engine.clearTrigger('E104', 'rocket');
  assert.ok(!engine.active().some((e) => e.code === 'E104'));
  assert.equal(events.filter((e) => e.code === 'E104').length, 2); // yükselme + temizlenme
});

test('E305: 400 m altında ana paraşütsüz alçalma CRIT üretir', () => {
  const { engine } = mkEngine();
  let now = 500000;
  const bad = () => mkCtx({
    tel: { altitude: 350, recovery: 2, rocketAngle: 100 }, // yalnız sürüklenme açık!
    flight: { phase: 3, vs: -20, maxAlt: 6000, bits: {} },
  });
  for (let i = 0; i < 3; i++) engine.tick({ rocket: bad() }, now += 200);
  const e = engine.active().find((x) => x.code === 'E305');
  assert.ok(e);
  assert.equal(e.severity, 'CRIT');
});

test('kaynak kapsamı: E301 yalnız rokete uygulanır', () => {
  const { engine } = mkEngine();
  let now = 600000;
  const tilted = (source) => ({ ...mkCtx({
    tel: { altitude: 500, recovery: 0, rocketAngle: 60 },
    flight: { phase: 1, vs: 100, maxAlt: 500, bits: {} },
  }), source });
  for (let i = 0; i < 4; i++) {
    engine.tick({ rocket: tilted('rocket'), payload: tilted('payload') }, now += 200);
  }
  const e301 = engine.active().filter((e) => e.code === 'E301');
  assert.equal(e301.length, 1);
  assert.equal(e301[0].source, 'rocket');
});
