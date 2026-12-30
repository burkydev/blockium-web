# Blockium — site ve API

`https://blockium.com.tr` adresinde yayınlanan Blockium Launcher sitesi. Cloudflare
Pages üzerinde çalışır, build adımı yoktur:

- **Statik site** (`public/`): tanıtım sayfası, sürüm arşivi, hesap sayfası ve 404.
  CDN'den servis edilir; harici CDN, font servisi veya izleme betiği yoktur.
- **API** (`functions/`): Discord OAuth girişi, launcher girişi, sürüm/haber/sunucu
  uçları, pelerin galerisi ve Discord botu uçları. Veri deposu **Cloudflare D1**
  (`blockium-db`).

```
Blockium-web/
├─ public/                     statik çıktı (Pages "build output" dizini)
│  ├─ index.html               ana sayfa (launcher, indirme, sunucular, haberler, pelerinler, SSS)
│  ├─ surumler/index.html      sürüm arşivi ve SHA-256 doğrulama
│  ├─ hesap/index.html         Discord oturumu, üyelik durumu, pelerin seçimi
│  ├─ 404.html                 bulunamadı sayfası
│  ├─ assets/
│  │  ├─ css/site.css          tüm tasarım sistemi
│  │  ├─ js/                   site.js (ortak), home.js, surumler.js, hesap.js
│  │  ├─ fonts/                Archivo variable (latin + latin-ext, self-hosted)
│  │  └─ img/                  logo.svg, og.png
│  ├─ _headers                 güvenlik başlıkları (CSP dahil) ve önbellek kuralları
│  ├─ _redirects               www → apex, eski /launcher → /#indir
│  ├─ robots.txt, sitemap.xml
├─ functions/                  Pages Functions (API)
│  ├─ _lib/                    oturum, imza, servis anahtarı, Discord yardımcıları
│  └─ api/
│     ├─ auth/                 Discord OAuth2 girişi, callback, launcher loopback (join)
│     ├─ capes/                pelerin galerisi; doku /api/capes/<id>.png
│     ├─ me.js                 oturum bilgisi (GET) / çıkış (DELETE)
│     ├─ launcher/             releases, news, servers, token, me, membership, update
│     └─ discord/              bot uçları (invite, vip, profile, link-code, launcher, announcements)
├─ migrations/                 D1 şeması (0001–0014)
└─ wrangler.toml               D1 bağlantısı ve ortam değişkenleri
```

## Tasarım

İsviçre tipografik afiş yönü: beyaz zemin, siyah mürekkep, tek vurgu Klein mavisi
(`#002fa7`), tek yazı ailesi Archivo variable, görünür 12 kolon hairline grid.
Köşe yuvarlaklığı, gölge, gradient yoktur. İmza öğesi, açılışta mavi karelere
düşerek tamamlanan piksel "B" bloğudur (`block-art`); aynı motif `logo.svg` ve
`favicon` olarak kullanılır. `prefers-reduced-motion` desteği vardır.

- Durum ve metinler yalnızca gerçek API yanıtlarından gelir. Veri yoksa veya istek
  başarısızsa uydurma içerik gösterilmez; "—", boş durum ya da hata notu yazılır.
- İçerik güncellemek için HTML düzenlemek gerekmez: sürümler `launcher_releases`,
  haberler `launcher_news`, sunucular `launcher_servers`, pelerinler `capes`
  tablolarından okunur.
- Yeni sürüm çıkınca kurulum dosyasını GitHub Releases'e yükle ve D1'deki
  `launcher_releases` kaydını güncelle; site ve launcher aynı kaydı kullanır.

## Yerelde açma

Build adımı yok. Basit bir statik sunucu yeterlidir; API uçları için
`wrangler pages dev` gerekir:

```powershell
cd "$env:USERPROFILE\Desktop\Blockium-web"
npx wrangler pages dev
```

Yalnızca tasarımı görmek için herhangi bir statik sunucu da kullanılabilir
(`public/` kökü); API'ler yanıt vermezse arayüz hata durumlarını gösterir.

## Yayına alma

Cloudflare Pages **Direct Upload** projesi (`blockium-web`). `main` dalına push tek
başına siteyi güncellemez; ayrıca deploy gerekir:

