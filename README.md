# Blockium Launcher — tanıtım sitesi ve API

Cloudflare Pages üzerinde yayınlanır. İki katman var:

- **Statik site** (`public/`): tanıtım sayfası, launcher giriş sayfası. CDN'den
  servis edilir, dış istek yapmaz.
- **API** (`functions/`): Discord OAuth girişi, launcher sürümü, VIP kaydı,
  Discord hesap eşleştirmesi ve duyuru kuyruğu. Veri deposu **Cloudflare D1**
  (`blockium-db`).

``` 
Blockium-web/
├─ public/                   statik çıktı (Pages "build output" dizini)
│  ├─ index.html
│  ├─ launcher/              launcher giriş sayfası
│  ├─ assets/                css, js, fonts, img
│  └─ _headers               Cloudflare Pages başlıkları
├─ functions/                Pages Functions (API)
│  ├─ _lib/                  oturum, imza, servis anahtarı yardımcıları
│  └─ api/
│     ├─ auth/               Discord OAuth2 girişi ve geri dönüşü
│     ├─ discord/vip/        bot için VIP okuma-yazma
│     ├─ discord/link-code/  Discord ↔ Blockium hesap eşleştirmesi
│     ├─ discord/profile/    bot için profil okuma
│     ├─ discord/launcher/   bot için launcher sürümü
│     └─ discord/announcements/  bot için duyuru kuyruğu
├─ migrations/               D1 şeması (0001–0004)
└─ wrangler.toml             D1 bağlantısı ve ortam değişkenleri
```

## Bot entegrasyonu (servis anahtarı)

Bot, `/api/discord/*` uçlarına `Authorization: Bearer <BLOCKIUM_API_TOKEN>`
başlığıyla erişir. Anahtar **hiçbir zaman** depoya yazılmaz; yalnızca Cloudflare
ortam değişkeninde durur ve D1'de kopyası tutulmaz.

Kurulum (bir kez):

```powershell
npx wrangler d1 migrations apply blockium-db --remote
npx wrangler pages secret put BLOCKIUM_API_TOKEN --project-name blockium-web
```

Aynı değeri botun `.env` dosyasındaki `BLOCKIUM_API_TOKEN` alanına yaz. Botun
`BLOCKIUM_API_URL` değeri ise bu projenin adresi olmalı:

```
BLOCKIUM_API_URL=https://blockium-web.pages.dev
BLOCKIUM_API_TOKEN=<Cloudflare'e girilen anahtarın aynısı>
```

Anahtar tanımlı değilse uçlar `503 server_misconfigured`, yanlışsa
`401 unauthorized` döner. Bot bu iki durumu birbirinden ayırt edip kullanıcıya
doğru mesajı gösterir.

Kurulum dosyası (`Blockium-Launcher-Setup.exe`) boyutu Cloudflare Pages'in
25 MiB dosya limitini aştığı için bu repoda tutulmaz; GitHub Releases üzerinden
yayınlanır ve sitedeki indirme butonu oraya bağlanır. Sürümler ayrı, herkese
açık bir depoda durur — bu depo (site kaynak kodu) gizlidir:

```
https://github.com/burkydev/blockium-releases/releases/latest/download/Blockium-Launcher-Setup.exe
```

Yeni sürüm çıkınca kurulum dosyasını sürüm deposuna yükle, `index.html`
içindeki bağlantıyı **ve** D1 kaydını güncelle — bot `/version` komutunda
sabit bağlantı değil, D1 kaydını okur:

```powershell
gh release create v1.0.2 Blockium-Launcher-Setup.exe --repo burkydev/blockium-releases --title "Blockium Launcher 1.0.2"
npx wrangler d1 execute blockium-db --remote --file seed-release.sql
```

## Yerelde açma

`index.html` dosyasını çift tıklaman yeterli; build adımı yok. Fontlar `file://`
altında yüklenmez, bu yüzden gerçek görünüm için basit bir sunucu kullan:

```powershell
cd "$env:USERPROFILE\Desktop\Blockium-web"
python -m http.server 8080
```

Sonra `http://localhost:8080` adresini aç.

## Yayına alma

Site şu an `https://blockium-web.pages.dev/` adresinde, Cloudflare Pages'in
**Direct Upload** projesi olarak yayında. Build adımı yok; çıktı dizini kök
dizindir (`/`).

Direct Upload projeleri sonradan Git entegrasyonuna çevrilemez (Cloudflare API
`You cannot update the source object in a Direct Uploads project` hatası verir).
Bu yüzden `main` dalına push tek başına siteyi güncellemez. Güncelleme:

```powershell
cd "$env:USERPROFILE\Desktop\Blockium-web"
node "$env:USERPROFILE\AppData\Local\Temp\opencode\node_modules\wrangler\bin\wrangler.js" `
  pages deploy --project-name blockium-web --branch main --commit-dirty=true
```

`public/` klasörü statik çıktı, `functions/` ise API'dir. Dizin **verilmez**;
`wrangler.toml` içindeki `pages_build_output_dir = "public"` okunur ve yalnızca
`public/` yüklenir.

> **Önemli:** `wrangler pages deploy .` yazmayın. O biçim depo kökünü yükler ve
> `.dev.vars`, `wrangler.toml`, `functions/` gibi dosyaları herkese açık hale
> getirir. Böyle bir dağıtım yapıldıysa hemen silinmeli ve
> `DISCORD_CLIENT_SECRET` değeri Discord panelinden yenilenmelidir.

Şema değiştiyse önce migrasyonu uygula:

```powershell
npx wrangler d1 migrations apply blockium-db --remote
```

Otomatik deploy istiyorsan Cloudflare panelinde **yeni** bir Pages projesi
oluşturup bu GitHub deposuna bağla (framework "None", build komutu boş, çıktı
dizini `public`), sonra `blockium-web.pages.dev` adresini o projeye taşı.
Ortam değişkenlerini (`BLOCKIUM_API_TOKEN`, `DISCORD_CLIENT_SECRET`) yeni
projeye de eklemeyi unutma.

| Ortam | Yapılacak |
| --- | --- |
| Cloudflare Pages (mevcut) | `wrangler pages deploy .` ile elle yükle. `public/_headers` otomatik okunur. |
| Cloudflare Pages (yeni, Git'li) | Depoyu bağla, framework "None", build komutu boş, çıktı dizini `public`. Her `main` push'unda otomatik yayınlanır. |
| Netlify / Vercel / GitHub Pages | Yalnızca statik site çalışır; API (Functions, D1) yoktur. |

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
