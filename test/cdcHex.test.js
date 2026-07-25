import test from 'node:test';
import assert from 'node:assert/strict';
import { Framer } from '../src/serial/framer.js';
import { PACKETS } from '../src/protocol/packets.js';
import { encode } from '../src/sim/encoder.js';
import {
  hexLineToBuffer, looksLikeCdc, parseTextPacketLine, formatWireTextLine,
} from '../src/serial/cdcHexParser.js';
import { LinkQuality } from '../src/state/linkQuality.js';
import { formatPacketLine } from '../src/log/formatter.js';

const P1 = PACKETS.get(0x01);

const SAMPLE_HEX = [
  'P1 HEX (26): ' + encode(P1, {
    pressure: 993.81, altitude: 163.08, pitch: -19.65, roll: -21.07, yaw: 6.08,
    rocketAngle: 152, recovery: 0, statusBits: 0, packetSeq: 3,
  }).toString('hex').replace(/(..)/g, '$1 ').trim().toUpperCase(),
  'P2 HEX (14): 02 00 00 00 00 00 00 00 00 0E 00 00 FF 00',
].join('\r\n') + '\r\n';

const SAMPLE_TEXT = [
  'P1 P=983.71hPa Alt=248.93m Pitch=32.39 Roll=-166.91 Yaw=-10.21 RAngle=35 Rec=0(yok) Bits=0x0000 Seq=3 Link=100% (Iyi) lost_gap=0',
  'P2 Lat=38.369460 Lon=27.207928 Spd=0.4km/h Sats=12 HDOP=0.9 Fix=1',
  'P1 P=983.70hPa Alt=248.94m Pitch=32.38 Roll=-166.93 Yaw=-10.24 RAngle=35 Rec=0(yok) Bits=0x0000 Seq=5 Link=66% (Zayif) lost_gap=1',
  'P2 Lat=38.369460 Lon=27.207928 Spd=0.5km/h Sats=12 HDOP=0.9 Fix=1 RSSI=200 (~-56 dBm)',
].join('\n') + '\n';

test('P1 length v1.1 = 26', () => {
  assert.equal(P1.length, 26);
});

test('hexLineToBuffer: P1 26 byte', () => {
  const line = SAMPLE_HEX.split('\r\n')[0];
  const buf = hexLineToBuffer(line);
  assert.ok(buf);
  assert.equal(buf.length, 26);
  assert.equal(buf[0], 1);
});

test('looksLikeCdc: metin tanır', () => {
  assert.equal(looksLikeCdc(Buffer.from(SAMPLE_TEXT)), true);
  assert.equal(looksLikeCdc(Buffer.from([0x01, 0x1e, 0x74, 0x78, 0x44])), false);
});

test('parseTextPacketLine: v1.1 Seq + Link', () => {
  const p1 = parseTextPacketLine(SAMPLE_TEXT.split('\n')[0]);
  assert.equal(p1._id, 1);
  assert.equal(p1.packetSeq, 3);
  assert.equal(p1._link.pct, 100);
  assert.equal(p1._link.gap, 0);
  assert.equal(p1.altitude, 248.93);

  const p2 = parseTextPacketLine(SAMPLE_TEXT.split('\n')[3]);
  assert.equal(p2.gpsFix, 1);
  assert.equal(p2._link.rssiRaw, 200);
  assert.equal(p2._link.rssiDbm, -56);
});

test('Framer: alan metni v1.1', () => {
  const fr = new Framer();
  const out = fr.push(Buffer.from(SAMPLE_TEXT, 'utf8'));
  assert.equal(fr.stats.mode, 'text');
  assert.equal(out.filter((p) => p._id === 1).length, 2);
  assert.equal(out[0].packetSeq, 3);
  assert.equal(out[0]._link.pct, 100);
  assert.equal(out[2]._link.pct, 66);
});

test('Framer binary: 26-byte P1 + link seq', () => {
  const fr = new Framer();
  const a = encode(P1, { pressure: 900, altitude: 100, pitch: 0, roll: 0, yaw: 0, rocketAngle: 5, recovery: 0, statusBits: 0, packetSeq: 10 });
  const b = encode(P1, { pressure: 901, altitude: 101, pitch: 0, roll: 0, yaw: 0, rocketAngle: 5, recovery: 0, statusBits: 0, packetSeq: 11 });
  const out = fr.push(Buffer.concat([a, b]));
  assert.equal(out.length, 2);
  assert.equal(out[0].packetSeq, 10);
  assert.equal(out[1].packetSeq, 11);
});

test('Framer rssiAppend: P1 sonrası RSSI baytı', () => {
  const fr = new Framer({ rssiAppend: true });
  const pkt = encode(P1, { pressure: 900, altitude: 100, pitch: 0, roll: 0, yaw: 0, rocketAngle: 5, recovery: 0, statusBits: 0, packetSeq: 1 });
  const out = fr.push(Buffer.concat([pkt, Buffer.from([200])]));
  assert.equal(out.length, 1);
  assert.equal(out[0]._rssi, 200);
});

test('LinkQuality: gap kaybı', () => {
  const lq = new LinkQuality();
  assert.equal(lq.noteSeq(0).pct, 100);
  assert.equal(lq.noteSeq(1).pct, 100);
  // seq 4 → gap=2 kayıp → pct = 100*3/(3+2) = 60 → Zayıf
  const s = lq.noteSeq(4);
  assert.equal(s.lostGap, 2);
  assert.equal(s.pct, 60);
  assert.equal(s.label, 'Zayıf');
});

test('formatWireTextLine v1.1', () => {
  const pkt = {
    _id: 1, pressure: 983.71, altitude: 248.93, pitch: 32.39, roll: -166.91,
    yaw: -10.21, rocketAngle: 35, recovery: 0, statusBits: 0, packetSeq: 3,
  };
  const line = formatWireTextLine(pkt, { pct: 100, label: 'İyi', lostGap: 0 });
  assert.match(line, /Seq=3 Link=100% \(İyi\) lost_gap=0/);
  const log = formatPacketLine('ROKET', pkt, { pct: 100, label: 'İyi', lostGap: 0 });
  assert.match(log, /P1 P=983\.71hPa/);
});
