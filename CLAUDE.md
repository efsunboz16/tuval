# Tuval — Claude Code proje talimatları

> "Tuval" bir çalışma adıdır. Marka adı kesinleşince `packages/shared/src/brand.ts` ve bu dosya güncellenir.

## Proje nedir

Sanatçıların (okul kulüplerindeki öğrenciler dahil) kendi portfolyo sayfasına sahip olduğu, eserlerini **mobil uygulamayla ya da tarayıcıdan fotoğraflayıp dijitalleştirerek** sergilediği bir çatı platform. Web ve mobil aynı backend'i kullanır.

Üç ana alan:
1. **Ana sayfa = Galeri + Magazin.** Herkese açık paylaşıma izin verilmiş eserlerden oluşan genel galeri; kulüp ve platform duyuruları, haberler, yarışmalar.
2. **Portfolyo (`/@kullaniciadi`).** Kayıt olunca otomatik oluşur: fotoğraf, ad soyad, unvan, eserler. Galeri havasında, düzenlenebilir, blok tabanlı veri modeli (ileride sürükle-bırak editör).
3. **Kulüpler (`/kulupler`).** Okul kulüpleri sanat topluluğu kurar; üyeler özel davet bağlantısıyla katılır; yöneticiler duyuru, haber ve yarışma yayınlar.

**Eser görseli hem uygulamadan hem web'den yüklenir (kullanıcı kararı, 2026-12-04, ROADMAP Faz 12).** Uygulamadaki çekim, dijitalleştirme ve portfolyoya ekleme web'de de vardır: uygulamayı indirmeyen kullanıcı telefonunun tarayıcısından ya da bilgisayardan eser ekler. Web'de "Eser ekle" önce bu cihazdan eklemeyi sunar; ikinci seçenek QR kod → telefon uygulamayı açar → yükleme orada yapılır → web canlı olarak güncellenir. Canlı etkinlik gönderisi de iki yoldan yapılır (`docs/EVENTS.md §9`, ROADMAP 11.6). İki istemci aynı API uçlarını ve `packages/shared`'daki aynı kuralları kullanır.

## Dokümanlar (görevle ilgili bölümü oku, hepsini her seferinde okuma)

| Dosya | İçerik |
|---|---|
| `docs/ROADMAP.md` | Fazlar, görevler, kabul kriterleri, ilerleme notları |
| `docs/ARCHITECTURE.md` | Yığın, klasör yapısı, veri modeli, yetki matrisi, API, akışlar, güvenlik, env |
| `docs/DESIGN.md` | Tasarım yönü, token'lar, sayfa iskeletleri, hareket kuralları, metin dili |
| `docs/DIGITIZATION.md` | Fotoğraftan dijital esere dönüştürme katmanı |
| `docs/EVENTS.md` | Canlı etkinlikler (canlı çizim yarışması, projeksiyon, oylama) |
| `docs/TELEFON-PROVASI.md` | Canlı etkinliği gerçek telefonlarla yerel ağda deneme tarifi |
| `docs/YUK-TESTI.md` | Canlı etkinliğin k6 yük testi: nasıl çalışır, ölçüm sonuçları, prod tekrarı |
| `docs/design/refs/` | Kullanıcının verdiği referans site ekran görüntüleri — UI işinden önce bak |

## Teknoloji yığını (değiştirmeden önce sor)

- **Monorepo:** pnpm workspaces + Turborepo, TypeScript `strict`
- **`apps/web`:** Next.js 16 (App Router, RSC), Tailwind CSS v4, shadcn/ui (Radix), Motion, GSAP + ScrollTrigger, Lenis, next-intl, TanStack Query, react-hook-form
- **`apps/mobile`:** Expo (güncel kararlı SDK) + Expo Router, Reanimated, Gesture Handler, expo-image, expo-camera; Faz 9'da VisionCamera + Skia
- **`apps/api`:** Hono (Node.js) + `@hono/zod-openapi`, Drizzle ORM, PostgreSQL, Better Auth, pg-boss (iş kuyruğu), sharp, AWS S3 SDK (Cloudflare R2 / RustFS)
- **`apps/digitizer`** (Faz 9): Python 3.12, FastAPI, OpenCV, NumPy
- **`packages/shared`:** Zod şemaları, tipler, hata kodları, slug/normalize yardımcıları
- **`packages/tokens`:** tasarım token'ları (web CSS değişkenleri + mobil TS nesnesi)
- **`packages/config`:** tsconfig, eslint, prettier
- **Lokal altyapı:** Docker Compose (postgres, rustfs, mailpit)

## Komutlar

```bash
docker compose up -d          # postgres, rustfs, mailpit
pnpm install
pnpm dev                      # web :3000, api :4000 (turbo)
pnpm --filter web dev
pnpm --filter api dev
pnpm --filter mobile start    # Expo dev server (development build ile)
pnpm db:generate              # drizzle-kit generate
pnpm db:migrate
pnpm db:seed
pnpm db:studio
pnpm lint && pnpm typecheck && pnpm test
pnpm --filter web test:e2e    # Playwright
```

## Mimari kuralları

