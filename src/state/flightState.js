// Kaynak başına uçuş durumu: barodan türetilen dikey hız (0x01'de hız alanı yok!),
// veriden BAĞIMSIZ faz türetme (firmware bitleri bozuksa yedek) ve donuk-sensör damgaları.

export const PHASES = ['RAMPA', 'FIRLATMA', 'YANMA SONU', 'SÜRÜKLENME', 'ANA PARAŞÜT', 'İNİŞ'];

export class FlightState {
  constructor(cfg) {
    this.cfg = cfg;
    this.samples = [];   // {t: monotonik ms, alt} — vs regresyon penceresi
    this.tel = null;
    this.gps = null;
    this.prev = null;
    this.vs = 0;         // m/s, barodan türetilmiş (600 ms pencere)
    this.vsSlow = 0;     // m/s, 3 s pencere — iniş tespiti
    this.vsMax = 0;
    this.maxAlt = 0;
    this.phase = 0;
    this.t0 = null;      // fırlatma anı (monotonik ms) — otomatik tespit veya manuel
    this.landedSince = null;
    this.lastAltChange = null;
    this.lastPressureChange = null;
    this.lastImuChange = null;
    this.lastFixAt = null;
    this.bits = {};
  }

  updateTel(pkt, now) {
    // donuk sensör damgaları
    if (!this.prev || Math.abs(pkt.altitude - this.prev.altitude) > 0.05) this.lastAltChange = now;
    if (!this.prev || Math.abs(pkt.pressure - this.prev.pressure) > 0.01) this.lastPressureChange = now;
    if (!this.prev || ['pitch', 'roll', 'yaw'].some((k) => Math.abs(pkt[k] - this.prev[k]) > 0.05)) {
      this.lastImuChange = now;
    }
    this.prev = pkt;
    this.tel = pkt;

    // firmware uçuş bitleri → isimli bayraklar (bit haritası config'te)
    this.bits = {};
    for (const [name, pos] of Object.entries(this.cfg.flightBits)) {
      if (name.startsWith('_')) continue;
      this.bits[name] = ((pkt.statusBits >> pos) & 1) === 1;
    }

    // dikey hız: en küçük kareler eğimi.
    //  vs     — 600 ms pencere: hızlı tepki (göstergeler, E306). Gürültüsü yüksektir.
    //  vsSlow — 3 s pencere: düşük gürültü (~0.3 m/s) → iniş tespiti bununla yapılır;
    //           600 ms'lik eğimin gürültüsü (σ≈3 m/s) "irtifa sabit" koşulunu asla sağlatmaz.
    this.samples.push({ t: now, alt: pkt.altitude });
    const cut = now - 3000;
    while (this.samples.length && this.samples[0].t < cut) this.samples.shift();
    this.vs = this.#slope(now - 600);
    this.vsSlow = this.#slope(now - 3000);
    if (this.vs > this.vsMax) this.vsMax = this.vs;
    if (pkt.altitude > this.maxAlt) this.maxAlt = pkt.altitude;

    this.#derivePhase(pkt, now);
  }

  updateGps(pkt, now) {
    this.gps = pkt;
    if (pkt.gpsFix > 0) this.lastFixAt = now;
  }

  setT0(now) { this.t0 = now; if (this.phase === 0) this.phase = 1; }

  #slope(sinceT) {
    let n = 0, st = 0, sa = 0, sta = 0, stt = 0;
    let t0 = null;
    for (const s of this.samples) {
      if (s.t < sinceT) continue;
      t0 ??= s.t;
      const t = (s.t - t0) / 1000;
      n++; st += t; sa += s.alt; sta += t * s.alt; stt += t * t;
    }
    if (n < 3) return 0;
    const den = n * stt - st * st;
    return den ? (n * sta - st * sa) / den : 0;
  }

  // Veriden bağımsız faz türetme. Firmware bitleriyle çelişki ErrorEngine'de E3xx üretir.
  #derivePhase(pkt, now) {
    const th = this.cfg.thresholds;
    if (this.phase === 0) {
      if (pkt.altitude > th.launchDetectAltM && this.vs > th.launchDetectVsMs) {
        this.phase = 1;
        // T0'ı geriye doğru kestir: alt/vs saniye önce yerdeydi
        this.t0 ??= now - (1000 * pkt.altitude) / Math.max(this.vs, 1);
      }
      return;
    }
    if (this.phase === 5) return; // yerde — faz geri gitmez

    // iniş: dikey hız ~0 (uzun pencereli eğim) + alçak irtifa, landedHoldSec boyunca
    if (Math.abs(this.vsSlow) < th.landedVsMs && pkt.altitude < 50) {
      this.landedSince ??= now;
      if (now - this.landedSince > th.landedHoldSec * 1000) { this.phase = 5; return; }
    } else {
      this.landedSince = null;
    }

    if (this.vs < -3) { // alçalma
      const mainOut = pkt.recovery === 3 || pkt.recovery === 4 || pkt.altitude < th.mainChuteAltM;
      this.phase = mainOut ? 4 : 3;
      return;
    }
    if (this.phase === 1 && this.vsMax > 30 && this.vs < this.vsMax * 0.8) {
      this.phase = 2; // itki bitti, süzülerek tırmanıyor
    }
  }

  snapshot(now) {
    return {
      tel: this.tel,
      gps: this.gps,
      vs: Math.round(this.vs * 10) / 10,
      maxAlt: Math.round(this.maxAlt * 10) / 10,
      phase: this.phase,
      phaseName: PHASES[this.phase],
      bits: this.bits,
      t0: this.t0 === null ? null : this.t0 / 1000, // saniye (frame.now ile aynı birim)
      gpsAgeMs: this.lastFixAt === null ? null : Math.round(now - this.lastFixAt),
    };
  }
}
