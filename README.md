# Telefonum

## İndir

| | Dosya |
|---|---|
| **Windows** | **[Telefonum-Kurulum-0.4.1.exe](https://github.com/OculusMini/Telefonum/releases/download/v0.4.1/Telefonum-Kurulum-0.4.1.exe)** |
| Telefon yardımcısı (isteğe bağlı) | [Telefonum-Yardimci-1.0.apk](https://github.com/OculusMini/Telefonum/releases/download/v0.4.0/Telefonum-Yardimci-1.0.apk) |

Yardımcıyı ayrıca indirmen gerekmez: uygulamada **Ayarlar › Yardımcıyı kur** aynı uygulamayı gereken izinlerle kurar. Eski sürümler: [tüm sürümler](https://github.com/OculusMini/Telefonum/releases).

## Nedir

Android telefonu bilgisayardan canlı izleyip kontrol eden Windows uygulaması. Telefon ve bilgisayar aynı Wi-Fi'de olmalı; ilk kurulumda bir kez USB kablo gerekir. Veriler evdeki ağdan dışarı çıkmaz.

## Kurulum
1. [Telefonum-Kurulum-0.4.1.exe](https://github.com/OculusMini/Telefonum/releases/download/v0.4.1/Telefonum-Kurulum-0.4.1.exe) dosyasını indirip çalıştır. Uygulama kendini kurar, masaüstüne kısayol koyar ve açılır; yönetici izni gerekmez. İmzasız olduğu için Windows uyarırsa "Ek bilgi › Yine de çalıştır". Yeni sürümü üstüne kurabilirsin, ayarların kalır.
2. Telefonda Ayarlar › Telefon hakkında › Yazılım bilgisi › "Yapım numarası"na 7 kez dokun.
3. Geliştirici seçenekleri › **USB hata ayıklama**yı aç. (Samsung: gerekirse önce Güvenlik › Otomatik Engelleyici'yi kapat. Xiaomi: "USB hata ayıklama (Güvenlik ayarları)"nı da aç.)
4. Kabloyu tak, telefonda "Bu bilgisayara her zaman izin ver"i işaretleyip onayla.
5. Uygulamada **Wi-Fi'yi kur**a bas, telefonda "Bu ağda her zaman izin ver"i onayla. Kabloyu çıkar.

## Yardımcı uygulama (isteğe bağlı)
Ayarlar › **Yardımcıyı kur**, telefona "Telefonum Yardımcı"yı kurar. İki iş yapar:
- Yeni bildirimleri bilgisayara iletir. İnternet izni yoktur; bildirimler yalnızca adb bağlantısından okunabilir ve saklanmaz.
- Telefon yeniden başlayınca kablosuz hata ayıklamayı açar. Telefon aynı Wi-Fi'ye bağlanmış ve o ağ daha önce "her zaman izin ver" ile onaylanmış olmalıdır.

Xiaomi, Redmi ve POCO'da iki ayar daha gerekir: kurmadan önce Geliştirici seçenekleri › "USB hata ayıklama (Güvenlik ayarları)", kurduktan sonra Telefonum Yardımcı için "Otomatik başlatma".

Yardımcı yoksa telefon yeniden başladığında Geliştirici seçenekleri › **Kablosuz hata ayıklama** elle açılmalıdır.

## Kullanım
| Bilgisayar | Telefon |
|---|---|
| Sol tık, sürükleme, basılı tutma | Dokunma, kaydırma, uzun basma |
| Ctrl + sürükleme | İki parmakla yakınlaştırma |
| Tekerlek | Kaydırma |
| Sağ tık, Esc | Geri (ekran kapalıysa sağ tık açar) |
| Orta tık | Ana ekran |
| Ctrl+C / X / V | Ortak pano |
| Ctrl+Boşluk | Uygulama ara ve aç |
| Ctrl+Alt+P | Pencereyi her yerden aç veya gizle |
| Dosya sürükleme | İndirilenler klasörüne gönderir, APK'yı sorup kurar |

## Telefonun ekranı kapalıyken kullanma
Bağlanınca telefonun fiziksel ekranı kapanır, telefon çalışmaya devam eder. Yan çubuktaki ay tuşu ekranı açıp kapatır; kalıcı seçim Ayarlar'dadır. Oturum bitince telefon kilitlenir. Telefonun üzerindeki güç tuşuna basılırsa ekran yanar.

## Diğer özellikler
- **Ayrı ekran:** Telefonun içinde, yalnızca bilgisayarda görünen ikinci bir ekran açar; telefonun kendisi başkası tarafından kullanılabilir. Android 10 ister. Bazı uygulamalar ikinci ekranda açılmaz.
- **Hep üstte küçük pencere:** Telefon ekranın köşesinde, diğer pencerelerin üstünde küçük durur. Sol üstteki tuş büyütür.
- **Gerçek klavye:** Telefon bilgisayarın klavyesini takılı bir USB klavye sanır. Ayarlar › Klavye'den seçilir, telefonda bir kez Türkçe düzen ayarlanır.
- **Oyun modu:** Klavye tuşlarını ekrandaki noktalara ve WASD yön çubuğuna atar. Dik ve yan ekran için ayrı tuşlar saklanır. Xbox uyumlu oyun kolu takılınca kendiliğinden telefona bağlanır.
- **Dosya alma, ekran görüntüsü, ekran videosu:** İndirilenler, Resimler ve Videolar içindeki Telefonum klasörüne kaydedilir.
- **Arka plan:** Pencere kapanınca uygulama saatin yanında kalır ve ekran yayınını durdurur; bildirimler gelmeye devam eder.

## Bilinen sınırlar
- Korumalı ekranlar (bazı banka uygulamaları, şifre ekranları) siyah görünür.
- Harf gönderme modunda `ş ğ ı İ` harfleri pano üzerinden yazıldığı için telefonun panosundaki son metin değişir. Yapıştırmayı engelleyen alanlarda bu harfler yazılamaz. Gerçek klavye modunda bu sınır yoktur.
- Kablosuz bağlantı Android 11, ses Android 11, sesin iki yerden çıkması Android 13 ister.

## Geliştirme
`npm install`, sonra `npm start`. Testler: `npm run check`, `npm test`, `npm run test:e2e` (ffmpeg ister). Yardımcı uygulama: `npm run yardimci` (JDK 17+, Android Studio gerekmez). Windows kurulum dosyası: `npm run paketle` (Linux'ta Wine da gerekir).

- `src/shared/protocol.ts`: scrcpy 5.2 protokolü. Sürüm değişince `scripts/vendor.mjs` ile birlikte güncellenir.
- `src/main/`: adb, oturum, durum yönetimi. `controller.ts` Electron'dan bağımsızdır.
- `src/renderer/`: arayüz, WebCodecs oynatıcı, girdi.
- `yardimci/`: telefondaki yardımcı uygulama (Java).
- `test/fake-adb.mjs`: gerçek görüntü ve ses akıtan sahte telefon.

Telefon tarafında [scrcpy](https://github.com/Genymobile/scrcpy) sunucusu ve onun Windows paketindeki `adb` kullanılır (Apache 2.0). HID rapor tanımları da scrcpy'den alınmıştır.
