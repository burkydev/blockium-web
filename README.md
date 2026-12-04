# Blockium Launcher — tanıtım sitesi

Tek sayfalık, tamamen statik site. Sunucu tarafı kod, veritabanı veya dış servis
çağrısı yoktur. Cloudflare Pages üzerinde yayınlanır, tüm dosyalar kendi alan
adından servis edilir.

## Sayfa yapısı

```
Blockium-web/
├─ index.html
├─ assets/
│  ├─ css/style.css          arayüz (pixel teması)
│  ├─ js/main.js             sekmeler, galeri, kopyalama, imleç efekti
│  ├─ fonts/                 Silkscreen, Pixelify Sans, Jersey 15 (woff2)
│  └─ img/                   ekran görüntüleri, logo, favicon
├─ 404.html
├─ robots.txt
├─ sitemap.xml
├─ _headers                  Cloudflare Pages / Netlify başlıkları
└─ vercel.json               Vercel başlıkları
```

Kurulum dosyası (`Blockium-Launcher-Setup-1.0.0.exe`) boyutu Cloudflare Pages'in
25 MiB dosya limitini aştığı için repoda tutulmaz; GitHub Releases üzerinden
yayınlanır ve sitedeki indirme butonu oraya bağlanır.

## Yerelde açma

`index.html` dosyasını çift tıklaman yeterli; build adımı yok. Fontlar `file://`
altında yüklenmez, bu yüzden gerçek görünüm için basit bir sunucu kullan:

```powershell
cd "$env:USERPROFILE\Desktop\Blockium-web"
python -m http.server 8080
```

Sonra `http://localhost:8080` adresini aç.

## Yayına alma

Cloudflare Pages, GitHub deposuna bağlanır. Build komutu gerekmez; çıktı dizini
kök dizindir (`/`). Her `main` dalı güncellemesinde site otomatik yenilenir.

| Ortam | Yapılacak |
| --- | --- |
| Cloudflare Pages | GitHub deposunu bağla, framework "None", build komutu boş, çıktı dizini `/`. `_headers` otomatik okunur. |
| Netlify | Klasörü sürükle bırak. `_headers` otomatik okunur. |
| Vercel | `vercel --prod`. `vercel.json` başlıkları uygular. |
| GitHub Pages | Dosyaları `gh-pages` dalına at. CSP meta etiketi zaten devrede. |

## Güvenlik

- **Dış istek yok.** Sayfa hiçbir CDN, font servisi, analitik veya izleme betiği
  çağırmaz. Fontlar yerel `woff2`, görseller yerel PNG.
- **CSP meta etiketi** `index.html` içinde: `default-src 'self'`, `object-src 'none'`,
  `base-uri 'none'`, `form-action 'none'`, `connect-src 'none'`.
- **`_headers` / `vercel.json`** ile HSTS, `X-Content-Type-Options`,
  `Referrer-Policy`, `Permissions-Policy` ve çerçeve engelleme başlıkları.
- **`target="_blank"`** bağlantıları `rel="noopener noreferrer"` taşır.
- **Depolanan veri yok.** Çerez, `localStorage`, oturum yazımı yok.
- **Form yok.** Kullanıcı girdisi alınmaz, `innerHTML` ile DOM yazımı yapılmaz.
- **Sürüm sabit.** Harici kütüphane yok; tedarik zinciri riski taşımaz.

### Dosya bütünlüğü

`index.html` içindeki SHA-256, GitHub Releases'teki kurulum dosyasıyla birebir
eşleşir:

```
a85a441471938fe1a782c81ed50105631637d99583c646924533e8e36c2ecf91
```

Kurulum dosyası değişirse hem `index.html` içindeki iki yeri hem de bu README'yi
güncelle. Doğrulama:

```powershell
Get-FileHash .\Blockium-Launcher-Setup-1.0.0.exe -Algorithm SHA256
```

## Bilinen sınırlar

- Kurulum dosyası kod imzalama sertifikasıyla imzalı değil; Windows SmartScreen
  uyarısı bu yüzden çıkar. Sertifika alındığında `signtool` ile imzalanmalı.
- Çevrimdışı profil nedeniyle skin yalnızca yerel istemcide görünür. Sitedeki SSS
  bunu açıkça yazıyor.
- Tarayıcı desteği: son iki sürüm Chrome, Edge, Firefox, Safari. `color-mix()`
  kullanıldığı için Safari 16.2 öncesi arka plan tonu düz kalır.

## İçerik güncelleme

Ekran görüntüleri `assets/img/` altında, 1228×610 (açılış ekranı 1382×744).
Yenisiyle değiştirirken aynı oranı koru; HTML'deki `width`/`height` değerlerini de
güncelle ki sayfa zıplamasın.
