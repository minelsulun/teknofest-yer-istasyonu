import test from 'node:test';
import assert from 'node:assert/strict';
import { Framer } from '../src/serial/framer.js';
import { hexLineToBuffer, looksLikeCdc } from '../src/serial/cdcHexParser.js';

// Kullanıcının Arduino Serial Monitor çıktısından (UKB USB CDC)
const SAMPLE = [
  'P1 HEX (25): 01 A6 74 78 44 26 03 23 43 CF C1 9C C1 B9 9F A9 C1 28 5D B9 40 98 00 00 00',
  'P2 id=2 Lat=0.000000 Lon=0.000000 Spd=1.4 Sats=0 HDOP=100.0 Fix=0',
  'P2 HEX (14): 02 00 00 00 00 00 00 00 00 0E 00 00 FF 00',
  'SENS P=993.8 Alt=163.0 | GPS fix=0 sats=0',
  '=== LoRa TX (binary LE) ===',
  'P1 id=1 P=993.81 Alt=163.08 Pitch=-19.65 Roll=-21.07 Yaw=6.08 RAngle=152 Rec=0 Bits=0x0000',
  'P1 HEX (25): 01 1E 74 78 44 AF 14 23 43 A4 3B 9D C1 5C 8E A8 C1 D0 86 C2 40 98 00 00 00',
  'P2 id=2 Lat=0.000000 Lon=0.000000 Spd=1.4 Sats=0 HDOP=100.0 Fix=0',
  'P2 HEX (14): 02 00 00 00 00 00 00 00 00 0E 00 00 FF 00',
].join('\r\n') + '\r\n';

test('hexLineToBuffer: P1 kullanıcı örneği', () => {
  const buf = hexLineToBuffer(
    'P1 HEX (25): 01 1E 74 78 44 AF 14 23 43 A4 3B 9D C1 5C 8E A8 C1 D0 86 C2 40 98 00 00 00',
  );
  assert.ok(buf);
  assert.equal(buf.length, 25);
  assert.equal(buf[0], 1);
});

test('looksLikeCdc: UKB debug metnini tanır', () => {
  assert.equal(looksLikeCdc(Buffer.from(SAMPLE)), true);
  assert.equal(looksLikeCdc(Buffer.from([0x01, 0x1e, 0x74, 0x78, 0x44])), false);
});

test('Framer CDC: Arduino örnek akışından P1+P2 çözer', () => {
  const fr = new Framer();
  const out = fr.push(Buffer.from(SAMPLE, 'utf8'));
  assert.equal(fr.stats.mode, 'cdc-hex');
  assert.ok(out.length >= 4, `paket sayısı ${out.length}`);
  const p1 = out.filter((p) => p._id === 1);
  const p2 = out.filter((p) => p._id === 2);
  assert.ok(p1.length >= 2);
  assert.ok(p2.length >= 2);
  assert.ok(Math.abs(p1[1].pressure - 993.81) < 0.05, `P=${p1[1].pressure}`);
  assert.ok(Math.abs(p1[1].altitude - 163.08) < 0.05, `Alt=${p1[1].altitude}`);
  assert.equal(p2[0].gpsFix, 0);
  assert.ok(Math.abs(p2[0].speedKmh - 1.4) < 0.05);
  assert.ok(Math.abs(p2[0].hdop - 25.5) < 0.01); // FF → 25.5
});

test('Framer CDC: satır ortasından bölünse de çalışır', () => {
  const fr = new Framer();
  const raw = Buffer.from(SAMPLE, 'utf8');
  const cut = Math.floor(raw.length / 3);
  const out = [
    ...fr.push(raw.subarray(0, cut)),
    ...fr.push(raw.subarray(cut, cut * 2)),
    ...fr.push(raw.subarray(cut * 2)),
  ];
  assert.ok(out.some((p) => p._id === 1));
  assert.ok(out.some((p) => p._id === 2));
});
