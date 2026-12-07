# Mimari

Bu doküman "nasıl çalışacak" sorusunun tek kaynağıdır. ROADMAP'teki görevler buradaki bölümlere (`§`) atıf yapar. Bir karar değişirse önce burası güncellenir.

---

## §1 Genel bakış

```mermaid
flowchart LR
  subgraph Clients
    W[Web · Next.js 16]
    M[Mobil · Expo]
  end
  subgraph Backend
    A[API · Hono + Better Auth]
    J[pg-boss worker · sharp]
    D[Digitizer · FastAPI + OpenCV]
  end
  P[(PostgreSQL)]
  S[(Object storage · R2 / RustFS)]

  W -- "/api/* (aynı origin, rewrite)" --> A
  M -- "HTTPS + Bearer/Cookie (Better Auth Expo)" --> A
  A --> P
  J --> P
  A -- "presigned URL üretir" --> S
  M -- "PUT (presigned)" --> S
  J -- "varyant üretir" --> S
  A -- "iş kuyruğu" --> J
  J -- "dijitalleştirme isteği (Faz 9)" --> D
  D -- "presigned GET/PUT" --> S
  W -- "görseller (CDN)" --> S
```

İlkeler:
- **Tek backend, iki istemci.** Web ve mobil aynı REST API'yi, aynı Zod şemalarını, aynı tipli istemciyi kullanır.
- **Dosyalar API'den geçmez.** İstemci depolamaya doğrudan yükler; API yalnızca izin verir ve doğrular.
- **Ağır işler kuyrukta.** Görsel türevleri, zamanlanmış yayınlar, temizlik işleri pg-boss ile (Postgres üzerinde, Redis gerekmez).
- **Çalışma ortamından bağımsız.** API bir Docker imajı olarak her yerde çalışır; barındırma sağlayıcısı değişirse kod değişmez.

---

## §2 Neden bu yığın

