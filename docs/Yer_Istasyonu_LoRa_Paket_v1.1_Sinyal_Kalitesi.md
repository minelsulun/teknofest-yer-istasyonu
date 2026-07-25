# Yer İstasyonu — LoRa Telemetri v1.1  
## Sinyal / Çekim Kalitesi ve Paket Yapısı Değişikliği

**Hedef kitle:** Yer istasyonu yazılım / gömülü ekibi  
**İlgili firmware:** `Core/Src/lora_telem.c` (ukb1)  
**Tarih:** 2026-07-19  
**Önceki sürüm:** v1.0 (P1 = 25 byte, P2 = 14 byte)

Bu belge, telemetriye **çekim / link kalitesi** bilgisinin nasıl eklendiğini ve yer tarafında paket parse’ının nasıl güncellenmesi gerektiğini açıklar.

---

## 1. Özet (ne değişti?)

| Madde | v1.0 | v1.1 |
|--------|------|------|
| Paket 1 boyutu | **25** byte | **26** byte |
| Paket 2 boyutu | 14 byte | **değişmedi (14)** |
| Yeni alan | — | `packet_seq` (uint8, offset 25) |
| Çekim kalitesi | Yok | Yer tarafında **seq kaybından** türetilir |
| Struct format P1 | `<BfffffBBH` | `<BfffffBBHB` |

**Geriye uyumluluk:** v1.0 yer yazılımı P1’i 25 byte sanmaya devam ederse **sync kaybı** olur. Yer tarafı **mutlaka 26 byte**’a geçmelidir.

---

## 2. Neden RSSI baytı UKB paketinin içinde yok?

UKB üzerinde **E32** LoRa modülü kullanılır (şeffaf UART).

- **E32** ailesinde alıcıya “RSSI baytı ekle” özelliği **yoktur** (E22 / E220’de vardır).
- RSSI / SNR, **alıcı anteninde** ölçülür; verici (roket) yerdeki çekim gücünü bilemez.
- Bu yüzden UKB OTA payload’ına sahte bir RSSI yazmak yanıltıcı olur.

**v1.1 yaklaşımı:**

1. UKB her P1’e artan bir **`packet_seq`** koyar (0…255, wrap).
2. Yer istasyonu seq sürekliliğinden **paket kaybı** ve **link kalitesi (%)** hesaplar → pratik “çekim kalitesi”.
3. İleride yerde **E22/E220** kullanılır ve RSSI enable açılırsa, payload’dan **sonra** gelen ek 1 bayt RSSI olarak okunabilir (isteğe bağlı; E32 ile kapalı).

```text
UKB (E32 TX)                    Yer (E32 veya E22 RX)
     |                                  |
     |  P1: 26 byte (… + seq)           |
     |  P2: 14 byte                     |
     | ---------------- RF ------------>|
     |                                  |  seq → Link % 
     |                                  |  (+ opsiyonel RSSI baytı, E22)
```

---

## 3. Paket 1 — v1.1 alan tablosu (26 byte)

| Offset | Tip | Boyut | Alan | Açıklama |
|--------|-----|-------|------|----------|
| 0 | `uint8` | 1 | `id` | Sabit `1` |
| 1 | `float32` | 4 | Basınç | hPa |
| 5 | `float32` | 4 | İrtifa | m |
| 9 | `float32` | 4 | Pitch | ° |
| 13 | `float32` | 4 | Roll | ° |
| 17 | `float32` | 4 | Yaw | ° |
| 21 | `uint8` | 1 | Roket açısı | 0…180 |
| 22 | `uint8` | 1 | Kurtarma | 0 / 2 / 3 / 4 |
| 23 | `uint16` | 2 | Uçuş bitleri | LE |
| **25** | **`uint8`** | **1** | **`packet_seq`** | **Yeni — her P1 gönderiminde +1** |

**Toplam: 26 byte**  
**Endianness:** Little-endian  
**Gönderim periyodu:** ~1.5 s (P1 ardından ~40 ms P2)

### 3.1 C struct (referans)

```c
#pragma pack(push, 1)
typedef struct {
    uint8_t  id;                 /* = 1 */
    float    pressure_hpa;
    float    altitude_m;
    float    pitch_deg;
    float    roll_deg;
    float    yaw_deg;
    uint8_t  rocket_angle_deg;
    uint8_t  recovery_status;
    uint16_t flight_status_bits;
    uint8_t  packet_seq;         /* v1.1 */
} LoraPacket1_t;                 /* sizeof == 26 */
#pragma pack(pop)
```

### 3.2 Python unpack

```python
import struct

def parse_packet1(data: bytes):
    if len(data) != 26 or data[0] != 1:
        return None
    id_, p, alt, pitch, roll, yaw, rangle, rec, bits, seq = struct.unpack(
        "<BfffffBBHB", data
    )
    return {
        "id": id_,
        "pressure_hpa": p,
        "altitude_m": alt,
        "pitch_deg": pitch,
        "roll_deg": roll,
        "yaw_deg": yaw,
        "rocket_angle_deg": rangle,
        "recovery_status": rec,
        "flight_status_bits": bits,
        "packet_seq": seq,
    }
```

---

## 4. Paket 2 — değişmedi (14 byte)

Format aynı: `<BiiHBBB`

| Offset | Alan |
|--------|------|
| 0 | id = 2 |
| 1 | lat × 1e6 (`int32`) |
| 5 | lon × 1e6 (`int32`) |
| 9 | hız × 10 (`uint16`) |
| 11 | uydu |
| 12 | HDOP × 10 |
| 13 | fix (0/1) |

