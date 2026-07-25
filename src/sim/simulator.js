// Uçuş simülatörü: profildeki değerleri GERÇEK binary paketlere çevirip
// aynı framer/decoder yolundan geçirir. Mock ile gerçek arasında kod farkı yoktur.
//
// Arıza enjeksiyonu (faults):
//   dropbytes  — rastgele byte kaybı (framer resync provası)
//   garbage    — araya çöp byte patlaması
//   freeze     — t∈[100,105] irtifa donuk (E2xx provası)
//   gpsdrop    — t∈[150,160] GPS fix kaybı
//   silence    — t∈[120,122.5] roket tamamen susar (E101 provası)

import { PACKETS } from '../protocol/packets.js';
import { encode } from './encoder.js';
import { mulberry32, gaussian } from '../util/prng.js';
import {
  EVENTS, SEP_T, rocketAlt, rocketVs, rocketTilt,
  payloadAlt, payloadVs, payloadTilt, isaPressure,
} from './flightProfile.js';

const P1 = PACKETS.get(0x01);
const P2 = PACKETS.get(0x02);
const d2r = Math.PI / 180;

export class Simulator {
  // onBytes(source, Buffer): seri porttan veri gelmiş gibi çağrılır
  constructor({ config, rateHz, gpsHz, timeScale = 1, seed = 1907, faults = [], onBytes, onInfo = () => {} }) {
    this.cfg = config;
    this.rateHz = rateHz ?? config.sim.rateHz;
    this.gpsHz = gpsHz ?? config.sim.gpsHz;
    this.timeScale = timeScale;
    this.faults = new Set(faults);
    this.onBytes = onBytes;
    this.onInfo = onInfo;
    this.rnd = mulberry32(seed);
    this.t = -(config.sim.prelaunchSec ?? 8); // T- geri sayımdan başla
    this.timer = null;
    const site = config.sim.launchSite;
    this.gps = {
      rocket:  { lat: site.lat, lon: site.lon, az: 40 * d2r, speedMs: 0, due: 0 },
      payload: { lat: site.lat, lon: site.lon, az: 70 * d2r, speedMs: 0, due: 0 },
    };
    this.frozenAlt = null;
    this.seq = { rocket: 0, payload: 0 };
  }

  get finished() { return this.t > EVENTS.payloadLandT + 30; }

  start() {
    const dt = 1 / this.rateHz;
    this.timer = setInterval(() => this.step(dt * this.timeScale), 1000 * dt);
    this.onInfo(`simülatör başladı: ${this.rateHz} Hz, ${this.timeScale}× hız, arızalar: ${[...this.faults].join(',') || 'yok'}`);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.onInfo('simülatör durdu');
  }

  step(dt) {
    this.t += dt;
    for (const source of ['rocket', 'payload']) {
      if (this.faults.has('silence') && source === 'rocket' && this.t >= 120 && this.t < 122.5) continue;
      const bufs = [this.#telemetry(source)];
      const g = this.gps[source];
      g.due -= dt;
      if (g.due <= 0) {
        g.due += 1 / this.gpsHz;
        bufs.push(this.#gpsPacket(source, dt));
      }
      this.onBytes(source, this.#applyByteFaults(Buffer.concat(bufs)));
    }
  }

  #telemetry(source) {
    const t = this.t;
    const rocket = source === 'rocket';
    let alt = rocket ? rocketAlt(t) : payloadAlt(t);
    const tilt = rocket ? rocketTilt(t) : payloadTilt(t);

    if (this.faults.has('freeze') && rocket && t >= 100 && t < 105) {
      this.frozenAlt ??= alt;
      alt = this.frozenAlt;
    } else if (rocket) {
      this.frozenAlt = null;
    }

    const altNoisy = Math.max(0, alt + gaussian(this.rnd, 1.5));
    const bits = this.#statusBits(source, t);
    const packetSeq = this.seq[source] = (this.seq[source] + 1) & 0xff;
    return encode(P1, {
      pressure: isaPressure(this.cfg.sim.launchSite.groundMslM + altNoisy) + gaussian(this.rnd, 0.3),
      altitude: altNoisy,
      pitch: 90 - tilt + gaussian(this.rnd, 0.4),
      roll: (rocket ? 2 * Math.sin(t * 3) : 8 * Math.sin(t * 1.3)) + gaussian(this.rnd, 0.3),
      yaw: (40 + 3 * Math.sin(t * 0.3) + gaussian(this.rnd, 0.5) + 360) % 360,
      rocketAngle: Math.max(0, Math.min(180, Math.round(tilt))),
      recovery: this.#recovery(source, t),
      statusBits: bits,
      packetSeq,
    });
  }

  #recovery(source, t) {
    if (t < SEP_T) return 0;
    if (source === 'payload') return 2;           // görev yükü tek paraşüt
    return t < EVENTS.mainT ? 2 : 4;              // roket: sürüklenme → ikisi de
  }

  // UKB spesifikasyonu §4.5 — bit 0…7 (landed/apogee/separation yok)
  #statusBits(source, t) {
    const B = this.cfg.flightBits;
    const rocket = source === 'rocket';
    const alt = rocket ? rocketAlt(t) : payloadAlt(t);
    const tilt = rocket ? rocketTilt(t) : payloadTilt(t);
    let bits = 0;
    const set = (name, cond) => { if (cond && B[name] !== undefined) bits |= 1 << B[name]; };
    set('launch', t > 0);
    set('burnout', t > EVENTS.burnoutT);
    set('minAltitude', alt > EVENTS.sepAltMin);
    set('angleCondition', tilt >= EVENTS.sepTiltDeg);
    set('descent', t > EVENTS.apogeeT);
    set('drogue', t > SEP_T);
    set('mainThreshold', rocket && t > EVENTS.apogeeT && alt <= EVENTS.mainAlt);
    set('main', rocket && t > EVENTS.mainT);
    return bits;
  }