| Karar | Seçim | Neden | Değerlendirilen alternatif |
|---|---|---|---|
| Dil | TypeScript her yerde (+ Python yalnızca dijitalleştirme) | Web, mobil, API arasında tip ve şema paylaşımı | — |
| Web | Next.js 16 App Router | SEO (portfolyo ve magazin sayfaları aranabilir olmalı), RSC, önbellek, OG görselleri | Vite SPA: SEO zayıf |
| Mobil | Expo + Expo Router | Tek kod tabanı Android/iOS, dosya tabanlı rota (deep link'ler doğal), EAS ile bulutta derleme | Flutter: web ile kod paylaşımı yok |
| API | Hono + zod-openapi | Hafif, hızlı, tipli RPC istemcisi (`hc`) web ve mobile otomatik tip verir, OpenAPI dokümanı bedava | NestJS: daha ağır, tip paylaşımı daha zahmetli |
| DB | PostgreSQL + Drizzle | Veri ilişkisel (kullanıcı–kulüp–üyelik–yarışma–katılım). Drizzle SQL'e yakın, migration'lar okunur | MongoDB (MERN): ilişkiler ve kısıtlar zayıf kalır |
| Auth | Better Auth | Kendi DB'nde, ücretsiz, Google + e-posta/şifre, Expo entegrasyonu, ID-token ile native Google girişi | Supabase Auth / Clerk: dışa bağımlılık, limitler |
| Depolama | Cloudflare R2 (prod), RustFS (lokal) | S3 uyumlu, çıkış (egress) ücreti yok — görsel ağırlıklı site için kritik | Supabase Storage: ücretsiz kota küçük |
| Kuyruk | pg-boss | Postgres'i kullanır, ek servis yok, zamanlanmış iş desteği | BullMQ: Redis gerekir |
| Stil | Tailwind v4 + shadcn/ui | Bileşen kodu senin reponda, tamamen özelleştirilebilir | Hazır UI kitleri: "şablon" görünümü |
| Animasyon | Motion + GSAP + Lenis + View Transitions | Hepsi ücretsiz; GSAP tüm eklentileriyle ücretsiz oldu | — |

---

## §3 Ücretsiz servisler ve gerçek maliyetler

| İhtiyaç | Geliştirme | Yayın (ücretsiz başlangıç) | Not |
|---|---|---|---|
| PostgreSQL | Docker | **Neon Free**: proje başına 1 GB depolama, 100 CU-saat/ay, 5 dk boşta kalınca uykuya geçer | Kredi kartı gerekmez |
| Görsel depolama | RustFS (Docker) | **Cloudflare R2 Free**: 10 GB/ay depolama, 1M yazma + 10M okuma işlemi/ay, çıkış ücretsiz | 10 GB ≈ binlerce eser (varyantlar dahil). Prod'da R2'yi özel domain arkasına al (r2.dev adresi üretim için değil) |
| Web barındırma | `next dev` | **Vercel Hobby** veya Cloudflare (OpenNext) | Vercel Hobby kişisel/ticari olmayan kullanım içindir; para kazanmaya başlarsan taşı/yükselt |
| API barındırma | `tsx watch` | **Render Free** (demo için) | Ücretsiz servis 15 dk trafik almazsa uyur, ilk istek ~1 dk bekler. Gerçek kullanıcı gelince: öğrenci kredileri (GitHub Student Developer Pack), Oracle Cloud Always Free VM veya aylık birkaç dolarlık VPS. API Docker imajı olduğu için taşıma kolay |
| E-posta | Mailpit (Docker) | Resend Free | Doğrulama ve şifre sıfırlama e-postaları |
| Mobil derleme | Lokal (Android) | EAS Build Free | Aylık sınırlı ücretsiz bulut derleme |
| Push bildirim | — | Expo Push (ücretsiz) | |
| Hata takibi | — | Sentry Free | web + api + mobil |
| CI | — | GitHub Actions | Public repo'da sınırsız, private'ta aylık dakika kotası |

**Ücretsiz olmayanlar (dürüst liste):**
- **Alan adı:** yıllık ücret. Deep link'ler (Universal/App Links) ve R2 özel domain için gerekli. Başlangıçta `*.vercel.app` ile idare edilir.
- **Google Play geliştirici hesabı:** tek seferlik 25 $ (Play Store'a yüklemek için).
- **Apple Developer Program:** yıllık 99 $ (App Store ve TestFlight için). Mac olmadan iOS geliştirme EAS bulut derlemesiyle yapılır ama cihaza kurmak için bu hesap gerekir → **Android-first** geliştir, iOS'u yayına yakın ekle.
- Kullanım büyüyünce DB/API için aylık küçük bir ücret kaçınılmaz olur.

---

## §4 Monorepo klasör yapısı

```
tuval/
├─ CLAUDE.md
├─ docs/                        # bu kit
├─ .claude/commands/            # /siradaki-gorev, /gozden-gecir
├─ docker-compose.yml           # postgres, rustfs (+bucket init), mailpit
├─ docker/storage/              # bucket kurulum betiği, public okuma politikası, CORS
├─ load/                        # k6 yük testi (canlı etkinlik, 11.7): senaryo + SSE eklentili k6 imajı; docs/YUK-TESTI.md
├─ turbo.json
├─ pnpm-workspace.yaml
├─ .env.example
├─ .github/workflows/ci.yml
├─ apps/
│  ├─ web/
│  │  ├─ app/
│  │  │  ├─ (site)/             # header/footer'lı public sayfalar
│  │  │  │  ├─ page.tsx         # ana sayfa: duvar + magazin
│  │  │  │  ├─ kesfet/
│  │  │  │  ├─ magazin/[slug]/
│  │  │  │  ├─ yarismalar/[slug]/
│  │  │  │  ├─ kulupler/[slug]/
│  │  │  │  ├─ u/[username]/    # /@username buraya rewrite edilir
│  │  │  │  │  └─ [artwork]/
│  │  │  │  ├─ davet/[token]/
│  │  │  │  ├─ ara/
│  │  │  │  └─ (yasal)/kvkk, gizlilik, kullanim-sartlari, cerezler
│  │  │  ├─ (auth)/giris, kayit, sifre-sifirla, eposta-dogrula, hosgeldin
│  │  │  ├─ panel/              # giriş gerekli: eserler, portfolyo, profil, hesap, bildirimler
│  │  │  ├─ kulupler/[slug]/yonetim/  # kulüp yönetimi (rol gerekli)
│  │  │  ├─ admin/              # platform yönetimi
│  │  │  ├─ m/yukle/[token]/    # QR yedek sayfası
│  │  │  ├─ internal/revalidate/route.ts
│  │  │  └─ .well-known/        # apple-app-site-association, assetlinks.json (route handler)
│  │  ├─ components/
│  │  │  ├─ ui/                 # shadcn tabanlı temel bileşenler
│  │  │  ├─ art/                # ArtworkImage, WallLabel, SalonWall, LineHang, GridHang, Lightbox
│  │  │  ├─ portfolio/blocks/   # Hero, About, Gallery, Featured, Text, Contact, Clubs + registry.ts
│  │  │  ├─ magazine/
│  │  │  └─ clubs/
│  │  ├─ lib/                   # api client, auth helpers, motion presets
│  │  ├─ messages/tr.json
│  │  ├─ proxy.ts               # rota koruma + /@username rewrite (Next 16'da middleware'in adı)
│  │  └─ next.config.ts         # /api rewrite, güvenlik başlıkları
│  ├─ mobile/
│  │  ├─ app/                   # Expo Router (bkz. §9)
│  │  ├─ components/
│  │  ├─ features/upload/       # yakalama, düzenleme, yükleme kuyruğu
│  │  └─ app.config.ts
│  ├─ api/
│  │  ├─ src/
│  │  │  ├─ index.ts            # sunucuyu başlatır (env, logger, havuz, kapanış; boştaki bağlantı 65 sn açık kalır, proxy'ninkinden uzun)
│  │  │  ├─ app.ts              # Hono app, middleware, route mount, `export type AppType`
│  │  │  ├─ worker.ts           # pg-boss worker girişi (aynı süreçte de çalışabilir)
│  │  │  ├─ env.ts              # Zod ile env doğrulama
│  │  │  ├─ auth/               # Better Auth config + hooks
│  │  │  ├─ db/schema/*.ts      # Drizzle tabloları
│  │  │  ├─ db/migrations/
│  │  │  ├─ db/client.ts        # havuz, createDb(), `Db` tipi · db/migrate.ts: runMigrations()
│  │  │  ├─ scripts/            # CLI girişleri (migrate, ölçümler, load-event: yük testinin hazırlığı/doğrulaması)
│  │  │  ├─ test/               # global-setup (tuval_test), useTestDb() (transaction + rollback)
│  │  │  ├─ modules/
│  │  │  │  ├─ profiles/        # route.ts, service.ts, repository.ts, *.test.ts
│  │  │  │  ├─ media/           # avatar/kapak: upload-url + complete (sharp ile yeniden kodlama)
│  │  │  │  ├─ portfolios/
│  │  │  │  ├─ artworks/
│  │  │  │  ├─ upload-sessions/
│  │  │  │  ├─ clubs/
│  │  │  │  ├─ invites/
│  │  │  │  ├─ posts/
│  │  │  │  ├─ competitions/
│  │  │  │  ├─ home/
│  │  │  │  ├─ search/
│  │  │  │  ├─ notifications/
│  │  │  │  ├─ reports/
│  │  │  │  └─ admin/
│  │  │  ├─ jobs/               # artwork.process, post.publish, posts.sweep-scheduled, cleanup.*, digitize.run, live-event.advance, live-events.sweep, live-event.vote-push, live-event.finished
│  │  │  ├─ lib/                # storage, permissions, errors, rate-limit, logger, html-sanitize
│  │  │  └─ seed/
│  │  └─ Dockerfile
│  └─ digitizer/                # Faz 9 — Python
│     ├─ app/                   # 9.2: FastAPI (main, config, security = HMAC + issuedAt, schemas, storage = presigned GET/PUT, errors)
│     ├─ pipeline/              # 9.3 klasik v1: ingest, detect (S1), geometry (S2), light (S3), colour (S4), detail (S6), output (S7), quality (S8); params/<sürüm>.json
│     ├─ Dockerfile             # python:3.12-slim + uv, root olmayan kullanıcı, :8000
│     └─ eval/                  # 9.1: dataset.py (format, a/b yarıları), synth.py (v1, v2), metrics.py, methods/, run.py → reports/
└─ packages/
   ├─ shared/src/
   │  ├─ schemas/               # zod: profile, artwork, portfolio, club, post, competition...
   │  ├─ portfolio/             # blok şeması + migratePortfolio()
   │  ├─ errors.ts
   │  ├─ text.ts                # Türkçe normalize, slugify (+ testler)
   │  ├─ permissions.ts         # rol sabitleri (istemci de UI gizlemek için kullanır)
   │  └─ brand.ts
   ├─ tokens/                   # colors, type, space, radius, motion → css + ts
   └─ config/                   # tsconfig.base.json, eslint, prettier
```

Tipli istemci: `apps/api` `export type AppType` yayınlar; web ve mobil `import type { AppType } from '@tuval/api'` ile `hc<AppType>(baseUrl)` oluşturur (yalnızca tip importu, runtime bağımlılık yok).

---

## §5 Veri modeli

Notasyon: `alan: tip` · `?` = nullable · `PK`, `FK`, `UQ` = kısıtlar. Tüm tablolarda `createdAt`, `updatedAt` (`timestamptz`, default now) vardır, tekrar yazılmadı.

### 5.1 Kimlik (Better Auth tabloları + ek alanlar)
- **user**: `id`, `name`, `email UQ`, `emailVerified`, `image?`, + ek alanlar: `platformRole: 'user'|'editor'|'admin'` (default user), `status: 'active'|'suspended'|'pending_deletion'`, `deletionRequestedAt?`
- **session**, **account**, **verification**: Better Auth'un ürettiği şema (Drizzle adapter, şema `db/schema/auth.ts` içinde elle tutulur; Better Auth 1.7 ayrı üretim aracı sunmuyor).

### 5.2 Profil ve portfolyo
- **profiles**: `userId PK FK→user`, `username UQ` (küçük harf, `^[a-z][a-z0-9._]{2,29}$`), `firstName`, `lastName`, `title?` (unvan: "Resim öğrencisi", "İllüstratör"), `bio?` (≤ 600), `avatarKey?`, `coverKey?`, `city?`, `school?`, `links jsonb` (`[{label,url}]`, ≤ 6), `isMinor boolean` (beyan), `searchText` (normalize edilmiş ad+kullanıcı adı), `usernameChangedAt?`, `onboardedAt?` (`/hosgeldin` tamamlanınca)
- **portfolios**: `id`, `userId UQ FK`, `data jsonb` (Puck uyumlu blok verisi, bkz. 5.3), `schemaVersion int`, `status: 'draft'|'published'`, `publishedAt?`
- **portfolio_revisions** (Backlog, editörle gelir): `id`, `portfolioId`, `data`, `createdAt`

### 5.3 Portfolyo blok verisi (ileride sürükle-bırak için şimdiden doğru şekil)

Veri şekli bilerek **Puck'ın `Data` formatıyla aynı** tutulur (`{ root, content }`). Böylece Backlog'daki sürükle-bırak editöre geçişte veri taşıma gerekmez; aynı blok bileşenleri hem bugünkü sabit düzeni hem editörü besler.

```json
{
  "root": { "props": { "wall": "prusya", "hanging": "salon", "label": "kunye" } },
  "content": [
    { "type": "Hero",    "props": { "id": "hero",    "layout": "portrait-left" } },
    { "type": "Gallery", "props": { "id": "gallery", "source": "all", "hanging": "inherit" } },
    { "type": "About",   "props": { "id": "about" } },
    { "type": "Contact", "props": { "id": "contact", "showLinks": true } }
  ]
}
```

Kurallar:
- Bloklar **veriyi kopyalamaz, referans verir.** Hero ad/fotoğrafı profilden okur; `Featured` bloğu `artworkId` tutar.
- v1 blok tipleri: `Hero`, `About`, `Gallery`, `Featured`, `Text`, `Contact`, `Clubs`. Her biri `packages/shared/src/portfolio/` içinde Zod şemasıyla tanımlı.
- `root.props`: `wall` (duvar rengi, DESIGN.md §2.3'teki listeden), `hanging: 'salon'|'line'|'grid'`, `label: 'kunye'|'minimal'|'none'`.
- `schemaVersion` + `migratePortfolio(data, from, to)` fonksiyonu: şema değişince eski veriler okunurken yükseltilir.
- v1 düzenleme: blokları göster/gizle, sırala, duvar/asma/etiket seçimi, eser sırası. Serbest yerleşim yok.

### 5.4 Eserler
- **artworks**: `id`, `ownerId FK→user`, `title`, `slug` (başlıktan + kısa ID), `description?` (≤ 2000), `year?`, `medium` (enum: `yagli_boya`, `akrilik`, `suluboya`, `guaj`, `karakalem`, `kalem`, `murekkep`, `pastel`, `kolaj`, `karisik`, `dijital`, `diger`), `mediumNote?`, `surface?` (`tuval`, `kagit`, `karton`, `ahsap`, `diger`), `heightCm?`, `widthCm?`, `depthCm?`, `tags text[]` (≤ 10), `visibility: 'private'|'profile'|'public'`, `publicConsentAt?` (public'e geçerken açık onay zamanı), `status: 'draft'|'uploading'|'processing'|'ready'|'failed'`, `position text` (fractional index), `aspectRatio numeric`, `dominantColor?` (hex), `palette text[]` (5 hex), `wallTint?` (detay sayfası zemini, DESIGN §2.4), `thumbhash?`, `digitization jsonb?` (pipeline sürümü, köşeler, ayarlar, kalite skoru), `uploadSessionId?`, `publishedAt?`, `featuredAt?`, `featuredBy?`, `likeCount int`, `viewCount int`, `searchText`, `deletedAt?`
  - Görünürlük: `private` = yalnızca sahibi · `profile` = portfolyoda görünür, genel galeride yok · `public` = portfolyo + genel galeri + kulüp/magazin seçkileri. `public` yalnızca açık onayla (`publicConsentAt`) seçilebilir.
  - Boyut sırası müze künyesi gibi: **yükseklik × genişlik**.
  - Başkaları bir eseri yalnızca `ready`, `private` değil, silinmemiş ve sahibinin portfolyosu yayında + hesabı askıda değilse görür; görmediği eser 404'tür (403 değil; varlığı sızmaz). Sahibi kendi eserini beğenemez.
  - `position` kolonu `COLLATE "C"`: fractional index anahtarları bayt sırasıyla karşılaştırılır (`en_US` gibi dil sıralaması `B0`'ı `a0` ile `c0` arasına koyardı). Yardımcılar `packages/shared/src/position.ts` (`fractional-indexing`).
  - Taslakta beyan edilen dosya (`mime`, `bytes`, `width`, `height`, `sha256`) `digitization.declared` içinde tutulur; `complete` HEAD sonucunu bununla karşılaştırır.
- **artwork_assets**: `id`, `artworkId FK`, `kind: 'original'|'digitized'|'variant'|'raw_frame'`, `variant?` (`w320`,`w640`,`w1280`,`w2048`,`og`), `format` (`jpeg`,`webp`,`avif`), `bucket: 'private'|'public'`, `storageKey UQ`, `width`, `height`, `bytes`, `sha256`
- **likes**: `PK(userId, artworkId)`, `createdAt`
- **collections** (Backlog): seriler/sanal sergiler

### 5.5 Yükleme oturumları (QR köprüsü)
- **upload_sessions**: `id`, `userId FK` (cascade), `tokenHash UQ` (SHA-256 hex; düz token — 256 bit, base64url, 43 karakter — yalnızca QR'da), `status: 'pending'|'claimed'|'completed'|'expired'|'cancelled'`, `claimedAt?`, `completedAt?`, `expiresAt` (oluşturma + 10 dk; claim edilince + 30 dk), `artworkIds uuid[]` (taslak sırasıyla, en çok 50), `userAgent?` (≤ 300), `createdAt` · indeksler `(userId, status)`, açık oturumlar için `(expiresAt) where status in ('pending','claimed')` · `artworks.uploadSessionId` FK (`set null`). Migration `0015_upload_sessions` (7.1).
  - Kurallar (`apps/api/src/modules/upload-sessions/`, yetki `upload.session`: aktif hesap): kullanıcı başına en çok 3 açık oturum — kişinin satırı kilitlenir, dördüncü açılınca en eskisi `cancelled` olur. Claim token hash'iyle satırı `FOR UPDATE` kilitler: başka hesap `UPLOAD_SESSION_ACCOUNT_MISMATCH`, süresi geçmiş/iptal `UPLOAD_SESSION_EXPIRED`, zaten claim edilmiş `UPLOAD_SESSION_CLAIMED` (eşzamanlılık testi gerçek bağlantılarla). `POST /artworks/drafts` `uploadSessionId` ile: oturum kişinin, `claimed` ve süresi geçmemiş olmalı (değilse 409/410); eser aynı transaction'da `artworkIds`'e eklenir. Okumada süresi geçmiş açık oturum `expired` görünür; `cleanup.expired-sessions` (5 dakikada bir) tek `UPDATE` ile yazar.

### 5.6 Kulüpler
- **clubs**: `id`, `slug UQ` (ad + kısa ID, oluşturulunca sabit), `name`, `schoolName`, `schoolType: 'universite'|'lise'|'ortaokul'|'diger'`, `city?`, `cityKey?` (`normalize(city)`, dizinin şehir filtresi), `description?`, `logoKey?`, `coverKey?`, `visibility: 'public'|'private'`, `joinPolicy: 'invite_only'|'request'|'open'`, `status: 'pending'|'active'|'suspended'`, `verifiedAt?`, `createdBy FK`, `memberCount int`, `searchText`, `deletedAt?`
- **club_members**: `PK(clubId, userId)`, `role: 'owner'|'admin'|'editor'|'member'`, `status: 'active'|'banned'`, `joinedAt`, `inviteId?`
  - Kural: her kulübün tam olarak bir `owner`'ı vardır (sahiplik devri tek transaction). Kısmi tekil indeks `club_members_one_owner_idx` (`role = 'owner'`) ikinciyi DB'de de reddeder; kulüp sahibiyle birlikte tek transaction'da oluşur; devirde önce eski owner `admin` olur, sonra yenisi `owner` (kulüp satırı `FOR UPDATE` kilitli). Owner ayrılamaz (`CLUB_OWNER_MUST_TRANSFER`), önce devreder. `inviteId` → `club_invites` (`set null`). Uygulama: `apps/api/src/modules/clubs/` (Faz 6.1).
- **club_invites**: `id`, `clubId FK`, `token UQ` (128-bit rastgele, base62, 22 karakter; yöneticiler tekrar kopyalayabilsin diye düz saklanır — süre, kullanım limiti ve iptal ile sınırlı bir yetki bağlantısıdır), `label?` ("2026 Güz dönemi"), `grantsRole: 'member'|'editor'`, `maxUses?` (1–1000), `useCount int`, `expiresAt?` (1/7/30 gün ya da süresiz), `revokedAt?`, `createdBy?` (`set null`). Durum türetilir: `active | expired | exhausted | revoked`. Davet önizlemesi private/pending kulübü de gösterir (bağlantı görme yetkisidir); askıdaki ve silinmiş kulübün daveti 404. Katılım `club.join` eylemiyle (kulüp dışındaki aktif hesap, askıda olmayan kulüp). Uygulama: `apps/api/src/modules/invites/` (Faz 6.3).
- **club_join_requests**: `id`, `clubId`, `userId`, `message?` (≤ 500), `status: 'pending'|'approved'|'rejected'`, `reviewedBy?` (`set null`), `reviewedAt?` · `UQ(clubId, userId) where status='pending'` · indeks `(clubId, status, createdAt)`. Katılım politikası: `open` → `POST join-requests` anında üye yapar; `request` → bekleyen istek (yeniden istek serbest, saatte 10); `invite_only` → `CLUB_JOIN_INVITE_ONLY`. Geri çekilen istek silinir. Onay/red kulüp ve istek kilitli tek transaction'da; karara bağlanmış isteğe ikinci yanıt `CLUB_JOIN_REQUEST_CLOSED`.
  - Üye yönetimi: rol değişikliği ve çıkarma `club.member.manage` (admin yalnızca kendi altını; owner'a dokunulmaz). Banlama satırı `status='banned'`, `role='member'` yapar, bekleyen isteklerini reddeder, `memberCount--`; banlı kişi dışarıdan biri sayılır, davet ve istekle giremez. Banı kaldırmak satırı siler (yeniden dışarıdan biri). Hepsi audit log'a: `club.member.{joined,role_changed,removed,banned,unbanned}`, `club.join_request.{approved,rejected}`. Uygulama: `apps/api/src/modules/members/` (Faz 6.4).
- **club_artworks**: `PK(clubId, artworkId)`, `addedBy?` (`set null`), `status: 'approved'|'pending'` (v1'de hep `approved`; `pending` ileride ön onay isteyen kulüpler için), `addedAt` · indeksler `(clubId, addedAt desc)`, `(artworkId)` — üyelerin kendi eserlerini kulüp galerisine eklemesi. Eklenebilen: kendi, `ready`, `private` olmayan (`profile` ya da `public`; `profile` eser portfolyoda zaten herkese açık), silinmemiş eser; üye başına kulüpte en çok 200 (`CLUB_ARTWORK_LIMIT`), aksi `CLUB_ARTWORK_NOT_ELIGIBLE`. Galeride görünür: eser hâlâ böyleyse, sanatçının portfolyosu yayında ve hesabı aktifse ve sanatçı kulübün **aktif** üyesiyse; ayrılan ya da banlanan üyenin satırları silinmez, okumada düşer (dönerse geri gelir). Eseri sanatçısı her zaman, başkasınınkini `club.gallery.moderate` (admin/owner) çıkarır. Eserin görünürlüğü değişince ya da silinince bulunduğu kulüplerin `club:{slug}` etiketi tazelenir. Uygulama: `apps/api/src/modules/club-artworks/` (Faz 6.6).

### 5.7 Magazin ve yarışmalar
- **posts**: `id`, `clubId?` (null = platform editoryal), `authorId`, `type: 'news'|'announcement'|'event'|'competition'|'results'`, `title`, `slug UQ` (başlık + kısa ID), `excerpt?` (≤ 280), `coverKey?`, `content jsonb` (Tiptap JSON), `contentHtml` (sunucuda üretilmiş, sanitize edilmiş), `visibility: 'public'|'members'`, `status: 'draft'|'scheduled'|'published'|'archived'`, `publishAt?`, `publishedAt?`, `pinnedUntil?`, `featuredAt?` (platform editörü seçer), `eventStartsAt?`, `eventEndsAt?`, `eventLocation?`, `competitionId?`, `liveEventId?` (11.1), `deletedAt?`
  - Okuma kuralı (`post.view`, Faz 5.1): yalnızca `published` + `publishedAt ≤ şimdi` + silinmemiş; editoryal (`clubId = null`) yalnızca `public`; kulüp paylaşımı kulüp `active` ise, `members` ayrıca aktif üye veya platform admini. Görülemeyen paylaşım 404. Taslak/zamanlanmış önizleme yönetim ekranlarından (6.5).
  - `clubId` FK'sı `0007_clubs` ile geldi (6.1); `competitionId` FK'sı `0012_competitions` ile (6.7). Kulüp paylaşımı magazine ve ana sayfaya yalnızca kulüp listelenirken (`active` + `public` + silinmemiş) düşer; private kulübün paylaşımları `public` olsa da yalnızca üyelere ve platform adminine görünür. `authorId` nullable (`set null`): kulüp paylaşımı yazarından uzun yaşar; yazar askıda/silinmeyi bekliyorsa künyede `null`.
  - Kapak `POST_COVER_SIZE` (1600×1000, kırpılır; kapak, eser değil).
  - Eser gömme (5.5): Tiptap düğümü `{ type: 'artwork', attrs: { id } }`, `contentHtml`'de boş yer tutucu `<figure data-artwork="{id}"></figure>` (`packages/shared/src/post/embeds.ts`). `GET /posts/:slug` gömülen eserlerden **şu an public galeride olanları** `artworks` alanında döner; okuyucu yer tutucuyu eser + künyeyle değiştirir, gizlenmiş/silinmiş eser sessizce düşer. Yazı başına en fazla 24 eser.
- **competitions**: `id`, `clubId FK`, `title`, `slug UQ` (yayınlanana kadar başlığı izler), `coverKey?` (`competitions/{id}/{sha8}.webp`, `POST_COVER_SIZE`), `description jsonb` (düz metin paragrafları, ≤ 4000), `rules jsonb` (≤ 20 × 300), `prizes?`, `eligibility: 'club_members'|'all_users'`, `allowedMedia text[]?` (null = her teknik), `maxEntriesPerUser int` (default 1, ≤ 5), `startsAt?`, `submissionDeadline?` (taslakta boş olabilir, yayın ister), `resultsAt?`, `status: 'draft'|'published'|'judging'|'results_published'|'cancelled'`, `entriesVisibility: 'after_deadline'|'always'|'admins_only'`, `adminsCanEnter boolean` (default false), `judges uuid[]` (kulüp admin/owner'larından seçilir, ≤ 5; jüri katılamaz), `createdBy?`, `publishedAt?`, `deletedAt?` (yalnızca taslak silinir) · indeksler `(status, submissionDeadline)`, `(clubId, createdAt desc)`
  - "Açık / kapalı" durumu tarihlerden **türetilir**, saklanmaz: `competitionPhase()` (`packages/shared/src/schemas/competition.ts`) → `draft | upcoming | open | judging | results | cancelled`; `judging` durumu dakikalık taramayla yazılır ama okuma ona güvenmez.
- **competition_entries**: `id`, `competitionId FK`, `artworkId FK`, `userId FK`, `statement?` (≤ 1000, sanatçı açıklaması), `status: 'submitted'|'withdrawn'|'disqualified'`, `shortlistedAt?` (jürinin kısa listesi), `rank?`, `award?` ("Birincilik", "Jüri özel ödülü"; ≤ 60), `submittedAt` · `UQ(competitionId, artworkId)` · indeksler `(competitionId, status)`, `(userId)`, `(artworkId)`. Geri çekmek satırı `withdrawn` yapar; aynı eserle yeniden katılım satırı yeniden açar.
  - Uygulama: `apps/api/src/modules/competitions/` (Faz 6.7), migration `0012_competitions` (`posts.competitionId` FK'sı da, `set null`).
- **live_events** (11.1, `docs/EVENTS.md §5`): `id`, `clubId FK`, `type: 'live_drawing'`, `title`, `slug UQ` (yayınlanana kadar başlığı izler), `description jsonb` (paragraflar, ≤ 4000), `coverKey?` (`live-events/{id}/{sha8}.webp`), `location?` (≤ 140), `audience: 'club_members'|'all_users'`, `capacity int` (2–`EVENT_MAX_CAPACITY` = 100), `settings jsonb` (türe göre Zod birleşimi `liveEventSettingsSchema`; `live_drawing`: `drawMinutes` 5–240, `submitGraceSeconds` 0–600, `slideSeconds` 10–120, `anonymousVoting`), `status: 'draft'|'published'|'lobby'|'drawing'|'submitting'|'closed'|'voting'|'results'|'finished'|'cancelled'` (`submitting`: çizim süresi bitti, gönderim payı sürüyor; `closed`: gönderim kapandı, oylama bekleniyor), `scheduledAt?` (yayın ister, ileride olmalı), `joinCode?` (6 rakam; `status = 'lobby'` iken tekil kısmi indeks), `lobbyOpenedAt?`, aşama ve sahne alanları (11.2–11.5: `drawingStartedAt?`, `drawingEndsAt?`, `submitClosesAt?`, `votingStartedAt?`, `resultsAt?`, `slideIndex?`, `slideStartedAt?`, `paused`; 11.4: `slideCount` (gösterideki eser sayısı), `pausedAt?`, `previousSlideEndedAt?` (önceki slaytın bittiği an, oy payı için)), `revision int` (kanalın gördüğü her değişiklikte artar, 11.2), `createdBy?`, `publishedAt?`, `cancelledAt?`, `deletedAt?` (yalnızca taslak) · indeksler `(clubId, createdAt desc)`, `(status, scheduledAt)`.
  - Yayın aynı transaction'da bağlı `event` paylaşımını yazar (`posts.liveEventId`, `set null`; `eventStartsAt` = `scheduledAt`, `eventLocation`, görünürlük kapsamı izler: üyeler → `members`, herkes → `public`); etkinlik düzenlenince paylaşım da güncellenir, iptalde `archived`.
  - Yayından sonra kapsam sabit, kontenjan katılanların altına inmez; çalışan, biten, iptal edilen etkinlik değişmez (`LIVE_EVENT_LOCKED`).
- **live_event_participants**: `id`, `eventId FK`, `userId FK`, `status: 'joined'|'left'|'removed'`, `joinedAt` · `UQ(eventId, userId)` · indeksler `(eventId, status, joinedAt)`, `(userId)`. Katılım ve ayrılma etkinlik satırı `FOR UPDATE` ile kilitlenerek yapılır: son yere aynı anda iki kişi gelirse biri `LIVE_EVENT_FULL` alır.
- **live_event_submissions** (11.3): `id`, `eventId FK`, `userId FK`, `artworkId FK`, `submittedAt` (ham karenin depoya ulaştığı an, sunucu saati), `replacedAt?`, `previewKey` (telefonun düzeltmesi, `raw/{artworkId}/preview.jpg`), `slideOrder?` (11.4), `hiddenAt?`, `hiddenBy?` · `UQ(eventId, userId)` · indeksler `(eventId, submittedAt)`, `(artworkId)`. **artworks.liveEventId?** (`set null`): gönderilen eser etkinliğe bağlıdır.
  - Akış: `POST /live-events/:id/submissions` katılımcı için `private` bir ham taslak açar (başlık "Etkinlik adı — tarih", tür `diger`) ve iki presigned PUT verir (ham kare + telefonun düzeltmesi, ikisi de JPEG). `…/submissions/complete` iki dosyayı HEAD ile doğrular; ham karenin `lastModified`'ı (şimdiden geç olamaz) `drawingStartedAt…submitClosesAt` içindeyse etkinlik satırı kilitlenip gönderi yazılır, değilse `LIVE_EVENT_SUBMISSION_LATE` ve taslak silinir. Yeni gönderi eskisinin yerini alır (eski eser silinir, log `replaced`); sonra gelen daha eski bir fotoğraf yeniyi geçemez. Ardından `digitize.run` **öncelik 10** ile kuyruğa girer; sonuç incelemesiz kabul edilir (`acceptRun`), çalıştırma başarısızsa ya da dijitalleştirici yoksa telefonun düzeltmesi eserin yüklemesi olur. Etkinlik sürerken gönderiye bağlı eser silinemez (`ARTWORK_IN_LIVE_EVENT`).
- **live_event_log** (yalnızca ekleme): `id`, `eventId FK`, `at`, `actorId?`, `kind` (`created`, `published`, `edited`, `lobby_opened`, `joined`, `left`, `cancelled`, `drawing_started`, `drawing_extended`, `drawing_ended`, `submissions_closed`, `submitted`, `replaced`, `voting_started` (`{ order }`), `slide` (`{ index, submissionId, skipped? }`), `paused`, `resumed`, `hidden` (`{ submissionId, userId }`), `voting_ended`, …), `payload jsonb` · indeks `(eventId, at)`. Zamanla gelen geçişler `actorId` boş ve `at` = olduğu an ile yazılır.
- **live_event_votes** (11.4): `id`, `eventId FK`, `submissionId FK` (cascade), `voterId FK`, `score smallint` (CHECK 1–5), `createdAt` · `UQ(submissionId, voterId)` · indeks `(eventId, submissionId)`. Migration `0020_live_event_votes` (`live_events.slideCount`, `pausedAt`, `previousSlideEndedAt` de).
  - **Sahne ve oylama (`voting.ts`, `EVENTS.md §3.6`):** `start-voting` yalnızca `closed`'dan: gösteriden çıkarılmamış gönderiler `crypto.randomInt` ile karıştırılıp `slideOrder` olarak yazılır (log `voting_started { order }`), ilk slayt başlar, `live-event.vote-push` kuyruğa girer. Slayt sırası = gizlenmemiş, `slideOrder`'lı gönderiler. O anki slayt `liveSlideAt(event, slideSeconds, now)` ile türetilir (duraklatılmışsa durur, değilse geçen her tam slayt süresi kadar ilerler); `catchUp` geçen her slaytı olduğu anla `slide` olarak loglar, son slayttan sonra `voting_ended` (durum `voting` kalır, sonuç 11.5). Sonraki slayt sonu `live-event.advance` ile, dakikalık tarama da süresi dolan slaytı bulur. Duraklat `pausedAt`; devam `slideStartedAt += duraklama`. `skip-slide { slideIndex }` yalnızca adı verilen slaytı geçer (çift tıklama bir kez). Gizleme: o anki slayt ise sıradaki tam süreyle hemen başlar, daha önce gösterildiyse sıra kaymaz (`slideIndex − 1`).
  - Oy (`POST /live-events/:id/votes`): etkinlik satırı `FOR SHARE` ile okunur (oylar birbirini beklemez; geçiş ve duraklatma ile sıralanır). Katılımcı + gönderisi var + kendi eseri değil + gönderi gizli değil + o anki slayt (başlamış, duraklatılmamış) ya da önceki slayt bitişinden/duraklatmadan sonraki `LIVE_EVENT_VOTE_GRACE_MS` (1,5 sn) içinde; değilse `LIVE_EVENT_VOTE_CLOSED`. `INSERT … ON CONFLICT DO NOTHING`: ikinci oy `LIVE_EVENT_VOTE_DUPLICATE` (`details.score` = duran puan). Oylar kanala yayılmaz (100 oy × 100 bağlantı); kanal okunurken o anki slaytın oyları bir kez okunur, kişiye `viewer.vote` döner.
  - **Sonuçlar (11.5, `results.ts`, `EVENTS.md §3.7`):** `live_event_submissions` + `rank?`, `voteCount?`, `scoreSum?`, `fiveCount?`; `live_events.resultsRevealed` (migration `0021_live_event_results`). `open-results` yalnızca tüm slaytlar gösterildikten sonra (`LIVE_EVENT_RESULTS_NOT_READY`): `rankLiveWorks` (shared, saf) tüm oylardan sıralar ve sonucu gönderilere yazar (log `results_opened` tüm puanlarla), durum `results`. Sıralama: ortalama (çapraz çarpımla tam karşılaştırma, kayan nokta yok), eşitlikte daha çok 5, daha çok oy, daha erken gönderim, sonra id; oysuz eser oylananların arkasında; gösteriden çıkarılan sıralanmaz. `reveal-result { revealed }` ilk 5'i beşinciden birinciye birer birer açar (çift tıklama bir kez); kanal yalnızca açılanları verir (görsel bağlantısı yalnızca katılımcıya/yönetene). Sonuncusu açılınca `finished`: `live_event.results` bildirimleri, kazanan eserlerin sayfaları yenilenir. Kanalda `results { revealed, placeCount, rankedCount, placings, mine }` (`mine` yalnızca bitince). Arşiv (`archive.ts`, `GET /live-events/:slug` → `results`): ilk 5 (ad, ortalama, oy; eser yalnızca kendi görünürlüğü izin veriyorsa `ArtworkSummary`), sayılar, kişinin kendi sırası, kulüp paylaşımı. Eser detayı `liveEvent { slug, title, rank }` (etkinliği görebilene; `rank` bitmiş ve ilk 5'teyse, `badge.ts`). `share-results`: kulüpte bir `results` paylaşımı (`posts.liveEventId`, görünürlük kapsamı izler), bir kez.
  - **Tarayıcıdan katılım (11.6, `EVENTS.md §9`):** uygulaması olmayan katılımcı etkinlik sayfasında (`ParticipantPanel`, kanalı izler) çizimde `<input type="file" accept="image/*" capture="environment">` ile çeker; `lib/event-photo.ts` fotoğrafı tarayıcıda EXIF yönüyle çizip JPEG olarak yeniden kodlar (ham kare uzun kenar ≤ 3200 px, önizleme 1600 px; EXIF/konum düşer, HEIC → JPEG), SHA-256'yı `crypto.subtle` ya da (HTTP'de) `packages/shared/src/sha256.ts` hesaplar; 11.3'ün aynı uçlarıyla (köşe önerisi yok, sunucu bulur) iki presigned PUT (XHR, ilerleme) ve tamamla. Oylamada aynı sayfada oy kartı, sonuçta açılan sıralar. Oy ekranı ve sonuç satırı mantığı web ve mobilde ortak (`packages/shared/src/live-room/`). API değişmedi. Web CSP `img-src` depolama origin'ini de içerir (presigned GET ile özel görseller). Telefonla yerel ağ provası: `docs/TELEFON-PROVASI.md` (`docker-compose.phone.yml`, `DEV_ALLOWED_ORIGINS`).
  - **Kendiliğinden ilerleyen akış (11.8, `run.ts`, `EVENTS.md §3`):** kurucu yalnızca çizimi başlatır. `transition` adımdan önce ve sonra `catchUp` döngüsünü çalıştırır; her tur bir faz ilerletir: çizim/pay saati → `closed`; `closed` → hemen `beginVoting` (karışık sıra, ilk slayt `LIVE_EVENT_VOTING_INTRO_MS` = 5 sn sonra: "Oylama başlıyor"; eser yoksa `finished`, log `nothing_to_show`); slaytlar saatle; son slayttan `LIVE_EVENT_RESULTS_DELAY_MS` = 10 sn sonra `openResults` (puanlar `places.ts`'te bir kez hesaplanıp yazılır, `resultsAt`); sıralar `liveRevealAt(resultsAt, placeCount, now)` ile saatle açılır (6 sn arayla, birinciden 8 sn sonra podyum ve `finished`). Okuyanlar sıraları ve podyum anını saatten görür; işler yalnızca yazar. Geçiş sonrası yan etkiler işle: `voting`'e girişte `live-event.vote-push`, `finished`'a girişte `live-event.finished` (rozet, listeler, bildirimler; `announceFinished`). Fotoğraflar ayrıca `closeWhenEveryoneSent` ile kapanır (son gönderinin `complete`'inden sonra, kilit altında: katılan herkesin gönderisi var); `end-drawing` herkes göndermişse payı atlar; gönderimde önce kilitsiz sayılır, yalnızca hepsi gelmişse kilit altında yeniden (100 eşzamanlı gönderim kilitte sıraya girmez); `close-submissions` ("Hemen oylamaya geç") çizimde de çalışır. Oy commit'ten sonra `announceLiveEvent` (revizyonsuz `pg_notify`: oylar satırı paylaşımlı tuttuğu için revizyon artırılmaz) ile sahnedeki `X / Y oy` sayacını tazeler (yük `id:votes`; kanal bu bildirimleri etkinlik başına `LIVE_VOTES_READ_MS` = 250 ms'de bir okumada birleştirir, revizyonlu değişiklikleri anında okur); commit sonrası sayılan oy sayısı oy verebilecek herkese (`countVoters − 1`) ulaşınca `moveOnWhenEveryoneVoted` kilit altında yeniden sayıp sıradaki slayta geçer (log `slide { everyone: true }`); aynı anda gelen oylardan en son commit edilen hepsini görür, geçiş bir kez olur. Durumda `voting.voteCount`, `voterCount`, `resultsAt`; sonuçlarda `nextAt` ve sıralarda `avatarUrl`. Kaldırılan uçlar: `start-voting`, `open-results`, `reveal-result`. Web: katılımcının odası `/etkinlikler/[slug]/oda` (`room.tsx`; katılınca oraya yönlenir), sahnede yükleme ve oy sayaçları, giriş ve podyum (DESIGN.md §7.2-9, 10).
  - **Uygulamada oda (11.9):** `apps/mobile/src/app/(app)/etkinlikler/[slug]/oda.tsx` (etkinlik ekranı `[slug]/index.tsx`'e taşındı), görünümler `src/features/live-events/room.tsx`. Hangi ekranın gösterileceği web ile ortak `roomPhaseOf` (`packages/shared/src/live-room/room.ts`, testli; web `Room` da onu kullanır). Katılınca, kodla katılınca ve oy push'una dokununca oda açılır (push yolu `liveEventRoomPath`, `app-link` `etkinlikler/<slug>/oda`'yı da okur). Telefon başına tek akış: etkinlik ekranı kanalı yalnızca odaktayken açık tutar, gönderim ekranı (`yukle/etkinlik`) kanalsızdır ve gönderince 1,5 sn sonra odaya döner; etkinlik bilgisi yalnızca açılışta, gönderimde ve bitişte bir kez yeniden okunur. Oda açıkken ekran uyanık kalır (`expo-keep-awake`; `expo`'nun kendi bağımlılığı olduğundan native derlemede zaten vardı). Eski oy kartı (`vote-sheet.tsx`) kaldırıldı.
  - Uygulama: `apps/api/src/modules/live-events/` (Faz 11.1), migration `0017_live_events`.
  - **Durum makinesi ve canlı kanal (11.2, `EVENTS.md §6`):** geçişler `run.ts`'te etkinlik satırı kilitlenerek yazılır ve aynı transaction'da `signalLiveEvent` (`revision + 1` ve `pg_notify('live_event', id)`; bildirim commit'te çıkar) çağrılır; katılım, ayrılma, düzenleme, lobi, iptal de sinyal verir. Zamanla gelen geçişler (çizim bitti → `submitting`/`closed`, pay bitti → `closed`): bir sonraki an için `live-event.advance` işi (`startAfter`, 0,5 sn yoklama; 11.7 provasında 1 sn ile süreyle ilerleyen slayt p95 1,0 sn gecikmişti), her dakika `live-events.sweep` güvenlik ağı; okuyanlar durumu `liveEventStatusAt(event, now)` ile görür, geciken iş hiç görünmez. Her API süreci havuz dışı tek bağlantıyla `LISTEN live_event` yapar (`channel.ts`; kopunca 0,5 → 10 sn ile yeniden bağlanır ve izlenen her etkinliği yeniden okur); bir bildirimde etkinliği **bir kez** okuyup o süreçte bağlı herkese gönderir. Akış bağlantıları veritabanı bağlantısı tutmaz; yavaş okuyan bağlantı ara durumları atlar, yalnızca en yenisini alır. Okumadaki eser görseli bağlantıları (3 saatlik presigned GET) depo başına önbellekte tutulur ve ömrünün yarısına kadar yeniden verilir: her değişiklik tüm durumu yeniden okur, 100 imza her seferinde okumanın kendisinden pahalıydı (11.7). Oy yalnızca o anki ve önceki slaytı okur (`slidesAround`).

### 5.8 Sistem
- **notifications**: `id`, `userId` (cascade), `type` (`club.post_published`, `club.join_requested`, `competition.deadline_soon`, `competition.results`, `live_event.results` (11.5: `{ eventSlug, eventTitle, rank }`; eser gönderen herkese, ilk 5'e sırasıyla), `invite.accepted`, `artwork.processed`, `artwork.failed`, `report.resolved`), `payload jsonb`, `readAt?`, `createdAt` · indeksler `(userId, createdAt desc, id desc)`, `(userId) where readAt is null`. Migration `0013_notifications` (6.8; `competitions.reminderSentAt` de).
  - Payload satırın gösterdiğini yazıldığı anki hâliyle taşır (ad, başlık, adres; `notificationPayloadSchemas`, `packages/shared/src/schemas/notification.ts`); liste ek sorgu yapmaz, hedef sonradan silinmişse bağlantı 404'e düşer.
  - Kim alır: `club.post_published` paylaşım **ilk kez** yayınlanınca (şimdi, zamanlanmış iş ya da yarışma duyurusu) kulübün aktif üyeleri, yazar hariç, kulüp `active` iken · `club.join_requested` kulübün admin/owner'ları · `competition.deadline_soon` son tarihe 24 saat kala bir kez (`reminderSentAt`, dakikalık `competitions.sweep-deadlines` içinde tek `UPDATE … RETURNING`): katılımcılar (`entered: true`) ve `club_members` yarışmada katılmamış, katılabilecek üyeler (jüri ve `adminsCanEnter` kapalıysa yöneticiler hariç) · `competition.results` tüm katılımcılar, kazananlara kendi en iyi ödülü · `invite.accepted` daveti oluşturan · `artwork.processed`/`failed` sahibi · `report.resolved` şikâyeti eden, şikâyet yanıtlanınca (`outcome: resolved|rejected`, 6.9).
  - Toplu yazım tek `INSERT … SELECT` (en çok 5000 alıcı); bildirim yazımı değişiklikten sonra yapılır, hata yalnızca log'a düşer ve değişikliği bozmaz. Uygulama: `apps/api/src/modules/notifications/` (`notify.ts` üreticiler).
  - Web (6.8): header'da zil (oturum açıkken; okunmamış sayısı `/me`'den, en çok "99+"; anlık yoklama yok, sayı sayfa yüklenince güncellenir) → `/panel/bildirimler`: türe göre ikon + cümle (`tr.json` `notifications.line.*`, payload'dan) + göreli zaman, `?devam=` ile eski sayfalar. Okunmamışlar o ziyarette vurgulu kalır, sayfa açılınca hepsi okundu işaretlenir ve zil anında sıfırlanır (`tuval:notifications-read` olayı).
- **push_tokens** (Faz 8.8): `id`, `userId` (cascade), `token UQ` (Expo push token), `platform: 'android'|'ios'`, `lastSeenAt`, `disabledAt?`, `createdAt` · indeks `(userId) where disabledAt is null`; `notifications.pushedAt` + `(createdAt) where pushedAt is null`. Migration `0016_push_tokens` (eski bildirimler gönderilmiş sayılır).
  - Kayıt `PUT /me/push-tokens` (`push.register`: aktif hesap; aynı token başka hesapta ise ona geçer, kapalıysa açılır), silme `DELETE /me/push-tokens` (`push.unregister`: askıdaki hesap da kendi cihazını siler). Uygulama `apps/api/src/modules/push/`.
  - Gönderim yalnızca dakikalık `notifications.send-push` işinde: bildirim üreticileri değişmez. İş 10 dakikadan eski gönderilmemiş bildirimleri bırakır, kalanları `FOR UPDATE SKIP LOCKED` ile alıp gönderilmiş işaretler (en çok bir kez), Expo Push API'ye `fetch` ile 100'lük partilerle yollar (`EXPO_ACCESS_TOKEN` isteğe bağlı); `DeviceNotRegistered` → `disabledAt`. Metin `push/text.ts` (web'in `notifications.line.*` cümleleri; uygulama kapalıyken Android gösterdiği için sunucuda), veri `{ notificationId, path }` (`notificationAppPath`, shared). Canlı etkinlik oylama push'u (11.4) bildirim olarak saklanmaz: `live-event.vote-push` işi gönderi yapan katılımcıların cihazlarına hemen yollar, veri `{ notificationId: null, path: 'etkinlikler/{slug}', liveEventId }`; uygulama o etkinliğin ekranı açıkken banner göstermez.
- **reports**: `id`, `reporterId?` (`set null`), `targetType: 'artwork'|'post'|'user'|'club'`, `targetId`, `reason: 'telif'|'uygunsuz'|'spam'|'taciz'|'diger'`, `note?` (≤ 1000), `status: 'open'|'resolved'|'rejected'`, `resolvedBy?`, `resolution?` (≤ 500, yalnızca yöneticiler görür), `resolvedAt?`, `createdAt` · `UQ(reporterId, targetType, targetId) where status='open'` (aynı kişi aynı hedefe tekrar şikâyet edince açık olanı döner) · indeks `(status, createdAt)`. Migration `0014_reports` (6.9).
  - Şikâyet (`POST /reports`, `report.create`: aktif hesap): hedef sayfasının bildiği adla gelir (eser id, paylaşım ve kulüp slug, kişi kullanıcı adı); kişinin göremediği hedef 404, kendi içeriği `REPORT_OWN_TARGET`. Web'de eser, paylaşım, portfolyo ve kulüp sayfasında "Şikâyet et" (neden + not diyaloğu; oturumsuzsa girişe gider).
  - Moderasyon (`/admin`, `apps/api/src/modules/admin/`): içerik kaldırma = soft delete (`deletedAt`; eserin dosyaları `artwork.delete-assets` işiyle gider, yarışmadaki eser de kaldırılır), kullanıcı askısı `user.status` (`active ↔ suspended`; platform admini ve kendisi `ADMIN_TARGET_PROTECTED`), kulüp `approve` (pending→active), `verify`/`unverify` (`verifiedAt`), `suspend`/`unsuspend`; beklenen durumda değilse `CLUB_STATUS_CONFLICT`. Seçki: `featuredAt`/`featuredBy` (yalnızca `ready` + `public` eser, `published` + `public` paylaşım). Her adım aynı transaction'da audit log'a: `artwork.{removed,featured,unfeatured}`, `post.{removed,featured,unfeatured}`, `club.{approved,verified,unverified,suspended,unsuspended}`, `user.{suspended,unsuspended,role_changed}`, `report.{resolved,rejected}`.
- **consents**: `id`, `userId`, `type: 'terms'|'privacy'|'kvkk_explicit'|'guardian'|'marketing'`, `version`, `acceptedAt`
- **audit_logs**: `id`, `actorId?` (`set null`), `action` (`club.member.joined`, `club.member.role_changed`, `artwork.featured`...), `targetType`, `targetId`, `meta jsonb`, `createdAt`. Değişiklikle aynı transaction'da yazılır, güncellenmez; indeks `(targetType, targetId, createdAt)`. Tablo `0008_club_invites` ile geldi (6.3).

### 5.9 İndeksler (başlangıç)
- `artworks (status, visibility, publishedAt desc) where deletedAt is null` — genel galeri
- `artworks (ownerId, position)` — portfolyo sırası
- `posts (status, visibility, publishedAt desc)`, `posts (clubId, publishedAt desc)`; `posts (publishAt) where status = 'scheduled'` (zamanlanmış yayın taraması, 6.5)
- `competitions (status, submissionDeadline) where deletedAt is null`, `competitions (clubId, createdAt desc)`
- `pg_trgm` GIN: `profiles.searchText` (`0006_search`), `artworks.searchText` (`0004`), `clubs.searchText` (`0007_clubs`)
- `clubs (status, visibility, cityKey) where deletedAt is null` — kulüp dizini; `club_members (userId)` — kişinin kulüpleri (`/me`)
- `artworks USING GIN (tags)`

`searchText` uygulamada `packages/shared/src/text.ts` ile üretilir (Türkçe küçük harf + ASCII katlama). Postgres `unaccent`'e güvenilmez (ı/İ davranışı tutarsız).

---

## §6 Roller ve yetki matrisi

**Platform rolleri:** `user`, `editor` (platform magazini), `admin`.
**Kulüp rolleri:** `owner` > `admin` > `editor` > `member`.

| Eylem | Ziyaretçi | Kullanıcı | Kulüp member | Kulüp editor | Kulüp admin | Kulüp owner | Platform editor | Platform admin |
|---|---|---|---|---|---|---|---|---|
| Public eser/portfolyo/magazin görüntüle | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Kendi eserini yükle/düzenle/sil | — | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Kulüp oluştur | — | ✅ (e-posta doğrulanmış) | | | | | | ✅ |
| Kulübün `members` paylaşımlarını gör | — | — | ✅ | ✅ | ✅ | ✅ | — | ✅ |
| Kulüp galerisine kendi eserini ekle | — | — | ✅ | ✅ | ✅ | ✅ | — | — |
| Kulüp galerisinden başkasının eserini çıkar | — | — | — | — | ✅ | ✅ | — | — |
| Paylaşım (duyuru/haber/etkinlik) taslağı yaz | — | — | — | ✅ | ✅ | ✅ | — | — |
| Paylaşım yayınla / zamanla | — | — | — | ✅ | ✅ | ✅ | — | ✅ (gizle) |
| Yarışma oluştur / jüri / sonuç | — | — | — | — | ✅ | ✅ | — | — |
| Yarışmaya katıl | — | eligibility'ye göre | ✅ | ✅ | ✅* | ✅* | | |
| Davet bağlantısı oluştur / iptal | — | — | — | — | ✅ | ✅ | — | — |
| Katılma isteklerini yanıtla | — | — | — | — | ✅ | ✅ | — | — |
| Üye çıkar / rol değiştir | — | — | — | — | ✅ (owner hariç, kendi rolünün altını) | ✅ | — | — |
| Kulüp ayarları / sil / sahiplik devri | — | — | — | — | ayarlar ✅ | ✅ | — | askıya al |
| Editoryal paylaşım (clubId = null) | — | — | — | — | — | — | ✅ | ✅ |
| Eser / paylaşım "seçki" yap (featured) | — | — | — | — | — | — | ✅ | ✅ |
| Şikâyet incele, içerik gizle, kullanıcı askıya al | — | — | — | — | — | — | — | ✅ |
| Canlı etkinlik oluştur / yönet / iptal et (11.1) | — | — | — | — | ✅ | ✅ | — | — |
| Kulüp üyelerine açık canlı etkinliği gör / katıl | — | — | ✅ | ✅ | ✅ | ✅ | — | gör ✅ |
| Tüm kullanıcılara açık canlı etkinliği gör / katıl | gör ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Canlı etkinlikte oy ver (11.4; ayrıca katılmış ve gönderi yapmış olmalı, kendi eserine değil; askıdaki/banlı değil) | — | tüm kullanıcılara açıksa ✅ | ✅ | ✅ | ✅ | ✅ | tüm kullanıcılara açıksa ✅ | ✅ |

\* Yönetici kendi kulübünün yarışmasına katılabilir mi: yarışma ayarı (`adminsCanEnter`, default false). Jüri olan katılamaz.

Uygulama: `apps/api/src/lib/permissions.ts` içinde `can(actor, action, resource)` saf fonksiyon + `assertCan`. Matrisin her hücresi bir testtir (`permissions-matrix.test.ts`, 8 sütun × satır; uçları sonraki görevlerde gelen eylemler de şimdiden tanımlı). Askıya alınmış kullanıcı ve `suspended` kulüp her yazma eyleminde reddedilir; askıdaki kulübü üyeleri görür ve ondan ayrılabilir. Kulüp görme: `active` + `public` herkese; private/pending/suspended yalnızca aktif üyelere ve platform adminine; silinmiş kulüp herkese 404. Banlı üye dışarıdan biri sayılır. Görülemeyen kulüpte her eylem 404, görülüp yetkisi olmayanda 403. Platform paneli (6.9): `/admin/*` uçları `platform.moderate` / `club.moderate` (platform admini), seçki `content.feature` (platform editörü ve admini); web'de `/admin` yalnızca bu rollere açılır (editör yalnızca "Seçki"yi görür), diğerlerine 404.

---

## §7 API

Taban: `/api/v1`. Auth: `/api/auth/*` (Better Auth). Doküman: `/api/docs` (Scalar), `/api/openapi.json`. Sayfalama: cursor tabanlı (`?cursor=&limit=`, limit ≤ 48). Tüm yazma uçları rate-limit'li.

**Me / profil / portfolyo**
| Method | Yol | Açıklama |
|---|---|---|
| GET | `/me` | Oturum kullanıcısı + profil + kulüp üyelikleri + okunmamış bildirim sayısı (header'daki zil, 6.8) |
| PATCH | `/me/profile` | Ad, soyad, unvan, bio, şehir, okul, linkler |
| GET | `/me/username-available?u=` | Uygunluk + öneri |
| PATCH | `/me/username` | 30 günde bir değiştirilebilir |
| POST | `/me/onboarding` | Karşılama adımı: `{ username, title?, wall, consents? }` tek transaction; onaylar eksikse (Google kaydı) zorunlu, kaydedilince portfolyo yayına girer |
| POST | `/me/media/upload-url` | `{ purpose: 'avatar'|'cover', mime, bytes }` → presigned PUT (avatar/kapak web'den de yüklenebilir). JPEG/PNG/WebP, ≤ 10 MB; tip ve boyut imzaya dahil |
| POST | `/me/media/complete` | `{ purpose, key }` → sahiplik + HEAD kontrolü, sharp ile yeniden kodlama (metadata silinir), public bucket'a yazar, profili günceller; ham yükleme her durumda silinir |
| GET / PUT | `/me/portfolio` | Blok verisini oku / kaydet (Zod doğrulamalı) |
| POST | `/me/portfolio/publish` | Yayına al |
| GET | `/me/artworks` | Panel listesi: sahibin tüm eserleri portfolyo sırasıyla (`private`, işlenen ve başarısız dahil; taslak/yükleniyor hariç) |
| PUT | `/me/artworks/order` | `{ artworkId, position }[]` (yalnızca taşınanlar, ≤ 100) |
| GET | `/me/artworks/:id` | Sahibin görünümü, her durumda (işlenirken takip için) |
| POST | `/me/delete` | Hesap silme isteği (30 gün; `{ username }` ile onay, hesap anında gizlenir) · `POST /me/delete/cancel` (bekleyen hesabın yapabildiği tek yazma) |
| GET | `/me/export` | KVKK veri dışa aktarma (Faz 10) |
| GET | `/profiles/:username` | Public profil + portfolyo verisi |
| GET | `/profiles/:username/artworks` | Görünürlüğe göre filtreli eserler |

**Eserler**
| Method | Yol | Açıklama |
|---|---|---|
| GET | `/artworks` | Genel galeri: `?medium=&tag=&sort=recent|popular|featured&cursor=` |
| GET | `/artworks/:id` | Detay (görünürlük kontrolü) |
| POST | `/artworks/drafts` | Taslak + presigned PUT URL'leri. Body: metadata + dosya bilgisi (`mime`, `bytes`, `width`, `height`, `sha256`), `uploadSessionId?`, `source: 'digitized'|'raw'` (varsayılan `digitized`). `raw`: dosya ham fotoğraftır (JPEG), PUT `raw/{artworkId}/frame-0.jpg`'ye gider; sunucu dijitalleştirmesi kapalıysa taslak açılmadan 503 `DIGITIZER_UNAVAILABLE` |
| POST | `/artworks/:id/upload-url` | `uploading` durumundaki taslak için aynı anahtar ve beyanla yeni presigned PUT (ilk URL 10 dk'da dolar; telefondaki kuyruk uygulama yeniden açılınca bununla devam eder). Başka durumda 409 · drafts ile ortak saatte 30 |
| POST | `/artworks/:id/complete` | Yükleme bitti → HEAD ile boyut/tip doğrula (beyanla aynı olmalı; değilse nesne silinir, `failed`) → `processing` → `artwork.process` işi. `processing`/`ready` iken tekrar çağrı değişiklik yapmaz |
| POST | `/artworks/:id/digitize` | Ham taslak için yeni çalıştırma (ROADMAP 9.4): `{ corners: [[x,y]×4] | null, enhance }` → 202 + durum. İlk çağrı fotoğrafı HEAD ile beyanla karşılaştırır ve `raw_frame` varlığını yazar. `digitize.run` işi kuyruğa girer; yalnızca son çalıştırma geçerli · saatte 60 |
| GET | `/me/artworks/:id/digitization` | Son çalıştırma: `run`, `pending|done|failed`, sonuç (köşeler, boyut, oran kaynağı, kalite skoru ve sorun kodları), sonucun kısa ömürlü imzalı URL'i |
| POST | `/artworks/:id/digitization/accept` | `{ run, quarterTurns }`: son ve bitmiş çalıştırma değilse 409 `DIGITIZE_RUN_STALE`. Sonuç depoda upload anahtarına kopyalanır, `digitized` varlığı yazılır, `processing` → `artwork.process` (dönüş sharp ile uygulanır); diğer çalıştırmaların dosyaları silinir. Aynı run için tekrar çağrı değişiklik yapmaz |
| PATCH | `/artworks/:id` | Metadata, görünürlük (public için `publicConsent: true` zorunlu) |
| DELETE | `/artworks/:id` | Soft delete + `artwork.delete-assets` işi |
| POST / DELETE | `/artworks/:id/like` | Beğen / geri al |

**Yükleme oturumları (QR)**
| Method | Yol | Kim | Açıklama |
|---|---|---|---|
| POST | `/upload-sessions` | web | `{ id, qrUrl, expiresAt }` (`qrUrl = APP_URL/m/yukle/<token>`) · kullanıcı başına aynı anda en fazla 3 açık oturum, dördüncüsü en eskisini iptal eder · saatte 20 |
| GET | `/upload-sessions/:id` | web | Durum + işlenen eserler (polling, 2 sn) |
| POST | `/upload-sessions/claim` | mobil | `{ token }` → oturum sahibi ile mobil kullanıcı aynı olmalı, değilse `UPLOAD_SESSION_ACCOUNT_MISMATCH`; süresi geçmiş `UPLOAD_SESSION_EXPIRED`, ikinci claim `UPLOAD_SESSION_CLAIMED` · `{ id, status, expiresAt }` · saatte 30 |
| POST | `/upload-sessions/:id/complete` | mobil | Yüklenen eser ID'leriyle kapat (oturumun eserlerinden olmalı) |
| DELETE | `/upload-sessions/:id` | web | İptal (bitmiş oturumda değişiklik yapmaz) |

**Kulüpler, davetler, üyeler**
| Method | Yol | Açıklama |
|---|---|---|
| GET | `/clubs` | Dizin: `?q=&city=&schoolType=&cursor=` (yalnızca `active` + `public`; ada göre, `searchText` sırası; şehir `normalize` ile tam eşleşir) |
| POST | `/clubs` | Oluştur (`CLUB_REQUIRES_APPROVAL=true` ise `pending`; e-posta doğrulanmamışsa `EMAIL_NOT_VERIFIED`; saatte 5) |
| GET / PATCH / DELETE | `/clubs/:slug` | Detay / ayarlar / sil (owner) |
| POST | `/clubs/:slug/media/upload-url` · `/media/complete` | Logo (512² kare) / kapak (1920×640) — admin ve owner; profil görseliyle aynı akış, EXIF silinir |
| GET | `/clubs/:slug/posts` | Kulüp sayfası Paylaşımlar sekmesi: `?page=` (11'lik, önce sabitli sonra en yeni); üyeler ve platform admini `members` görünürlüğünü de görür; kulübü göremeyene 404 |
| GET | `/clubs/:slug/members` | Üye listesi (üyeler ve platform admini; owner önce, sonra rol ve katılma sırası; e-posta yok). `?status=banned`: banlılar (admin/owner) |
| PATCH / DELETE | `/clubs/:slug/members/:userId` | Rol değiştir (`admin`/`editor`/`member`) / çıkar; `?ban=true` banlar; banlı kişide banı kaldırır |
| POST | `/clubs/:slug/transfer-ownership` | `{ toUserId }` (aktif üyeye; eski owner `admin` kalır; değilse `CLUB_TRANSFER_TARGET_INVALID`) |
| POST | `/clubs/:slug/leave` | Ayrıl (owner önce devretmeli) |
| GET / POST | `/clubs/:slug/invites` | Davet bağlantılarını listele / oluştur |
| DELETE | `/clubs/:slug/invites/:id` | İptal |
| GET | `/invites/:token` | Public önizleme: kulüp özeti, verilecek rol, `state`, görüntüleyenin rolü (token yanıtta yok) |
| POST | `/invites/:token/accept` | Katıl (giriş gerekli; kullanıcı başına 10/dk). Hatalar: `CLUB_INVITE_REVOKED` / `_EXPIRED` / `_EXHAUSTED` (410), `CLUB_ALREADY_MEMBER` (409), `CLUB_MEMBER_BANNED` (403) |
| POST / GET | `/clubs/:slug/join-requests` | Katıl (`open`) ya da istek gönder (`request`); `{ status: 'joined'|'pending' }` / bekleyen istekleri listele (admin/owner, eskiden yeniye) |
| DELETE | `/clubs/:slug/join-requests/mine` | Kendi bekleyen isteğini geri çek |
| PATCH | `/clubs/:slug/join-requests/:id` | `{ decision: 'approve'|'reject' }` (admin/owner) |
| GET | `/clubs/:slug/artworks` | Kulüp galerisi: `?page=` (24'lük, son eklenen önce; kulübü görebilen herkes); her öğede `removable` |
| GET | `/clubs/:slug/artworks/candidates` | Üyenin eklenebilecek kendi eserleri, `added` bayrağıyla (en çok 200) |
| POST / DELETE | `/clubs/:slug/artworks` · `/clubs/:slug/artworks/:artworkId` | `{ artworkId }` ekle (üye; tekrar eklemek bir şey değiştirmez) / çıkar (sanatçı ya da admin/owner) |

**Paylaşımlar (magazin)**
| Method | Yol | Açıklama |
|---|---|---|
| GET | `/posts` | Magazin akışı: `?type=&clubId=&featured=&cursor=` · önce şu an sabitli olanlar, sonra `publishedAt desc` (cursor: sabit, tarih, id) |
| GET | `/posts/:slug` | Detay (members görünürlüğü kontrolü) + gömülü public eserler (`artworks`) |
| POST | `/clubs/:slug/posts` | Kulüp paylaşımı taslağı: `{ type: 'news'|'announcement'|'event', title }` (editor/admin/owner; saatte 30) |
| GET | `/clubs/:slug/posts/manage` | Kulübün tüm paylaşımları (taslak, zamanlanmış, yayında), son değişen önce, en çok 100 (yazarlar) |
| GET | `/posts/:id/edit` | Editör ve önizleme için paylaşım: Tiptap JSON, `contentHtml`, durum, `updatedAt` (sürüm) |
| POST | `/editorial/posts` | Platform editoryal taslağı |
| PATCH / DELETE | `/posts/:id` | Düzenle (`expectedUpdatedAt` zorunlu; arada başkası kaydettiyse `CONFLICT` 409; dakikada 60) / sil (soft delete) |
| POST | `/posts/:id/publish` · `/schedule` · `/unpublish` · `/pin` | Şimdi yayınla / `{ publishAt }` (ileri, en çok 1 yıl; `POST_SCHEDULE_INVALID`) / taslağa geri al / `{ days: 7|30|null }`. Etkinlik başlangıçsız yayınlanmaz (`POST_INCOMPLETE`) |
| POST | `/posts/:id/media/upload-url` · `/media/complete` | `purpose: 'cover'` (1600×1000 kırpılır, paylaşıma hemen işlenir) / `'image'` (metin için; kırpılmaz, en çok 1600 px genişlik). İkisi de WebP, EXIF silinir, `posts/{postId}/` altında |

**Yarışmalar**
| Method | Yol | Açıklama |
|---|---|---|
| GET | `/competitions` | `?state=open|upcoming|past&page=` (24'lük; yalnızca listelenen kulüpler; açık: en yakın son tarih önce, yaklaşan: en yakın açılış, geçmiş: en yeni son tarih) |
| GET | `/competitions/:slug` | Detay: açıklama, kurallar, koşullar, jüri, katılım sayısı, duyuru/sonuç paylaşımının adresi, sonuçlananda kazananlar; `viewer`: `canEnter`, `blockedBy` (`sign_in`/`not_eligible`/`judge`/`admin`/`limit`), `manages`, kendi katılımları. Kulübü göremeyene ve taslağı yönetmeyene 404 |
| GET | `/clubs/:slug/competitions` · `/clubs/:slug/competitions/manage` | Kulüp sayfası sekmesi (`?page=`, yayınlananlar) / yönetim listesi (taslaklar dahil, admin/owner) |
| POST | `/clubs/:slug/competitions` | `{ title }` ile taslak (admin/owner; saatte 20) |
| GET | `/competitions/:id/manage` | Sihirbaz ve jüri için (her durumda, `updatedAt` sürüm) |
| PATCH / DELETE | `/competitions/:id` | Sihirbaz adımı (`expectedUpdatedAt` zorunlu, yoksa `CONFLICT`); yayından sonra koşullar, jüri ve açılmış başvurunun başlangıcı sabit, son tarih yalnızca ileri (`COMPETITION_LOCKED`); tarih sırası ve 1 yıl sınırı `COMPETITION_DATES_INVALID` / yalnızca taslak silinir |
| POST | `/competitions/:id/publish` · `/cancel` | Yayınla (eksikse `COMPETITION_INCOMPLETE`) → aynı transaction'da otomatik `competition` paylaşımı / iptal (paylaşımları `archived`) |
| POST | `/competitions/:id/media/upload-url` · `/media/complete` | Kapak (paylaşım kapağıyla aynı akış; duyuru paylaşımı aynı dosyayı gösterir) |
| GET | `/competitions/:id/candidates` | Katılabilecek kendi eserlerim, `entered` bayrağıyla |
| POST | `/competitions/:id/entries` | `{ artworkId, statement? }` (kendi, `ready`, `private` olmayan, izinli teknikte eser; `COMPETITION_ARTWORK_NOT_ELIGIBLE`, `COMPETITION_ENTRY_LIMIT`, `COMPETITION_CLOSED`); yarışma satırı kilitli; saatte 30 |
| DELETE | `/competitions/:id/entries/:entryId` | Geri çek (son tarihe kadar) |
| PATCH | `/competitions/:id/entries/:entryId` | Jüri: `{ shortlisted?, disqualified?, rank?, award? }` (son tarihten sonra, sonuçtan önce; değilse `COMPETITION_NOT_JUDGING`) |
| GET | `/competitions/:id/entries` | `?page=` (48'lik) `entriesVisibility`'ye göre (`always`: açılıştan, `after_deadline`: son tarihten sonra, `admins_only`: yalnızca yöneticiler; görünmüyorsa 403); jüri diskalifiyeleri ve kısa listeyi de görür |
| POST | `/competitions/:id/results` | `{ winners: [{ entryId, rank, award }] }` → `results_published` + otomatik `results` paylaşımı + eserlerde rozet + katılımcılara `competition.results` bildirimi |

**Canlı etkinlikler** (11.1, 11.2, `docs/EVENTS.md`)
| Method | Yol | Açıklama |
|---|---|---|
| GET | `/live-events` | `?state=upcoming|past&page=` (24'lük; listelenen kulüplerin tüm kullanıcılara açık etkinlikleri; yaklaşan ve canlı: en yakın başlangıç önce, geçmiş: bitenler) |
| GET | `/live-events/:slug` | Detay; `viewer`: `joined`, `canJoin`, `blockedBy` (`sign_in`/`not_eligible`/`full`/`closed`), `manages`. Kapsam dışına ve taslağı yönetmeyene 404 |
| GET | `/clubs/:slug/live-events` · `/clubs/:slug/live-events/manage` | Kulüp sekmesi (üyelere üyelerin etkinlikleri de) / yönetim listesi (taslaklar dahil, admin/owner) |
| POST | `/clubs/:slug/live-events` | `{ type, title }` ile taslak (admin/owner; saatte 20) |
| GET | `/live-events/:id/manage` | Sihirbaz ve lobi için: katılım kodu (lobi açıkken), katılımcılar |
| PATCH / DELETE | `/live-events/:id` | Sihirbaz adımı (`expectedUpdatedAt`, yoksa `CONFLICT`; `LIVE_EVENT_LOCKED`) / yalnızca taslak silinir |
| POST | `/live-events/:id/publish` · `/open-lobby` · `/cancel` | Yayınla (eksikse `LIVE_EVENT_INCOMPLETE`) + bağlı `event` paylaşımı / lobiyi aç (6 haneli kod) / iptal |
| POST | `/live-events/:id/join` · `/leave` | Katıl / ayrıl (yayında veya lobide; `LIVE_EVENT_FULL`, `LIVE_EVENT_CLOSED`); dakikada 20 |
| POST | `/live-events/join-by-code` | `{ code }` (açık lobi; `LIVE_EVENT_CODE_INVALID`, kapsam yine geçerli); dakikada 10 |
| POST | `/live-events/:id/media/upload-url` · `/media/complete` | Kapak (yarışmalarla aynı akış) |
| GET | `/live-events/:id/stream` | Canlı kanal (SSE): açılışta ve her değişiklikte tam `LiveEventState` (aşama, `serverNow`, son anlar, sayılar, `viewer`; yönetene kod ve katılımcılar), `id` = `revision`, `retry: 1000`, 15 sn'de bir yorum satırı; `Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no`. Göremeyene 404 |
| POST | `/live-events/:id/submissions` · `/submissions/complete` | Katılımcının eseri (çizim ve gönderim payı boyunca; `LIVE_EVENT_NOT_JOINED`, `LIVE_EVENT_CLOSED`, `LIVE_EVENT_SUBMISSION_LATE`); dakikada 10. Kanal durumu herkese `submissionCount`, gönderene `viewer.submittedAt`, yönetene gönderi listesi (süreli görsel bağlantısı, `digitized`) |
| GET | `/live-events/:id/state` | Aynı anlık görüntü; akış açılamazsa 2 sn'de bir yoklanır |
| POST | `/live-events/:id/pause-voting` · `/resume-voting` · `/skip-slide` · `/submissions/:submissionId/hide` | Kurucu (11.4, 11.8): oylama fotoğraflar kapanınca kendiliğinden başlar; duraklat / devam / `{ slideIndex }` ile o slaytı geç (çift tıklama bir kez) / eseri gösteriden çıkar (kayıtla) |
| POST | `/live-events/:id/share-results` | Kurucu (11.5, 11.8): sonuçlar son eserden 10 sn sonra kendiliğinden açılır, podyumdan sonra etkinlik biter; bitince sonucu kulüpte paylaş (bir kez, kapsama göre `members`/`public`) |
| POST | `/live-events/:id/votes` | `{ submissionId, score 1–5 }` → 201. Yalnızca gönderi yapan katılımcı (`LIVE_EVENT_NOT_JOINED`, `LIVE_EVENT_NOT_SUBMITTED`), kendi eserine değil (`LIVE_EVENT_OWN_WORK`), slaytın penceresinde (`LIVE_EVENT_VOTE_CLOSED`), bir kez (`LIVE_EVENT_VOTE_DUPLICATE`); `live_event.vote` (askıdaki hesap, banlı kişi oy vermez); genel yazma sınırı dakikada 60 |
| POST | `/live-events/:id/start-drawing` · `/extend-drawing` · `/end-drawing` · `/close-submissions` | Kurucu (admin/owner): lobiden çizimi başlat (katılım kapanır, kod silinir) / `{ minutes }` (1–60) ekle, pay da kayar / şimdi bitir, pay başlar / gönderimi erken kapat. Yanlış aşamada `LIVE_EVENT_LOCKED`; tekrar etmek bir şey değiştirmez. Yanıt `LiveEventState` |

**Diğer**
| Method | Yol | Açıklama |
|---|---|---|
| GET | `/home` | Ana sayfa toplu verisi (duvar + sayıları, manşet, magazin, açık yarışmalar, kulüp paylaşımları, yeni sanatçılar) — 60 sn önbellek (§8.7) |
| GET | `/search?q=` | Arama özeti: her türden ilk sonuçlar + toplam (sekme sayıları, hızlı arama) |
| GET | `/search/artists` · `/search/artworks` · `/search/clubs` | `?q=&cursor=&limit=` türün sayfalı sonuçları (5.6; tipli istemci için tür yolda). Sorgu `normalize` ile katlanır (≥ 2 karakter), `ILIKE` + `word_similarity` sırası; sanatçı: portfolyo yayında + aktif + **reşit değil**; eser: public galeri kuralı; kulüp: dizin kuralı (`active` + `public`) |
| GET | `/notifications` | Kendi bildirimlerin, en yeni önce: `?cursor=&limit=` (≤ 50; imleç son görülen id, UUIDv7 zamana göre sıralı) + `unreadCount` |
| POST | `/notifications/read` | `{ ids }` ya da `{ all: true }` → kalan `unreadCount` (başkasının id'si yok sayılır; dakikada 60) |
| POST | `/reports` | Şikâyet: `{ targetType, ref, reason, note? }` (saatte 10; tekrarı açık şikâyeti döner) |
| GET | `/admin/summary` | Açık şikâyet ve onay bekleyen kulüp sayısı |
| GET / PATCH | `/admin/reports` · `/admin/reports/:id` | Şikâyetler (`?status=`; açıklar en eskiden, hedefin bugünkü hâliyle) / yanıtla `{ decision: 'resolved'\|'rejected', resolution? }` |
| DELETE | `/admin/artworks/:id` · `/admin/posts/:id` | İçeriği kaldır (soft delete) |
| PUT / DELETE | `/admin/{artworks,posts}/:id/feature` · GET `/admin/featured` | Seçkiye al / çıkar / seçkidekiler (platform editörü de) |
| GET / POST | `/admin/clubs` · `/admin/clubs/:id/{approve,verify,unverify,suspend,unsuspend}` | Kulüpler (`?status=&q=`; bekleyenler en eskiden) / durum adımları |
| GET / POST | `/admin/users` · `/admin/users/:id/{suspend,unsuspend}` | Hesaplar (ad/kullanıcı adı ile, e-posta yok) / askı |
| GET | `/admin/audit-logs` | Audit log (`?targetType=`, en yeni önce) |
| GET | `/health` | Sağlık kontrolü (DB ping dahil) |

---

## §8 Kritik akışlar

### 8.1 Kayıt → otomatik portfolyo
1. Kullanıcı `/kayit`'ta e-posta/şifre veya "Google ile devam et" seçer. Kayıt formunda kullanım şartları + KVKK aydınlatma onayı ve "18 yaşından küçüğüm" beyanı vardır.
2. Better Auth `databaseHooks.user.create.after` → tek transaction'da:
   - `profiles` satırı: `firstName/lastName` Google'dan veya formdan; `username` = `slugify(ad + soyad)` → çakışırsa `efsunyilmaz`, `efsun.yilmaz`, `efsunyilmaz2`... Rezerve adlar (`admin`, `api`, `kesfet`, `magazin`, `kulupler`, `panel`, `giris`, `kayit`, `davet`, `m`, `u`, `ara`, `yardim`, `tuval`...) reddedilir.
   - `portfolios` satırı: varsayılan blok verisi (Hero, Gallery, About, Contact; duvar `gesso`, asma `salon`).
   - `consents` kayıtları. E-posta kaydında onaylar istekle birlikte gelir (yoksa kayıt reddedilir); Google kaydında `/hosgeldin` adımında alınır ve portfolyo o zamana kadar `draft` kalır.
3. Hook başarısız olursa `GET /me` eksik profili tespit edip `ensureProfile()` ile oluşturur (idempotent).
4. Google avatarı `profile.image` URL'si olarak kalmaz: `profile.import-avatar` işi görseli indirip kendi depolamamıza alır (kırık link olmaz).
5. Yönlendirme: `/hosgeldin` → kullanıcı adını onayla, unvan yaz, avatar, duvar rengi seç → `/@kullaniciadi`. Portfolyo boşken boş durum: "İlk eserini telefonundan ekle" + QR.
   - Giriş noktaları: e-posta doğrulandı sayfasındaki "Devam et" ve Google'ın `newUserCallbackURL`'si. `onboardedAt` boşken `/panel` `/hosgeldin`'e, doluyken `/hosgeldin` `/panel`'e yönlendirir.
   - Adım atlanamaz: `onboardedAt` boşken web'de her sayfa (`proxy.ts`; istemci tarafı geçişler dahil) `/hosgeldin?sonra=<sayfa>`'ya döner; açık kalanlar `/hosgeldin`, `/kullanim-sartlari`, `/kvkk` ve giriş/kayıt sayfaları. Tek çıkış "Çıkış yap". API de bu hesabı her oturumlu uçta `ONBOARDING_REQUIRED` (403) ile reddeder; açık olanlar yalnızca adımı bitirenler (`GET /me`, kullanıcı adı, avatar, `POST /me/onboarding`) ve hesap silme. Ziyaretçi gibi okumak serbesttir.
   - Avatar şimdilik `complete` isteği içinde senkron işlenir (küçük dosya). pg-boss gelince (4.3) iş kuyruğuna taşınabilir.

### 8.2 QR ile yükleme köprüsü
```
Web (masaüstü)                  API                         Mobil uygulama
──────────────                  ───                         ──────────────
"Eser ekle" ─► POST /upload-sessions
             ◄─ {id, qrUrl, expiresAt}
QR göster (qrUrl = https://<site>/m/yukle/<token>)
2 sn'de bir GET /upload-sessions/:id
                                                    Telefon kamerasıyla QR okunur
                                                    → Universal/App Link uygulamayı açar
                                                      (uygulama yoksa /m/yukle sayfası: indir)
                                                    veya uygulama içi "Web'e bağlan" tarayıcısı
                                POST /upload-sessions/claim {token} ◄─
                                (aynı hesap mı? süresi dolmadı mı?)
"Telefon bağlandı" ◄─ status=claimed
                                                    Çek → düzenle → bilgiler
                                POST /artworks/drafts {uploadSessionId} ◄─
                                ─► presigned PUT URL'leri
                                                    PUT dosyalar → depolama
                                POST /artworks/:id/complete ◄─
                                artwork.process işi (varyantlar)
"İşleniyor… / Hazır" ◄─ artworkIds + status
                                POST /upload-sessions/:id/complete ◄─
Eser kartları portfolyoda belirir
```
Kurallar:
- Token 256-bit rastgele, DB'de yalnızca SHA-256'sı. Tek kullanımlık claim. 10 dk içinde claim edilmezse `expired` (temizlik işi).
- QR **giriş yetkisi vermez.** Mobilde oturum yoksa önce giriş istenir, sonra claim devam eder. Farklı hesapla açılırsa "Bu kod başka bir hesaba ait" + hesap değiştir seçeneği.
- Web mobil tarayıcıda açıldıysa (UA + dokunmatik tespiti) QR yerine "Uygulamada aç" butonu (aynı link).
- Polling basit ve güvenilir; ileride SSE'ye geçilebilir (Render Free WebSocket/SSE trafiğinde uyumaz ama polling'e gerek kalmaz — şimdilik gerek yok).

### 8.2a Tarayıcıdan eser ekleme (ROADMAP Faz 12)
Uygulaması olmayan kullanıcı eserini telefonunun tarayıcısından ya da bilgisayardan ekler (kullanıcı kararı, 2026-12-04). "Eser ekle" penceresi önce **Bu cihazdan ekle**'yi (`/panel/eser-ekle`), sonra **Uygulamayla ekle**'yi (§8.2 QR) sunar; QR oturumu yalnızca ikincisi seçilince açılır. Akış uygulamanınkiyle (§9, `DIGITIZATION.md §5`) aynı uçları ve `packages/shared/src/upload` kurallarını kullanır; API'de istemci ayrımı yoktur:
```
Fotoğraf (dosya seç / sürükle-bırak / telefonda capture)
  → tarayıcıda dik çizilip JPEG'e yeniden kodlanır (uzun kenar ≤ 3200, EXIF ve konum düşer)
  → künye (checkDraft) → POST /artworks/drafts {source: 'raw'} → presigned PUT
  → POST /artworks/:id/digitize → GET /me/artworks/:id/digitization (1,5 sn'de bir)
  → sonuç, döndür → POST /artworks/:id/digitization/accept → artwork.process → portfolyo
```
- Kabul edilmeden bırakılan ham taslak silinir: adımdan çıkınca ve sayfa kapanırken (`pagehide`, `keepalive` DELETE); kaçan olursa gece temizliği.
- Dijitalleştirici yoksa (`DIGITIZER_UNAVAILABLE`) ya da başarısızsa "Fotoğrafı olduğu gibi ekle": ham taslak silinir, fotoğraf `source: 'digitized'` taslakla gider (PUT + complete).
- Köşe ayarı (12.3) aynı sayfaya eklenir.

**Canlı rehberli kamera (12.2).** Telefonda **Fotoğraf çek**, tarayıcıda kamera varsa tam ekran canlı kamerayı açar (`components/upload/live-camera.tsx`, `lib/camera/`); yoksa, izin verilmezse ya da açılamazsa `capture` girişi (telefonun kamera uygulaması). Aynı kamera canlı etkinlik gönderisinde de kullanılır (`EVENTS.md §9`).
```
getUserMedia (arka kamera, ideal 4096×3072)
  → 250 ms'de bir: createImageBitmap ile uzun kenarı 640 px kopya (yoksa sayfada tuvale çizilir)
  → Web Worker (frame-check.worker.ts; açılamazsa aynı iş sayfada): OffscreenCanvas'a çiz → analyzeFrame + detectQuad
  → frameIssues / settledIssues, smoothQuad, trackSteadiness, framingIssues   (packages/shared/src/camera)
  → çerçeve SVG'de kadmiyum çizgiyle; köşeler 600 ms sabit kalınca otomatik çekim
  → ImageCapture.takePhoto (yönü videoyla aynıysa) ya da tam boy video karesi (JPEG 0,95)
  → prepareFrame → toMatchingPhoto (oran %3 içinde değilse öneri yok) → suggestedCorners
```
- Uygulamayla aynı modüller ve eşikler (`DIGITIZATION.md §3`); uygulama bunları VisionCamera worklet'lerinde, web Worker'da çalıştırır. Burst web'de yok: tek kare.
- 12 MP videoyu sayfada tuvale çizmek telefonda bakış başına 80–450 ms sürüp bakışları saniyede 2'ye düşürüyordu (Xiaomi 2311DRK48G, Chrome 158); bitmap + Worker ile 4 bakış/sn, Worker'da 30–60 ms. Otomatik çekim kararı verdiği köşeleri doğrudan deklanşöre geçirir (son render'ınkini değil).
- Düzlük `devicemotion` yerçekimiyle (≤ 5 Hz); iOS izni dokunuşta istenir. Sensör yoksa gösterge görünmez.
- Otomatik çekim aç/kapa (varsayılan açık) `localStorage`'da (`tuval_camera_auto`). Rehberlik isteğe bağlıdır: deklanşör her zaman çalışır, uyarılar çekimi engellemez; yalnızca parlama/bulanıklık ve kenara değen eser otomatik çekimi bekletir.
- `Permissions-Policy: camera=(self)`: kamera yalnızca sitenin kendi sayfalarında açılır; çerçeveler ve başka origin'ler alamaz.

### 8.3 Görsel işleme hattı (`artwork.process`)
1. Mobil: dijitalleştirilmiş JPEG (uzun kenar ≤ 4096 px, kalite 0.92, sRGB) + isteğe bağlı orijinal kare. HEIC cihazda JPEG'e çevrilir.
2. `POST /artworks/drafts`: tip beyaz listesi (`image/jpeg`, `image/png`), boyut ≤ 25 MB, piksel ≤ 40 MP. Presigned PUT: 10 dk geçerli, `Content-Type` imzaya dahil.
3. `POST /complete`: `HeadObject` ile gerçek boyut ve tip kontrolü (R2 presigned POST boyut koşulu desteklemediği için kontrol burada). Uymuyorsa nesne silinir, `failed`.
4. Worker (sharp, `limitInputPixels` açık): EXIF yönüne göre döndür → tüm metadata'yı sil → sRGB → varyantlar `w320, w640, w1280, w2048` × `avif, webp` (+ `og` 1200×630 JPEG, eser duvar renginde paspartu ile) → 100 px'ten thumbhash → baskın renk + 5 renkli palet → `artwork_assets` → `status=ready` → bildirim + upload session güncelle.
5. Hata: 3 deneme (üstel geri çekilme), sonra `failed` + bildirim "Eser işlenemedi, tekrar dene".
6. Görünürlük değişince `artwork.move-assets`: `private` eserlerin varyantları private bucket'ta tutulur ve sahibine kısa ömürlü imzalı URL ile gösterilir; `profile/public` varyantlar public bucket'ta.

Depolama anahtarları (içerik hash'li → `Cache-Control: public, max-age=31536000, immutable`):
```
private: uploads/{userId}/{avatar|cover|artwork|club-logo|club-cover}/{uuid}   (tek kullanımlık; işlendikten sonra silinir)
         originals/{userId}/{artworkId}/{sha8}.jpg
         raw/{artworkId}/frame-{n}.jpg            (ham fotoğraf; eser silinene dek saklanır)
         raw/{artworkId}/preview.jpg              (canlı etkinlik eserinin telefondaki düzeltmesi, 11.3)
         digitized/{artworkId}/run-{n}.jpg        (çalıştırma sonucu; onaylanmayanlar onayda silinir)
public:  art/{artworkId}/{variant}-{sha8}.{avif|webp|jpg}
         avatars/{userId}/{sha8}.webp             (512×512)
         covers/{userId}/{sha8}.webp              (1920×640)
         clubs/{clubId}/{logo|cover}-{sha8}.webp
         posts/{postId}/{sha8}.webp
```

**Worker (`apps/api/src/jobs/`, Faz 4.3):** pg-boss kendi `pgboss` şemasında (Drizzle'ın dışında). API her zaman iş gönderir; `WORKER_INLINE=true` iken işleri aynı süreçte de çalıştırır, `false` ise ayrı süreç `pnpm --filter @tuval/api start:worker`. Her kuyrukta aynı anda tek iş (bellek), 3 deneme (`retryLimit: 2`, 30 sn'den başlayan üstel geri çekilme), 10 dk'da bitmeyen iş yeniden denenir.
- `artwork.process`: görsel bir kez çözülür (EXIF yönü, sRGB, 8 bit) ve her çıktı bu piksellerden yeniden kodlanır; metadata hiçbir çıktıda kalmaz. Varyant genişlikleri kaynağı geçmez (kaynağı aşan ilk genişlik kaynak genişliğinde üretilir, büyütme yok). Orijinal metadata'sız q95 JPEG olarak `originals/`'a (private) yazılır, tek kullanımlık yükleme silinir. Palet: 64 px örnek → median cut + k-means (5 renk, kapladığı alana göre sıralı; ilki `dominantColor`), `wallTint` = açık tema tonu (`packages/shared/src/color.ts`, koyu tema aynı fonksiyonla `dominantColor`'dan). Okunamayan dosya denemesiz `failed`; diğer hatalar son denemeden sonra `failed`. Sonuç kilitli satıra tek transaction'da yazılır; bu arada silinen eserin dosyaları temizlenir, görünürlüğü değişen eser için `artwork.move-assets` kuyruğa girer.
- `artwork.move-assets`: varyantları görünürlüğün istediği bucket'a kopyala → kaydı güncelle → diğer bucket'tan sil (tekrar çalıştırılabilir). Not: public'ten private'a geçen bir varyant CDN önbelleğinde süresi dolana kadar kalabilir; anahtarı tahmin edilemez (içerik hash'i) ve hiçbir yanıtta artık dönmez.
- `artwork.delete-assets`: kayıtlı varlıklar + `art/{id}/` ve `originals/{userId}/{id}/` klasörleri + yükleme; satırlar en son silinir.
- `cleanup.orphan-uploads` (her gece 03:00 İstanbul): 24 saatten eski yüklemeleri siler (eseri hâlâ `processing` olanlar hariç), 24 saattir `uploading` kalan taslakları `failed` yapar.
- Bildirimler (`artwork.processed`/`artwork.failed`) sahibine yazılır (6.8).
- Canlı etkinlik eseri (`liveEventId`) için `artwork.process`, etkinlik `drawing`…`results` arasındayken çalışmaz, 60 sn sonrasına yeniden kuyruğa girer: sahne dijitalleştirilmiş görüntüyü gösterir, varyantlar değil; AVIF/WebP üretimi tüm çekirdekleri doldurup aynı sunucudaki oyları yavaşlatıyordu (11.7, `docs/YUK-TESTI.md`). Etkinlik bitince varyantlar birkaç dakikada hazırlanır.

Anahtarların tek kaynağı `apps/api/src/lib/storage-keys.ts`; istemciden dönen anahtar yalnızca `parseUploadKey` ile kabul edilir. Depolama arayüzü (`lib/storage.ts`): presigned PUT/GET, HEAD, get/put, bucket'lar arası `copy` (sunucu tarafında; byte API'den geçmez), klasör `list`, `delete`/`deleteMany`/`deletePrefix` (R2 uyumu için tekil silmeler, en çok 8 paralel). Private nesneler sahibine 15 dk'lık presigned GET ile gösterilir; sayfa her açılışta yenisini ister.

### 8.4 Kulüp oluşturma ve davet bağlantısı
1. E-postası doğrulanmış kullanıcı `/kulupler/yeni`: ad, okul, okul türü, şehir, açıklama, katılım politikası. Oluşturan `owner` olur.
2. `CLUB_REQUIRES_APPROVAL=true` ise kulüp `pending`: yönetim paneli çalışır, ama dizinde görünmez ve paylaşımları magazine düşmez. Platform admin `/admin/kulupler`'den onaylar (isteğe bağlı "doğrulanmış" rozeti).
3. Admin `/kulupler/[slug]/yonetim/davetler` → "Davet bağlantısı oluştur": etiket, verilecek rol, son kullanma, kullanım limiti → `https://<site>/davet/<token>` + QR + kopyala.
4. Davet sayfası: kulüp önizlemesi. Oturum yoksa "Katılmak için giriş yap" (callbackURL davet sayfasına döner; kayıt da olur). Oturum varsa **"Kulübe katıl"** butonu — otomatik katılım yok (açık onay, CSRF güvenli).
5. `POST /invites/:token/accept` transaction: daveti `SELECT … FOR UPDATE` ile kilitle → kulübü kilitle → zaten üye/banlı mı → iptal/süre/limit kontrolü → üyelik oluştur (`inviteId`) → `useCount++` → `memberCount++` → audit log (`club.member.joined`) → `invite.accepted` bildirimi (davet sahibine, 6.8). Eşzamanlılık testi gerçek bağlantılarla: limiti 1 olan davete aynı anda iki kabul → biri `CLUB_INVITE_EXHAUSTED`.
   Web: `/davet/[token]` `noindex`, `no-store`, `Referrer-Policy: no-referrer`. Giriş/kayıt `?sonra=` ile davete döner (kayıt → e-posta doğrulama → hoş geldin zinciri boyunca taşınır). Yönetim: `/kulupler/[slug]/yonetim/davetler` (oluştur, kopyala, sunucuda üretilen SVG QR, iptal, kullanım sayısı).
6. Mobilde aynı link uygulamada `davet/[token]` ekranını açar.

### 8.5 Paylaşım yayınlama ve zamanlama
- Tiptap editörü (web): başlık, özet, kapak, içerik (paragraf, başlık, liste, alıntı, görsel, bağlantı). 5 sn'de bir taslak otomatik kaydedilir.
- Kayıtta `content` (JSON) → sunucuda HTML'e render → `sanitize-html` ile beyaz liste → `contentHtml`.
- "Şimdi yayınla" veya "Zamanla" (`publishAt`). Zamanlama: pg-boss `post.publish` işi `startAfter: publishAt` + her dakika çalışan güvenlik ağı işi (`posts.sweep-scheduled`) vadesi geçmiş taslakları yayınlar.
- **Uygulama (6.5):** `content` önce `postContentSchema` ile doğrulanır (`packages/shared/src/post/content.ts`: paragraf, h2/h3, listeler, alıntı, yatay çizgi, alt metinli görsel, eser gömmesi; kalın/italik/bağlantı; bağlantı yalnızca http(s)/mailto; derinlik 12, 5000 düğüm, 200 KB, 30 görsel; değilse `POST_CONTENT_INVALID`). HTML'i kendi küçük renderer'ımız üretir (`apps/api/src/lib/post-html.ts`; DOM ve Tiptap bağımlılığı yok), ardından `sanitize-html` aynı kısa beyaz listeyle geçer; `<img>` yalnızca paylaşımın kendi `posts/{postId}/{sha8}.webp` dosyasıysa kalır, bağlantılara `rel="noopener noreferrer nofollow"` eklenir. Her kayıt `expectedUpdatedAt` taşır (ms hassasiyetinde karşılaştırılır); arada başkası kaydettiyse 409 ve editör kaydetmeyi durdurur. Adres (slug) paylaşım ilk kez yayınlanana kadar başlığı izler, sonra sabit kalır; geri alınıp yeniden yayınlanan paylaşım ilk tarihini korur. Yayın işi tek `UPDATE … WHERE status='scheduled' AND publish_at <= now()` ile çalışır: iki kez çalışması zararsız, geri alınan ya da ileri zamanlanan paylaşıma dokunmaz. Kapak değişince eskisi metinde kullanılmıyorsa silinir; metinden çıkarılan içerik görsellerinin temizliği sonraya bırakıldı.
- **Web (6.5):** `/kulupler/[slug]/yonetim/paylasimlar` (liste + yeni taslak), `…/[id]` (editör: Tiptap 3, StarterKit'ten code/codeBlock/strike/underline kapalı; yapıştırılan `<img>` atılır, görsel yalnızca yükleme düğmesiyle ve alt metinle girer), `…/[id]/onizleme` (son kaydın sunucu HTML'i, `PostBody` ile). Otomatik kayıt son değişiklikten 5 sn sonra; sayfadan çıkarken `keepalive` ile; tüm yazmalar tek kuyrukta (`apps/web/lib/post-saver.ts`). Yönetim bölümüne editörler de girer, yalnızca "Paylaşımlar"ı görür.
- Yayında: `visibility=public` ve kulüp `active` ise magazine düşer; `members` ise yalnızca kulüp sayfasında üyelere. İlk yayında üyelere `club.post_published` bildirimi (6.8; zamanlanmış yayında iş ilk yayını ayrı bir `UPDATE` ile seçer, geri alınıp yeniden çıkan paylaşım bildirim üretmez). Web önbelleği `revalidateTag` ile tazelenir (8.8).

### 8.6 Yarışma yaşam döngüsü
```
draft ──publish──► published ──(submissionDeadline geçti)──► judging ──results──► results_published
  │                   │  açık = startsAt ≤ şimdi < submissionDeadline
  └──cancel──────────►└──cancel──► cancelled
```
- Yayınlanınca `competition` tipinde paylaşım otomatik oluşur (magazinde görünür).
- Katılım: kullanıcı kendi `ready` eserlerinden seçer; eligibility, `allowedMedia`, `maxEntriesPerUser`, tarih kontrolü. Eser katılım sırasında silinemez (önce geri çekilmeli).
- Son tarihten 24 saat önce katılımcılara ve (eligibility = club_members ise) katılmamış üyelere hatırlatma bildirimi.
- Jüri ekranı: katılımları büyük görüntüleme, kısa liste işaretleme, sıra/ödül atama. Sonuç yayınlanınca `results` paylaşımı + kazanan eserlerde rozet + bildirim.
- Halk oylaması Backlog'da (`judgingMode`).
- **Uygulama (6.7):** Sihirbaz (`/kulupler/[slug]/yonetim/yarismalar/[id]?adim=bilgi|kurallar|kosullar|onizleme`) her adımı ayrı `PATCH` ile kaydeder; önizleme kayıtlı hâli gösterir, eksik varsa "Yayınla" kapalı. Yayın, duyuru paylaşımını (açıklama paragrafları + kurallar listesi, kapak aynı dosya) aynı transaction'da yazar; yarışma düzenlendikçe duyuru başlık/metin/kapakta onu izler. Son tarihte `competitions.sweep-deadlines` (her dakika) tek `UPDATE` ile `judging` yazar. Jüri ekranı (`…/[id]/juri`) kulübün admin/owner'larına açıktır (`judges` alanı gösterilir ve katılımı engeller): büyük görüntüleme diyaloğu (ok tuşlarıyla gezinme), kısa liste, diskalifiye, sıra + ödül (her biri ayrı kayıt), "Sonuçları yayınla" sıralı katılımları gönderir. Sonuç paylaşımı her kazanan için "**Ödül** — Ad Soyad, *Eser*" paragrafı ve eser gömmesinden oluşur (sabit metin yok; tür rozeti "Sonuçlar" der). Rozet: `GET /artworks/:id` → `awards` (sonuçlanmış yarışmalardaki sıralar), eser sayfasında künyenin altında. Katılımı süren eser silinemez (`ARTWORK_IN_COMPETITION`); gizlenen ya da sanatçısı askıya alınan eser listelerden düşer, satırı kalır. Katılım eşzamanlılık testi gerçek bağlantılarla (kişi başı 1'lik yarışmaya aynı anda iki katılım → biri `COMPETITION_ENTRY_LIMIT`).

### 8.7 Ana sayfa ve magazin sıralaması (v1: basit ve açıklanabilir)
- **Duvar (hero):** son 30 günde `featuredAt` olan public eserlerden en fazla 8 + son public eserlerden 16; sanatçı başına en fazla 2; günlük tohumlu karıştırma (her gün farklı, gün içinde sabit).
- **Manşet:** en son `featuredAt` olan paylaşım; yoksa en son yayınlanan.
- **Magazin listesi:** `pinnedUntil > now` olanlar önce, sonra `publishedAt desc`.
- **Açık yarışmalar:** `submissionDeadline asc` (en yakın son tarih önce).
- **Yeni sanatçılar:** son 14 günde ilk public eserini yayınlayan profiller.
- **Uygulama (Faz 5.2, `apps/api/src/modules/home/`):** seçim saf fonksiyon (`selection.ts`): önce seçki (en yeni seçim önce, en çok 8), sonra son eserler (en çok 16), sanatçı başına toplam 2; boşalan seçki yeri son eserlere verilmez. Karıştırma tohumu İstanbul saatiyle gün (`YYYY-MM-DD`, mulberry32). Aday: `ready` + `public` + silinmemiş + portfolyo yayında + hesap aktif. Yeni sanatçı = şu an public eserlerinin en eskisi son 14 günde; en çok 8 sanatçı, en yeni 2 eseri. Manşet = en son seçilen paylaşım, yoksa en yeni; liste manşet hariç 4 (sabitli önce). Yanıt herkese aynı: süreç içi tek kayıt, 60 sn veya gün değişince yenilenir, eşzamanlı istekler tek derlemeyi paylaşır, hatalı derleme tutulmaz; `Cache-Control: public, max-age=60`. "Kulüplerden" (6.1): listelenen kulüplerin en yeni 3 public paylaşımı, manşette ve listede görünenler hariç. Açık yarışmalar (6.7): listelenen kulüplerin başvurusu açık en çok 3 yarışması, en yakın son tarih önce.

### 8.8 Önbellek ve tazeleme
- Veri önbelleği etiketli `fetch`: `next: { revalidate, tags }` ile istek başına render edilen sayfalarda API yanıtı paylaşılır; etiketler (`packages/shared/src/cache-tags.ts`) `artwork:{id}`, `profile:{username}`, `club:{slug}`, `home`, `gallery`, `posts`, `search`, `clubs`, `competitions` (6.7: `/yarismalar`, `apps/web/lib/competitions.ts`, 60 sn; yarışma sayfası izleyene göre değiştiği için önbelleksiz). Uygulananlar: ana sayfa (`apps/web/lib/home.ts`, `HOME_TAG`, 60 sn; Faz 5.3), Keşfet (`apps/web/lib/gallery.ts`, `GALLERY_TAG`, 60 sn; Faz 5.4), magazin (`apps/web/lib/magazine.ts`, `POSTS_TAG`, 60 sn; Faz 5.5), arama (`apps/web/lib/search.ts`, `SEARCH_TAG`, 60 sn; Faz 5.6). `artwork:` ve `profile:` gönderilir ama henüz kullanılmaz: portfolyo ve eser sayfaları sahibine göre değiştiği için (çerez iletilir) önbelleksiz render edilir.
- **Cache Components (`cacheComponents`) kapalı (5.3 kararı).** Açıkken statik kabuk önce gönderildiği için istek anındaki `notFound()` 404 yerine `200 + noindex` döner (bilinmeyen/gizli portfolyo ve eserler) ve önceki sayfa `<Activity>` ile DOM'da gizli kalır (`:root:has([data-page-wall])` duvar renkleri sızar). Yeniden açılacaksa önce bu iki konu çözülmeli (404 için `proxy.ts` kontrolü).
- **Tazeleme (Faz 5.7).** Servisler bir içerik olayı bildirir (`apps/api/src/lib/revalidate.ts`, `Revalidator`); olay etikete çevrilir, aynı turdaki etiketler birleştirilip web'in `POST /internal/revalidate` ucuna `Authorization: Bearer REVALIDATE_SECRET` ile gönderilir (3 sn zaman aşımı; hata yalnızca `warn` log'u, isteği bozmaz; `WEB_REVALIDATE_URL`/`REVALIDATE_SECRET` boşsa gönderilmez ve sayfalar 60 sn'de kendiliğinden yenilenir). Uç `/api` altında değil, çünkü `/api/*` API'ye yönlendirilir; anahtar tanımlı değilse 404, yanlışsa 401, bilinmeyen etiket 400. Web `revalidateTag(tag, { expire: 0 })` kullanır: gizlenen bir eser bir ziyaret daha görünmesin diye eski veri sunulmaz.

  | Olay | Kaynak | Etiketler |
  |---|---|---|
  | `artwork` | işlenip hazır olma, künye/görünürlük düzenleme, silme (yalnızca `ready` eserler) | `artwork:{id}`, `profile:{u}`; eser önce ya da sonra public ise + `home`, `gallery`, `search`, `posts` |
  | `portfolio` | sıralama, blok/sayfa ayarı kaydı | `profile:{u}` |
  | `artist` | ad/unvan, avatar/kapak, kullanıcı adı (eski + yeni), karşılama adımı, silme isteği/iptali | `profile:{u…}`, `home`, `gallery`, `search`, `posts` |
  | `club` | oluşturma (listeleniyorsa), ayarlar, silme, sahiplik devri, ayrılma; kulüp galerisine ekleme/çıkarma ve galerideki bir eserin değişmesi (yalnızca `club:{slug}`) | `club:{slug}`; kulüp önce ya da sonra listeleniyorsa + `clubs`, `search`, `posts`, `home` |
  | `post` | yayınlama (şimdi ya da zamanlanmış iş), yayındayken kayıt/kapak/sabitleme, geri alma, silme (taslaklar olay üretmez) | `club:{slug}`; önce ya da sonra magazindeyse (yayında + `public` + kulüp listeleniyor) + `posts`, `home` |
  | `competition` | yayınlama, yayındayken düzenleme/kapak, son tarihin geçmesi (tarama), iptal, sonuçlar | `club:{slug}`; kulüp listeleniyorsa + `competitions`, `home` (sonuçlarda kazanan eserler için ayrıca `artwork` olayı) |

  Beğeniler etiket tetiklemez (sık; "beğenilen" sırası 60 sn'de tazelenir). `home` etiketi API'nin kendi süreç içi ana sayfa önbelleğini de boşaltır; worker ayrı süreçteyse (`WORKER_INLINE=false`) o önbellek 60 sn'de kendiliğinden yenilenir. Seed web'i bilgilendirmez.

---

## §9 Mobil uygulama yapısı (Expo Router)

```
apps/mobile/app/
├─ _layout.tsx                  # providers (Query, Auth, Theme), fontlar, splash
├─ (auth)/giris.tsx, kayit.tsx, hosgeldin.tsx
├─ (tabs)/_layout.tsx           # 5 sekme
│  ├─ index.tsx                 # Akış: duvar + magazin
│  ├─ kesfet.tsx
│  ├─ ekle.tsx                  # ortadaki büyük buton → yukle modalını açar
│  ├─ kulupler.tsx              # kulüplerim + keşfet
│  └─ profil.tsx                # kendi portfolyom
├─ yukle/_layout.tsx            # modal stack
│  ├─ index.tsx                 # kaynak seç: kamera / galeriden / web'e bağlan (QR tara)
│  ├─ kamera.tsx                # rehberli çekim (Faz 9'da gelişir)
│  ├─ duzenle.tsx               # köşe ayarı, döndür, önce/sonra
│  ├─ bilgiler.tsx              # başlık, yıl, teknik, boyut, etiket, görünürlük
│  └─ gonder.tsx                # ilerleme, yeniden dene
├─ m/yukle/[token].tsx          # QR universal link hedefi → claim → yukle
├─ davet/[token].tsx
├─ u/[username].tsx · eser/[id].tsx · magazin/[slug].tsx · yarismalar/[slug].tsx
├─ kulupler/[slug]/index.tsx, uyeler.tsx, yonetim/… (temel yönetim: paylaşım taslağı okuma, davet paylaş)
└─ ayarlar/index.tsx, hesap.tsx, bildirimler.tsx
```
- Deep link'ler: özel şema `tuval://` (geliştirme) + Universal Links (iOS) / App Links (Android) `https://<site>/m/yukle/*`, `/davet/*`, `/@*`. Web `/.well-known/apple-app-site-association` ve `assetlinks.json` sunar (Faz 10'da gerçek değerler).
- Yükleme kuyruğu: dosyalar uygulama belgeler klasörüne kopyalanır, kuyruk durumu kalıcı tutulur (MMKV/SecureStore değil, `expo-sqlite` veya `expo-file-system` JSON); uygulama kapanıp açılınca kaldığı yerden devam eder.
- Yükleme akışı (ROADMAP 8.4, Kasım 2026): `(app)/yukle/` modal yığını (kaynak → kamera → düzenle → bilgiler → gönder), mantık `src/features/upload/`. Çekim `expo-camera` (en büyük `pictureSize`, kalite 1), galeri `expo-image-picker`; fotoğraf önce `expo-image-manipulator` ile düzlenir (EXIF yönü, HEIC → JPEG, uzun kenar ≤ 5120). v0 dijitalleştirme cihazda: 4 köşe tutamacından 3×3 homografi (`homography.ts`, saf ve testli), `@shopify/react-native-skia` CPU yüzeyinde perspektif + çeyrek dönüş, JPEG q92, uzun kenar ≤ 4096; SHA-256 `expo-crypto`. Kuyruk `Paths.document/uploads/` altında (görsel + `queue.json`); adımlar `draft → put → complete → done` saf durum makinesinde (`queue-state.ts`), ağ hatasında 5 sn'den 5 dk'ya üstel bekleme, uygulama ön plana gelince / ağ dönünce / açılışta devam; süresi dolan URL `POST /artworks/:id/upload-url` ile yenilenir. PUT `File.upload` (ilerleme olaylı). Uygulama tamamen kapalıyken yükleme sürmez, açılınca kaldığı adımdan devam eder. Sistem belge tarayıcısı denenmedi (renk sadakati Faz 9.1 ölçümünde).
- Sunucu dijitalleştirmesi (ROADMAP 9.4, Kasım 2026): kaynak → bilgiler → `yukle/incele` (önce/sonra kaydırıcısı Gesture Handler + Reanimated, otomatik iyileştirme anahtarı, döndür, "Köşeler" → `yukle/duzenle?mod=sunucu`, kalite sonucu ve sorun koduna göre ipucu `tr.json`'dan). Saf kurallar `src/features/digitize/state.ts` (testli), çağrılar `api.ts`. Sunucu yoksa veya iş başarısızsa `duzenle` cihazda v0 olarak açılır ve kuyruk eskisi gibi çalışır. Telefonda denemek için `S3_ENDPOINT` telefondan erişilebilir olmalı (`adb reverse tcp:9000 tcp:9000` veya LAN IP; o durumda `DIGITIZER_STORAGE_HOSTS` de aynı host).
- QR ve deep link'ler (ROADMAP 8.5, Kasım 2026): `tuval://m/yukle/<token>` ve `tuval://davet/<token>` kök seviyedeki kapı ekranlarına (`src/app/m/yukle/[token].tsx`, `src/app/davet/[token].tsx`) düşer; bunlar `Stack.Protected` gruplarının dışında olduğu için her oturum durumunda açılır. Giriş yoksa link AsyncStorage'da 30 dk saklanır (`lib/pending-link.ts`) ve uygulama hazır olunca açılır. Asıl ekranlar: `(app)/yukle/baglan` (claim; uyuşmazlıkta "Hesap değiştir") ve `(app)/katil/[token]` (önizleme + açık katılım). Uygulama içi tarayıcı `(app)/yukle/tara` (expo-camera, yalnızca QR) herhangi bir host'taki `/m/yukle/…` ve `/davet/…` adresini tanır (`lib/app-link.ts`); token tek sırdır ve claim zaten aynı hesabı ister. Claim edilen oturum `features/upload/web-session.ts`'de kalıcıdır (telefon saatiyle 29 dk); bağlıyken taslaklar `uploadSessionId` taşır, "Bitir" sonrası oturumun eserleri kuyruktan çıkınca `complete` gönderilir. Oturum bittiği için reddedilen taslak (404/409/410) bağlantısız yeniden gönderilir. https Universal/App Links (intent filter + `assetlinks`) Faz 10.2'de, gerçek domain ile.
- Yönetim ekranları (ROADMAP 8.6, Kasım 2026): `(app)/duzenle/` altında profil, Eserlerim, eser düzenle ve duvar; mantık `src/features/manage/` (testli `reorder.ts`, `profile-form.ts`). Sıralama web gibi fractional indexing: sürüklenen eser için komşularının arasından tek `position` üretilir ve `PUT /me/artworks/order`'a yalnızca o gider. Avatar web'le aynı presigned akış; API yeniden kodlar. Kendi eserleri ve portfolyosu imzalı URL içerdiği için kalıcı önbelleğe yazılmaz (`meta.persist: false`). Kayıttan sonra oturum `refreshMe` ile yerinde tazelenir; `reload` yalnızca oturum gerçekten değiştiğinde kullanılır.
- Kulüpler (ROADMAP 8.7, Kasım 2026): okuma ekranları `(app)/kulupler/[slug]`, `(app)/yarismalar/[slug]`, modal `kulupler/galeri/[slug]` ve `yarismalar/katil/[id]`; yönetim `(app)/kulupler/yonetim/` (sahip ve yöneticiler her şeyi, editörler yalnızca paylaşımları görür; yetkiyi yine API denetler). Mantık `src/features/clubs/` (testli: katılma eylemi, hata kodları, kalan süre, tarih girişi, düz metin ↔ Tiptap, yarışma formu yaması). Paylaşım metni telefonda yalnızca düz paragraf, satır sonu ve `##`/`###` başlıklardan oluşuyorsa düzenlenir; daha zengin içerik web'de kalır, böylece telefondan kayıt biçim düşürmez. Yayındaki yarışmada kilitli alanlar tekrar gönderilmesin diye yalnızca değişen alanlar PATCH edilir. Yönetim verisi (`club-manage-*`) cihazda kalıcı tutulmaz.
- Push (ROADMAP 8.8, Kasım 2026): `expo-notifications`; mantık `src/features/push/` (testli: bildirim cümlesi, dokununca açılacak ekran — yalnızca uygulama içi yol kabul edilir). Tercih cihazda (AsyncStorage `tuval_push`: hiç sorulmadı / açık / kapalı); açınca izin + `getExpoPushTokenAsync({ projectId })` + kayıt, uygulama ön plana gelince token yeniden verilir, izin geri alınmışsa silinir; çıkıştan önce token silinir. `PushRunner` gelen push'ta listeyi ve okunmamış sayısını tazeler, dokunulan push'u (soğuk açılış dahil, `useLastNotificationResponse`) açar ve okundu işaretler. Ekranlar `(app)/bildirimler` (Profil'den, açılınca hepsi okundu) ve `(app)/ayarlar/bildirimler` (tek anahtar). Android FCM: `google-services.json` repoda değil, EAS dosya değişkeni `GOOGLE_SERVICES_JSON`; FCM V1 servis hesabı anahtarı EAS credentials'ta (`apps/mobile/README.md` §7).
- Tema ve cilalama (ROADMAP 8.9, Kasım 2026): ekranlar pigment değil rol kullanır (`text`, `muted`, `paper`, `wall`, `passepartout`, `accent`/`onAccent`, durum renkleri, `border`/`input`/`cetvel`, `wallTheme`); iki şema `src/theme/palette.ts`'de `@tuval/tokens`'tan türetilir, AA testi her rolü her zeminde denetler. Stiller `makeStyles((c) => …)` ile şema başına bir kez üretilir, satır içi renkler `useColors()`'tan gelir. Şema `useColorScheme()`'dan; Ayarlar → Görünüm tercihi AsyncStorage `tuval_scheme`'de, açılışta splash kalkmadan `Appearance.setColorScheme` ile uygulanır. Kamera, köşe düzenleme, ışık kutusu ve QR tarayıcı her şemada koyu stüdyo (`pigments`), QR kodu her şemada açık zeminde. Hata: kök ve `(app)` düzenlerinde Expo Router `ErrorBoundary` (`components/error-screen.tsx`), bilinmeyen bağlantı `+not-found`. Haptikler yalnızca `src/lib/haptics.ts`'den.
- Okuma ekranları (ROADMAP 8.3, Kasım 2026): sunucu verisi TanStack Query 5 ile; yanıtlar `@react-native-async-storage/async-storage`'a 24 saat kalıcı yazılır (yalnızca başarılı yanıtlar, uygulama sürümü değişince ve çıkışta silinir), uygulama çevrimdışı da son hâliyle açılır. Görseller `expo-image` (thumbhash, disk önbelleği, Android'de WebP varyantı). Magazin gövdesi WebView'suz: API'nin sanitize ettiği HTML `htmlparser2` ile ayrıştırılıp native bileşenlere çevrilir (`src/lib/post-html.ts`), izin listesi dışı etiketler metni kalarak düşer. Asma düzenleri: salon 2 sütun (her eser kısa sütuna), göz hizası yatay snap şerit, ızgara 2 sütun eşit hücre + paspartu.
- Monorepo: Expo'nun güncel monorepo rehberini uygula; pnpm ile sorun çıkarsa `.npmrc` içinde `node-linker=hoisted`.
- Stil: `packages/tokens`'ın TS çıktısı. NativeWind'in Tailwind v4 uyumlu sürümü kurulumdan önce kontrol edilir; uyumsuzsa `StyleSheet` + token nesnesi kullanılır (token paketi sayesinde değişiklik ucuz).
  - Karar (ROADMAP 8.1, Kasım 2026): Expo SDK 58 (RN 0.88). NativeWind v5 hâlâ RC ve SDK 57'de test edilmiş, bu yüzden `StyleSheet` + `@tuval/tokens` (`apps/mobile/src/theme`). Fontlar `expo-font` config plugin'iyle build'e gömülür (Android'de ağırlığa göre tek aile adı: `SchibstedGrotesk`, `Newsreader`, `IBMPlexMono`). pnpm izole kurulum sorunsuz çalıştı (`nodeLinker: hoisted` gerekmedi). Development build EAS Build'de (`apps/mobile/eas.json`, `development` profili); kurulum adımları `apps/mobile/README.md`.

---

## §10 Kimlik doğrulama detayları

- Better Auth sunucusu `apps/api/src/auth/index.ts`; Hono'da `app.on(['GET','POST'], '/api/auth/*', c => auth.handler(c.req.raw))`.
- `emailAndPassword: { enabled: true, requireEmailVerification: true }` · doğrulama ve şifre sıfırlama e-postaları (dev: Mailpit, prod: Resend).
- `socialProviders.google`: web OAuth (redirect `…/api/auth/callback/google`) + mobil için ID-token girişi. Google her platform için ayrı Client ID verir; `clientId` dizi olarak (web, android, ios) tanımlanır.
- Mobil v1: tarayıcı tabanlı `signIn.social` (Better Auth Expo eklentisi). v2: `@react-native-google-signin/google-signin` ile native hesap seçici → `signIn.social({ provider: 'google', idToken: { token } })`.
  - Karar (ROADMAP 8.2, Kasım 2026): mobil doğrudan native akışla başladı. Tarayıcı akışında Google dönüşü `BETTER_AUTH_URL`'e (web origin'i) yapılıyor; geliştirmede bu `localhost` ve Google yerel ağ IP'lerini dönüş adresi kabul etmiyor, yani telefonda denenemiyordu. Native akışta dönüş adresi yok: `webClientId` = web istemcisi, token'ın `aud`'u o, API'nin `clientId` dizisi zaten kabul ediyor. Android'de Google Cloud'da paket adı + imza SHA-1'iyle bir Android istemcisi tanımlı olmalı (`apps/mobile/README.md`). Paketin ücretsiz sürümü Android'de eski Google Sign-In SDK'sını kullanır; Credential Manager'lı sürüm ücretli olduğu için alınmadı.
  - Mobil oturum: cookie `expo-secure-store`'da, tipli API istemcisi her isteğe `cookie` başlığıyla ekler (`credentials: 'omit'`, platformun cookie kavanozu karışmaz). Native istekler `Origin` göndermediği için API'nin CSRF kontrolüne takılmaz. E-posta doğrulama bağlantısının dönüşü `tuval://giris?dogrulandi=1`.
- **iOS notu:** Uygulama Google ile giriş sunuyorsa App Store incelemesi "Sign in with Apple"ı da isteyebilir → Faz 10'da eklenir.
- `trustedOrigins`: web origin'i, `tuval://`, geliştirmede `exp://`.
- Cookie: `httpOnly`, `secure` (prod), `sameSite=lax`. Web'den API'ye aynı origin üzerinden gidildiği için üçüncü taraf cookie sorunu yoktur. Özel domain alınınca alternatif: `api.<domain>` + `crossSubDomainCookies`.
- RSC'de oturum: sunucu tarafında gelen cookie'yi API'ye ileterek `GET /api/auth/get-session`. `proxy.ts` yalnızca cookie varlığına bakan iyimser yönlendirme yapar; asıl kontrol sayfa/layout ve API'dedir.
- Platform rolleri `user.platformRole` ek alanında; rol değişikliği API'de yok, yalnızca operatör CLI'ı `pnpm --filter @tuval/api admin:role <e-posta> <user|editor|admin>` + audit log (`user.role_changed`, aktörsüz). İlk admin böyle atanır; e2e testleri de bunu kullanır.

---

## §11 Güvenlik ve sağlamlık kontrol listesi

- [ ] Her girdide Zod; her yanıtta çıktı şeması (fazla alan sızmaz).
- [ ] Her service'te `assertCan`; matris testleri.
- [ ] Rate limit: auth (Better Auth dahili), upload-url (kullanıcı başına 30/saat), invite accept (kullanıcı başına 10/dk — giriş gerekli; proxy arkasında IP güvenilir değil), rapor (10/saat), arama (60/dk). Tek instance'ta bellek içi; çoklu instance'ta Postgres store.
- [ ] CORS: yalnızca web origin'i. Hono `csrf()` (Origin kontrolü) yazma uçlarında. Mobil istekler Bearer/cookie + Origin muafiyeti Better Auth Expo eklentisiyle.
- [ ] Güvenlik başlıkları: web'de CSP (görsel CDN ve R2 domain'i izinli), HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`; API'de Hono `secureHeaders()`.
- [ ] Yükleme: tip beyaz listesi, HEAD ile boyut doğrulama, sharp ile yeniden kodlama (zararlı yük taşıyan dosyaları etkisizleştirir), `limitInputPixels`, EXIF/GPS silme.
- [ ] HTML: Tiptap çıktısı sunucuda sanitize; istemcide `dangerouslySetInnerHTML` yalnızca sanitize edilmiş alanla.
- [ ] Kaynak ID'leri tahmin edilemez; listelemeler görünürlük filtresiz dönmez; `members` paylaşımları ve `private` eserler testle korunur.
- [ ] Sırlar yalnızca env'de; `env.ts` eksik değişkende uygulamayı başlatmaz.
- [ ] Bağımlılık güncellemeleri: Dependabot/Renovate (ücretsiz); CI'da `pnpm audit --prod`.
- [ ] Yedek: Neon'un kendi geri yükleme penceresine ek olarak GitHub Actions cron ile haftalık `pg_dump` → private R2.
- [ ] Loglar: pino, istek ID'si, kullanıcı ID'si; e-posta/token/şifre loglanmaz.
- [ ] Hesap silme uygulama içinden yapılabilir (Play Store ve App Store şartı).
- [ ] 18 yaş altı beyanlı profiller: arama motorlarına `noindex`, şehir/okul alanları public'te gizli, iletişim linkleri varsayılan kapalı.

---

## §12 Gözlemlenebilirlik, test, CI

- **Birim:** Vitest — `text.ts`, `permissions.ts`, portfolyo şema migrasyonları, service'ler.
- **API entegrasyon:** Vitest + Hono `app.request()` + Docker Postgres test veritabanı (her test dosyası transaction içinde, sonunda rollback) + fabrika fonksiyonları.
- **Web uçtan uca:** Playwright — kayıt → portfolyo oluştu; kulüp oluştur → davet → ikinci kullanıcı katılır; paylaşım zamanla → yayınlanır; QR oturumu oluşur ve süresi dolar; görünürlük `private` eser başkasına görünmez.
- **Mobil:** Maestro akışları (giriş, yükleme) — isteğe bağlı ama önerilir.
- **Görsel kontrol:** Playwright ekran görüntüleri (ana sayfa, portfolyo 3 asma düzeni, eser detay, magazin yazısı) 360 / 768 / 1440 px.
- **CI (`.github/workflows/ci.yml`):** pnpm cache → lint → typecheck → test (postgres service container) → build web + api. Turborepo önbelleği.
- **Prod:** Sentry (web, api, mobil), `/health` için ücretsiz uptime izleme (yalnızca izleme; uykuyu engellemek için ping atma).

---

## §13 Ortam değişkenleri (`.env.example`)

```bash
# --- ortak ---
NODE_ENV=development
APP_URL=http://localhost:3000            # web origin (QR ve e-posta linkleri buradan)
API_URL=http://localhost:4000            # web sunucusunun API'ye iç adresi (rewrite hedefi)

# --- api ---
PORT=4000
LOG_LEVEL=info                           # fatal | error | warn | info | debug | trace | silent
DATABASE_URL=postgres://tuval:tuval@localhost:5432/tuval
BETTER_AUTH_SECRET=                      # openssl rand -base64 32
BETTER_AUTH_URL=http://localhost:3000    # auth'un dışarıdan görünen adresi (web origin)
GOOGLE_CLIENT_ID_WEB=
GOOGLE_CLIENT_SECRET=
GOOGLE_CLIENT_ID_ANDROID=
GOOGLE_CLIENT_ID_IOS=
S3_ENDPOINT=http://localhost:9000        # RustFS; prod'da R2 endpoint
S3_REGION=auto
S3_ACCESS_KEY_ID=tuval
S3_SECRET_ACCESS_KEY=tuval12345
S3_BUCKET_PUBLIC=tuval-public
S3_BUCKET_PRIVATE=tuval-private
PUBLIC_ASSET_BASE_URL=http://localhost:9000/tuval-public
SMTP_URL=smtp://localhost:1025           # Mailpit; prod'da RESEND_API_KEY
RESEND_API_KEY=
MAIL_FROM="Tuval <bildirim@example.com>"
CLUB_REQUIRES_APPROVAL=true              # yeni kulüpler platform admini onaylayana dek pending (dizinde görünmez)
WORKER_INLINE=true                       # pg-boss worker API ile aynı süreçte (ücretsiz barındırmada tek servis)
WEB_REVALIDATE_URL=http://localhost:3000/internal/revalidate   # boşsa web'e bildirim gitmez
REVALIDATE_SECRET=                       # API ve web ortak (≥ 32 karakter): openssl rand -base64 32
DIGITIZER_URL=http://localhost:8000      # API → digitizer; URL veya secret boşsa sunucu dijitalleştirmesi kapalı, uygulama cihazda düzeltir
DIGITIZER_SECRET=                        # API ve digitizer ortak (≥ 32 karakter): openssl rand -hex 32
DIGITIZER_STORAGE_HOSTS=localhost:9000   # digitizer'ın presigned GET/PUT için gidebileceği tek host(lar); prod'da R2 host'u
SENTRY_DSN=
SEED_USER_PASSWORD=                      # yalnızca geliştirme: doluysa (≥ 8 karakter) seed sanatçıları {kullaniciadi}@ornek.test ile giriş yapabilir

# --- web ---
NEXT_PUBLIC_APP_URL=http://localhost:3000
NEXT_PUBLIC_ASSET_BASE_URL=http://localhost:9000/tuval-public
DEV_WEB_UPLOAD=false                     # yalnızca geliştirme: mobil hazır olana kadar web'den test yüklemesi
DEV_PAGES=false                          # /tasarim gibi geliştirme sayfalarını prod derlemesinde de aç (yalnızca CI e2e; gerçek ortamda asla)
# Universal Links / App Links (/.well-known, ROADMAP 7.4): boşken dosyalar 404; gerçek değerler Faz 8/10'da
IOS_APP_IDS=                             # TEAMID.bundle.id, virgülle birden fazla (ör. ABCDE12345.app.tuval)
ANDROID_APP_PACKAGE=                     # ör. app.tuval; parmak iziyle birlikte verilir
ANDROID_CERT_FINGERPRINTS=               # imza sertifikasının SHA-256'sı (AA:BB:…), virgülle (Play App Signing + yükleme anahtarı)

# --- mobile (app.config.ts → extra) ---
EXPO_PUBLIC_API_URL=http://192.168.x.x:4000   # telefonun erişebileceği LAN IP
EXPO_PUBLIC_APP_URL=http://192.168.x.x:3000
```

---

## §14 Lisans notları

- **GSAP:** Tüm eklentileriyle ücretsiz, ticari kullanım dahil. Ancak standart lisansı, kullanıcıların kodsuz görsel animasyon oluşturduğu ve Webflow ile rekabet edebilecek araçlarda kullanım için ayrı izin istiyor. Bu yüzden: GSAP yalnızca platformun kendi sayfalarında; kullanıcının düzenlediği portfolyo/editör tarafında Motion (MIT). Editör geliştirmeden önce güncel lisans metni tekrar okunur.
- **Puck** (Backlog editörü, paket adı `@puckeditor/core`): MIT.
- **Fontlar:** Google Fonts / OFL. Kendi sunucundan servis et (`next/font`).
- **Seed görselleri:** yalnızca kamu malı / CC0 eserler (Art Institute of Chicago API `is_public_domain=true`, The Met Open Access, Rijksmuseum) ve arayüz fotoğrafları için Unsplash/Pexels. Her seed kaydında kaynak ve lisans alanı tutulur; yayın öncesi seed içerik kaldırılır veya "örnek" olarak etiketlenir. Seed eserleri `pnpm db:seed` ile gerçek yükleme akışından geçer (taslak → presigned PUT → complete → `artwork.process`, işler seed sürecinde hemen çalışır); kaynak `artworks.digitization.seed`'de (anahtar, müze, orijinal başlık/sanatçı/tarih, credit line, URL, lisans) tutulur ve yeniden çalıştırmada eser bu anahtarla bulunur. Sahte sanatçılar açıkça kurgusal olur; gerçek kişi fotoğrafı kullanılmaz.

---

## §15 KVKK ve içerik politikası (hukuki danışmanlık değildir)

- Aydınlatma metni, açık rıza (özellikle sunucuların yurt dışında olması nedeniyle yurt dışına aktarım), çerez politikası, kullanım şartları. Yayından önce bir hukukçuya okut.
- **18 yaş altı:** okul kulüpleri reşit olmayan kullanıcı getirebilir. Kayıtta yaş beyanı; 18 altı için veli onayı beyanı (`consents.guardian`), §11'deki koruyucu varsayılanlar. Kesin süreç hukukçuyla netleştirilir.
- **Telif:** eserin hakları sanatçıda kalır; platform yalnızca sergileme için münhasır olmayan izin alır. "Telif ihlali" şikâyet nedeni ve hızlı kaldırma süreci.
- **Moderasyon v1:** şikâyet → admin kuyruğu → gizle/kaldır/askıya al + audit log. Backlog: açık kaynak NSFW sınıflandırıcıyla ön tarama.
- **Veri hakları:** dışa aktarma (`/me/export`), hesap silme (30 gün bekleme, sonra kalıcı silme + depolama temizliği).
