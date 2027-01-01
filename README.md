# Blockium — site, hesap paneli ve yönetim paneli

Blockium Launcher'ın tanıtım sitesi, kullanıcı hesap paneli, yönetim paneli ve
API'si. Cloudflare Pages üzerinde çalışır; build adımı yoktur:

- **Statik site** (`public/`): ana sayfa, indirme, mağaza, sürüm arşivi, SSS,
  ekip, destek, gizlilik, şartlar, hesap paneli, yönetim paneli ve 404.
- **API** (`functions/`): Discord OAuth, kullanıcı adı + şifre hesapları,
  launcher uçları, pelerin/kozmetik, mağaza, destek, analitik ve yönetim
  uçları. Veri deposu **Cloudflare D1** (`blockium-db`).
- Harici CDN, font servisi, izleme betiği veya grafik kütüphanesi yoktur.

```
Blockium-web/
├─ public/                       statik çıktı (Pages "build output" dizini)
│  ├─ index.html                 ana sayfa
│  ├─ indir/ magaza/ surumler/   indirme, mağaza ve sürüm arşivi
│  ├─ sss/ ekip/ destek/         bilgi ve destek sayfaları
│  ├─ gizlilik/ sartlar/         404.html
│  ├─ hesap/index.html           kullanıcı paneli (noindex)
│  ├─ admin/index.html           yönetim paneli (sunucu tarafı rol korumalı)
│  ├─ assets/
│  │  ├─ css/                    site.css (ortak tasarım sistemi), admin-theme.css
│  │  │                          ve sayfa CSS'leri
│  │  ├─ js/                     site.js, sayfa betikleri; admin*.js (SPA)
│  │  ├─ fonts/                  Outfit + Archivo (self-hosted woff2)
│  │  └─ img/                    Blockium logosu ve görselleri
│  ├─ _headers                   güvenlik başlıkları (CSP dahil) ve önbellek
│  ├─ _redirects                 www → apex, eski yollar
│  └─ robots.txt, sitemap.xml
├─ functions/                    Pages Functions (API)
│  ├─ _lib/                      oturum, roller, imza, analitik, güncellemeler
│  ├─ admin/                     yönetim paneli middleware'i (owner/admin)
│  └─ api/                       auth, account, me, capes, cosmetics, shop,
│                                support, track, announcements, launcher/*
├─ migrations/                   D1 şeması (0001–0017)
└─ wrangler.toml                 D1 bağlantısı ve ortam değişkenleri
```

## Tasarım sistemi

Krem (`#F5EFE3`), lacivert (`#1E293B`) ve altın (`#C5A46D`) paleti; Outfit
yazı tipi; 4px tabanlı boşluk ölçeği (`--s1`–`--s8`); ortak buton, input, kart,
tablo, modal, bildirim, sidebar, dropdown ve stat kartı bileşenleri. Renk ve
gradyanlar rastgele değildir; renkli tonlar yalnızca durum anlamı taşır. Tüm
sayfalar, hesap paneli ve yönetim paneli aynı token'ları kullanır.
`prefers-reduced-motion` desteklenir, odak halkaları görünürdür.

- Durum ve metinler yalnızca gerçek API yanıtlarından gelir. Veri yoksa veya
  istek başarısızsa uydurma içerik gösterilmez; boş durum ya da hata notu yazılır.
- Yönetim panelindeki analitikte ölçülemeyen metrikler (kurulum sayısı, online
  launcher kullanıcısı, launcher içi aktivite) uydurulmaz; "Ölçülemiyor" olarak
  raporlanır.

## Hesaplar ve yönetim paneli

- **Hesap paneli** (`/hesap/`): Discord veya kullanıcı adı + şifre oturumu,
  profil bilgileri, profil fotoğrafı yükleme/kaldırma (Profilim), VIP durumu,
  pelerin seçimi, oturum kapatma. Yönetici hesaplarında menüde `/admin/`
  sayfasına giden **Yönetim** sekmesi görünür.
- **Profil fotoğrafı** (`migrations/0017_user_avatars.sql`, `user_avatars`):
  tarayıcıda 256×256 JPEG'e kırpılır, sunucuda sihirli baytlardan tür doğrulanır
  (PNG/JPEG/WebP, en fazla 2 MB) ve `GET /api/avatar/:id?v=<sürüm>` ile sunulur.
  Site ve launcher aynı avatarı gösterir; özel avatar yoksa Discord avatarına
  düşülür.
