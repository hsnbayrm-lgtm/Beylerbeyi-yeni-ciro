# Beylerbeyi Profiteerol Gelir Takibi

Mobil uyumlu, tamamen yerel çalışan günlük gelir takip uygulaması.

## Kullanım

1. Uygulamayı tarayıcıda aç.
2. Gönderilen geçmiş veriler ilk açılışta otomatik yüklenir.
3. Alttaki menüden `Genel`, `Aylık`, `Kanal`, `Tablo` ve `Giriş` ekranları arasında geç.
4. Günlük Yemeksepeti, Trendyol, Getir, kredi kartı ve nakit gelirlerini `Giriş` ekranından gir.
5. `Kaydet` ile kayıt ekle. Aynı tarihe tekrar kayıt girersen eski kayıt güncellenir.
6. `Tablo` ekranındaki `CSV İndir` ile Excel uyumlu çıktı al.

Dashboard; günlük performans skoru, aylık hedef takibi, kanal dağılımı, satış ısı haritası, akıllı uyarılar, aylık takvim ve kanal bağımlılığı analizlerini mevcut kayıtlarından otomatik hesaplar.

## Backend ile Senkron Kullanım

Backend'i başlat:

```bash
npm start
```

Sonra tarayıcıda aç:

```text
http://localhost:4173
```

Telefondan denemek için bilgisayar ve telefon aynı Wi-Fi'da olmalı. Bilgisayar IP adresini öğren:

```bash
ipconfig getifaddr en0
```

Telefon tarayıcısında şu formatla aç:

```text
http://BILGISAYAR_IP:4173
```

Yeni kayıtlar `data/records.json` dosyasına kaydedilir. Backend kapalıysa uygulama yerel hafızaya kayıt almaya devam eder.

Uygulamayı GitHub Pages'te, backend'i ayrı bir adreste çalıştırırsan `app.js` içindeki `API_BASE` değeri `window.API_BASE_URL` üzerinden ayarlanabilir.

Veriler aynı cihazdaki tarayıcı hafızasında saklanır. Tarayıcı verilerini temizlersen uygulama kayıtları da silinir; bu yüzden ara ara `Yedek` indirmen iyi olur.
