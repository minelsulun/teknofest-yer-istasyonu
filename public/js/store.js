// UI durum deposu: WS işleyicisi yalnız buraya yazar, paneller rAF döngüsünde okur.
// Seri veriler önceden ayrılmış Float64Array ring'lerde — 100 Hz'de bile GC baskısı yok.

class Series {
  constructor(cap = 65536) {
    this.cap = cap;
    this.t = new Float64Array(cap);
    this.alt = new Float64Array(cap);
    this.vs = new Float64Array(cap);
    this.n = 0;
  }
  push(t, alt, vs) {
    if (this.n === this.cap) { // dolarsa yarıya sıkıştır (tam uçuşta asla dolmaz)
      const h = this.cap >> 1;
      this.t.copyWithin(0, h); this.alt.copyWithin(0, h); this.vs.copyWithin(0, h);
      this.n = h;
    }
    this.t[this.n] = t; this.alt[this.n] = alt; this.vs[this.n] = vs;
    this.n++;
  }
  seed(o) {
    this.n = 0;
    for (let i = 0; i < o.t.length; i++) this.push(o.t[i], o.alt[i], o.vs[i]);
  }
  view() {
    return [this.t.subarray(0, this.n), this.alt.subarray(0, this.n), this.vs.subarray(0, this.n)];
  }
}

export const store = {
  connected: false,
  cfg: null,
  mode: null,
  now: 0,          // sunucu monotonik saati (sn)
  sel: 'rocket',   // seçili kaynak (sekmeler)
  sources: {},     // kaynak → son durum anlık görüntüsü
  series: {},      // kaynak → Series
  events: [],
  errors: [],
  dirty: true,       // panel yeniden çizimi gerekli
  seriesDirty: true, // grafik yeniden çizimi gerekli
  eventsDirty: true,

  ensureSeries(name) {
    if (!this.series[name]) this.series[name] = new Series();
    return this.series[name];
  },
  setSel(name) {
    this.sel = name;
    this.dirty = this.seriesDirty = true;
  },
  selState() { return this.sources[this.sel] ?? null; },
};
