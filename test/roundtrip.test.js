import test from 'node:test';
import assert from 'node:assert/strict';
import { PACKETS } from '../src/protocol/packets.js';
import { decode } from '../src/protocol/decoder.js';
import { encode } from '../src/sim/encoder.js';
import { Framer } from '../src/serial/framer.js';
import { mulberry32 } from './prng.js';

const P1 = PACKETS.get(0x01);
const P2 = PACKETS.get(0x02);

// encode → decode kimliği: f32 alanlar Math.fround'a birebir, tamsayı alanlar
// kuantizasyon (round(v*div)/div) sonrasına birebir eşit olmalı.
test('roundtrip 0x01: 300 rastgele değer seti', () => {
  const rnd = mulberry32(101);
  for (let i = 0; i < 300; i++) {
    const v = {
      pressure: rnd() * 1200,
      altitude: -500 + rnd() * 12500,
      pitch: -180 + rnd() * 360,
      roll: -180 + rnd() * 360,
      yaw: rnd() * 360,
      rocketAngle: Math.floor(rnd() * 181),
      recovery: [0, 2, 3, 4][Math.floor(rnd() * 4)],
      statusBits: Math.floor(rnd() * 65536),
      packetSeq: Math.floor(rnd() * 256),
    };
    const p = decode(P1, encode(P1, v));
    assert.equal(p.pressure, Math.fround(v.pressure));
    assert.equal(p.altitude, Math.fround(v.altitude));
    assert.equal(p.pitch, Math.fround(v.pitch));
    assert.equal(p.roll, Math.fround(v.roll));
    assert.equal(p.yaw, Math.fround(v.yaw));
    assert.equal(p.rocketAngle, v.rocketAngle);
    assert.equal(p.recovery, v.recovery);
    assert.equal(p.statusBits, v.statusBits);
    assert.equal(p.packetSeq, v.packetSeq);
  }
});

test('roundtrip 0x02: 300 rastgele değer seti', () => {
  const rnd = mulberry32(202);
  for (let i = 0; i < 300; i++) {
    const v = {
      lat: -90 + rnd() * 180,
      lon: -180 + rnd() * 360,
      speedKmh: rnd() * 2000,
      satellites: Math.floor(rnd() * 41),
      hdop: rnd() * 25.5,
      gpsFix: Math.floor(rnd() * 2),
    };
    const p = decode(P2, encode(P2, v));
    assert.equal(p.lat, Math.round(v.lat * 1e6) / 1e6);
    assert.equal(p.lon, Math.round(v.lon * 1e6) / 1e6);
    assert.equal(p.speedKmh, Math.round(v.speedKmh * 10) / 10);
    assert.equal(p.satellites, v.satellites);
    assert.equal(p.hdop, Math.round(v.hdop * 10) / 10);
    assert.equal(p.gpsFix, v.gpsFix);
  }
});

test('encode → framer → decode: sıra ve bütünlük korunur', () => {
  const rnd = mulberry32(303);
  const sent = [];
  const bufs = [];
  for (let i = 0; i < 100; i++) {
    if (rnd() < 0.7) {
      const alt = i * 10;
      sent.push({ id: 1, mark: alt });
      bufs.push(encode(P1, { pressure: 900, altitude: alt, pitch: 0, roll: 0, yaw: 0, rocketAngle: 5, recovery: 0, statusBits: 0, packetSeq: i & 0xff }));
    } else {
      const sats = i % 41;
      sent.push({ id: 2, mark: sats });
      bufs.push(encode(P2, { lat: 38.5, lon: 33.2, speedKmh: 10, satellites: sats, hdop: 1, gpsFix: 1 }));
    }
  }
  const stream = Buffer.concat(bufs);
  const fr = new Framer();
  const out = [];
  let off = 0;
  while (off < stream.length) {
    const n = 1 + Math.floor(rnd() * 17);
    out.push(...fr.push(stream.subarray(off, off + n)));
    off += n;
  }
  assert.equal(out.length, sent.length);
  for (let i = 0; i < sent.length; i++) {
    assert.equal(out[i]._id, sent[i].id, `paket ${i}`);
    assert.equal(sent[i].id === 1 ? out[i].altitude : out[i].satellites, sent[i].mark, `paket ${i}`);
  }
  assert.equal(fr.stats.resyncBytes, 0);
});