- **API katmanları:** `route` (HTTP + Zod doğrulama) → `service` (iş kuralı + yetki) → `repository` (Drizzle). Route içinde DB sorgusu yazma.
- **Doğrulama:** Tüm girdiler Zod ile doğrulanır. Şemalar `packages/shared`'da tanımlanır; web, mobil ve API aynı şemayı kullanır.
- **Yetki:** Her service fonksiyonu `assertCan(actor, action, resource)` çağırır. Yetkiyi asla yalnızca UI'da kontrol etme. Matris: `ARCHITECTURE.md §6`.
- **Hata formatı:** `{ "error": { "code": "CLUB_INVITE_EXPIRED", "message": "...", "details": {} } }` + doğru HTTP kodu. Kodlar `packages/shared/src/errors.ts`.
- **Çıktı DTO'ları:** Başka kullanıcıların e-postası, iç alanlar, silinmiş kayıtlar asla dönmez. Her endpoint'in response şeması vardır.
- **Aynı origin:** Web, API'ye her zaman kendi origin'i üzerinden erişir (`/api/*` → Next.js rewrite → API). Cookie'ler birinci taraf kalır.
- **Görseller:** İstemci → presigned PUT ile doğrudan depolamaya. API dosya byte'ı taşımaz. Türev boyutlar pg-boss işinde sharp ile üretilir; EXIF (GPS dahil) silinir; orijinal private bucket'ta kalır.
- **ID'ler:** UUIDv7. URL'lerde okunur slug + kısa ID son eki (`gece-manzarasi-k3f9`).
- **Zaman:** DB'de `timestamptz` (UTC). Arayüzde `Europe/Istanbul`.
- **Silme:** Kullanıcı içeriği soft delete (`deletedAt`). Hesap silme isteği 30 gün sonra kalıcı silinir.
- **Türkçe metin işleme:** Küçük harfe çevirme `toLocaleLowerCase('tr-TR')`; slug/arama normalizasyonu `packages/shared/src/text.ts` (ç→c, ğ→g, ı→i, İ→i, ö→o, ş→s, ü→u). Testleri vardır, kopyalama.
- **Sıralama:** Portfolyo/eser sırası fractional indexing (`position` text). Tüm satırları yeniden yazma.

## Web kuralları

- Server Component varsayılan; `"use client"` sadece etkileşim gereken yaprak bileşenlerde.
- Tüm arayüz metinleri `apps/web/messages/tr.json` içinde (next-intl). Bileşene sabit Türkçe metin yazma. `<html lang="tr">`.
- Hareket kuralları `DESIGN.md §7`. Her bölüme fade-up, her karta hover-scale ekleme. `prefers-reduced-motion` her zaman desteklenir.
- GSAP yalnızca platformun kendi sayfalarında (ana sayfa, magazin). Kullanıcının düzenlediği portfolyo bloklarında Motion kullan (lisans notu: `ARCHITECTURE.md §14`).
- Eser görselleri `<ArtworkImage>` ile: thumbhash placeholder + önceden üretilmiş varyantlardan `srcset`. `next/image` optimizasyonu kullanılmaz (özel loader).
- **Eserler asla kırpılmaz.** Galeri görünümlerinde oran korunur (`object-fit: contain`). Kırpma yalnızca avatar ve kapakta.
- Erişilebilirlik: görünür klavye odağı, alt metin zorunlu, kontrast AA, 360px genişliğe kadar responsive.

## Mobil kuralları

- Expo Go değil, **development build** (`expo-dev-client`). Kamera ve Google girişi gibi native modüller bunu gerektirir.
- Oturum: Better Auth Expo eklentisi + `expo-secure-store`.
- Ağ çağrıları tipli Hono RPC istemcisiyle (`hc<AppType>`), şemalar `packages/shared`'dan.
- Android-first geliştir (geliştirici makinesi Windows; iOS derlemeleri EAS bulutunda).

## Her görevde çalışma şekli

1. `docs/ROADMAP.md`'de görevi bul, kabul kriterlerini oku, referans verilen doküman bölümlerini oku.
2. Kod yazmadan önce kısa plan sun: dosyalar, değişiklikler, yeni bağımlılıklar (gerekçesiyle), riskler, açık sorular. Onay bekle.
3. Küçük, test edilebilir adımlarla ilerle. Ücretli servis ekleme. Bağımlılık eklemeden önce güncel sürümünü ve bakım durumunu kontrol et.
4. Bitirmeden önce `pnpm lint && pnpm typecheck && pnpm test` geçmeli. UI değiştiyse sayfayı çalıştırıp ekran görüntüsüyle kontrol et.
5. Kabul kriterlerini tek tek ✅/❌ raporla. Hepsi ✅ ise ROADMAP'te kutuyu `[x]` yap ve "İlerleme notları"na tarihli bir satır ekle.
6. Commit: Conventional Commits, İngilizce (`feat(api): add club invite links`). Kullanıcı onaylamadan push etme.

## Asla

- `.env*` dosyalarını commit etme, sırları koda yazma (`.env.example` güncel tutulur).
- Uygulanmış bir migration'ı düzenleme; yeni migration üret.
- Yetki kontrolünü "geçici" diye atlama.
- Kullanıcının orijinal görsellerini public bucket'a koyma.
- Yığını (framework, ORM, auth, stil) sormadan değiştirme.
- Seed verisinde gerçek kişilerin fotoğrafını veya adını kullanma.

## İletişim

Kullanıcıyla Türkçe konuş; teknik terimler İngilizce kalabilir. Kod, değişken adları ve kod yorumları İngilizce; arayüz metinleri Türkçe (i18n dosyalarında).
