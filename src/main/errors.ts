// adb ve scrcpy hatalarını, kullanıcının ne yapacağını söyleyen Türkçe cümlelere çevirir.
const RULES: [RegExp, string][] = [
  [/WIFI_NEEDS_ANDROID_11/, 'Kablosuz bağlantı için Android 11 veya üstü gerekiyor. Bu telefonu kabloyla kullanabilirsin.'],
  [/PHONE_NOT_ON_WIFI/, 'Telefon Wi-Fi\'ye bağlı değil. Bilgisayarla aynı Wi-Fi\'ye bağlayıp tekrar dene.'],
  [/WIFI_NOT_ALLOWED/, 'Telefonda "Kablosuz hata ayıklama" izni verilmedi. Tekrar dene, telefonda çıkan pencerede "Bu ağda her zaman izin ver"i seç.'],
  [/PHONE_NOT_FOUND/, 'Telefon bulunamadı. Aynı Wi-Fi\'de olduğundan ve kablosuz hata ayıklamanın açık olduğundan emin ol.'],
  [/unauthorized|authorizing/i, 'Telefon izin bekliyor. Ekranındaki "USB hata ayıklamasına izin verilsin mi?" penceresini onayla.'],
  [/No such file or directory|can't cd/i, 'Bu klasör telefonda yok.'],
  [/APPS_EMPTY/, 'Uygulama listesi alınamadı.'],
  [/PATH_OUTSIDE|Permission denied/, 'Bu klasöre erişilemiyor.'],
  [/HELPER_MISSING/, 'Yardımcı uygulama bu pakette yok.'],
  [/INSTALL_FAILED_VERIFICATION|INSTALL_CANCELED|ABORTED/, 'Kurulum telefonda onaylanmadı.'],
  [/more than one device/i, 'Birden fazla telefon bağlı. Listeden birini seç.'],
  [/failed to authenticate|protocol fault/i, 'Telefon bu bilgisayarı tanımıyor. Kabloyu takıp Wi-Fi kurulumunu yeniden yap veya eşleştirme kodu kullan.'],
  [/wrong password|pairing code|Unable to start pairing/i, 'Eşleştirme olmadı. Kod kısa sürede değişir; telefondaki yeni kodu ve adresi gir.'],
  [/INSTALL_FAILED_USER_RESTRICTED/, 'Telefon USB ile uygulama kurmaya izin vermiyor. Geliştirici seçeneklerinden "USB ile yükle"yi aç.'],
  [/INSTALL_FAILED_(\w+)/, 'Telefon bu uygulamayı kurmayı reddetti.'],
  [/No space left|INSUFFICIENT_STORAGE/i, 'Telefonda yer kalmamış.'],
  [/not found|offline|no devices|closed|refused|timed? ?out|unreachable|10060|10061|SERVER_CLOSED|CONNECT_TIMEOUT/i, 'Telefona ulaşılamıyor. Açık ve aynı Wi-Fi\'de olduğunu, kablosuz hata ayıklamanın kapanmadığını kontrol et.'],
]

export function explain(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e)
  for (const [re, text] of RULES) if (re.test(raw)) return text
  return `Beklenmeyen bir sorun oldu: ${raw.split('\n')[0]!.slice(0, 200)}`
}
