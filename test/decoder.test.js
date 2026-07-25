import test from 'node:test';
import assert from 'node:assert/strict';
import { PACKETS } from '../src/protocol/packets.js';
import { decode, violation } from '../src/protocol/decoder.js';
import { encode } from '../src/sim/encoder.js';

const P1 = PACKETS.get(0x01);
const P2 = PACKETS.get(0x02);
const near = (a, b, tol = 1e-4) =>
  assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b} (tol ${tol})`);

assert.equal(P1.length, 26, 'v1.1 P1 = 26 byte');

// GOLDEN — encode ile üretilen v1.1 hex (son bayt = packet_seq)
test('golden 0x01 nominal v1.1 (+seq)', () => {
  const buf = Buffer.from('0100507d440028194500003642000044c133738b435702370000', 'hex');
  assert.equal(buf.length, 26);
  const p = decode(P1, buf);
  assert.equal(violation(P1, p), null);
  near(p.pressure, 1013.25, 0);
  near(p.altitude, 2450.5, 0);
  near(p.pitch, 45.5, 0);
  near(p.roll, -12.25, 0);
  near(p.yaw, 278.9);
  assert.equal(p.rocketAngle, 87);
  assert.equal(p.recovery, 2);
  assert.equal(p.statusBits, 0x0037);
  assert.equal(p.packetSeq, 0);
});

test('golden 0x01 sıfırlar (rampa öncesi)', () => {
  const buf = Buffer.from('0100000000000000000000000000000000000000000000000000', 'hex');
  const p = decode(P1, buf);
  assert.equal(violation(P1, p), null);
  assert.equal(p.pressure, 0);
  assert.equal(p.altitude, 0);
  assert.equal(p.recovery, 0);
  assert.equal(p.statusBits, 0);
  assert.equal(p.packetSeq, 0);
});

test('golden 0x01 apogee + seq=42', () => {
  const buf = Buffer.from('01cd0cd84300e0d5450000204066e633c333f3b34358027f002a', 'hex');
  const p = decode(P1, buf);
  assert.equal(violation(P1, p), null);
  near(p.pressure, 432.1);
  near(p.altitude, 6844.0, 0);
  near(p.pitch, 2.5, 0);
  near(p.roll, -179.9);
  near(p.yaw, 359.9);
  assert.equal(p.rocketAngle, 88);
  assert.equal(p.statusBits, 0x007f);
  assert.equal(p.packetSeq, 42);
});

test('golden 0x02 nominal', () => {
  const buf = Buffer.from('02db454e02cd7efa01c909080c01', 'hex');
  assert.equal(buf.length, P2.length);
  const p = decode(P2, buf);
  assert.equal(violation(P2, p), null);
  near(p.lat, 38.684123, 1e-9);
  near(p.lon, 33.193677, 1e-9);
  near(p.speedKmh, 250.5, 1e-9);
  assert.equal(p.satellites, 8);
  near(p.hdop, 1.2, 1e-9);
  assert.equal(p.gpsFix, 1);
});

test('golden 0x02 güney/batı, fix yok', () => {
  const buf = Buffer.from('024942fbfd14fec9fb000000ff00', 'hex');
  const p = decode(P2, buf);
  assert.equal(violation(P2, p), null);
  near(p.lat, -33.865143, 1e-9);
  near(p.lon, -70.6483, 1e-9);
  assert.equal(p.speedKmh, 0);
  near(p.hdop, 25.5, 1e-9);
  assert.equal(p.gpsFix, 0);
});

const VALID1 = { pressure: 900, altitude: 1000, pitch: 10, roll: 5, yaw: 100, rocketAngle: 45, recovery: 0, statusBits: 1, packetSeq: 7 };
const VALID2 = { lat: 38.6841, lon: 33.1936, speedKmh: 120, satellites: 9, hdop: 1.5, gpsFix: 1 };

test('violation: NaN basınç reddedilir', () => {
  const p = decode(P1, encode(P1, { ...VALID1, pressure: NaN }));
  assert.match(violation(P1, p), /sonlu değil/);
});

test('violation: kurtarma=1 (tanımsız enum) reddedilir', () => {
  const buf = encode(P1, { ...VALID1, recovery: 1 });
  assert.match(violation(P1, decode(P1, buf)), /tanımsız/);
});

test('violation: irtifa 20000 m aralık dışı', () => {
  const p = decode(P1, encode(P1, { ...VALID1, altitude: 20000 }));
  assert.match(violation(P1, p), /aralık dışı/);
});

test('violation: enlem 95° aralık dışı', () => {
  const p = decode(P2, encode(P2, { ...VALID2, lat: 95 }));
  assert.match(violation(P2, p), /aralık dışı/);
});

test('violation: gpsFix=2 (yalnız 0/1 geçerli) reddedilir', () => {
  const buf = encode(P2, { ...VALID2, gpsFix: 2 });
  assert.match(violation(P2, decode(P2, buf)), /tanımsız/);
});

test('violation: geçerli paketler temiz geçer', () => {
  assert.equal(violation(P1, decode(P1, encode(P1, VALID1))), null);
  assert.equal(violation(P2, decode(P2, encode(P2, VALID2))), null);
});
