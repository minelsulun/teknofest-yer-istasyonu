# Yer İstasyonu — LoRa Telemetri Teknik Spesifikasyonu

**Hedef kitle:** Yer istasyonu / yer yazılımı geliştirme ekibi  
**Kaynak:** UKB firmware (`lora_telem`), paket tanımları `Package Structure(ID_ 0x01/0x02).pdf`  
**Sürüm:** 2026-07 (ukb1 STM32F405)

Bu belge, uçuş bilgisayarından LoRa ile gelen binary telemetrinin formatını, çözülmesini ve beklenen davranışını tanımlar.

---

## 1. Genel bakış

UKB, E32 sınıfı LoRa modülü üzerinden **şeffaf UART** ile iki ayrı binary paket gönderir:

| Paket | ID (ilk byte) | Boyut | İçerik özeti |
|-------|---------------|-------|----------------|
| Paket 1 | `0x01` | **25 byte** | Basınç, irtifa, açılar, kurtarma, uçuş bitleri |
| Paket 2 | `0x02` | **14 byte** | GPS (enlem, boylam, hız, uydu, HDOP, fix) |

```text
UKB ──UART 9600──► E32 (TX) ~~~RF~~~ E32 (RX) ──UART 9600──► Yer PC / MCU
```

- **Endianness:** Little-endian (IEEE-754 float / int’ler LSB önce)
- **Framing:** Ekstra header/footer/CRC **yok**; paket kimliği **ilk byte**
- **Gönderim:** Yaklaşık **1.5 s** periyot; P1 gönderildikten ~**40 ms** sonra P2
- **Kanal:** E32 ayarları (frekans, adres, kanal) donanımda eşleştirilmiş olmalı; bu belge RF parametrelerini değil **payload**’ı tanımlar

---

## 2. Fiziksel / seri arayüz (yer tarafı)

| Parametre | Değer |
|-----------|--------|
| Baud | **9600** |
| Data | 8 bit |
| Parity | None |
| Stop | 1 |
| Akış kontrolü | Yok |

Yer E32’si de **normal/transparent** modda olmalı (M0=M1=0 tipik).  
Gelen bayt akışı ham payload’dır; NMEA veya metin satırı **değildir**.

---

## 3. Akış ve senkronizasyon

1. Seri porttan gelen baytları ring buffer’a alın.
2. Buffer’da `0x01` ara → sonraki **24 byte** ile birlikte 25 byte Paket 1 mi kontrol edin.
3. Buffer’da `0x02` ara → sonraki **13 byte** ile 14 byte Paket 2 mi kontrol edin.
4. Paketler **ardışık** gelir ama RF kaybında yalnızca biri düşebilir; UI her paketi bağımsız işlemeli.
5. `0x01` / `0x02` dışı baytları atın (gürültü / sync kaybı).

**Öneri:** Sabit uzunluk + ID ile parse edin; checksum bu sürümde yok. İleride CRC eklenirse bu belge güncellenir.

---

## 4. Paket 1 — Sensor / uçuş (ID = 1, 25 byte)

### 4.1 Alan tablosu

| Offset | Tip | Boyut | Alan | Birim / not |
|--------|-----|-------|------|-------------|
| 0 | `uint8` | 1 | **Paket ID** | Sabit `1` |
| 1 | `float32` | 4 | **Basınç** | hPa (mbar ile aynı sayı) |
| 5 | `float32` | 4 | **İrtifa** | m (deniz seviyesi barometrik) |
| 9 | `float32` | 4 | **Pitch** | derece (UKB Açı X) |
| 13 | `float32` | 4 | **Roll** | derece (UKB Açı Y) |
| 17 | `float32` | 4 | **Yaw** | derece (UKB Açı Z) |
| 21 | `uint8` | 1 | **Roket açısı** | 0…180 ° (yerçekimine göre eğim) |
| 22 | `uint8` | 1 | **Kurtarma durumu** | aşağıya bakın |
| 23 | `uint16` | 2 | **Uçuş durum bitleri** | little-endian |

**Toplam: 25 byte**

### 4.2 Struct (C / referans)

```c
#pragma pack(push, 1)
typedef struct {
    uint8_t  id;                 /* = 1 */
    float    pressure_hpa;
    float    altitude_m;
    float    pitch_deg;
    float    roll_deg;
    float    yaw_deg;
    uint8_t  rocket_angle_deg;   /* 0..180 */
    uint8_t  recovery_status;    /* 0,2,3,4 */
    uint16_t flight_status_bits;
} LoraPacket1_t;                 /* sizeof == 25 */
#pragma pack(pop)
```

