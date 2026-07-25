# TEKNOFEST Yer İstasyonu — Yüksek İrtifa

Roket ve görev yükünden LoRa ile gelen **binary** telemetriyi COM porttan okuyup gerçek zamanlı panelde gösteren Node.js yer istasyonu.

## Kurulum (internet varken, saha gününden ÖNCE)

1. **Node 24 LTS** kur (https://nodejs.org — LTS). Node 25 desteklenmez (EOL). `nvm` varsa: `nvm install 24 && nvm use`.
2. `npm install` — serialport'un platforma özel prebuilt'i indirilir; **yarışma laptopunda da internetliyken bir kez çalıştırılmalı**.
3. Frontend kütüphaneleri `public/vendor/` altında commit'lidir; internet gerekmez. (Sürüm yükseltince: `npm run vendor` + commit.)
4. **Harita karoları**: `npm run tiles` — fırlatma bölgesinin OSM karolarını `tiles/` altına indirir (~8 dk); sahada gerçek harita internetsiz çalışır. Farklı bölge: `npm run tiles -- <lat> <lon> <yarıçapKm>`. Ayrıca panel açıkken internetle gezilen her bölge otomatik önbelleğe girer.

## Çalıştırma

| Komut | Ne yapar |
|---|---|
| `npm start` | Paneli aç, gerçek seri porta UI'dan bağlan |
| `npm run mock` | Simüle uçuş (10 Hz, gerçek zamanlı) |
| `npm run mock:fast` | Simüle uçuş 5× hızlı |
| `npm run stress` | 100 Hz + bozulma enjeksiyonu (stres testi) |
| `npm run replay -- logs/<oturum>` | Kayıtlı ham uçuşu aynen oynat |
| `npm test` | Birim testleri |

Panel: **http://localhost:8080**

Panel kısayolları ve modlar:
- **SUNUM** (kısayol `P`): jüri/seyirci ekranı — ayar panelleri gizlenir, 3D + saat + görev barı büyür, olay günlüğü tek satır ticker olur
- **SES**: CRIT hatalarda sesli alarm (tarayıcı gereği bir kez tıklayıp etkinleştirmek gerekir; sentetik ses, dosya/internet gerekmez)
- **TAM EKRAN** (kısayol `F`)
- **FX** (3D köşesinde): yıldız/atmosfer/iz efektlerini zayıf makinede kapat
- **SÜRÜKLENME İZİ** paneli: fırlatma noktasına göre roket/görev yükü konum izi + kurtarma ekibi için **mesafe @ kerteriz**

> **Not:** Zaman ölçekli oynatmada (`mock:fast`, `--time-scale N`) barodan türetilen dikey hız
> N kat şişer — E306 gibi hız eşikli hatalar yanlış tetiklenebilir. Bu hızlı oynatmanın bilinen
> artefaktıdır; gerçek zamanlı (`npm run mock`) ve gerçek uçuşta doğru çalışır.

## Saha günü kontrol listesi

- [ ] Laptop uykusu/ekran kapanması KAPALI (panelde Wake Lock var ama OS ayarı da kapat)
- [ ] LoRa alıcı(lar) takılı: macOS `/dev/cu.usbserial-*` (tty değil **cu**), Windows `COMx`
- [ ] Windows: CH340/CP2102 sürücüleri kurulu (offline kurulumlar `tools/` klasöründe tutulur)
- [ ] Baud **9600** (E32 LoRa); UKB USB CDC testinde baud genelde önemsiz, panel HEX satırlarını da çözer
- [ ] Arduino IDE / başka serial monitor **kapalı** olmalı — Windows’ta COM port tek uygulamaya aittir
- [ ] Roket ve görev yükü alıcıları **ayrı portlara**, panelde doğru kaynağa atanmış
  - UKB USB CDC (`P1 HEX …` metin) → test için doğrudan bağlanılabilir (otomatik HEX parse)
  - Yer E32 LoRa alıcı → uçuş için ham binary (9600)
- [ ] `logs/` diskinde yer var; her oturum ham `.bin` + `.jsonl` kaydeder

## Mimari (özet)

```
Seri port / Simülatör → Framer (resync) → Decoder (tablo güdümlü) → FlightState + ErrorEngine
                                                                   → WS 20 Hz → Panel (60 fps)
                                                                   → Logger (.bin + .jsonl)
```

- Paket tanımları **tek yerde**: `src/protocol/packets.js` — **v1.1**: 0x01 telemetri **26 B** (+`packet_seq`), 0x02 GPS 14 B — bkz. `docs/Yer_Istasyonu_LoRa_Paket_v1.1_Sinyal_Kalitesi.md`
- Link / çekim kalitesi: P1 `packet_seq` kaybından %; Pico metin satırındaki `Link=` da okunur
- Uçuş durum **bit pozisyonları**: `config/default.json` → UKB §4.5 (kalkış…ana paraşüt emri)
- Terminal basım formatı: `src/log/formatter.js` (hakem formatı gelince tek fonksiyon değişir)
- Hata kodları kataloğu: `src/errors/errorCodes.js` (E1xx iletişim, E2xx sensör, E3xx uçuş, E4xx yer istasyonu)
- HYİ (hakem yer istasyonu) encoder'ı: `src/protocol/hyiEncoder.js` — güncel yıl EK-8 ile doğrulanmadan kullanılmaz