- **Yönetim paneli** (`/admin/`): yalnızca `owner` veya `admin` rolündeki
  oturumlarla açılır; oturum yoksa `/hesap/` sayfasına yönlendirilir. Görünümler:
  Genel Bakış, Analitik, Kullanıcılar, VIP, Mağaza, Üyelik, Sürümler, Kuyruk,
  Duyurular, Haberler, Sunucular, Oyun İçi, Discord, Pelerinler, Denetim Kaydı,
  Launcher Site Güncellemesi, Launcher Güncelleme, Güvenlik, Sistem Sağlığı.
- **Analitik** (`migrations/0016_analytics.sql`): sayfa görüntüleme, indirme,
  güncelleme denetimi ve giriş/kayıt olayları günlük/haftalık/aylık/özel aralıkta
  raporlanır. Ham IP ve user-agent saklanmaz; ziyaretçi kimliği günlük tuzlu
  özet (hash) olarak tutulur.

## Güncelleme yönetimi

İki ayrı akış vardır:

1. **Launcher Site Güncellemesi** (`site_releases`): siteden indirilen `.exe`
   paketi parça parça yüklenir, SHA-256 doğrulanır, atomik olarak yayınlanır.
   Eski sürümün parçaları yeni sürüm doğrulanana kadar silinmez. Genel indirme
   bağlantısı her zaman güncel aktif sürümü verir.
2. **Launcher Güncelleme** (`launcher_updates`): mevcut kurulumlar için
   otomatik güncelleme paketi. Yüklenen dosya kurulum (setup) dosyası değil,
   launcher'ın çalışan uygulama `.exe` dosyası olmalıdır (ör. `Blockium Launcher.exe`,
   en az 1 MB); launcher indirdiği dosyayı çalışan uygulamasının yerine koyup
   yeniden başlar. Girilen sürüm, kullanıcılardaki launcher sürümünden büyük
   olmalıdır (ör. 2.0.0 → 2.0.1), aksi halde güncelleme önerilmez. Paket yüklenince SHA-256 doğrulanır ve manifest
   oluşturulur. İsteğe bağlı **Test hedefi IP** girilirse paket yalnızca o
   internet IP'sinden gelen launcher'lara gösterilir ve indirilebilir; diğer
   kullanıcılar güncellemeyi görmez. `UPDATE_SIGNING_KEY` tanımlıysa manifest ayrıca Ed25519 ile
   imzalanır; tanımlı değilse paket imzasız olarak doğrudan yayınlanabilir.
   Yayın, sürüm önceki yayından büyükse ve SHA-256 doğrulandıktan sonra yapılır.

`GET /api/launcher/update` paketi `manifest`, `signature` ve `keyId` ile döner
(imza anahtarı yoksa `signature` boş olur). Launcher istemcisi manifest
alanlarını paket bilgisiyle karşılaştırır, indirilen dosyanın boyutunu ve
SHA-256 özetini doğrular, sürüm düşürmeyi reddeder; imza varsa ve derlemeye
genel anahtar gömülüyse imzayı da doğrular. Yüklenen `.exe` asla çalıştırılmaz.

## Yerelde açma

Build adımı yok. API uçları için `wrangler pages dev` gerekir; gizli değerler
`.dev.vars` dosyasından okunur (bu dosya repoya girmez):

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

Ortam değişkenleri Cloudflare panelinde tanımlıdır: `DISCORD_CLIENT_SECRET`,
bot için `BLOCKIUM_API_TOKEN`; isteğe bağlı güncelleme imzası için
`UPDATE_SIGNING_KEY`, `UPDATE_PUBLIC_KEY` ve `UPDATE_KEY_ID`. Şema değiştiyse migration'lar uygulanır
(eklemelidir, veri silmez):

```powershell
npx wrangler d1 migrations apply blockium-db --remote
```

## Launcher bağlantısı