  #gpsPacket(source, dt) {
    const t = this.t;
    const g = this.gps[source];
    const rocket = source === 'rocket';
    const boostDrop = t >= 1.5 && t < 12;                     // fırlatma dinamiğinde fix kaybı (gerçekçi)
    const faultDrop = this.faults.has('gpsdrop') && rocket && t >= 150 && t < 160;

    if (!rocket && t <= SEP_T) {
      // Ayrılmadan önce görev yükü ROKETE BAĞLI: konumu roketinkiyle aynıdır.
      const r = this.gps.rocket;
      g.lat = r.lat; g.lon = r.lon; g.speedMs = r.speedMs;
    } else {
      // Yatay sürüklenme entegrasyonu (kaba ama tutarlı)
      const alt = rocket ? rocketAlt(t) : payloadAlt(t);
      if (t > 0 && alt > 1) {
        const hv = t < EVENTS.apogeeT
          ? 3 + 42 * Math.max(0, t / EVENTS.apogeeT) ** 1.5   // tırmanışta artan yatay hız
          : 6 + 3 * Math.sin(t * 0.2);                        // inişte rüzgâr
        g.speedMs = hv;
        g.lat += (hv * dt * Math.cos(g.az)) / 111320;
        g.lon += (hv * dt * Math.sin(g.az)) / (111320 * Math.cos(g.lat * d2r));
      } else {
        g.speedMs = 0;
      }
    }

    if (boostDrop || faultDrop) {
      return encode(P2, { lat: g.lat, lon: g.lon, speedKmh: 0, satellites: 3, hdop: 12, gpsFix: 0 });
    }
    return encode(P2, {
      lat: g.lat + gaussian(this.rnd, 2e-6),
      lon: g.lon + gaussian(this.rnd, 2e-6),
      speedKmh: Math.max(0, g.speedMs * 3.6 + gaussian(this.rnd, 0.6)),
      satellites: 9 + Math.floor(this.rnd() * 5),
      hdop: 0.9 + this.rnd() * 0.8,
      gpsFix: 1,
    });
  }

  #applyByteFaults(buf) {
    if (this.faults.has('dropbytes') && this.rnd() < 0.03) {
      const n = 1 + Math.floor(this.rnd() * 3);
      const at = Math.floor(this.rnd() * (buf.length - n));
      buf = Buffer.concat([buf.subarray(0, at), buf.subarray(at + n)]);
    }
    if (this.faults.has('garbage') && this.rnd() < 0.05) {
      const n = 3 + Math.floor(this.rnd() * 18);
      const junk = Buffer.from(Array.from({ length: n }, () => Math.floor(this.rnd() * 256)));
      const at = Math.floor(this.rnd() * buf.length);
      buf = Buffer.concat([buf.subarray(0, at), junk, buf.subarray(at)]);
    }
    return buf;
  }
}
