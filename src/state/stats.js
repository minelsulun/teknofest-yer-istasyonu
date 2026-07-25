// Kaynak başına bağlantı sağlığı. Protokolde sıra sayacı olmadığından gerçek paket
// kaybı ÖLÇÜLEMEZ; onun yerine ölçülen Hz / nominal Hz + son paket yaşı raporlanır.
// Zaman: monotonik ms (performance.now) — saha laptopunda duvar saati güvenilmez.

export class SourceStats {
  constructor(nominalHz) {
    this.nominalHz = nominalHz;
    this.stamps = [];        // son 1 sn'nin paket zamanları
    this.lastPacketAt = null;
    this.totalPackets = 0;
    this.totalTel = 0;
    this.totalGps = 0;
  }

  onPacket(now, id) {
    this.stamps.push(now);
    this.lastPacketAt = now;
    this.totalPackets++;
    if (id === 1 || id === 3) this.totalTel++;
    else if (id === 2) this.totalGps++;
  }

  hz(now) {
    const cut = now - 1000;
    while (this.stamps.length && this.stamps[0] < cut) this.stamps.shift();
    return this.stamps.length;
  }

  ageMs(now) {
    return this.lastPacketAt === null ? null : Math.round(now - this.lastPacketAt);
  }

  snapshot(now, framerStats) {
    return {
      hz: this.hz(now),
      nominalHz: this.nominalHz,
      ageMs: this.ageMs(now),
      total: this.totalPackets,
      tel: this.totalTel,
      gps: this.totalGps,
      resyncBytes: framerStats.resyncBytes,
      droppedBytes: framerStats.droppedBytes,
    };
  }
}
