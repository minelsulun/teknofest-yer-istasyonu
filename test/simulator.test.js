import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { Framer } from '../src/serial/framer.js';
import { Simulator } from '../src/sim/simulator.js';
import { EVENTS, SEP_T } from '../src/sim/flightProfile.js';

const B = CONFIG.flightBits;
const bit = (pkt, name) => (pkt.statusBits >> B[name]) & 1;

// Tam uçuşu headless koştur (timer'sız step) — görev dokümanı olay sırası ve
// zamanlamalarının ±%2 içinde tutması fazın çıkış kriteridir.
function runFullFlight(faults = []) {
  const framers = { rocket: new Framer(), payload: new Framer() };
  const log = { rocket: [], payload: [] };
  const sim = new Simulator({
    config: CONFIG, rateHz: 10, gpsHz: 5, seed: 42, faults,
    onBytes: (src, buf) => {
      for (const p of framers[src].push(buf)) log[src].push({ t: sim.t, ...p });
    },
  });
  const dt = 0.1;
  while (!sim.finished) sim.step(dt);
  return { sim, framers, log };
}

const flight = runFullFlight();
const tel = (src) => flight.log[src].filter((p) => p._id === 1);
const gps = (src) => flight.log[src].filter((p) => p._id === 2);
const tol = (x) => x * 0.02;

test('temiz akışta hiç resync olmaz, iki kaynak da kesintisiz akar', () => {
  assert.equal(flight.framers.rocket.stats.resyncBytes, 0);
  assert.equal(flight.framers.payload.stats.resyncBytes, 0);
  assert.ok(tel('rocket').length > 5000, 'roket telemetri sayısı');
  assert.ok(gps('rocket').length > 2000, 'roket GPS sayısı');
});

test('olay sırası ve zamanlar ±%2: burnout → ayrılma → ana → iniş', () => {
  const T = tel('rocket');
  const tBurnout = T.find((p) => bit(p, 'burnout'))?.t;
  const tSep = T.find((p) => p.recovery === 2)?.t;
  const tDrogue = T.find((p) => bit(p, 'drogue'))?.t;
  const tMain = T.find((p) => p.recovery === 4)?.t;
  const tMainBit = T.find((p) => bit(p, 'main'))?.t;
  const tLanded = T.find((p) => p.t > EVENTS.mainT && p.altitude < 5)?.t;

  assert.ok(Math.abs(tBurnout - EVENTS.burnoutT) <= tol(EVENTS.burnoutT) + 0.2, `burnout ${tBurnout}`);
  assert.ok(Math.abs(tSep - SEP_T) <= tol(SEP_T) + 0.2, `ayrılma ${tSep} (beklenen ~${SEP_T.toFixed(1)})`);
  assert.ok(Math.abs(tDrogue - SEP_T) <= tol(SEP_T) + 0.2, `drogue biti ${tDrogue}`);
  assert.ok(Math.abs(tMain - EVENTS.mainT) <= tol(EVENTS.mainT) + 0.2, `ana paraşüt ${tMain}`);
  assert.ok(Math.abs(tMainBit - EVENTS.mainT) <= tol(EVENTS.mainT) + 0.2, `main biti ${tMainBit}`);
  assert.ok(Math.abs(tLanded - EVENTS.rocketLandT) <= tol(EVENTS.rocketLandT) + 0.2, `iniş ${tLanded}`);
});

test('ayrılma koşulu görev algoritmasına uygun: irtifa > 5500 VE dikeyle açı ≥ 75°', () => {
  const first = tel('rocket').find((p) => p.recovery === 2);
  assert.ok(first.altitude > EVENTS.sepAltMin, `ayrılmada irtifa ${first.altitude}`);
  assert.ok(first.rocketAngle >= EVENTS.sepTiltDeg, `ayrılmada açı ${first.rocketAngle}`);
});

test('tepe noktası 6844 m ±%1 (+gürültü payı)', () => {
  const maxAlt = Math.max(...tel('rocket').map((p) => p.altitude));
  assert.ok(Math.abs(maxAlt - EVENTS.apogeeAlt) <= EVENTS.apogeeAlt * 0.01 + 6, `tepe ${maxAlt}`);
});

test('basınç ISA ile tutarlı: tepe noktasında ~366 hPa', () => {
  const top = tel('rocket').reduce((a, b) => (a.altitude > b.altitude ? a : b));
  assert.ok(top.pressure > 330 && top.pressure < 400, `tepe basıncı ${top.pressure}`);
});

test('görev yükü ayrı iner: 509.4 s ±%2 civarında yerde, inişten sonra da yayın sürer', () => {
  const P = tel('payload');
  const tLanded = P.find((p) => p.t > EVENTS.mainT && p.altitude < 5)?.t;
  assert.ok(Math.abs(tLanded - EVENTS.payloadLandT) <= tol(EVENTS.payloadLandT) + 0.2, `g.yükü iniş ${tLanded}`);
  const after = P.filter((p) => p.t > EVENTS.payloadLandT + 10);
  assert.ok(after.length > 50, 'inişten sonra kurtarma yayını sürmeli');
  assert.ok(after.every((p) => p.altitude < 10), 'inişten sonra irtifa ~0 olmalı');
});

test('GPS: fırlatma dinamiğinde fix kaybı, sonrasında sağlıklı fix', () => {
  const G = gps('rocket');
  assert.ok(G.some((p) => p.t > 2 && p.t < 11 && p.gpsFix === 0), 'boost sırasında fix kaybı bekleniyor');
  const cruise = G.find((p) => p.t > 55 && p.t < 65);
  assert.equal(cruise.gpsFix, 1);
  assert.ok(cruise.satellites >= 6);
  assert.ok(Math.abs(cruise.lat - CONFIG.sim.launchSite.lat) < 0.1, 'konum fırlatma sahası civarında');
});

test('görev yükü GPS: ayrılmadan önce roketle AYNI konum, ayrıldıktan sonra ayrışır', () => {
  const nearT = (arr, tt) => arr.reduce((a, b) => (Math.abs(b.t - tt) < Math.abs(a.t - tt) ? b : a));
  const distM = (a, b) => Math.hypot(
    (a.lat - b.lat) * 110574,
    (a.lon - b.lon) * 111320 * Math.cos(a.lat * Math.PI / 180),
  );
  const G = gps('payload'), R = gps('rocket');
  const pre = distM(nearT(G, 50), nearT(R, 50));   // SEP_T ~75 s'ten önce
  const post = distM(nearT(G, 200), nearT(R, 200)); // ayrılmadan sonra
  assert.ok(pre < 30, `bağlıyken mesafe ${pre.toFixed(1)} m olmamalı`);
  assert.ok(post > 100, `ayrıldıktan sonra ayrışmalı (mesafe ${post.toFixed(1)} m)`);
});

test('arıza enjeksiyonu: garbage+dropbytes ile bile paketlerin büyük kısmı kurtarılır', () => {
  const f = runFullFlight(['garbage', 'dropbytes']);
  const clean = tel('rocket').length;
  const dirty = f.log.rocket.filter((p) => p._id === 1).length;
  assert.ok(f.framers.rocket.stats.resyncBytes > 100, 'resync çalışmış olmalı');
  assert.ok(dirty > clean * 0.9, `bozuk akışta kurtarma ${dirty}/${clean}`);
});
