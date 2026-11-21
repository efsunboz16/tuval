# Tuval — Yol haritası

Sanat portfolyosu, genel galeri, magazin ve okul kulüpleri platformu. Web + mobil + ortak backend + fotoğraftan dijital esere dönüştürme katmanı.

Sıra kullanıcının isteğine göre: **önce web sitesi (backend dahil) → sonra mobil uygulama → en son dijitalleştirme katmanı.** Mobil ve dijitalleştirme için gereken backend sözleşmeleri baştan doğru kurulur ki sonradan yıkım olmasın.

---

## 0. Bu kit nasıl kullanılır (VS Code + Claude Code)

1. Boş bir klasör aç, bu kitin içeriğini köküne kopyala: `CLAUDE.md`, `docs/`, `.claude/`.
2. `git init`, GitHub'da private repo oluştur, ilk commit.
3. VS Code'da Claude Code eklentisini aç. `CLAUDE.md` her oturumda otomatik okunur.
4. Referans site ekran görüntülerini `docs/design/refs/` içine koy ve `DESIGN.md §10` tablosunu doldur (UI fazından, yani Faz 3'ten önce).
5. Her görev için:
   - `/siradaki-gorev` yaz (veya belirli görev için `/siradaki-gorev 2.3`). Claude planı sunar → sen onaylarsın → uygular → test eder → kutuyu işaretler.
   - Bitince `/gozden-gecir` ile değişiklikleri kurallara göre denetlet.
   - Commit'i kontrol edip onayla.
6. İpuçları:
   - Büyük görevlerde önce plan modunu kullan (Shift+Tab).
   - Görevler arasında `/clear` ile bağlamı temizle; ilerleme bu dosyada ve git'te kalır.
   - Bir şey kafana yatmazsa "neden?" diye sor; kararları değiştirmek için önce ilgili dokümanı güncellet.
   - Her fazın sonunda çalışan bir şey olmalı. Faz bitmeden sonrakine geçme.

**Geliştirme ortamı (Windows):** Node.js LTS, pnpm (`corepack enable`), Docker Desktop (WSL2 altyapısı), Git, Android Studio (emülatör + SDK) veya USB hata ayıklamalı Android telefon, Python 3.12 (Faz 9). iOS için Mac gerekmez: EAS bulut derlemesi kullanılır, ama cihaza kurmak için Apple Developer hesabı gerekir → Android-first.

---

## 1. Ürün özeti

| Rol | Ne yapar |
|---|---|
| Ziyaretçi | Ana sayfadaki duvarı, magazini, public portfolyoları, kulüp sayfalarını gezer |
| Sanatçı (kayıtlı kullanıcı) | Otomatik oluşan portfolyosunu düzenler; mobil uygulamayla eser ekler; eserin görünürlüğünü seçer; kulüplere katılır; yarışmalara katılır |
| Kulüp üyesi | Kulübün üyelere özel paylaşımlarını görür; kulüp galerisine eser ekler |
| Kulüp editörü | Duyuru, haber, etkinlik paylaşımı yazar ve yayınlar |
| Kulüp yöneticisi / sahibi | Yukarıdakiler + yarışma düzenler, jüri yapar, davet bağlantısı üretir, üyeleri yönetir |
| Platform editörü | Platform magazinine yazı yazar, eserleri ve paylaşımları seçkiye alır |
| Platform admini | Kulüp onayı, şikâyetler, kullanıcı askısı |

Yetki matrisi: `ARCHITECTURE.md §6`.

---

## 2. Kapsam

**v1 (ilk yayın) içinde**
- Google ile giriş, e-posta/şifre ile kayıt (doğrulama + şifre sıfırlama)
- Kayıtta otomatik portfolyo; profil (fotoğraf, ad soyad, unvan, bio, linkler)
- Portfolyo görünüm ayarları: duvar rengi, asma düzeni (salon / göz hizası / ızgara), künye stili, blokları göster/gizle/sırala, eser sırası
- Eser detay sayfası, beğeni
- Ana sayfa: duvar (public eserler) + magazin + açık yarışmalar + kulüplerden + yeni sanatçılar
- Keşfet (filtreli galeri), magazin listesi ve yazı sayfası, arama
- Kulüp oluşturma (onay akışıyla), davet bağlantıları, katılma isteği, üye/rol yönetimi
- Kulüp paylaşımları: taslak, zamanlama, yayın, üyelere özel
- Yarışmalar: oluşturma, katılım, jüri, sonuç yayını
- Web'de QR ile mobil yükleme köprüsü
- Mobil uygulama: giriş, akış, keşfet, portfolyom, eser yükleme (v0 dijitalleştirme), QR, kulüpler, davet
- Uygulama içi bildirimler, şikâyet ve temel admin paneli
- KVKK/yasal sayfalar, hesap silme

**v1 dışında (bkz. Backlog bölümü)**
- Sürükle-bırak serbest portfolyo editörü (veri modeli şimdiden hazır)
- Satış / pazar yeri, yorumlar, takip, halk oylaması, alt alan adlı portfolyolar, AR ile "duvarında gör"

---

## 3. Faz özeti

| Faz | Hedef | Çıktı | Boyut |
|---|---|---|---|
| 0 | Hazırlık | Hesaplar, araçlar, repo | S |
| 1 | Monorepo ve altyapı | `pnpm dev` ile web + api ayakta, CI yeşil | M |
| 2 | Kimlik ve otomatik portfolyo | Kayıt/giriş, profil + portfolyo otomatik oluşuyor | M |
| 3 | Tasarım sistemi ve web kabuğu | Token'lar, temel bileşenler, sanat bileşenleri, seed verisi | L |
| 4 | Eser hattı ve portfolyo sayfası | Görsel işleme, `/@kullanici`, eser detayı, portfolyo ayarları | L |
| 5 | Ana sayfa, keşfet, magazin, arama | Platformun public yüzü tamam | L |
| 6 | Kulüpler, paylaşımlar, yarışmalar | Kulüp yaşam döngüsü + yönetim panelleri + admin | XL |
| 7 | QR yükleme köprüsü (web + API) | Web'den başlatılan mobil yükleme sözleşmesi hazır | S |
| 8 | Mobil uygulama | Android'de uçtan uca kullanılabilir uygulama | XL |
| 9 | Dijitalleştirme katmanı | Rehberli çekim + sunucu pipeline + ölçüm düzeni | XL |
| 10 | Yayına alma ve kalite | Prod ortamı, izleme, yasal, mağaza hazırlığı | M |

---

## Faz 0 — Hazırlık

- [x] **0.1 Araçlar:** Node LTS, pnpm, Docker Desktop, Git, VS Code + Claude Code, Android Studio. `node -v`, `pnpm -v`, `docker compose version` çalışıyor.
- [x] **0.2 Repo:** klasör + kit dosyaları + `git init` + GitHub private repo + `.gitignore` (node, next, expo, python, `.env*` hariç `.env.example`).
- [x] **0.3 Google OAuth:** Google Cloud'da proje → OAuth onay ekranı (External, test kullanıcısı olarak kendi hesabın) → **Web** Client ID. Yetkili JavaScript kaynağı `http://localhost:3000`, yönlendirme URI'si `http://localhost:3000/api/auth/callback/google`. Android/iOS Client ID'leri Faz 8'de.
- [x] **0.4 Hesaplar (şimdi aç, sonra kullan):** Expo, GitHub. Faz 10'a kadar bekleyebilir: Neon, Cloudflare (R2), Resend, Sentry, Vercel, Render.
- [x] **0.5 Tasarım referansları:** `docs/design/refs/` + `DESIGN.md §10` tablosu.

---

## Faz 1 — Monorepo ve altyapı
Okunacak: `ARCHITECTURE.md §1, §4, §12, §13`

- [x] **1.1 Monorepo iskeleti** — pnpm workspace, Turborepo (`dev`, `build`, `lint`, `typecheck`, `test` görevleri), `packages/config` (tsconfig strict + paylaşılan eslint flat config + prettier).
  - Kabul: `pnpm lint`, `pnpm typecheck` boş paketlerde geçiyor.
- [x] **1.2 Docker Compose** — postgres (güncel sürüm), rustfs + bucket oluşturma (`tuval-public` anonim okumalı, `tuval-private` kapalı), mailpit. Sağlık kontrolleri.
  - Kabul: `docker compose up -d` sonrası RustFS konsolu ve Mailpit arayüzü açılıyor, bucket'lar mevcut.
- [x] **1.3 API iskeleti** — Hono + `@hono/node-server`, `@hono/zod-openapi`, `env.ts` (Zod, eksik env'de çöker), pino logger + istek ID'si, merkezi hata yakalayıcı (`ARCHITECTURE` hata formatı), `secureHeaders`, CORS, `/api/v1/health`, `/api/docs` (Scalar), `export type AppType`.
  - Kabul: `curl localhost:4000/api/v1/health` → `{ ok: true, db: "up" }`; `/api/docs` açılıyor.
- [x] **1.4 Drizzle** — bağlantı, `drizzle.config.ts`, `db:generate|migrate|seed|studio` scriptleri, ilk boş migration, test veritabanı yardımcısı (transaction + rollback).
- [x] **1.5 `packages/shared`** — `errors.ts` (hata kodları), `text.ts` (Türkçe `normalize`, `slugify`, `shortId`), Zod şema klasörü. `text.ts` için kapsamlı testler (`"Işık Çağı" → "isik-cagi"`, `"İSTANBUL" → "istanbul"`).
- [x] **1.6 Web iskeleti** — Next.js 16 App Router, Tailwind v4, shadcn/ui kurulumu, next-intl (`tr`), `<html lang="tr">`, `next.config.ts` içinde `/api/:path*` → `API_URL` rewrite + güvenlik başlıkları, tipli API istemcisi (`lib/api.ts`, `hc<AppType>`).
  - Kabul: tarayıcıda `localhost:3000/api/v1/health` (web origin üzerinden) çalışıyor.
- [x] **1.7 CI** — GitHub Actions: pnpm cache, lint, typecheck, test (postgres service container), build. Dependabot.
  - Kabul: PR'da CI yeşil.

> **Faz 1 promptu:** "Faz 1'i görev görev uygulayacağız. Önce 1.1 için plan sun. CLAUDE.md ve ARCHITECTURE.md §4'teki klasör yapısına birebir uy; paket adları `@tuval/*`. Her paketin güncel kararlı sürümünü kullan ve kurmadan önce sürümleri bana listele."

---

## Faz 2 — Kimlik ve otomatik portfolyo
Okunacak: `ARCHITECTURE.md §5.1–5.3, §8.1, §10`, `DESIGN.md §8`

- [x] **2.1 Better Auth** — Drizzle adapter, şema üretimi + migration, e-posta/şifre (doğrulama zorunlu, Mailpit'e e-posta), Google sağlayıcı, `user` ek alanları (`platformRole`, `status`), Hono'ya bağlama, `trustedOrigins`.
  - Kabul: Mailpit'te doğrulama e-postası görünüyor; Google ile giriş lokal çalışıyor.
- [x] **2.2 Profil + portfolyo tabloları ve otomatik oluşturma** — `profiles`, `portfolios`, `consents` şemaları; `user.create.after` hook'u; kullanıcı adı üretici + rezerve liste; `ensureProfile()`; varsayılan portfolyo blok verisi (`packages/shared/src/portfolio/` şemaları + `defaultPortfolio()` + `migratePortfolio()` iskeleti).
  - Kabul: yeni kayıt → profil ve portfolyo satırı var; "Efsun Yılmaz" iki kez kaydolursa ikincisi `efsunyilmaz2` gibi benzersiz; rezerve adlar reddediliyor (testli).
- [x] **2.3 `/me` ve profil uçları** — `GET /me`, `PATCH /me/profile`, `GET /me/username-available`, `PATCH /me/username` (30 gün kuralı). `permissions.ts` iskeleti + testleri.
- [x] **2.4 Web auth sayfaları** — `/giris`, `/kayit` (onay kutuları: kullanım şartları + KVKK aydınlatma, 18 yaş altı beyanı), `/sifre-sifirla`, `/eposta-dogrula`; "Google ile devam et"; hatalar `DESIGN.md §8` diline uygun. Geçici sade stil (Faz 3'te giydirilecek).
- [x] **2.5 Oturum ve koruma** — RSC'de oturum okuma yardımcısı, `proxy.ts` (iyimser yönlendirme + `/@username` → `/u/username` rewrite), giriş gerektiren layout'lar, kullanıcı menüsü, çıkış.
- [x] **2.6 Karşılama akışı** — `/hosgeldin`: kullanıcı adı onayı (canlı uygunluk), unvan, avatar yükleme (presigned, `POST /me/media/upload-url`), duvar rengi seçimi → `/@kullaniciadi`.
  - Faz kabulü (Playwright): kayıt → e-posta doğrula → karşılama → kendi boş portfolyo sayfasını görüyor.

> **Faz 2 promptu:** "Faz 2.1'den başla. Better Auth'un güncel dokümanını kontrol et (Hono ve Drizzle entegrasyonu, Expo eklentisinin sunucu tarafı gereksinimleri). Mobil Faz 8'de gelecek; şimdiden `trustedOrigins` ve Expo eklentisi için gereken sunucu ayarlarını hazır tut ama mobil kodu yazma."

---

## Faz 3 — Tasarım sistemi ve web kabuğu
Okunacak: `DESIGN.md` tamamı, `docs/design/refs/`

- [x] **3.0 Referans revizyonu** — refs klasörü doluysa DESIGN.md'yi referanslara göre revize et; çelişkileri listele, kullanıcı onayıyla güncelle.
- [x] **3.1 `packages/tokens`** — renkler (`cetvel` dahil), duvar renkleri, tipografi ölçeği (`poster` kademesi dahil), boşluk, yarıçap, hareket token'ları → CSS değişkenleri (Tailwind v4 `@theme`) + TS nesnesi (mobil). Kontrast testi (`contrast.test.ts`: tüm duvar/metin çiftleri AA).
- [x] **3.2 Fontlar ve tipografi** — Schibsted Grotesk + Newsreader + IBM Plex Mono (yalnızca meta; `next/font`, `latin-ext`), tipografi yardımcı sınıfları/bileşenleri.
- [x] **3.3 Temel bileşenler** — shadcn bileşenlerini token'lara göre özelleştir: Button, Input, Textarea, Select, Checkbox, Switch, Dialog, Sheet, Tabs, Toast, Avatar, Badge, Tooltip, DropdownMenu, Skeleton, EmptyState.
- [x] **3.4 Kabuk** — Header (masaüstü + mobil menü), footer, panel layout'u, sayfa geçiş altyapısı (duvar rengi geçişi, View Transitions), Lenis (yalnızca izinli sayfalarda), reduced-motion yardımcıları.
- [x] **3.5 Sanat bileşenleri** — `ArtworkImage` (thumbhash + srcset + özel loader), `WallLabel` (`fis` varyantı dahil), `SalonWall`, `LineHang` (`curved` rotunda varyantı dahil), `GridHang`, `ProfileCard` (envanter fişi), `Lightbox` (zoom/pan, klavye, odak tuzağı).
- [x] **3.6 Seed verisi** — kamu malı eserlerden 40–60 kayıt (AIC/Met; kaynak + lisans alanıyla) seed scriptinde indirilip `artwork.process` hattına sokulmak üzere hazırlanır (hat Faz 4'te; şimdilik dosyalar `seed/assets/`'e), 12 kurgusal sanatçı, 4 kulüp, 10 paylaşım, 2 yarışma.
- [x] **3.7 `/tasarim` sayfası** (yalnızca geliştirmede) — tüm token'lar, tipografi ölçeği, Türkçe karakter satırı, bileşenler, üç asma düzeni, künye varyantları.
  - Faz kabulü: `/tasarim` 360 ve 1440 px'te ekran görüntüsüyle kontrol edildi; Türkçe karakterler tüm ağırlıklarda doğru; Lighthouse erişilebilirlik ≥ 90.

> **Faz 3 promptu:** "DESIGN.md'yi ve docs/design/refs içindeki görselleri incele. 3.0 ile başla: referanslarla DESIGN.md arasındaki farkları listele ve önerini sun. Onaydan sonra 3.1'e geç. Şablon görünümünden kaçın: DESIGN.md §1 ilkeleri ve §7.2 hareket listesi dışına çıkma."

---

## Faz 4 — Eser hattı ve portfolyo sayfası
Okunacak: `ARCHITECTURE.md §5.4, §7 (Eserler), §8.3, §11`, `DESIGN.md §4–6`

- [x] **4.1 Depolama servisi** — S3 istemcisi (RustFS/R2), presigned PUT/GET, HEAD, kopyala/sil, anahtar üreticileri (`§8.3`).
- [x] **4.2 Eser şeması ve uçları** — `artworks`, `artwork_assets`, `likes` tabloları; `drafts`, `complete`, `PATCH`, `DELETE`, `order`, `like` uçları; görünürlük kuralları (public için açık onay); fractional indexing.
- [x] **4.3 pg-boss ve `artwork.process`** — worker (API ile aynı süreçte başlatılabilir, `WORKER_INLINE=true`), sharp hattı (döndür, metadata sil, sRGB, varyantlar, og, thumbhash, baskın renk + palet, `wallTint`), yeniden deneme, `artwork.move-assets`, `cleanup.orphan-uploads`.
  - Kabul: 12 MP JPEG yükle → varyantlar public bucket'ta, EXIF yok (testli), `status=ready`.
- [x] **4.4 Seed'i hattan geçir** — Faz 3.6 dosyaları gerçek akışla işlenir; ana sayfa ve portfolyolar dolu görünür.
- [x] **4.5 Geliştirme amaçlı web yüklemesi** — `DEV_WEB_UPLOAD=true` iken panelde basit dosya seçici (mobil hazır olana kadar test için). Prod derlemesinde kod dahil edilmez.
- [x] **4.6 Portfolyo sayfası `/@kullaniciadi`** — blok kayıt sistemi (`components/portfolio/blocks/registry.ts`, Puck `Data` şekliyle uyumlu render), Hero/About/Gallery/Featured/Text/Contact/Clubs, duvar rengi teması, üç asma düzeni, SEO (metadata, OG görseli, JSON-LD `Person` + `VisualArtwork`), 18 yaş altı için `noindex` ve gizli alanlar.
- [x] **4.7 Eser detay sayfası** — `wallTint` zemin, büyük görüntü + Lightbox, künye, açıklama, etiketler, beğeni, paylaş, "sanatçının diğer eserleri" göz hizası şeridi, ortak öğe geçişi. Keşfet'ten gelindiğinde modal (intercepting route) seçeneği.
- [x] **4.8 Panel: eserlerim ve portfolyo ayarları** — `/panel/eserler` (liste, sürükle-sırala `dnd-kit`, metadata düzenle, görünürlük), `/panel/portfolyo` (duvar, asma, künye stili, blok göster/gizle/sırala, canlı önizleme), `/panel/profil`, `/panel/hesap` (şifre, bağlı hesaplar, hesap silme isteği).
  - Faz kabulü: kullanıcı panelden duvarını Viridyan'a, düzenini göz hizasına çevirip kaydediyor; public sayfa anında (revalidate) değişiyor; `private` eser başka kullanıcıya 404 (testli).

> **Faz 4 promptu:** "Faz 4.1'den başla. Görseller API'den geçmeyecek, presigned URL ile doğrudan depolamaya gidecek (ARCHITECTURE §8.3). R2'nin presigned POST boyut koşulunu desteklemediğini hesaba kat, boyut kontrolünü complete adımında HEAD ile yap."

---

## Faz 5 — Ana sayfa, keşfet, magazin, arama
Okunacak: `ARCHITECTURE.md §5.7, §7 (Diğer, Paylaşımlar), §8.7, §8.8`, `DESIGN.md §5.3, §7`

- [x] **5.1 Paylaşım şeması (okuma tarafı)** — `posts` tablosu, `GET /posts`, `GET /posts/:slug`, görünürlük kuralları. (Yazma tarafı Faz 6'da.)
- [x] **5.2 `GET /home`** — `§8.7` kuralları, 60 sn önbellek, testli seçim mantığı (sanatçı başına en fazla 2, günlük tohum).
- [x] **5.3 Ana sayfa** — Prusya duvarı + asılma anı (oturumda bir kez), dokununca künye, magazin manşet + liste, açık yarışmalar, kulüplerden, yeni sanatçılar. Etiketli önbellek (Cache Components yerine etiketli `fetch`; gerekçe `ARCHITECTURE §8.8`).
- [x] **5.4 Keşfet `/kesfet`** — sonsuz kaydırma (cursor), teknik/etiket/sıralama filtreleri (URL'de), salon/ızgara görünüm geçişi.
- [x] **5.5 Magazin** — `/magazin` (tür filtreleri), `/magazin/[slug]` (editoryal tipografi, kulüp künyesi, eser gömmeleri, paylaş, OG).
- [x] **5.6 Arama** — `pg_trgm` indeksleri, `GET /search`, `/ara` sayfası (sanatçılar, eserler, kulüpler sekmeleri), header'da hızlı arama (`⌘K`/`Ctrl K`).
- [x] **5.7 Tazeleme uçları** — `POST /internal/revalidate` (gizli anahtarla), API tarafında olay → etiket eşlemesi.
  - Faz kabulü: seed verisiyle ana sayfa 1440 ve 360 px'te tasarıma uygun; LCP < 2.5 s (lokal prod build); reduced-motion'da asılma yok.

> **Faz 5 promptu:** "Ana sayfayı DESIGN.md §5.3 iskeletine ve §7.2'deki tek orkestra anına göre kur. Her bölüme giriş animasyonu ekleme. Önce GET /home'un seçim mantığını testleriyle yaz, sonra arayüzü."

---

## Faz 6 — Kulüpler, paylaşımlar, yarışmalar
Okunacak: `ARCHITECTURE.md §5.6–5.8, §6, §7 (Kulüpler, Paylaşımlar, Yarışmalar), §8.4–8.6`

- [x] **6.1 Kulüp çekirdeği** — `clubs`, `club_members` şemaları; oluştur/oku/güncelle/sil; `CLUB_REQUIRES_APPROVAL`; tek owner kuralı; sahiplik devri; ayrılma. Yetki matrisi testleri (her rol × her eylem).
- [x] **6.2 Kulüp sayfaları** — `/kulupler` (dizin + arama + şehir filtresi), `/kulupler/yeni` (form), `/kulupler/[slug]` (kapak, logo, bilgiler, sekmeler: Paylaşımlar, Galeri, Yarışmalar, Üyeler), logo/kapak yükleme.
- [x] **6.3 Davet bağlantıları** — `club_invites`; yönetimde oluştur (etiket, rol, süre, limit) / kopyala / QR / iptal / kullanım sayısı; `/davet/[token]` önizleme + giriş dönüşü + "Kulübe katıl"; kilitli transaction (`§8.4`); eşzamanlılık testi (limit 1'li davete aynı anda iki kabul → biri başarısız).
- [x] **6.4 Katılma istekleri ve üye yönetimi** — `request` politikası, onay/red, rol değiştirme, çıkarma, banlama, audit log.
- [x] **6.5 Paylaşım yazma** — Tiptap editörü (kapak, görsel, bağlantı), otomatik taslak, önizleme, sunucu tarafı HTML + sanitize, şimdi yayınla / zamanla (`post.publish` + dakikalık güvenlik ağı), `members` görünürlüğü, sabitleme. Yönetim: `/kulupler/[slug]/yonetim/paylasimlar`.
- [x] **6.6 Kulüp galerisi** — üye kendi eserini ekler/çıkarır; kulüp sayfasında Galeri sekmesi.
- [x] **6.7 Yarışmalar** — `competitions`, `competition_entries`; oluşturma sihirbazı (bilgi → kurallar ve tarihler → katılım koşulları → önizleme → yayınla), yayınla → otomatik paylaşım, `/yarismalar` ve `/yarismalar/[slug]` (geri sayım, katılım butonu, kendi eserlerinden seçim + açıklama), geri çekme, jüri ekranı (büyük görüntüleme, kısa liste, sıra/ödül), sonuç yayını → `results` paylaşımı + rozetler.
- [x] **6.8 Bildirimler (uygulama içi)** — `notifications`; header'da zil + okunmamış sayısı; `§5.8` türleri; son tarih hatırlatma işi.
- [x] **6.9 Admin paneli** — `/admin`: kulüp onayı/doğrulama/askı, şikâyetler (`reports` + `POST /reports` + içerikte "Şikâyet et"), eser/paylaşım seçkiye alma, kullanıcı askısı, audit log görüntüleme.
  - Faz kabulü (Playwright): A kullanıcısı kulüp kurar → admin onaylar → A davet oluşturur → B davetle katılır → A yarışma yayınlar → B eserle katılır → son tarih geçer → A sonucu yayınlar → B bildirim alır, rozet portfolyoda görünür, sonuç magazinde.

> **Faz 6 promptu:** "Faz 6'ya başlamadan önce ARCHITECTURE §6 yetki matrisini permissions.ts'e eksiksiz dök ve her hücre için test yaz. Testler geçmeden kulüp uçlarına başlama."

---

## Faz 7 — QR yükleme köprüsü (web + API)
Okunacak: `ARCHITECTURE.md §5.5, §7 (Yükleme oturumları), §8.2`, `DESIGN.md §5.3 (Eser ekle diyaloğu)`

- [x] **7.1 `upload_sessions` ve uçları** — token (256-bit, yalnızca hash saklanır), TTL, kullanıcı başına 3 açık oturum, claim (aynı hesap kontrolü), complete, iptal, `cleanup.expired-sessions` işi.
- [x] **7.2 "Eser ekle" diyaloğu** — portfolyoda, panelde ve header'da; QR (SVG), sıralı adımlar, geri sayım, durum polling'i (bekleniyor → bağlandı → n eser işleniyor → hazır), mobil tarayıcıda "Uygulamada aç" butonu.
- [x] **7.3 `/m/yukle/[token]` yedek sayfası** — uygulama yüklü değilse açılan sayfa: ne olduğunu anlatır, uygulama indirme bağlantısı (şimdilik geliştirme notu), masaüstünde açıldıysa "Bu kodu telefonunla okut".
- [x] **7.4 `.well-known` uçları** — `apple-app-site-association`, `assetlinks.json` route handler'ları (değerler env'den, Faz 8/10'da doldurulur).
- [x] **7.5 Sözleşme testi** — mobil henüz yokken claim/drafts/complete akışını API entegrasyon testiyle uçtan uca çalıştır.
  - Faz kabulü: web diyaloğu açılır, test scripti telefon gibi davranıp claim + yükleme yapar, web canlı olarak "2 eser hazır" gösterir ve eserler portfolyoda belirir.

---

## Faz 8 — Mobil uygulama (Expo)
Okunacak: `ARCHITECTURE.md §9, §10`, `DESIGN.md §5.4, §7.4`, `DIGITIZATION.md §7 (v0)`

- [x] **8.1 Expo iskeleti** — `apps/mobile`, Expo Router, monorepo Metro ayarları, `packages/tokens` ile tema, fontlar, `expo-dev-client`, Android development build (lokal `npx expo run:android` veya EAS). Uygulama adı, ikon ve splash yer tutucu.
  - Kabul: telefonda development build açılıyor, API'ye LAN IP üzerinden `/health` çağrısı başarılı.
- [ ] **8.2 Kimlik** — Better Auth Expo istemcisi + `expo-secure-store`; e-posta/şifre; Google (tarayıcı akışı; Android Client ID'yi Google Cloud'da oluştur); oturum geri yükleme; karşılama ekranı; çıkış.
- [ ] **8.3 Sekmeler ve okuma ekranları** — Akış (duvar + magazin), Keşfet, Kulüpler, Profil (kendi portfolyon); eser detay (pinch zoom, künye), magazin yazısı (sanitize HTML render), portfolyo görüntüleme (üç asma düzeninin mobil karşılığı). TanStack Query + kalıcı önbellek.
- [ ] **8.4 Yükleme akışı (v0 dijitalleştirme)** — kaynak seçimi (kamera / galeri / web'e bağlan) → çekim (`expo-camera`, en yüksek çözünürlük) → düzenle (4 köşe tutamacı + perspektif düzeltme + döndür; Skia veya `expo-image-manipulator` + basit homografi) → bilgiler formu (başlık, yıl, teknik, yüzey, yükseklik × genişlik, etiketler, görünürlük + public onayı) → gönder (presigned PUT, ilerleme, yeniden dene, kalıcı kuyruk).
  - Kabul: uygulama kapatılıp açılsa da bekleyen yükleme devam ediyor; eser web'de portfolyoda görünüyor.
- [ ] **8.5 QR ve deep link'ler** — uygulama içi QR tarayıcı (expo-camera barkod), `tuval://` şeması, `m/yukle/[token]` ekranı → claim → yükleme akışı → complete; hesap uyuşmazlığı ekranı; `davet/[token]` ekranı.
- [ ] **8.6 Portfolyo ve eser yönetimi** — profil düzenleme, avatar, eser metadata düzenleme, görünürlük, sürükle-sırala, silme, duvar/asma seçimi.
- [ ] **8.7 Kulüpler** — kulüplerim, kulüp sayfası, paylaşımları okuma, davetle katılma, yarışmaya katılma (kendi eserinden seç).
- [ ] **8.8 Push bildirimleri** — `expo-notifications`, push token kaydı (API'de `push_tokens` tablosu), uygulama içi bildirimlerle aynı olaylar, ayarlardan aç/kapa.
- [ ] **8.9 Cilalama** — haptikler, iskelet yüklemeler, boş durumlar, hata ekranları, erişilebilirlik etiketleri, karanlık tema.
  - Faz kabulü: Android telefonda: Google ile giriş → web'deki QR'ı okut → eser çek → köşeleri düzelt → bilgileri gir → yükle → web diyaloğu "hazır" gösteriyor.

> **Faz 8 promptu:** "Expo'nun güncel SDK'sı ve monorepo rehberini kontrol ederek 8.1'i planla. Expo Go kullanmayacağız, development build. Paket seçimlerinde (NativeWind'in Tailwind v4 uyumlu sürümü, Reanimated, Skia) güncel uyumluluğu doğrula ve bana sun."

---

## Faz 9 — Dijitalleştirme katmanı
Okunacak: `DIGITIZATION.md` tamamı

- [ ] **9.1 Ölçüm düzeni önce** — `apps/digitizer/eval/`: veri seti klasör yapısı, etiket formatı (köşeler, boyut, yüzey), metrik scriptleri (köşe hatası, SSIM, LPIPS, ΔE2000), rapor üretimi. v0 (cihazda elle köşe) ve sistem belge tarayıcısı için baseline raporu.
- [ ] **9.2 Digitizer servisi** — FastAPI, HMAC imza doğrulaması, `POST /v1/digitize` sözleşmesi, presigned GET/PUT, Dockerfile, pytest.
- [ ] **9.3 Klasik pipeline** — S0–S4, S6–S8 (`DIGITIZATION.md §4`); her aşama ayrı modül + birim testi; parametreler JSON'a.
  - Kabul: ölçüm raporunda baseline'a göre köşe hatası ve ΔE iyileşmiş.
- [ ] **9.4 API ve mobil entegrasyonu** — `raw_frame` varlıkları, `digitize.run` işi, mobilde önce/sonra karşılaştırma ekranı (kaydırıcı), köşe ince ayarı, "otomatik iyileştirme" anahtarı, çevrimdışı fallback (yalnızca cihazda S1+S2).
- [ ] **9.5 Rehberli kamera** — VisionCamera'ya geçiş, düzlük göstergesi, bulanıklık/pozlama/parlama ön kontrolü, ışık ipuçları ekranı, kalite skoruna göre ipuçları.
- [ ] **9.6 Canlı tespit ve çoklu kare** — frame processor + fast-opencv ile gerçek zamanlı köşe, otomatik çekim, 3 karelik patlama, S5 çoklu kare parlama giderme, kalibrasyon kartı desteği.
- [ ] **9.7 ML (v3)** — segmentasyon modeli eğitimi/ince ayarı (lokal GPU), ONNX dışa aktarma, sunucuda ve isteğe bağlı cihazda çıkarım; ölçüm raporuyla karşılaştırma.

> **Faz 9 promptu:** "DIGITIZATION.md'yi oku. Kod yazmadan önce 9.1 ölçüm düzenini kuralım: her pipeline değişikliği bu rapora göre değerlendirilecek. Önce veri seti formatını ve metrik scriptlerini planla."

---

## Faz 10 — Yayına alma ve kalite
Okunacak: `ARCHITECTURE.md §3, §11, §12, §15`

- [ ] **10.1 Prod altyapısı** — Neon projesi + migration'ların deploy'da çalışması, R2 bucket'ları + CORS + özel domain, API Docker imajı ve barındırma (§3), web deploy, tüm env'ler, `BETTER_AUTH_URL` ve Google yönlendirme URI'leri prod adreslerine.
- [ ] **10.2 Alan adı ve deep link'ler** — domain, AASA ve assetlinks gerçek değerleri, Android App Links doğrulaması.
- [ ] **10.3 İzleme ve yedek** — Sentry (3 uygulama), uptime izleme, log saklama, haftalık `pg_dump` işi, geri yükleme provası.
- [ ] **10.4 Performans, erişilebilirlik, SEO** — Lighthouse ≥ 90 (ana sayfa, portfolyo, eser, magazin), `sitemap.xml` (public portfolyolar, eserler, yazılar, kulüpler), `robots.txt`, OG görselleri, yapısal veri.
- [ ] **10.5 Yasal ve veri hakları** — KVKK aydınlatma, gizlilik, kullanım şartları, çerez politikası sayfaları; çerez tercihleri; `/me/export`; 30 gün sonra kalıcı silme işi. Metinleri bir hukukçuya okut.
- [ ] **10.6 Güvenlik turu** — `ARCHITECTURE §11` listesinin tamamı tek tek doğrulanır; rate limit'ler denenir; yetki matrisinin e2e örneklemesi.
- [ ] **10.7 Mobil mağaza hazırlığı** — Sign in with Apple (iOS), uygulama ikonları/ekran görüntüleri, gizlilik formları, EAS Submit; Google Play dahili test (25 $ hesap), iOS TestFlight (99 $/yıl hesap) — bütçe hazır olduğunda.

---

## Backlog (v1 sonrası)

**Sürükle-bırak portfolyo editörü (en öncelikli)**
- Puck (`@puckeditor/core`, MIT) ile `/panel/portfolyo/editor`. Mevcut blok bileşenleri Puck `config`'ine kaydedilir; veri zaten Puck `Data` şeklinde (`ARCHITECTURE §5.3`).
- Yeni bloklar: çok sütun (zones), görsel + metin, alıntı, video, sergi (koleksiyon), zaman çizelgesi, iletişim formu.
- `portfolio_revisions` (sürüm geçmişi, geri al), cihaz önizlemesi (360/768/1440), taslak/yayın ayrımı.
- Sınırlar: tasarım bütünlüğü için renkler duvar paletinden, tipografi token'lardan; serbest CSS yok.
- Lisans: editörde GSAP yok, Motion var (`ARCHITECTURE §14`).

**Diğer**
- Satış / pazar yeri: eser fiyatı, "satıldı" kırmızı nokta işareti, teklif, ödeme sağlayıcısı (ücretli; ayrı karar).
- Takip, yorumlar, koleksiyonlar/sanal sergiler, sanatçı istatistikleri (görüntülenme).
- Halk oylamalı yarışmalar, yarışma sertifikası (PDF), kulüp etkinlik takvimi.
- `kullanici.tuval.app` alt alan adı ve özel alan adı bağlama.
- AR ile "duvarında gör" (eseri gerçek boyutuyla kendi duvarında görme — `heightCm × widthCm` sayesinde mümkün).
- Büyük eserler için parça çekip birleştirme (stitching), Display P3 çıktı.
- İngilizce arayüz (next-intl hazır), e-posta özetleri, NSFW ön tarama.

---

## Riskler ve önlemler

| Risk | Etki | Önlem |
|---|---|---|
| Ücretsiz API barındırmanın uyuması (Render ~1 dk soğuk başlangıç) | İlk ziyaretçi bekler | Demo için kabul; gerçek kullanıcı öncesi öğrenci kredisi / ücretsiz VM / ucuz VPS. API Docker imajı, taşıma kolay |
| R2 10 GB kotası | Yükleme durur | Varyant boyutları sınırlı, orijinaller ≤ 4096 px, kullanım panosu, eşik uyarısı |
| Reşit olmayan kullanıcılar | Hukuki ve etik risk | Yaş beyanı, veli onayı beyanı, koruyucu varsayılanlar, hukukçu görüşü |
| Belge tarayıcılarının renkleri bozması | "Hatasız dijitalleştirme" hedefi | Ölçüm düzeni, kendi pipeline, orijinali saklama |
| Expo/RN sürüm uyumsuzlukları | Mobil fazda zaman kaybı | Development build, SDK yükseltmelerinde changelog okuma, kütüphane uyum kontrolü |
| Kapsam şişmesi | Hiçbir şeyin bitmemesi | Faz sırası, kabul kriterleri, Backlog disiplini |
| iOS yayın maliyeti ve Apple girişi şartı | iOS gecikir | Android-first, Sign in with Apple Faz 10'da |
| Telif şikâyetleri | İçerik riski | Şikâyet akışı, hızlı kaldırma, kullanım şartları |

---

## İlerleme notları

Claude her tamamlanan görevden sonra buraya bir satır ekler.

| Tarih | Görev | Not |
|---|---|---|
| 2026-11-16 | 0.1 | Node 24.12, pnpm 12.21 (corepack, shim kullanıcı npm dizininde), Docker 29.2 + Compose 5.0, Git 2.53, Python 3.12 doğrulandı. Android Studio (SDK, adb, JDK) kullanıcı kararıyla Faz 8 öncesine ertelendi. |
| 2026-11-16 | 0.2 | `.gitignore` (node, next, expo, python, `.env*` hariç `.env.example`) ve `.gitattributes` (LF) eklendi; kit dosyalarıyla ilk commit. GitHub repo private (kullanıcı teyidi). |
| 2026-11-16 | 0.3 | Google Cloud projesi, onay ekranı (External, Testing) ve Web Client ID oluşturuldu; yönlendirme URI'si tarayıcı testiyle doğrulandı. Secret kullanıcıda, `.env` Faz 1.3'te. Not: lokalde 3000 portunu başka bir projenin Docker konteyneri kullanıyor, Faz 1.6 öncesi boşaltılmalı. |
| 2026-11-16 | 0.4 | GitHub ve Expo hesapları mevcut (kullanıcı teyidi). Neon, Cloudflare, Resend, Sentry, Vercel, Render Faz 10'a bırakıldı. |
| 2026-11-16 | 0.5 | 7 referans görseli adlandırma kuralına göre yeniden adlandırıldı, `DESIGN.md §10` tablosu dolduruldu. Kullanıcının hareket isteği (referanslardaki GSAP + Lenis animasyonları, tutarlı örüntü olarak) §10'a not edildi; §7 ile uzlaştırma Faz 3.0'da. |
| 2026-11-16 | — | Port 3000 boşaltıldı: `agent-aegis` konteynerleri durduruldu (silinmedi). Kullanıcı kararı: referans animasyon verilmeyecek, görsel ve animasyon seçimi Claude'da (`DESIGN.md §10`). |
| 2026-11-16 | 1.1 | pnpm workspace + Turborepo 2.11 (dev, build, lint, typecheck, test), `@tuval/config` (tsconfig strict, tip-duyarlı ESLint 10 flat config, Prettier), boş `@tuval/shared` ve `@tuval/tokens`. TypeScript 6.0.3'te sabit: typescript-eslint 8.72 TS 7'yi desteklemiyor, destek gelince yükseltilecek. |
| 2026-11-16 | 1.2 | `docker-compose.yml`: Postgres 18.7, RustFS 1.0.6 (MinIO imajı Docker Hub'dan kaldırıldığı için; kullanıcı onayıyla), Mailpit 1.33; hepsi sağlık kontrollü, portlar yalnızca localhost. `storage-init` bucket'ları, public okuma politikasını ve private CORS'u kurar. Konsol: `localhost:9001/rustfs/console/`. Dev anahtarları `tuval` / `tuval12345`. |
| 2026-11-16 | 1.3 | `@tuval/api`: Hono 4.13 + zod-openapi, `env.ts` (eksik env'de alan adıyla çöker), pino + istek ID'si, merkezi hata formatı, secureHeaders, CORS (yalnızca `APP_URL`), `/api/v1/health` (db kapalıysa 503), `/api/openapi.json`, `/api/docs` (Scalar; telemetri ve bulut düğmeleri kapalı), `AppType`. Sürücü `pg`. 18 test. Scalar 0.12.20'ye sabit (pnpm yayın yaşı kuralı). `build` script'i 1.7'de. |
| 2026-11-16 | 1.4 | Drizzle 0.45 (`pg` havuzu üstünde, `snake_case`), `drizzle.config.ts`, `pnpm db:generate|migrate|seed|studio`, ilk boş migration, kodla migration (`src/db/migrate.ts`). Testler ayrı `tuval_test` veritabanında; `useTestDb()` her dosyayı transaction, her testi savepoint içinde çalıştırıp geri alır. Kural: repository fonksiyonları `Db`'yi parametre alır. 22 test. |
| 2026-11-16 | 1.5 | `@tuval/shared`: `text.ts` (`normalize`, `slugify`, `shortId`, `slugWithId`; Türkçe büyük/küçük harf elle, ICU'dan bağımsız), `errors.ts` (+`CONFLICT`, `isErrorCode`), `schemas/common.ts` (hata gövdesi, sayfalama limit ≤ 48), `brand.ts`. 57 test. Alana özel hata kodları kendi özellikleriyle eklenecek. |
| 2026-11-16 | 1.6 | `@tuval/web`: Next.js 16.4 (App Router), Tailwind 4.3, shadcn/ui (Radix, nova; `button`), next-intl (`tr`, tipli anahtarlar), `/api` rewrite, temel CSP + güvenlik başlıkları, tipli istemci `lib/api.ts`. `pnpm dev` web :3000 + api :4000. Fontlar sistem yığınında (3.2). ESLint: Next kuralları önce, ortak yapılandırma sonra. Nonce tabanlı CSP 10.6'da. |
| 2026-11-16 | 1.7 | GitHub Actions CI (biçim, lint, typecheck, test + Postgres 18 servis konteyneri, build; action'lar SHA'ya sabit), Dependabot (npm, actions, docker-compose; haftalık, 7 gün bekleme). API `tsup` ile `dist/`'e derleniyor (`build`, `start:prod`). PR #1'de CI yeşil. `gh` kuruldu. Faz 1 tamam. |
| 2026-11-16 | 2.1 | Better Auth 1.7 (Drizzle adapter, `/api/auth/*`): e-posta/şifre + zorunlu doğrulama (Mailpit, Türkçe e-postalar, bağlantılar 1 saat), Google girişi (lokalde doğrulandı), `user` ek alanları (`platformRole`, `status`, `deletionRequestedAt`; istemci ayarlayamaz), UUIDv7 kimlikler (Postgres `uuidv7()`), `trustedOrigins` + Expo sunucu eklentisi. Şema elle yazıldı (ayrı üretim aracı yok). nodemailer 10.5.0'a sabit. 31 API testi. |
| 2026-11-16 | 2.2 | `profiles`, `portfolios`, `consents` tabloları; kayıt hook'u + idempotent `ensureProfile()`; kullanıcı adı üretici (`efsunyilmaz`, `efsun.yilmaz`, `efsunyilmaz2`…) ve rezerve liste; `shared/portfolio` (7 blok şeması, `defaultPortfolio`, `migratePortfolio`). E-posta kaydı onaysız reddedilir (`CONSENTS_REQUIRED`); Google kaydında onaylar karşılama adımında alınır, o zamana kadar portfolyo taslak (kullanıcı kararı). 154 test. |
| 2026-11-16 | 2.3 | `GET /me` (eksik profili tamamlar, `consentsPending`), `PATCH /me/profile`, `GET /me/username-available`, `PATCH /me/username` (ilk değişiklik serbest, sonra 30 gün). `permissions.ts` (`can`/`assertCan`, askıdaki hesap yazamaz), oturum middleware'i, yazma isteklerinde Origin kontrolü, bellek içi hız sınırı. Bilinen eksik: değişen kullanıcı adının eskisi hemen boşa çıkar. 213 test. |
| 2026-11-17 | 2.4 | `/giris`, `/kayit` (şartlar + KVKK onayı, 18 yaş altı beyanı + veli onayı), `/sifre-sifirla`, `/eposta-dogrula`, "Google ile devam et"; react-hook-form + ortak Zod şemaları; metinler `tr.json`. Yasal sayfalar yer tutucu (10.5). Playwright kuruldu: 10 senaryo × 360/1440 px, lokalde çalışır (`pnpm --filter web test:e2e`), CI'a 2.6'da bağlanacak. |
| 2026-11-17 | 2.5 | `lib/session.ts` (`getSession`, `requireSession`), `proxy.ts` (`/@ad` → `/u/ad`, korumalı yollarda çerez ön kontrolü), `/panel` düzeni, başlık + kullanıcı menüsü + çıkış, `?sonra=` ile girişten sonra geri dönüş (yalnızca site içi). Ek: `GET /api/v1/profiles/:username` ve sade profil sayfası (18 yaş altında şehir/okul/link gizli, `noindex`). Playwright 3 işçiyle sınırlandı (makine yükü). 225 birim + 16 tarayıcı senaryosu. |
| 2026-11-17 | 2.6 | `/hosgeldin`: canlı kullanıcı adı kontrolü + öneri, unvan, avatar (presigned PUT → `POST /me/media/complete`, sharp ile 512 px WebP, metadata silinir), duvar rengi; Google kaydında onaylar burada alınıp portfolyo yayına girer (`POST /me/onboarding`, tek transaction, `profiles.onboarded_at`). Depolama çekirdeği (`lib/storage.ts`, 4.1'in ilk parçası), duvar renkleri `@tuval/tokens`'a. Düzeltme: `proxy.ts` noktalı kullanıcı adlarını (`/@efsun.yilmaz`) dosya sanıp 404 veriyordu. Playwright CI'da (ayrı `e2e` işi, docker compose). 262 birim + 20 tarayıcı senaryosu. Faz 2 tamam. |
| 2026-11-17 | 3.0 | DESIGN.md 7 referansa göre revize edildi, 9 çelişki kullanıcı onayıyla çözüldü: "kâğıt ve duvar" ayrımı (`titanyum` zemin), `cetvel` çizgisi, `poster` kademesi, IBM Plex Mono (yalnızca meta), envanter fişi (`ProfileCard`, künye `fis`), rotunda şeridi, `/magazin`, `/yarismalar` ve kulüp paylaşımları iskeletleri, mobil yelpaze; §7.2'ye manşet katmanı ve cetvel çizimi eklendi. Duvar renkleri değişmedi. |
| 2026-11-17 | 3.1 | `@tuval/tokens`: TS tek kaynak (renk, duvar, tipografi rolleri, boşluk, yarıçap, düzen, hareket) → üretilen `theme.css` (Tailwind `@theme static`, `pnpm --filter @tuval/tokens generate`; güncel değilse test kırılır) + mobil `tokens` nesnesi. Web'de shadcn değişkenleri token'lara bağlandı (kâğıt zemin `titanyum`). Kontrast denetimi 3 sorun buldu, onayla çözüldü: uyarı `okr` → `#835B0F`, duvar başına türetilmiş `muted` metin, iki tonlu odak halkası (hale); ayrıca girdi kenarlığı (3:1) ve karanlık tema durum renkleri türetildi. 76 test. |
| 2026-11-17 | 3.2 | `app/fonts.ts`: Schibsted Grotesk (değişken, preload), Newsreader (değişken + italik + `opsz`), IBM Plex Mono (400/500); hepsi `next/font/google`, `latin` + `latin-ext`, `<html>`'de CSS değişkeni. Rol başına `type-*` sınıfı `theme.css`'e üretiliyor (`type-h1`, `type-artwork-title`…). Türkçe karakterler üç ailede, tüm ağırlıklarda ve italikte 360/1440 px görüntüyle doğrulandı; `latin-ext` dosyalarının yüklendiği tarayıcıda kontrol edildi. Mevcut sayfaların başlıkları 3.3/3.4'te `type-*`'a taşınacak. 78 token testi. |
| 2026-11-17 | 3.3 | 16 bileşen token'lara göre: Button, Input, Textarea, Select, Checkbox, Switch, Dialog, Sheet, Tabs, Toast (sonner 2.0.8; `next-themes` eklenmedi), Avatar, Badge (hap), Tooltip, DropdownMenu, Skeleton (durağan, `ratio`), EmptyState. İki tonlu `focus-ring` + genel odak kuralı (menü öğeleri ters vurgu), gölgesiz/cetvel kenarlı katmanlar, CSS için azaltılmış hareket kuralı, yeni `type-label` rolü, token'ları tanıyan `cn` (`@/lib/utils`). Mevcut sayfalardaki ham boyut sınıfları `type-*`'a taşındı. `/tasarim` iskeleti (yalnızca geliştirmede, şimdilik bileşenler). 40 tarayıcı senaryosu geçiyor. |
| 2026-11-17 | 3.4 | `components/shell/`: header (masaüstü nav + 1024 px altında Sheet menü, `aria-current`), footer, "İçeriğe geç", `app/(site)` grubu, panel düzeni (yan menü / mobilde kayan satır). Duvar rengi geçişi JS'siz: `<WallSurface>` → `:root:has([data-page-wall])` (kurallar `@tuval/tokens`'tan üretilir), `body` 420 ms geçer; açılır yüzeyler duvarda da kâğıt kalır. Public profile'a `wall` eklendi, portfolyo duvar renginde. `<SharedElement>` (React `ViewTransition`, ek ayar gerekmedi), Lenis 1.3.27 (yalnızca ana sayfa, masaüstü, azaltılmış hareket kapalıyken), `lib/motion.ts`. Bazı nav/footer linkleri sayfaları gelene kadar 404 (kullanıcı kararı); tema anahtarı yok. 50 tarayıcı senaryosu. |
| 2026-11-17 | 3.5 | `components/art/`: `ArtworkImage` (`<picture>` AVIF/WebP srcset, sunucuda thumbhash, yüklenince belirme), `WallLabel` (`kunye`/`fis`/`minimal`/`none`; `LABEL_STYLES`'a `fis` eklendi), `SalonWall` (JS'siz: `shared/hanging` satırları + `cqi` genişlikleri, fiziksel boyuta göre ölçek), `LineHang` (göz hizası native kaydırma; `pinned`/`curved` rotunda GSAP 3.15 ScrollTrigger, 768 px altında ve azaltılmış harekette düz), `GridHang`, `ProfileCard`, `Lightbox` (Radix dialog + kendi zoom/pan). Shared'a eser DTO şeması. Yeni `type-title` rolü (DESIGN §3.2). `/tasarim`'da 8 üretilmiş soyut fixture eser (`pnpm --filter @tuval/api dev:art-fixtures`); prod derlemede `DEV_PAGES=true` ile açılır (CI e2e). 62 tarayıcı senaryosu. |
| 2026-11-17 | 3.6 | `apps/api/src/seed/catalog/`: Zod ile doğrulanan katalog. 55 kamu malı eser: 46 AIC, 9 Met; ağırlık kâğıt işlerinde, panoramik ve uzun dikey baskı dahil. Başlıklar orijinal başlığın çevirisi; her kayıtta orijinal başlık, sanatçı, tarih ve `CC0-1.0` lisansı tutuluyor. Katalogda ayrıca 12 kurgusal sanatçı (2'si 18 yaş altı, 1'i platform editörü), kurgusal okullarda 4 kulüp, 10 paylaşım ve 2 yarışma (biri açık, biri sonuçlanmış; tarihler seed anına göre) var. `validateCatalog()` rol, jüri, teknik ve tarih kurallarını denetler. `pnpm db:seed` sanatçıları gerçek hesap olarak yazar (doğrulanmış, profil, yayımlanmış portfolyo, onaylar). `SEED_USER_PASSWORD` verilirse giriş açılır. Görseller `seed/assets/`'e iner (`pnpm seed:assets`): müze API'si kamu malı olduğunu yeniden doğrular, görsel en fazla 3000 px'e yeniden kodlanır ve metadata silinir; `manifest.json` kaynak, lisans ve sha256 tutar. Eser, kulüp, paylaşım ve yarışma tabloları gelince (4.4, 6.x, 7.x) kataloğu yazan seeder'lar eklenecek. Met API'nin eski `/search` ucu kaldırılmış ve hızlı isteklerde bot korumasına takılıyor; indirici yavaş istek atıyor ve yeniden deniyor. |
| 2026-11-17 | 3.7 | `/tasarim` sayfası tamamlandı. `token-showcase.tsx` ekledi: renkler (CSS değişkeniyle boyanır), duvarlar (kontrast oranlarıyla), tüm `type-*` rolleri, Türkçe karakter satırı (Schibsted 400–900, Newsreader düz ve italik 400–700, Plex Mono 400/500), boşluk/köşe/düzen, hareket token'ları, odak göstergesi; sayfa başında içindekiler. Dinamik `type-${ad}` sınıflarını Tailwind üretmediği için sınıflar açık yazıldı. `@axe-core/playwright` 4.14 eklendi; `e2e/a11y.spec.ts` tüm public sayfaları ve oturum açık sayfaları azaltılmış harekette tarar. Bulunan iki ihlal düzeltildi: avatar baş harfleri duvarda kontrastı geçmiyordu, hesap menüsünün adı görünen metni içermiyordu. Faz kabulü: 360 ve 1440 px ekran görüntüleri kontrol edildi; Türkçe karakterler tüm ağırlıklarda doğru (e2e: her satır web fontuyla yükleniyor); Lighthouse erişilebilirlik `/tasarim` 97 (masaüstü, rotunda ekran dışı yanlış pozitifi) / 100 (mobil), ana sayfa 100. Faz 3 tamam. |
| 2026-11-17 | 4.1 | `lib/storage.ts` genişledi: presigned GET (private eserler sahibine 15 dk), bucket'lar arası sunucu tarafı `copy` (metadata koru/yenile), sayfalı `list`, `deleteMany`/`deletePrefix` (R2 uyumu için en çok 8 paralel tekil silme; boş/kök önek reddedilir), HEAD `lastModified`. `lib/storage-keys.ts` §8.3'teki tüm anahtarların tek kaynağı (UUID ve sha8 doğrulamalı; `parseUploadKey` yalnızca tam yükleme anahtarını kabul eder); media servisi buna geçti. Eser yüklemesi için `uploads/{userId}/artwork/{uuid}` eklendi (ARCHITECTURE §8.3). RustFS testleri imzasız/oynanmış GET'in reddini, public kopyanın cache başlığını ve klasör silmenin komşulara dokunmadığını doğruluyor; test public bucket'ı gerçek kurulumla aynı anonim okuma politikasını alıyor. Yeni bağımlılık yok. |
| 2026-11-17 | 4.2 | Migration `0004_artworks`: `artworks` (§5.4; `position` `COLLATE "C"`, `pg_trgm` + GIN indeksleri), `artwork_assets`, `likes`. `modules/artworks/` (route → service → repository): `POST /artworks/drafts` (≤ 25 MB, ≤ 40 MP, JPEG/PNG; portfolyonun sonuna, presigned PUT `uploads/{userId}/artwork/{artworkId}`), `complete` (HEAD beyanla eşleşmeli; değilse nesne silinir, `failed`; tekrar çağrı zararsız), `PATCH` (`public` için `PUBLIC_CONSENT_REQUIRED`; private ↔ görünür geçişte `artwork.move-assets`), `DELETE` (soft delete + `artwork.delete-assets`), `PUT /me/artworks/order`, beğeni (sayaç aynı transaction'da), `GET /artworks/:id`, `GET /me/artworks/:id`. Başkalarına görünürlük: hazır, private değil, portfolyo yayında, sahip askıda değil; görünmeyen 404. Kendi eserini beğenmek yasak. `fractional-indexing` 4.0.0 (`shared/position.ts`). İş kuyruğu arayüzü `lib/jobs.ts`; pg-boss gelene kadar (4.3) işler loglanır. 45 API + 11 şema + 7 yetki testi. |
| 2026-11-17 | 4.3 | pg-boss 12.38.2 (`pgboss` şeması; `WORKER_INLINE=true` iken API süreci içinde, değilse `start:worker`). `apps/api/src/jobs/`: `artwork.process` (tek çözümleme → döndür, sRGB, metadata yok; `w320–w2048` × AVIF/WebP, büyütme yok; `og` 1200×630 duvar tonu + paspartu; thumbhash; median cut + k-means palet; `wallTint` `shared/color.ts` OKLCH), orijinal metadata'sız JPEG olarak private'a, yükleme silinir; okunamayan dosya anında `failed`, diğer hatalar 3 denemeden sonra. `artwork.move-assets`, `artwork.delete-assets`, `cleanup.orphan-uploads` (03:00 İstanbul; 24 saatlik yüklemeler ve takılı taslaklar). Kabul testi: 12 MP JPEG (EXIF+GPS) API akışından geçip 8 varyant + og public bucket'ta, hiçbirinde EXIF/ICC/XMP yok, `ready`. Bildirimler tablo gelene kadar log. 9 iş + 6 görsel + 4 palet + 5 renk + 2 pg-boss + 1 env testi. |
| 2026-11-17 | 4.4 | `seed/artworks.ts`: `pnpm db:seed` 55 eseri kullanıcı akışından geçirir (sanatçı adına taslak → presigned PUT → complete → `artwork.process`; işler seed sürecinde hemen çalışır, worker gerekmez; taslak girdisi API şemasıyla doğrulanır). Kaynak ve lisans `digitization.seed`'de; hazır eser atlanır, yarım kalan silinip yeniden yapılır; `publishedAt` son 60 güne deterministik yayılır. Lokal sonuç: 55/55 `ready` (46 public, 8 profile, 1 private), 482 public varyant, 55 private orijinal, ikinci çalıştırma hiçbir şey değiştirmedi (~4 dk). Ana sayfa ve portfolyonun dolu görünmesi sayfaları gelince (4.6, Faz 5) kontrol edilecek (kullanıcı kararı). Ek: `artworks.test.ts` rastgele soyadlı sanatçılara geçti (`onboarding.test.ts` ile deadlock), API test süre sınırı 20 sn. 3 seed testi. |
| 2026-11-18 | 4.5 | `/panel/eser-yukle` (`page.dev.tsx`): `DEV_WEB_UPLOAD=true` iken `next.config.ts` `pageExtensions`'a `dev.tsx` ekler, kapalıyken sayfa ve bileşeni (`components/dev/`) derlemeye hiç girmez; bayrak derlemede sabitlenir, paneldeki bağlantı yalnızca o zaman görünür. Akış telefonla aynı: tarayıcıda ölçü + sha256 → taslak → presigned PUT → complete → `ready` olana kadar yoklama, sonra önizleme. `public` için açık onay kutusu. CI: bayraksız derlemede rotanın ve bileşen izinin olmadığı denetleniyor; e2e derlemesi bayrakla, yeni senaryo yükleyip işlenmiş görseli görüyor (360/1440) ve sayfa axe taramasında. Yeni bağımlılık yok. |
| 2026-11-18 | 4.6 | API: `GET /profiles/:username` artık blok verisini (`portfolio`) ve paylaşım görselini (`ogImageUrl`, ilk eserin hazır `og` varyantı) döndürüyor; yeni `GET /profiles/:username/artworks` (sanatçının sırası, yalnızca hazır + private olmayan, opak imleçle sayfalı, profil gizliyse 404; sahip de ziyaretçinin gördüğünü görür). Web: `components/portfolio/blocks/registry.ts` Puck `Config` biçiminde (Hero üç yerleşim, Gallery salon/göz hizası/ızgara + künye stili, Featured, About, Text, Contact; Clubs kulüpler gelene kadar boş), metin blokları duvar renginde çizgili hücre satırında, gizli/boş bloklar atlanıyor; Paylaş düğmesi (Web Share, yoksa bağlantıyı kopyalar). SEO: başlık, açıklama, canonical, OpenGraph/Twitter, JSON-LD `Person` + `VisualArtwork`; 18 yaş altında `noindex` ve JSON-LD yok. Eserler 4.7'nin `/@ad/slug` adresine bağlı (o gelene kadar 404). 4 API + 3 tarayıcı senaryosu (eserli duvar dev upload ile, axe dahil); seed'in 8 portfolyosu tüm duvar ve asma düzenlerinde 360/1440 görüntüyle ve axe ile kontrol edildi. |
| 2026-11-18 | 4.7 | `/@ad/eser-slug` (`u/[username]/[slug]`): API'de `GET /profiles/:username/artworks/:slug` (slug'ın kısa kimliğiyle bulur, eski başlıklı bağlantı web'de 308 ile güncel adrese gider; görünürlük `GET /artworks/:id` ile aynı), detaya `ogImageUrl` ve `noindex` eklendi. Sayfa: eserin `wallTint` zemini (`WallSurface tint`, payne metin), Lightbox'lı büyük görüntü (80vh'e sığar, oran korunur), tam künye, açıklama, etiketler, beğeni (iyimser, kalp bir kez ölçeklenir; oturumsuz giriş bağlantısı, sahibe yalnızca sayı), paylaş, düz göz hizası "Sanatçının diğer eserleri" şeridi (§7.2 gereği kavissiz), portfolyodan ortak öğe geçişi; metadata, `og:image`, JSON-LD `VisualArtwork`. Keşfet'ten modal (intercepting route) Keşfet ile 5.4'e bırakıldı (kullanıcı kararı). Ek düzeltme: `buttonVariants` bağlantıda `cn` ile birleştirilmeden kenarlığı kaybediyordu. 4 API + 2 tarayıcı senaryosu (axe dahil). |
| 2026-11-18 | 4.8 | API: `GET /me/artworks` (sahibin tüm eserleri, işlenen/başarısız dahil), `GET/PUT /me/portfolio` (Featured yalnızca kendi eseri: `PORTFOLIO_ARTWORK_UNAVAILABLE`), `POST /me/delete` (kullanıcı adıyla onay, hesap anında gizli, 30 gün) ve `/me/delete/cancel` (`account.restore`: bekleyen hesabın tek yazma işlemi). Web: `/panel/eserler` (dnd-kit + WCAG 2.5.7 için yukarı/aşağı düğmeleri, yalnızca taşınan eserin `position`'ı gider; Sheet'te künye/görünürlük düzenleme, silme), `/panel/portfolyo` (duvar, asma, künye, blok göster/gizle/sırala; canlı önizleme `/onizleme/portfolyo?veri=` iframe'inde gerçek genişlikte ölçekli, yalnızca bu rota `frame-ancestors 'self'`), `/panel/profil` (bilgiler, bağlantılar, avatar, kullanıcı adı), `/panel/hesap` (şifre değiştirme; Google ile açılmış hesaba şifre belirleme bağlantısı; Google bağla/kaldır; silme isteği + panel bandı). Public sayfalar önbelleksiz render edildiği için kayıt bir sonraki istekte görünür; `cacheTag` + `/internal/revalidate` önbelleğin geleceği Faz 5'e kaldı. Kapak görseli yüklemesi, kapak hiçbir yerde gösterilmediği için eklenmedi. 514 birim/entegrasyon, 107 e2e testi.
| 2026-11-18 | 5.1 | `posts` tablosu (`0005_posts`; §5.9 indeksleri, `clubId`/`competitionId` FK'ları tablolarıyla 6.1/6.7'de, `authorId` `set null`). `post.view` kuralı: yalnızca yayında + vakti gelmiş + silinmemiş; editoryal yalnızca `public`; kulüp paylaşımı kulüp `active` ise, `members` aktif üye veya platform admini; görülemeyen 404. `GET /posts` (önce şu an sabitli, sonra yeni; `type`/`clubId`/`featured`; mikro saniyeyi koruyan opak imleç) ve `GET /posts/:slug` (`contentHtml`). Kulüpler gelene kadar kulüp paylaşımları hiçbir uçta dönmez (kullanıcı kararı). Seed: katalogdaki 3 editoryal (2 yayında, 1 zamanlanmış), sabit slug, kapak seed eserinden 1600×1000 WebP. Askıdaki/silinmeyi bekleyen yazarın künyesi `null`. 7 API + 5 yetki + 4 seed testi. |
| 2026-11-18 | 5.2 | `GET /home`: duvar seçimi saf fonksiyon (`home/selection.ts`; seçki ≤ 8 + son eserler ≤ 16, sanatçı başına 2, İstanbul gününü tohum alan karıştırma) önce testleriyle yazıldı; yeni sanatçılar (ilk public eseri ≤ 14 gün, 2 eser), manşet (son seçilen, yoksa en yeni) + 4 yazı; kulüp paylaşımları 6.1'e kadar `[]`, açık yarışmalar 6.7'de eklenecek. Süreç içi 60 sn önbellek (gün değişince yenilenir, eşzamanlı istek tek derleme, hata tutulmaz) + `Cache-Control: public, max-age=60`. `toSummaries` ortak eser özeti yardımcısı oldu. Seed: katalogda 8 sanatçıdan 8 `featured` eser, editör seçimi olarak son 30 güne yazılıyor. Lokal: 24 eser, önbellekten 3 ms. Not: lokal DB'deki e2e kullanıcılarının (`denizak…`) public eserleri duvara giriyor; 5.3 ekran görüntülerinden önce temizlenmeli. 7 seçim + 10 uç/önbellek + 2 seed testi. |
| 2026-11-18 | 5.3 | Ana sayfa: Prusya duvarı (`SalonWall`, ilk 6 eser öncelikli), dokununca künye (Radix Popover, "Esere git"), magazin manşet + liste, kulüplerden (6.1'e kadar boş, gizli), yeni sanatçılar (`LineHang` kavisli; seed'de son 14 günde ilk eserini açan sanatçı olmadığından görünmüyor), açık yarışmalar 6.7'de. Asılma anı: Motion kurulu değildi, yay `@tuval/tokens`'ta CSS `linear()`'a çevrildi (`--ease-hang`, 816 ms); oturumda bir kez (`sessionStorage`), reduced-motion'da hiç; hidrasyondan önce satır içi betikle karar. Bölüm başlıklarında cetvel çizgisi çizilir. Önbellek: Cache Components denendi, istek anındaki 404'leri `200 + noindex`'e çevirdiği ve gizli sayfaları DOM'da tuttuğu için kapatıldı; ana sayfa verisi etiketli `fetch` (`home`, 60 sn) — `ARCHITECTURE §8.8`. Lokal prod LCP ≈ 0,5–0,6 sn (1440/360). 4 token + 4 home e2e testi; 105 e2e geçti. |
| 2026-11-19 | 5.4 | `GET /artworks` (public galeri: `medium`/`tag`/`sort=recent|popular|featured`, sıralamaya göre mikro saniyeyi koruyan opak imleç, başka sıralamanın imleci baştan başlatır, `Cache-Control: public, max-age=60`); galeri koşulu ana sayfayla ortak (`artworks/public-works.ts`), yeni migration yok (§5.9 indeksleri yeterli). `/kesfet`: gesso duvar, filtreler Türkçe URL parametrelerinde (`teknik`, `etiket`, `sirala`, `gorunum`), sıralama sekme-link, teknik Select, etiket yalnızca linkle gelir (eser detayındaki etiketler bağlandı) ve çipiyle kaldırılır; salon/ızgara geçişi. Sonsuz kaydırma: sonraki sayfa server action ile sunucuda asılı gelir (salon satırları sunucuda kalır), IntersectionObserver + betiksiz `?devam=` linki, ekran okuyucuya duyuru. Etiketli `fetch` (`gallery`, 60 sn). 7 API + 2 şema + 5 explore e2e testi, a11y listesine 2 sayfa; 119 e2e geçti. |
| 2026-11-19 | 5.5 | `/magazin`: poster başlık, 3 manşet kapağı (önce seçki, yoksa en yeni) md+ ve hareket açıkken başlığın alt kısmına biner ve ilk ekran boyunca %30 daha hızlı yükselir (GSAP ScrollTrigger scrub, sitenin tek paralaksı); mobilde/reduced-motion'da başlığın altında yatay şerit. Tür sekmeleri `?tur=` (Tümü, Duyuru, Haber, Etkinlik, Sonuçlar; yarışma yazıları Tümü'de), çizgili satırlar (mono tarih + rozet, kapak, başlık, 2 satır özet, kaynak · Oku), `LoadMore` genelleştirildi (Keşfet ile ortak, `?devam=`), Lenis açık. `/magazin/[slug]`: Newsreader manşet, künye (kulüp logosu + ad + tarih; editoryalde "Tuval editörü · Ad"), tam genişlik kapak, etkinlikte büyük tarih + yer, Newsreader gövde (`.post-body`), eser gömmeleri künyeli ve kırpılmadan, Paylaş, OG `article` + JSON-LD `Article`/`NewsArticle`. API: gömme biçimi (`shared/post/embeds.ts`) ve `GET /posts/:slug` → `artworks` (yalnızca şu an public olanlar). Seed: gömmeli seçki yazısı + etkinlik editoryali (12 paylaşım). Kulüp künyesi kod yolu hazır ama kulüp paylaşımları 6.1'e kadar dönmediği için ekranda görülmedi. 5 shared + 1 API + 3 seed testi, 8 magazin e2e + 2 a11y; 137 e2e geçti. |
| 2026-11-19 | 5.6 | `0006_search`: `profiles.search_text` trigram GIN indeksi. API: `GET /search?q=` (özet: ilk 6 sanatçı, 12 eser, 6 kulüp + toplamlar) ve `/search/{artists,artworks,clubs}` (ofset imleçli sayfalar); sorgu `normalize` ile katlanır (İZMİR = izmir, ç = c), `ILIKE` + `word_similarity`, eserlerde sonra beğeni. Sanatçı: portfolyo yayında + aktif + reşit değil (kullanıcı kararı); eser: public galeri kuralı; kulüpler 6.1'e kadar boş (sekme boş durumla gösteriliyor, kullanıcı kararı). `/ara`: betiksiz çalışan GET formu, sayılı sekmeler (`?tur=`), sanatçılar envanter fişi, eserler ızgara, `LoadMore`, `noindex`. Hızlı arama: header'daki Ara linki (betiksiz `/ara`) ve her sayfada `⌘K`/`Ctrl K` diyaloğu açar; 250 ms bekleyip arar, 5 sanatçı + 5 eser + tüm sonuçlar, combobox/listbox (`aria-activedescendant`, oklar, Enter, Esc ile odak tetikleyiciye döner). Yeni bağımlılık yok (`cmdk` yerine Radix Dialog). IP bazlı rate-limit yok → Faz 10 güvenlik maddesi. 4 shared + 5 API + 7 arama e2e + 3 a11y; 157 e2e geçti. |
| 2026-11-19 | 5.7 | Web `POST /internal/revalidate` (Bearer `REVALIDATE_SECRET`, sabit süreli karşılaştırma; anahtar yoksa 404, yanlışsa 401, bilinmeyen etiket 400; `revalidateTag(tag, { expire: 0 })` — gizlenen eser bir ziyaret daha görünmesin). Etiketler ve şema `shared/cache-tags.ts`; arama sonuçlarına `search` etiketi eklendi. API `lib/revalidate.ts`: üç olay (`artwork`, `portfolio`, `artist`) → etiket (saf, testli); aynı turdaki etiketler tek POST, 3 sn zaman aşımı, hata yalnızca `warn`; eser hazır/düzenleme/silme, sıralama, portfolyo, profil, avatar, kullanıcı adı, karşılama, silme isteği/iptali bağlandı; beğeniler bilerek hariç. `home` etiketi API'nin süreç içi ana sayfa önbelleğini de boşaltıyor. CI anahtarı üretip e2e'ye veriyor. E2e: yüklenen public eser gizlenince arama ve Keşfet'ten 60 sn beklemeden düşüyor (bildirim kapalıyken aynı test düşüyor). 6 shared + 10 API + 3 e2e testi; 172 e2e geçti (bir kez yük altında düşen "signed-in pages" a11y testi tekrarda üretilemedi). **Faz 5 kabulü:** seed'le ana sayfa 1440/360'ta tasarıma uygun, taşma yok (lokal DB'de e2e test kullanıcılarının yüklediği public eserler de duvara giriyor; seed sorunu değil); lokal prod LCP 1440'ta 844 ms, 360'ta 616 ms (< 2.5 s); reduced-motion'da asılma yok (`data-hang` yok, e2e). |
| 2026-11-20 | 6.1 | Önce §6 matrisi: `permissions.ts`'e tüm satırlar (kulüp görme/üye listesi/üyelere özel paylaşım, galeri, taslak/yayın/gizleme, yarışma yönetimi ve katılım, davet, üye yönetimi — admin yalnızca kendi rolünün altını, owner yalnızca devirle —, ayarlar/silme/devir/ayrılma, moderasyon, editoryal, seçki); `permissions-matrix.test.ts` her hücreyi 8 sütunda tek tek dener (290 hücre + kenar kuralları). `0007_clubs`: `clubs`, `club_members`, tek owner kısmi tekil indeksi, `clubs.search_text` trigram, dizin indeksi, `posts.club_id` FK; şehir filtresi için `cityKey` (`normalize`). API `modules/clubs/`: `GET/POST /clubs` (dizin: ada göre, metin/şehir/okul türü, imleçli; oluşturma `CLUB_REQUIRES_APPROVAL` ile `pending`, e-posta doğrulaması `EMAIL_NOT_VERIFIED`, saatte 5), `GET/PATCH/DELETE /clubs/:slug` (slug sabit, soft delete yalnızca owner), `GET /members` (owner önce, e-postasız), `transfer-ownership` (kilitli tek transaction, eski owner admin kalır; `CLUB_TRANSFER_TARGET_INVALID`), `leave` (owner için `CLUB_OWNER_MUST_TRANSFER`). Private/pending/askıdaki kulüp yalnızca üyelere ve platform adminine; diğerlerine 404. Bağlananlar: `post.view` kulüp durumu + üyelik (private kulübün paylaşımları yalnızca üyelere), magazin akışı ve künyede kulüp, ana sayfa "Kulüplerden" (3), `/search` kulüpler, `/me` kulüpler, yeni `club` olayı (`club:{slug}`, `clubs`). Web'de değişiklik yok: aramadaki kulüp sonuçları ve sayfalar 6.2'de (o zamana dek sekme "yakında" metnini gösteriyor). 1 shared + 37 API testi (matris hariç); API 618 test geçti. Yük altında bir kez düşen `onboarding.test.ts` (sabit "Deniz Kaya" adı paralel dosyalarla çakışabiliyor) tekrarlarda geçti; eski sorun. |
| 2026-11-20 | 6.2 | API: `POST /clubs/:slug/media/{upload-url,complete}` (admin/owner; `uploads/{userId}/club-{logo,cover}`, logo 512² ve kapak 1920×640 WebP, EXIF silinir, eskisi silinir, `club` olayı), `GET /clubs/:slug/posts` (sayfa numaralı 11'lik; üyeler ve platform admini `members` paylaşımlarını da görür, private kulüp yalnızca üyelerine). `PostSummary`'ye `visibility` eklendi. Seed: `seedClubs` (4 kurgusal kulüp, üyeler rolleriyle, kapak katalog eserinden) paylaşımlardan önce çalışır; kulüp paylaşımları artık yazılıyor (`later` → `noClub`). Web: `/kulupler` (poster başlık, betiksiz GET filtre formu: ad/okul, şehir, okul türü; çizgili ızgara, `LoadMore`, filtreliyken `noindex`), `/kulupler/yeni` (korumalı; doğrulanmamış e-postaya yeniden gönderme), `/kulupler/[slug]` (kapak, logo/baş harfler, durum rozetleri ve onay/askı notu, katılım politikası metin olarak — buton 6.3/6.4'te; Hakkında hücreleri; sekmeler `?sekme=`: Paylaşımlar FYLLA ızgarası 2+3'lü, Önceki/Sonraki; Galeri ve Yarışmalar boş durum; Üyeler envanter fişi + rol, üye olmayana açıklama), `/kulupler/[slug]/yonetim/ayarlar` (logo/kapak yükleyici + bilgi formu; yetkisiz 404). Aramada kulüp sonuçları gösteriliyor. Üyelere özel paylaşımın detayı oturumla, önbelleksiz okunuyor ve `noindex`. CI e2e'de `CLUB_REQUIRES_APPROVAL=false` (onay 6.9'da test edilecek); e2e her iki ayarda da doğru davranışı denetliyor. 8 API (medya, sekme görünürlüğü, sayfalama) + 1 seed + 4 kulüp e2e testi; API 626 test, 166 e2e geçti (yük altında bir kez düşen `art.spec` lightbox testi tekrarlarda geçti). |
| 2026-11-20 | 6.3 | `0008_club_invites`: `club_invites` (token 128-bit base62, düz saklanır; etiket, rol `member`/`editor`, 1/7/30 gün ya da süresiz, limit 1–1000, iptal), `club_members.invite_id` FK, `audit_logs`. API `modules/invites/`: `GET/POST /clubs/:slug/invites`, `DELETE /clubs/:slug/invites/:id` (admin/owner; iptal tekrarında ilk tarih kalır), `GET /invites/:token` (public önizleme, private/pending kulüp de; askıdaki/silinmiş 404; token yanıtta yok), `POST /invites/:token/accept` (giriş + kullanıcı başına 10/dk; davet sonra kulüp `FOR UPDATE`, üyelik + `useCount` + `memberCount` + audit log tek transaction'da; 410 `CLUB_INVITE_{REVOKED,EXPIRED,EXHAUSTED}`, 409 `CLUB_ALREADY_MEMBER`, 403 `CLUB_MEMBER_BANNED`; davet sahibine bildirim 6.8'e dek log). Yeni matris eylemi `club.join` (+3 hücre). Eşzamanlılık testleri gerçek bağlantılarla: limit 1'e aynı anda iki kabul → biri `EXHAUSTED`; aynı kişi iki kez → tek üyelik; limit 3'e altı kişi → tam üç; kilit kaldırılınca testlerin düştüğü doğrulandı. Web: `/kulupler/[slug]/yonetim/davetler` (form, çizgili liste, kopyala, sunucuda SVG QR — `qrcode@1.5.4` —, yerinde onaylı iptal), `/davet/[token]` (önizleme, durum açıklaması, giriş/kayıt `?sonra=` ile döner, "Kulübe katıl"; `noindex`, `no-store`, `Referrer-Policy: no-referrer`). `?sonra=` artık kayıt → e-posta doğrulama → hoş geldin zincirinde taşınıyor (Google yeni hesabı da). 13 API + 3 matris + 3 e2e testi; API 655, e2e (production build) 183 geçti. Dev sunucuyla paralel tam koşuda bazı istemci gezinme testleri (explore/session) aralıklı düşüyor, tek başına ve production build'de geçiyor. |
| 2026-11-20 | 6.4 | `0009_club_join_requests` (bekleyen istek başına kısmi tekil indeks). API `modules/members/`: `POST /clubs/:slug/join-requests` (`open` → anında üye, `request` → bekleyen istek, `invite_only` → `CLUB_JOIN_INVITE_ONLY`; banlı/üye/bekleyen için 403/409; saatte 10), `DELETE …/join-requests/mine`, `GET …/join-requests` ve `PATCH …/:id` (yeni `club.requests.review`: admin/owner), `PATCH/DELETE /clubs/:slug/members/:userId` (rol; çıkar; `?ban=true`; banlıda banı kaldır), `GET /members?status=banned`. Her değişiklik kulüp kilitli tek transaction'da, `memberCount` ve audit log ile; beklenen rol/durum değiştiyse `CONFLICT`. `ClubDetail.viewer.joinRequest`. Eşzamanlılık testi (3 yönetici aynı isteği aynı anda onaylar, 5 tur → her turda tek onay; kilit kaldırılınca düştüğü doğrulandı). Web: kulüp başlığında politika ve duruma göre "Kulübe katıl" / "Katılma isteği gönder" (notlu) / "İsteği geri çek" / "Kulüpten ayrıl" (onaylı) / ziyaretçiye giriş bağlantısı; `/kulupler/[slug]/yonetim/uyeler` (bekleyen istekler, üye listesi rol seçimi + çıkar + engelle, engellenenler), menüde bekleyen istek sayısı. Profil testleri tablo genelini sayıyordu; gerçek bağlantılı eşzamanlılık testlerinin commit'li satırlarıyla çakışmasın diye kendi kullanıcılarına daraltıldı. 11 API + 4 matris + 2 e2e (×2 proje) testi; API 674, e2e (production build, onay kapalı) 187 geçti. Bilinen eski aralıklı hata: `onboarding.test` ile `service.test` sabit adlarla paralelde deadlock'a düşebiliyor. |
| 2026-11-20 | 6.5 | `0010_posts_scheduled` (zamanlanmış tarama için kısmi indeks). Shared: `postContentSchema` (editörün düğüm/işaret beyaz listesi, güvenli bağlantı, derinlik/boyut/görsel sınırları), yazma şemaları, `POST_INCOMPLETE`/`POST_SCHEDULE_INVALID`/`POST_CONTENT_INVALID`. API: `POST /clubs/:slug/posts`, `GET /clubs/:slug/posts/manage`, `GET /posts/:id/edit`, `PATCH`/`DELETE /posts/:id` (`expectedUpdatedAt` → 409), `/publish`, `/schedule`, `/unpublish`, `/pin` (7/30 gün), kapak/içerik görseli yükleme (`posts/{postId}/`, WebP, EXIF silinir); kendi renderer'ımız + `sanitize-html@2.18.2` (yalnızca paylaşımın kendi görselleri); `post.publish` (`startAfter`) + her dakika `posts.sweep-scheduled`, tek `UPDATE` ile çift çalışmaya dayanıklı; yeni `post` tazeleme olayı. Web: Tiptap `3.32.3` editör (araç çubuğu, bağlantı formu, alt metin zorunlu görsel, yapıştırılan görsel atılır), 5 sn otomatik kayıt + `keepalive` + tek yazma kuyruğu (`lib/post-saver.ts`), kapak, etkinlik alanları (İstanbul saati), görünürlük, yayın paneli; liste ve önizleme sayfaları; yönetime editörler de giriyor (yalnızca Paylaşımlar). Metinden çıkarılan içerik görsellerinin temizliği sonraya bırakıldı. 12 API + 5 renderer + 4 içerik şeması + 1 tazeleme testi, 2 e2e (×2 proje); API 692, e2e (production build, onay kapalı, tazeleme sırrı açık) 191 geçti. |
| 2026-11-20 | 6.6 | `0011_club_artworks` (`PK(clubId, artworkId)`, `addedBy`, `status` hep `approved`, `addedAt`). API `modules/club-artworks/`: `GET /clubs/:slug/artworks` (24'lük sayfalar, kulübü gören herkes; eser başkalarına görünür olmalı ve sanatçı aktif üye olmalı — ayrılan/banlanan üyenin satırı silinmez, okumada düşer), `GET …/artworks/candidates`, `POST …/artworks` (yalnızca kendi `ready` ve `profile`/`public` eseri; `CLUB_ARTWORK_NOT_ELIGIBLE`, üye başına 200 `CLUB_ARTWORK_LIMIT`), `DELETE …/artworks/:artworkId` (sanatçı her zaman; başkasınınkini yeni `club.gallery.moderate`: admin/owner). Eserin görünürlüğü değişince/silinince bulunduğu kulüplerin `club:{slug}` etiketi tazeleniyor. Web: Galeri sekmesi ızgara asmayla (künyeli, Önceki/Sonraki; sayfalama Paylaşımlar ile ortak bileşen), üyeye "Eserlerini ekle" diyaloğu (tek dokunuşla ekle/çıkar), çıkarılabilen eserde "Galeriden çıkar"; `GridHang`'e `actions`. 7 API + 2 matris + 1 e2e (×2 proje) testi; API 707, e2e (production build) 193 geçti. |
| 2026-11-21 | 6.7 | `0012_competitions` (`competitions`, `competition_entries` + `shortlistedAt`, `posts.competitionId` FK). API `modules/competitions/`: taslak → sihirbaz `PATCH` (`expectedUpdatedAt`; yayından sonra koşullar/jüri sabit, son tarih yalnızca ileri: `COMPETITION_LOCKED`) → yayınla (aynı transaction'da `competition` paylaşımı, duyuru yarışmayı izler) / iptal; katılım kilitli satırda (kendi `ready`, gizli olmayan, izinli teknikte eser; kişi başı sınır, eşzamanlılık testiyle), geri çekme, jüri işaretleri (kısa liste, diskalifiye, sıra/ödül), sonuç → `results` paylaşımı + eser sayfasında rozet (`awards`); faz tarihten türetiliyor (`competitionPhase`), `competitions.sweep-deadlines` dakikalık; katılımı süren eser silinemez (`ARTWORK_IN_COMPETITION`); `/home` açık yarışmalar; `competitions` önbellek etiketi; seed iki katalog yarışmasını yazıyor. Web: `/yarismalar` (çizgili 3 sütun, büyük tarih, "Son günler"), `/yarismalar/[slug]` (geri sayım, katılım diyaloğu, geri çek, katılımlar/kazananlar), yönetimde Yarışmalar (liste, 4 adımlı sihirbaz + kapak, jüri ekranı + büyük görüntüleme), kulüp sekmesi, ana sayfa bölümü, magazinde "Yarışmaya git"; yönetim menüsü 360 px'te taşıyordu, düzeltildi. 10 API + 3 içerik + 1 seed + 4 shared testi; API 722, e2e (production build) 195 geçti. |
| 2026-11-21 | 6.8 | `0013_notifications` (+ `competitions.reminderSentAt`). API `modules/notifications/`: `GET /notifications` (UUIDv7 imleç, `unreadCount`), `POST /notifications/read` (`ids` ya da `all`), `/me` gerçek okunmamış sayısı. Üreticiler (`notify.ts`, hata yalnızca log): paylaşımın **ilk** yayını → kulübün aktif üyeleri (yazar hariç; zamanlanmış yayın ilk/yeniden yayını iki ayrı `UPDATE` ile ayırıyor), yarışma duyurusu da; katılma isteği → admin/owner (yeni `club.join_requested`); davet kabulü → davetin sahibi; eser işlendi/işlenemedi → sahibi; son tarihe 24 saat kala bir kez hatırlatma (katılımcılar + katılabilecek üyeler, jüri/yöneticiler hariç); sonuçlar → katılımcılar, kazananlara ödülüyle. Web: header'da zil + sayı, `/panel/bildirimler` (ikon, cümle, göreli zaman, eski sayfalar; açılınca okundu, zil anında sıfırlanıyor), panel menüsünde Bildirimler. 8 API + 1 e2e (×2 proje) testi; API 730, e2e (production build) 197 geçti. |
| 2026-11-21 | 6.9 | `0014_reports` (açık şikâyet kişi+hedef başına tek). API: `POST /reports` (yeni `report.create`; hedef sayfanın bildiği adla, göremediği 404, kendi içeriği `REPORT_OWN_TARGET`, saatte 10) ve `modules/admin/` `/admin/*`: özet, şikâyet kuyruğu (hedefin bugünkü hâliyle) + yanıt (`report.resolved` bildirimi), içerik kaldırma (soft delete; eser dosyaları işle, yarışmadaki de), seçki (`content.feature`, editör de), kulüp onay/doğrulama/askı (`CLUB_STATUS_CONFLICT`), kullanıcı askısı (admin korunur), audit log listesi; her adım aynı transaction'da audit log'a. İlk admin için `admin:role` CLI'ı (aktörsüz audit satırı). Web: `/admin` (Özet, Şikâyetler, Kulüpler, Kullanıcılar, Seçki, Kayıtlar; editöre yalnızca Seçki), eser/paylaşım/portfolyo/kulüp sayfalarında "Şikâyet et" diyaloğu, eser ve paylaşımda "Seçkiye al", kullanıcı menüsünde "Yönetim paneli". E2E artık onay açıkken koşuyor (CI dahil): kulüp kuran testler `makeLiveClub` ile admin onayından geçiyor. 11 API + 1 matris testi, `admin.spec` ve faz kabul testi `phase6.spec` (×2 proje); API 749, e2e (production build, onay açık) 201 geçti. |
| 2026-11-21 | 7.1 | `0015_upload_sessions` (+ `artworks.uploadSessionId` FK). API `modules/upload-sessions/`: `POST /upload-sessions` (256-bit base64url token yalnızca `qrUrl`'de, DB'de SHA-256; 10 dk; kişi başı 3 açık oturum, kişinin satırı kilitli, dördüncüsü en eskisini iptal eder), `GET /:id` (sahibine; süresi geçen açık oturum `expired` okunur), `POST /claim` (`FOR UPDATE`; başka hesap `UPLOAD_SESSION_ACCOUNT_MISMATCH`, geçmiş/iptal `UPLOAD_SESSION_EXPIRED`, ikinci claim `UPLOAD_SESSION_CLAIMED`; claim 30 dk verir), `POST /:id/complete` (oturumun eserleriyle), `DELETE /:id`; `POST /artworks/drafts` `uploadSessionId` ile eseri aynı transaction'da oturuma ekliyor; `cleanup.expired-sessions` 5 dakikada bir; yeni `upload.session` yetkisi. 9 API + 1 matris testi (eşzamanlı iki claim'den biri geçer; kilit kaldırılınca düştüğü doğrulandı); API 766 geçti. |
| 2026-11-21 | 7.2 | `components/upload/add-artwork-dialog.tsx`: kök layout'ta tek diyalog (`AddArtworkProvider`), düğmeler yalnızca açar (sayfa `router.refresh()` ile yenilenince boş durumdaki düğme kaybolsa da diyalog kalır). Açılınca `POST /upload-sessions`, QR SVG tarayıcıda (`qrcode` ilk açılışta yüklenir), sıralı 3 adım, geri sayım (`role=timer`), 2 sn polling (gizli sekmede bekler, bitince durur) → bekleniyor / bağlandı / n eser işleniyor / n eser hazır (`role=status`) + oturumun eser listesi; hazır olan her yeni eserde sayfa yenilenir. Kapatınca claim edilmemiş oturum `DELETE` (keepalive). Mobil tarayıcıda (UA + `pointer: coarse`) QR yerine "Uygulamada aç" (aynı link). Yerleri: header (dar ekranda ikon), `/panel`, `/panel/eserler` (+ boş durum eylemi), portfolyo boş duvarı ve sahibine sticky "Sayfayı düzenle" + "Eser ekle". e2e `add-artwork.spec.ts`: test telefon gibi claim + draft + PUT + complete yapar, diyalog "1 eser hazır" gösterir, eser listede belirir; iptal ve mobil emülasyon testleri; axe temiz. |
| 2026-11-21 | 7.3 | `/m/yukle/[token]`: token yalnızca biçimce doğrulanır (bozuksa 404), API'ye gönderilmez; `noindex` + `Referrer-Policy: no-referrer` (`/m/*`). Telefonda (sunucu UA tahmini, tarayıcıda `DeviceSwitch` ile düzeltilir: iPadOS) açıklama, "Uygulamada aç" (`BRAND.appScheme` → `tuval://m/yukle/<token>`) ve indirme notu; masaüstünde "Bu kodu telefonunla okut" + Eserlerime git. Ortak `AppDownload` (mağaza bağlantıları gelene dek geliştirme notu) ile yeni `/uygulama` sayfası (footer ve diyalogdaki kırık bağlantı kapandı). e2e `upload-fallback.spec.ts`: masaüstü, Pixel 7, 404, başlıklar, axe. |
| 2026-11-21 | 7.4 | `@tuval/shared` `app-links.ts` (`APP_LINK_PATHS` = `/m/yukle/*`, `/davet/*`, `/@*`; `parseAppLinkEnv` Zod ile biçim denetimi, Android paket + parmak izi birlikte; `appleAppSiteAssociation` `components` + `webcredentials`; `assetLinks` `handle_all_urls` + `get_login_creds`; 6 test). Web route handler'ları `/.well-known/apple-app-site-association` ve `/assetlinks.json`: env her istekte okunur (`connection()`), boşsa 404, bozuksa 500 + log, `application/json`, yönlendirme yok, 1 sa önbellek. Yeni env `IOS_APP_IDS`, `ANDROID_APP_PACKAGE`, `ANDROID_CERT_FINGERPRINTS` (`.env.example`, ARCHITECTURE §13); CI e2e sahte kimliklerle `well-known.spec.ts`'i dolu yoldan koşar. |
| 2026-11-21 | 7.5 | API `upload-sessions/contract.test.ts`: test bir yanda web, öbür yanda telefon olarak akışı sırayla yürütür (oturum aç → oturumsuz telefon 401, başka hesap 403 → aynı hesap claim, ikinci claim 409 → 2 eser draft + presigned PUT (imzalı tip/boyut denetlenir) + complete → `processArtwork` → oturumda 2 `ready` → oturum kapanır, sonra draft 409 → ziyaretçi portfolyoda 2 eseri görür); her yanıt `@tuval/shared` şemasıyla okunur ve şemanın bilmediği alan taşımaz. Telefon adımları `e2e/phone.ts`'te ortak; faz kabulü `e2e/phase7.spec.ts`: portfolyodan açılan diyalog canlı olarak "2 eser hazır" gösterir, eserler sahibinin ve ziyaretçinin duvarında. API 767 geçti. |
| 2026-11-21 | 8.1 | `apps/mobile`: Expo SDK 58 (RN 0.88), Expo Router (`src/app`), `expo-dev-client`, şema `tuval://`, Android `app.tuval.dev`; NativeWind v5 hâlâ RC olduğundan `StyleSheet` + `@tuval/tokens` teması; üç font `expo-font` plugin'iyle gömülü; yer tutucu ikon/splash (payne + T). pnpm izole kurulum ve Expo'nun otomatik monorepo Metro ayarı yeterli oldu (hoisted gerekmedi). Geçici ekran tipli `hc<AppType>` ile `/health`'i sorar; API adresi dev sunucusunun LAN IP'sinden çıkar (`EXPO_PUBLIC_API_URL` ile değişir). Development build EAS'ta (`eas.json` `development`, pnpm 12/Node 24 sabit, proje `@devrim16/tuval`); Android telefonda kuruldu, LAN üzerinden "API bağlı" görüldü. Kurulum adımları `apps/mobile/README.md`. |