### 4.3 Python çözümü

```python
import struct

def parse_packet1(data: bytes):
    if len(data) != 25 or data[0] != 1:
        return None
    id_, p, alt, pitch, roll, yaw, rangle, rec, bits = struct.unpack("<BfffffBBH", data)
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
    }
```

### 4.4 Kurtarma durumu (`recovery_status`)

| Değer | Anlam |
|-------|--------|
| `0` | Paraşüt açılmadı |
| `2` | Yalnızca sürüklenme (drogue) |
| `3` | Yalnızca ana paraşüt |
| `4` | İkisi de açıldı |

### 4.5 Uçuş durum bitleri (`flight_status_bits`)

16 bit; **bit 0 = LSB**. `1` = ilgili aşama gerçekleşti / aktif.

| Bit | Anlam |
|-----|--------|
| 0 | Kalkış algılandı |
| 1 | Motor yanma süresi doldu |
| 2 | Minimum irtifa eşiği aşıldı |
| 3 | Açı koşulu sağlandı |
| 4 | Alçalma durumu |
| 5 | Sürüklenme paraşütü emri |
| 6 | Ana paraşüt durum eşiği |
| 7 | Ana paraşüt açma emri |
| 8–15 | Rezerve (şu an 0) |

Örnek: `bits = 0x0021` → bit 0 ve bit 5 set (kalkış + drogue).

---

## 5. Paket 2 — GPS (ID = 2, 14 byte)

### 5.1 Alan tablosu

| Offset | Tip | Boyut | Alan | Kodlama |
|--------|-----|-------|------|---------|
| 0 | `uint8` | 1 | **Paket ID** | Sabit `2` |
| 1 | `int32` | 4 | **Enlem** | `latitude_deg * 1_000_000` |
| 5 | `int32` | 4 | **Boylam** | `longitude_deg * 1_000_000` |
| 9 | `uint16` | 2 | **Hız** | `speed_kmh * 10` |
| 11 | `uint8` | 1 | **Uydu sayısı** | ham sayı |
| 12 | `uint8` | 1 | **HDOP** | `hdop * 10` (örn. 1.2 → 12) |
| 13 | `uint8` | 1 | **Fix** | `1` = fix var, `0` = yok |

**Toplam: 14 byte**

### 5.2 Struct (C / referans)

```c
#pragma pack(push, 1)
typedef struct {
    uint8_t  id;              /* = 2 */
    int32_t  lat_e7;          /* derece * 1e6 */
    int32_t  lon_e7;
    uint16_t speed_x10;       /* km/h * 10 */
    uint8_t  satellites;
    uint8_t  hdop_x10;        /* HDOP * 10 */
    uint8_t  fix_status;      /* 0 veya 1 */
} LoraPacket2_t;              /* sizeof == 14 */
#pragma pack(pop)
```

### 5.3 Python çözümü

```python
import struct

def parse_packet2(data: bytes):
    if len(data) != 14 or data[0] != 2:
        return None
    id_, lat_i, lon_i, spd_i, sats, hdop_i, fix = struct.unpack("<BiiHBBB", data)
    return {
        "id": id_,
        "latitude_deg": lat_i / 1_000_000.0,
        "longitude_deg": lon_i / 1_000_000.0,
        "speed_kmh": spd_i / 10.0,
        "satellites": sats,
        "hdop": hdop_i / 10.0,
        "fix_status": fix,
    }
```

### 5.4 GPS notları

- Enlem/boylam işaretli: N/E pozitif, S/W negatif (UKB NMEA dönüşümü).
- Fix yokken de paket gönderilebilir; `fix_status=0`, koordinatlar son bilinen veya 0 olabilir — UI “geçersiz” göstermeli.
- Hız RMC’den (knot → km/h) türetilir; RMC yoksa 0 gelebilir.

---

## 6. Örnek ham paketler

### 6.1 Mantıksal örnek (Paket 1)

| Alan | Örnek değer |
|------|-------------|
| Basınç | 993.95 hPa |
| İrtifa | 162.1 m |
| Pitch / Roll / Yaw | −17.5 / −30.0 / 0.0 |
| Roket açısı | 25 |
| Kurtarma | 0 |
| Bits | 0x0000 |

