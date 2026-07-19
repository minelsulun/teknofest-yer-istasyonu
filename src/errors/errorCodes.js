// TEKNOFEST Roket & Görev Yükü Hata Kodları Listesi — tek doğruluk kaynağı.
// UI paneli, olay günlüğü ve dokümantasyon bu katalogdan beslenir.
// Önem: INFO (bilgi) / WARN (dikkat) / CRIT (kritik — kurtarma zinciri riski).

export const CATALOG = {
  // E1xx — İletişim
  E101: { sev: 'CRIT', title: 'Telemetri kesildi', hint: 'Anten yönünü ve alıcı bağlantısını kontrol et; son bilinen konumu not al.' },
  E102: { sev: 'WARN', title: 'Veri hızı düşük', hint: 'RF menzil sınırında olabilir; anteni hizala.' },
  E103: { sev: 'WARN', title: 'Çerçeve bozulması (resync)', hint: 'RF girişimi veya baud uyumsuzluğu; baud ayarını doğrula.' },
  E104: { sev: 'CRIT', title: 'Seri port koptu', hint: 'USB kabloyu/alıcıyı kontrol et; otomatik yeniden bağlanma deneniyor.' },
  E105: { sev: 'CRIT', title: 'Seri port açılamadı', hint: 'Port başka uygulamada açık olabilir; sürücüyü ve port adını doğrula.' },

  // E2xx — Sensör
  E201: { sev: 'WARN', title: 'Basınç sensörü donuk', hint: 'Baro verisi değişmiyor; sensör/filtre arızası olabilir.' },
  E202: { sev: 'WARN', title: 'Tırmanışta irtifa donuk', hint: 'İrtifa güncellenmiyor; ayrılma kararları etkilenebilir!' },
  E203: { sev: 'WARN', title: 'IMU verisi donuk', hint: 'Pitch/roll/yaw değişmiyor; açı kriteri güvenilmez.' },
  E204: { sev: 'WARN', title: 'GPS fix yok', hint: 'Uydu görüşü bekleniyor; kurtarma için son fix konumu kullan.' },
  E205: { sev: 'INFO', title: 'Uydu sayısı düşük', hint: 'Konum hassasiyeti azalmış olabilir.' },
  E206: { sev: 'INFO', title: 'HDOP yüksek', hint: 'Konum güvenilirliği düşük; koordinatları ihtiyatla kullan.' },

  // E3xx — Uçuş anomalisi
  E301: { sev: 'WARN', title: 'İtki fazında aşırı eğim', hint: 'Roket beklenenden fazla yatıyor; balistik risk artıyor.' },
  E302: { sev: 'WARN', title: 'Yanma sonu biti gecikti', hint: 'Firmware yanma sonunu raporlamadı; bit haritasını doğrula.' },
  E303: { sev: 'CRIT', title: 'Alçalmada ayrılma yok', hint: 'Tepe geçildi ama kurtarma başlamadı — balistik iniş riski!' },
  E304: { sev: 'CRIT', title: 'Sürüklenme paraşütü açılmadı', hint: '5000 m altında hâlâ paraşütsüz alçalıyor!' },
  E305: { sev: 'CRIT', title: 'Ana paraşüt açılmadı', hint: '400 m altında ana paraşüt yok — çarpma riski!' },
  E306: { sev: 'CRIT', title: 'Balistik iniş hızı', hint: 'İniş hızı güvenli sınırın çok üstünde!' },
  E307: { sev: 'WARN', title: 'Ayrılma koşulu sağlandı, drogue biti yok', hint: 'İrtifa+açı kriteri sağlandı ama firmware sürüklenme (bit 5) raporlamadı.' },

  // E4xx — Yer istasyonu
  E401: { sev: 'WARN', title: 'Log yazma hatası', hint: 'Disk dolu veya izin sorunu; kayıt riski!' },
  E402: { sev: 'WARN', title: 'Paket çözme istisnası', hint: 'Beklenmedik veri; format sürümünü kontrol et.' },
  E403: { sev: 'INFO', title: 'Simülatör/gerçek port çakışması', hint: 'Mock açıkken gerçek porta bağlanılmaya çalışıldı.' },
  E404: { sev: 'WARN', title: 'HYİ port hatası', hint: 'Hakem yer istasyonu bağlantısını kontrol et.' },
};
