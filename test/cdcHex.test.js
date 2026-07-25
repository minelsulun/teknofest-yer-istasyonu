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
const P3 = PACKETS.get(0x03);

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

const SAMPLE_GY = [
  '[GY] No=363 Alt=275.2m P=980.6hPa T=33.36C RH=40.57% Pitch=-6.91 Roll=-9.97 Acc=1.14/-1.64/9.34 H2=324 CO2=467 NH3=353',
  '[GY] No=364 Alt=275.1m P=980.6hPa T=33.36C RH=40.48% Pitch=-6.88 Roll=-9.65 Acc=1.15/-1.60/9.41 H2=324 CO2=465 NH3=351',
].join('\n') + '\n';

test('parseTextPacketLine: [GY] görev yükü satırı', () => {
  const p = parseTextPacketLine(SAMPLE_GY.split('\n')[0]);
  assert.equal(p._id, 3);
  assert.equal(p._name, 'gy');
  assert.equal(p._route, 'payload');
  assert.equal(p.packetNo, 363);
  assert.equal(p.altitude, 275.2);
  assert.equal(p.pressure, 980.6);
  assert.equal(p.tempC, 33.36);
  assert.equal(p.humidity, 40.57);
  assert.equal(p.pitch, -6.91);
  assert.equal(p.roll, -9.97);
  assert.equal(p.accX, 1.14);
  assert.equal(p.accY, -1.64);
  assert.equal(p.accZ, 9.34);
  assert.equal(p.h2, 324);
  assert.equal(p.co2, 467);
  assert.equal(p.nh3, 353);
});

test('parseTextPacketLine: [UKB] önekli P1/P2 → rocket', () => {
  const p1 = parseTextPacketLine(
    '[UKB] P1 P=979.42hPa Alt=285.58m Pitch=12.37 Roll=-169.04 Yaw=-129.37 RAngle=16 Rec=0(yok) Bits=0x0000 Seq=37 Link=80% (Orta)',
  );
  assert.equal(p1._id, 1);
  assert.equal(p1._route, 'rocket');
  assert.equal(p1.packetSeq, 37);
  assert.equal(p1._link.pct, 80);

  const p2 = parseTextPacketLine(
    '[UKB] P2 Lat=0.000000 Lon=0.000000 Spd=0.0km/h Sats=0 HDOP=25.5 Fix=0',
  );
  assert.equal(p2._id, 2);
  assert.equal(p2._route, 'rocket');
  assert.equal(p2.gpsFix, 0);
});

test('Framer: tek COM yapışık [UKB]+[GY] demux', () => {
  const mixed =
    '[GY] No=995 Alt=275.2m P=980.6hPa T=34.50C RH=38.77% Pitch=-7.14[UKB] P1 P=979.42hPa Alt=285.58m Pitch=12.37 Roll=-169.04 Yaw=-129.37 RAngle=16 Rec=0(yok) Bits=0x0000 Seq=37 Link=80% (Orta)\n' +
    '[UKB] P2[GY] No=1006 Alt=274.7m P=980.6hPa T=34.52C RH=38.71% Pitch=-7.22 Roll=-9.76 Acc=1.20/-1.61/9.36 H2=327 CO2=470 NH3=355\n' +
    '[UKB] P2 Lat=0.000000 Lon=0.000000 Spd=0.0km/h Sats=0 HDOP=25.5 Fix=0\n';
  const fr = new Framer();
  const out = fr.push(Buffer.from(mixed, 'utf8'));
  assert.equal(fr.stats.mode, 'text');
  const ukb = out.filter((p) => p._route === 'rocket');
  const gy = out.filter((p) => p._route === 'payload');
  assert.ok(ukb.some((p) => p._id === 1 && p.packetSeq === 37));
  assert.ok(ukb.some((p) => p._id === 2));
  assert.ok(gy.some((p) => p._id === 3 && p.packetNo === 1006));
  // Truncated GY (Pitch=-7.14[UKB]…) parse edilemez — beklenen
  assert.equal(gy.filter((p) => p.packetNo === 995).length, 0);
});

test('Framer: [GY] metin akışı', () => {
  assert.equal(looksLikeCdc(Buffer.from(SAMPLE_GY)), true);
  const fr = new Framer();
  const out = fr.push(Buffer.from(SAMPLE_GY, 'utf8'));
  assert.equal(fr.stats.mode, 'text');
  assert.equal(out.length, 2);
  assert.equal(out[0]._id, 3);
  assert.equal(out[0]._route, 'payload');
  assert.equal(out[1].packetNo, 364);
  assert.equal(out[1].co2, 465);
});

test('formatWireTextLine: GY', () => {
  const p = parseTextPacketLine(SAMPLE_GY.split('\n')[0]);
  const line = formatWireTextLine(p);
  assert.match(line, /^\[GY\] No=363 Alt=275\.2m/);
  assert.match(line, /H2=324 CO2=467 NH3=353$/);
});

const SAMPLE_GY_GPS =
  '[GY] No=169 Alt=263.7m P=981.9hPa T=34.18C RH=35.51% Pitch=-0.71 Roll=-10.52 Acc=0.11/-1.75/9.44 H2=209 CO2=406 NH3=311 Lat=38.369688 Lon=27.208158 GpsAlt=239.3m Sats=5 Fix=1';

test('parseTextPacketLine: [GY] + GPS alanları', () => {
  const p = parseTextPacketLine(SAMPLE_GY_GPS);
  assert.equal(p._id, 3);
  assert.equal(p._route, 'payload');
  assert.equal(p.packetNo, 169);
  assert.equal(p.altitude, 263.7);
  assert.equal(p.lat, 38.369688);
  assert.equal(p.lon, 27.208158);
  assert.equal(p.gpsAlt, 239.3);
  assert.equal(p.satellites, 5);
  assert.equal(p.gpsFix, 1);
  const line = formatWireTextLine(p);
  assert.match(line, /Lat=38\.369688 Lon=27\.208158 GpsAlt=239\.3m Sats=5 Fix=1$/);
});

test('P3 binary length = 39', () => {
  assert.equal(P3.length, 39);
});

test('Framer binary: P3 GY decode + route', () => {
  const buf = encode(P3, {
    packetNo: 169, altitude: 263.7, pressure: 981.9, tempC: 34.18,
    humidity: 35.51, pitch: -0.71, roll: -10.52, accX: 0.11,
    h2: 209, co2: 406, nh3: 311,
    lat: 38.369688, lon: 27.208158, satellites: 5, gpsFix: 1,
  });
  assert.equal(buf.length, 39);
  assert.equal(buf[0], 3);
  const fr = new Framer();
  const out = fr.push(buf);
  assert.equal(out.length, 1);
  assert.equal(out[0]._id, 3);
  assert.equal(out[0]._route, 'payload');
  assert.equal(out[0].packetNo, 169);
  assert.ok(Math.abs(out[0].lat - 38.369688) < 1e-5);
  assert.equal(out[0].gpsFix, 1);
});