P2’de seq **yoktur**; kalite hesabı **P1 seq** üzerinden yapılır. P2 kaybı ayrı sayaçla izlenebilir (opsiyonel).

---

## 5. Yer tarafında “çekim kalitesi” hesabı

### 5.1 Temel algoritma (zorunlu)

Her geçerli P1 için:

1. `expected = (last_seq + 1) & 0xFF`
2. `gap = (seq - expected) & 0xFF` → ara paket kaybı tahmini
3. Sayaçlar: `rx_ok++`, `rx_lost += gap`
4. `link_quality_pct = 100 * rx_ok / (rx_ok + rx_lost)`

Örnek etiketleme (UI):

| Link % | Gösterim |
|--------|----------|
| ≥ 90 | İyi |
| 70–89 | Orta |
| 40–69 | Zayıf |
| &lt; 40 | Kritik |

Ek göstergeler (önerilir):

- Son P1’den beri geçen süre (`age_ms`); örn. **> 5000 ms** → “bağlantı koptu”
- Beklenen periyot ~1500 ms; sürekli 3–4 s gecikme → zayıf link uyarısı

### 5.2 Örnek Python (özet)

```python
last_seq = None
rx_ok = 0
rx_lost = 0

def update_link_quality(seq: int) -> int:
    global last_seq, rx_ok, rx_lost
    if last_seq is None:
        last_seq = seq
        rx_ok = 1
        return 100
    expected = (last_seq + 1) & 0xFF
    gap = (seq - expected) & 0xFF
    if gap:
        rx_lost += gap
    rx_ok += 1
    last_seq = seq
    return int(100 * rx_ok / (rx_ok + rx_lost))
```

Referans alıcı: `docs/receiver-code.py` (MicroPython / Pico).

---

## 6. Opsiyonel: Donanımsal RSSI (E22 / E220 alıcı)

Yer istasyonunda **E22 veya E220** kullanılıyorsa ve konfigürasyonda **RSSI enable** açıksa, modül kablosuz payload’ın **ardına 1 bayt** ekler:

| Durum | UART’ta görünen uzunluk |
|--------|-------------------------|
| E32 veya RSSI kapalı | P1 = **26**, P2 = **14** |
| E22/E220 RSSI açık | P1 = **27**, P2 = **15** (son bayt = RSSI) |

Yaklaşık dBm (Ebyte formülü):

```text
rssi_dbm ≈ -(256 - rssi_byte)
```

`docs/receiver-code.py` içinde:

```python
MODULE_RSSI_APPEND = False  # E22 RSSI aciksa True
```

**Not:** Roket tarafı E32 kaldığı sürece UKB paketinin içine RSSI **yazılmaz**; RSSI yalnızca yer UART framing’ine eklenir.

---

## 7. Parse akışı (yer yazılımı)

```text
UART RX → ring buffer
  ├─ 0x01 + 26 B  → unpack P1 → UI + update_link_quality(seq)
  │     └─ (opsiyonel) +1 B RSSI
  └─ 0x02 + 14 B  → unpack P2 → harita / GPS
        └─ (opsiyonel) +1 B RSSI
```

Sync kuralları v1.0 ile aynı: ID dışı baytları atın; CRC yoktur.

---

## 8. UI önerileri

- **Link kalitesi (%)** + renk (yeşil / sarı / kırmızı)
- **Seq** (debug paneli)
- **Son paket yaşı** (ms)
- Varsa **RSSI (dBm)** ayrı gösterge
- Kurtarma / irtifa / GPS alanları önceki gibi

---

## 9. Test kontrol listesi

- [ ] Yer parse P1 uzunluğu **26**, format `<BfffffBBHB`
- [ ] Seq’in 0→1→2… arttığını doğrula (USB mirror: `Seq=N`)
- [ ] Bilerek anteni zayıflat / uzaklaş → Link % düşmeli, `lost_gap` artmalı
- [ ] P2 hâlâ 14 byte
- [ ] Eski 25 byte parser’ı kaldır / sürüm bayrağı koy
- [ ] (Opsiyonel) E22 RSSI: `MODULE_RSSI_APPEND=True`, 27/15 byte

---

## 10. Örnek USB mirror satırı (UKB NORMAL)

```text
P1 id=1 P=983.69 Alt=249.05 ... Bits=0x0000 Seq=3
P1 HEX (26): 01 ... <son bayt = seq>
```

HEX’in **son baytı** `packet_seq` olmalıdır.

---

## 11. İlgili dosyalar

| Dosya | Rol |
|-------|-----|
| `Core/Inc/lora_telem.h` | `LORA_PKT1_LEN=26`, `packet_seq` |
| `Core/Src/lora_telem.c` | Pack + seq sayacı |
| `docs/receiver-code.py` | Yer Pico örnek alıcı |
| `docs/Yer_Istasyonu_LoRa_Telemetri_Spesifikasyonu.md` | Ana spesifikasyon (v1.1 ile güncellenir) |
| `docs/main-flight-computer/binary_convert_sample.py` | Pack örnekleri |

---

## 12. Sürüm notu

| Sürüm | Değişiklik |
|-------|------------|
| **v1.0** | P1=25, P2=14, binary LE |
| **v1.1** | P1=26 (`packet_seq`); yerde link kalitesi %; opsiyonel E22 RSSI framing |

Sorular için UKB firmware ekibi ile paket boyutu / alan eklerini senkron tutun.
