import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { FlightState } from '../src/state/flightState.js';
import { mulberry32, gaussian } from '../src/util/prng.js';

const tel = (altitude, over = {}) => ({
  _id: 1, pressure: 900, altitude, pitch: 80, roll: 0, yaw: 40,
  rocketAngle: 10, recovery: 0, statusBits: 0, packetSeq: 0, ...over,
});

test('fırlatma tespiti + T0 kestirimi', () => {
  const fs = new FlightState(CONFIG);
  let now = 1000;
  // rampada 5 sn
  for (let i = 0; i < 50; i++) fs.updateTel(tel(0), now += 100);
  assert.equal(fs.phase, 0);
  // kalkış: 60 m/s tırmanış
  for (let i = 0; i < 20; i++) fs.updateTel(tel(6 * i), now += 100);
  assert.equal(fs.phase >= 1, true, 'fırlatma algılanmalı');
  assert.ok(fs.t0 !== null);
});

test('iniş tespiti: gürültülü sıfır irtifada (σ=1.5 m) landedHoldSec sonra İNİŞ', () => {
  const fs = new FlightState(CONFIG);
  const rnd = mulberry32(7);
  let now = 1000;
  // uçuş: tırman + alçal (fazı ilerletmek için)
  for (let i = 0; i < 60; i++) fs.updateTel(tel(30 * i), now += 100);          // boost
  for (let i = 0; i < 100; i++) fs.updateTel(tel(1800 - 18 * i), now += 100);  // alçalma
  assert.ok(fs.phase >= 3, `alçalma fazında olmalı (faz=${fs.phase})`);
  // yerde: gürültülü ~0 m — kısa pencereli vs gürültüsü inişi ENGELLEMEMELİ
  for (let i = 0; i < 120; i++) fs.updateTel(tel(Math.max(0, gaussian(rnd, 1.5))), now += 100);
  assert.equal(fs.phase, 5, 'İNİŞ algılanmalı');
});

test('faz İNİŞ olduktan sonra geri gitmez', () => {
  const fs = new FlightState(CONFIG);
  const rnd = mulberry32(9);
  let now = 1000;
  for (let i = 0; i < 60; i++) fs.updateTel(tel(30 * i), now += 100);
  for (let i = 0; i < 100; i++) fs.updateTel(tel(1800 - 18 * i), now += 100);
  for (let i = 0; i < 120; i++) fs.updateTel(tel(Math.max(0, gaussian(rnd, 1.5))), now += 100);
  assert.equal(fs.phase, 5);
  fs.updateTel(tel(40), now += 100); // tek sıçrama örneği
  assert.equal(fs.phase, 5, 'yerde kalmalı');
});
