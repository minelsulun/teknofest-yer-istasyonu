// Tek doğruluk kaynağı: LoRa paket yapıları.
// Kaynak: docs/Yer_Istasyonu_LoRa_Telemetri_Spesifikasyonu.md (+ Package Structure ID 0x01/0x02).
// Little-endian, padding'siz (Python struct '<BfffffBBH' / '<BiiHBBB' ile birebir).
// Framing: ilk byte = paket ID; CRC/header yok. Yeni paket tipi = bu tabloya tanım eklemek.

const TYPES = {
  u8:  { size: 1, read: 'readUInt8',    write: 'writeUInt8',    lo: 0,           hi: 255 },
  u16: { size: 2, read: 'readUInt16LE', write: 'writeUInt16LE', lo: 0,           hi: 65535 },
  i32: { size: 4, read: 'readInt32LE',  write: 'writeInt32LE',  lo: -2147483648, hi: 2147483647 },
  f32: { size: 4, read: 'readFloatLE',  write: 'writeFloatLE' },
};

// div: teldeki ham tamsayı → mühendislik değeri böleni (value = raw / div).
// min/max: sanity aralığı (mühendislik birimi) — framer'ın resync kararında kullanılır.
// enum: yalnız bu değerler geçerli.
function def(id, name, label, fields) {
  let offset = 1; // byte 0 = paket ID
  for (const f of fields) {
    f.type = TYPES[f.t];
    f.offset = offset;
    f.div ??= 1;
    offset += f.type.size;
  }
  return { id, name, label, length: offset, fields };
}

export const PACKETS = new Map([
  [0x01, def(0x01, 'telemetry', 'Telemetri', [
    { key: 'pressure',    lbl: 'Basınç',       t: 'f32', unit: 'hPa',  min: 0,    max: 1200 },
    { key: 'altitude',    lbl: 'İrtifa',       t: 'f32', unit: 'm',    min: -500, max: 12000 },
    { key: 'pitch',       lbl: 'Pitch',        t: 'f32', unit: '°',    min: -180, max: 180 },
    { key: 'roll',        lbl: 'Roll',         t: 'f32', unit: '°',    min: -180, max: 180 },
    { key: 'yaw',         lbl: 'Yaw',          t: 'f32', unit: '°',    min: -360, max: 360 },
    { key: 'rocketAngle', lbl: 'Roket Açısı',  t: 'u8',  unit: '°',    min: 0,    max: 180 },
    { key: 'recovery',    lbl: 'Kurtarma',     t: 'u8',  unit: '',     enum: [0, 2, 3, 4] },
    { key: 'statusBits',  lbl: 'Uçuş Bitleri', t: 'u16', unit: '' },
  ])],
  [0x02, def(0x02, 'gps', 'GPS', [
    { key: 'lat',        lbl: 'Enlem',   t: 'i32', div: 1e6, unit: '°',    min: -90,  max: 90 },
    { key: 'lon',        lbl: 'Boylam',  t: 'i32', div: 1e6, unit: '°',    min: -180, max: 180 },
    { key: 'speedKmh',   lbl: 'Hız',     t: 'u16', div: 10,  unit: 'km/h', min: 0,    max: 2000 },
    { key: 'satellites', lbl: 'Uydu',    t: 'u8',  unit: '',              min: 0,    max: 40 },
    { key: 'hdop',       lbl: 'HDOP',    t: 'u8',  div: 10,  unit: '' },
    { key: 'gpsFix',     lbl: 'GPS Fix', t: 'u8',  unit: '',              enum: [0, 1] },
  ])],
]);

export const MAX_PACKET_LEN = Math.max(...[...PACKETS.values()].map((p) => p.length));

// Kurtarma durumu etiketleri (0x01.recovery)
export const RECOVERY_LABELS = {
  0: 'Açılmadı',
  2: 'Sürüklenme paraşütü',
  3: 'Ana paraşüt',
  4: 'Her ikisi de',
};