Hex (yaklaşık; float bitleri platforma göre üretin): ilk byte her zaman `01`.

### 6.2 Mantıksal örnek (Paket 2)

| Alan | Örnek | Gönderilen tamsayı |
|------|--------|---------------------|
| Lat | 38.371956 ° | 38371956 |
| Lon | 27.194029 ° | 27194029 |
| Hız | 12.5 km/h | 125 |
| Uydu | 9 | 9 |
| HDOP | 1.1 | 11 |
| Fix | 1 | 1 |

İlk byte: `02`.

---

## 7. Yer yazılımı önerilen mimari

```text
Serial RX → Byte buffer
              ├─ find 0x01 + 25 B → parse P1 → UI (irtifa, açı, status)
              └─ find 0x02 + 14 B → parse P2 → harita / hız / HDOP
```

**UI önerileri:**

- İrtifa-zaman grafiği (P1)
- Pitch/Roll/Yaw + roket açısı
- Status bitlerini LED / timeline olarak gösterin
- Kurtarma durumunu ayrı büyük gösterge yapın (0/2/3/4)
- Haritada lat/lon (yalnızca `fix_status==1`)
- Son paket zaman aşımı: örn. **5 s** veri yoksa “bağlantı koptu”

**Test (UKB USB CDC):** Yer istasyonu olmadan UKB NORMAL modda aynı alanları metin + HEX olarak USB’ye basar (`=== LoRa TX ===`). LoRa RF yolunu doğrulamak için yer E32 + bu parse yeterlidir.

---

## 8. UKB eksen / anlam eşlemesi (UI etiketleri)

Yer arayüzünde etiket tutarlılığı için:

| Paket alanı | UKB kaynağı (özet) |
|-------------|---------------------|
| Pitch | BNO Açı X (heading filtresi) |
| Roll | BNO Açı Y |
| Yaw | BNO Açı Z (eğim yönü türevi; manyetik yaw değil) |
| Basınç / İrtifa | BMP581+MS5611 füzyon + Kalman |
| Roket açısı | İvmeden 0–180° (yüksek-g’de güven düşer) |

SİT/SUT testleri RS232 üzerindedir; LoRa telemetrisi uçuş/NORMAL odaklıdır. SUT sırasında P1 sensör alanları boş/sıfır olabilir, `flight_status_bits` yine güncellenir.

---

## 9. Bilinen sınırlar

| Konu | Durum |
|------|--------|
| Paket CRC/checksum | Yok — RF bozulursa yanlış float üretilebilir; ID+uzunluk ile filtreleyin |
| Sıra garantisi | P1 sonra P2 beklenir; kayıp paket normal |
| Güncelleme hızı | ~0.67 Hz (1.5 s); yüksek frekans talep edilirse firmware güncellenir |
| Eski string format | Kullanılmıyor (`P1,P:...` metin protokolü terk edildi) |

---

## 10. Hızlı kontrol listesi (yer ekibi)

- [ ] E32 baud 9600, transparent mod, UKB ile aynı kanal/adres  
- [ ] `0x01` → 25 byte LE unpack `<BfffffBBH`  
- [ ] `0x02` → 14 byte LE unpack `<BiiHBBB`  
- [ ] Lat/Lon `/1e6`, hız `/10`, HDOP `/10`  
- [ ] Kurtarma 0/2/3/4 ve status bitleri UI’da  
- [ ] Fix=0 iken harita pin’i kilitleme / uyarı  
- [ ] 5 s timeout ile “link down”

---

## 11. İletişim / referans dosyalar

| Dosya | Açıklama |
|-------|----------|
| `docs/Package Structure(ID_ 0x01).pdf` | Resmi P1 tanımı |
| `docs/Package Structure(ID_ 0x02).pdf` | Resmi P2 tanımı |
| `docs/main-flight-computer/binary_convert_sample.py` | Pack örnekleri |
| `Core/Src/lora_telem.c` | UKB gönderim implementasyonu |
| `docs/Ana_Algoritma_NORMAL_Mod.md` | Uçuş algoritması / status bitleri bağlamı |

Sorular veya protokol değişikliği için UKB firmware ekibi ile senkron tutun; paket boyutu veya alan eklenirse **ID veya sürüm alanı** ile geriye uyumluluk planlanmalıdır.