| Uç | Açıklama |
| --- | --- |
| `GET /api/launcher/releases` | Yayındaki sürümler; `latest` en güncel kayıttır |
| `GET /api/launcher/news` | Yayındaki haberler |
| `GET /api/launcher/servers` | Yayındaki sunucular |
| `POST /api/launcher/token` | Tek kullanımlık kodu launcher belirtecine çevirir |
| `GET /api/launcher/me` | Kullanıcı, VIP ve bilgi amaçlı Discord üyelik durumu (avatar mutlak URL) |
| `GET /api/launcher/membership` | Sunucu/rol üyeliği bilgisi (oyun erişimini kısıtlamaz) |
| `GET /api/launcher/update` | İmzalı launcher güncellemesi (`?current=<sha256>`) |
| `GET /api/launcher/update/file` | İmzalı güncelleme paketini indirir |
| `GET /api/launcher/site-update` | Genel site kurulum dosyası bilgisi |
| `GET /api/launcher/site-update/file` | Güncel kurulum dosyasını indirir |
| `POST /api/auth/login` | Kullanıcı adı + şifre girişi (`{ username, password }`) |
| `POST /api/auth/register` | Kullanıcı adı + şifre kaydı |
| `POST /api/auth/logout` | Site oturumunu kapatır |
| `GET /api/auth/login?port=<port>` | Launcher için loopback Discord girişi |
| `GET /api/me`, `DELETE /api/me` | Oturum bilgisi / bu tarayıcıdaki oturumu kapat |
| `POST /api/account` | Hesap işlemleri: `avatar` (data URL), `remove-avatar`, görünen ad vb. |
| `GET /api/avatar/:id` | Yüklenen profil fotoğrafı (yoksa 404) |
| `GET/POST /api/capes` | Pelerin galerisi ve pelerin seçimi |
| `GET /api/cosmetics`, `POST /api/me/cosmetics` | Oyuncu görünümleri (skin/pelerin/kanat) |

## Güvenlik

- **Dış istek yok.** Fontlar self-hosted `woff2`, görseller yerel; sayfa hiçbir
  CDN, analitik veya izleme betiği çağırmaz. Tek istisna Discord avatar/sunucu
  ikonudur (`cdn.discordapp.com`).
- **CSP `_headers` içinde:** `script-src 'self'` (inline script yok), `style-src
  'self' 'unsafe-inline'`, `img-src 'self' data: https://cdn.discordapp.com`,
  `connect-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`.
- HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`,
  `X-Frame-Options` ve COOP başlıkları `_headers` ile gönderilir.
- **DOM güvenliği.** API verisi `innerHTML` ile yazılmaz; düğümler DOM API'si ve
  `textContent` ile oluşturulur. Dış bağlantılar yalnızca `https:` veya aynı
  köken göreli adres kabul eder.
- **Oturumlar** `HttpOnly`, `SameSite=Lax` çerezle taşınır; token'lar D1'de
  yalnızca SHA-256 özetiyle saklanır. Yönetim uçları oturum + rol denetimi ve
  kritik işlemlerde yeniden kimlik doğrulama (step-up) ister.
- `hesap/` ve `admin/` sayfaları `noindex, nofollow` ve `no-store` ile servis
  edilir; `.dev.vars`, `.wrangler/`, `uploads/`, `node_modules/` repoya girmez.

## Bilinen sınırlar

- Kurulum dosyası kod imzalama (Authenticode) sertifikasıyla imzalı değil;
  Windows "bilinmeyen yayıncı" uyarısı çıkarabilir. Sürüm arşivindeki SHA-256 ile
  doğrulanabilir.
- Launcher otomatik güncellemesi varsayılan olarak imzasız (SHA-256 bütünlük
  doğrulamalı) çalışır. İmzalı güncelleme istenirse `UPDATE_SIGNING_KEY`,
  `UPDATE_PUBLIC_KEY` ve `UPDATE_KEY_ID` Cloudflare ortamına tanımlanmalı ve
  launcher bu genel anahtarla derlenmelidir; anahtar yoksa imza adımı atlanır.
- Launcher telemetrisi yoktur; kurulum, online launcher kullanıcısı ve launcher
  içi aktivite panelde "Ölçülemiyor" olarak görünür.
- Analitik ve güncelleme yönetimi tabloları için `0015` ve `0016`, profil
  fotoğrafları için `0017` migration'ları D1'e uygulanmalıdır; uygulanmadan
  ilgili özellikler çalışmaz.
- Launcher 2.0.0 `blockium-web.pages.dev` adresine bağlanacak şekilde derlenir
  (`packages/app-lib/.env` içindeki `MODRINTH_URL`); farklı bir alan adına
  taşınırsa bu değer ve `apps/app/capabilities/plugins.json` güncellenmelidir.
- Tarayıcı desteği: son iki sürüm Chrome, Edge, Firefox, Safari. JavaScript
  kapalıysa sayfa iskeleti ve sabit içerik görünür, API bölümleri boş kalır.
