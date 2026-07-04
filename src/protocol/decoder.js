// Buffer → düz nesne. Sıcak yolda yalnız Buffer.read* — string parse yok.

// buf: paket ID dahil, en az defn.length byte.
export function decode(defn, buf) {
  const out = { _id: defn.id, _name: defn.name };
  for (const f of defn.fields) {
    const raw = buf[f.type.read](f.offset);
    out[f.key] = f.div === 1 ? raw : raw / f.div;
  }
  return out;
}

// Sanity denetimi: sync byte'sız akışta sahte hizalamaları elemenin tek yolu.
// null = geçerli; string = ret nedeni (istatistik/log için).
export function violation(defn, pkt) {
  for (const f of defn.fields) {
    const v = pkt[f.key];
    if (!Number.isFinite(v)) return `${f.key} sonlu değil`;
    if (f.enum && !f.enum.includes(v)) return `${f.key}=${v} tanımsız değer`;
    if (f.min !== undefined && (v < f.min || v > f.max)) return `${f.key}=${v} aralık dışı`;
  }
  return null;
}