```powershell
cd "$env:USERPROFILE\Desktop\Blockium-web"
$env:CI='1'
node "$env:USERPROFILE\AppData\Local\Temp\opencode\node_modules\wrangler\bin\wrangler.js" `
  pages deploy --commit-dirty=true
```

`wrangler.toml` içindeki `pages_build_output_dir = "public"` okunur ve yalnızca
`public/` yüklenir. `public/.assetsignore` yanlış bir kök dağıtımında gizli
dosyaların öne çıkmasını engeller.

> **Önemli:** `wrangler pages deploy .` yazmayın. O biçim depo kökünü yükler ve
> `.dev.vars`, `wrangler.toml`, `functions/` gibi dosyaları herkese açık hale
> getirir. Böyle bir dağıtım yapıldıysa hemen silinmeli ve
> `DISCORD_CLIENT_SECRET` değeri Discord panelinden yenilenmelidir.

Ortam değişkenleri (`DISCORD_CLIENT_SECRET`, bot için `BLOCKIUM_API_TOKEN`) Cloudflare
panelinde tanımlıdır; `.dev.vars` yalnızca yerel geliştirme içindir ve depoya
girmez. Şema değiştiyse:

```powershell
npx wrangler d1 migrations apply blockium-db --remote
```

## Bot entegrasyonu (servis anahtarı)

Bot, `/api/discord/*` uçlarına `Authorization: Bearer <BLOCKIUM_API_TOKEN>`
başlığıyla erişir. Anahtar depoya yazılmaz. Tanımlı değilse uçlar
`503 server_misconfigured`, yanlışsa `401 unauthorized` döner.

## Güvenlik

- **Dış istek yok.** Fontlar self-hosted `woff2`, görseller yerel; sayfa hiçbir
  CDN, analitik veya izleme betiği çağırmaz. Tek istisna pelerin görselleri
  (`/api/capes/*`) ve Discord avatar/sunucu ikonudur (`cdn.discordapp.com`).
- **CSP `_headers` içinde:** `script-src 'self'` (inline script yok), `style-src
  'self' 'unsafe-inline'` (blok hücrelerinin animasyon gecikmesi için), `img-src
  'self' data: https://cdn.discordapp.com`, `connect-src 'self'`,
  `frame-ancestors 'none'`.
- HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`,
  `X-Frame-Options` ve COOP başlıkları `_headers` ile gönderilir.
- **DOM güvenliği.** API verisi `innerHTML` ile yazılmaz; tüm düğümler DOM API'si
  ve `textContent` ile oluşturulur. İndirme/davet bağlantıları yalnızca `https:`
  veya aynı köken göreli adres kabul eder.
- **Hesap sayfası** `noindex, nofollow` ve `no-store` başlıklarıyla servis edilir;
  oturum çerezi `HttpOnly` ve `SameSite=Lax` olarak ayarlanır.

## Launcher bağlantısı

Launcher'ın kullandığı sözleşmeler korunur:

| Uç | Açıklama |
| --- | --- |
| `GET /api/launcher/releases` | Yayındaki sürümler; `latest` en güncel kayıttır |
| `GET /api/launcher/news` | Yayındaki haberler (en fazla 6) |
| `GET /api/launcher/servers` | Yayındaki sunucular |
| `GET /api/launcher/token` | Launcher oturum belirteci |
| `GET /api/launcher/me` | Kullanıcı ve Discord üyelik durumu |
| `GET /api/launcher/membership` | Sunucu/rol üyeliği denetimi |
| `GET /api/launcher/update/<target>/<arch>/<version>` | Güncelleme yanıtı |
| `GET /api/auth/login?port=<port>` | Launcher için loopback Discord girişi |

Launcher kaynak kodu değiştiğinde bu sözleşmeler yeni launcher'a göre uyarlanacak;
site tarafındaki istemci kodu (`public/assets/js/`) yalnızca yukarıdaki uçları
kullanır.

## Bilinen sınırlar

- Kurulum dosyası kod imzalama sertifikasıyla imzalı değil; Windows "bilinmeyen
  yayıncı" uyarısı çıkabilir. Sürüm arşivindeki SHA-256 ile doğrulanabilir.
- Tarayıcı desteği: son iki sürüm Chrome, Edge, Firefox, Safari.
- JavaScript kapalıysa sayfa iskeleti ve sabit içerik görünür, API bölümleri boş
  kalır.
