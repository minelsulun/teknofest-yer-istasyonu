// Nesne → binary Buffer: decoder'ın birebir tersi, aynı paket tablosundan sürülür.
// Simülatör bunu kullanır → mock veri gerçek parse yolundan geçer; roundtrip testleri de buradan.

export function encode(defn, values) {
  const buf = Buffer.alloc(defn.length);
  buf.writeUInt8(defn.id, 0);
  for (const f of defn.fields) {
    const v = values[f.key] ?? 0;
    if (f.t === 'f32') {
      buf.writeFloatLE(v, f.offset);
      continue;
    }
    // Tamsayı alan: mühendislik değeri → ham (uçuş yazılımının int(x*div) davranışı)
    const raw = Math.min(f.type.hi, Math.max(f.type.lo, Math.round(v * f.div)));
    buf[f.type.write](raw, f.offset);
  }
  return buf;
}
