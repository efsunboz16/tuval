<div align="center">

# Tuval

**Sanatçıların ve okul kulüplerinin dijital galerisi.**
Eserini telefonla ya da tarayıcıdan fotoğrafla; Tuval onu düzeltip portfolyona assın.

[English](README.en.md) · [Mimari](docs/ARCHITECTURE.md) · [Yol haritası](docs/ROADMAP.md) · [Dijitalleştirme](docs/DIGITIZATION.md) · [Canlı etkinlikler](docs/EVENTS.md)

![Next.js](https://img.shields.io/badge/Next.js_16-000?logo=nextdotjs&logoColor=white)
![Expo](https://img.shields.io/badge/Expo_SDK_58-000020?logo=expo&logoColor=white)
![Hono](https://img.shields.io/badge/Hono-E36002?logo=hono&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Python](https://img.shields.io/badge/Python_3.12-3776AB?logo=python&logoColor=white)
![OpenCV](https://img.shields.io/badge/OpenCV-5C3EE8?logo=opencv&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)

<img src="docs/readme/web/home.webp" alt="Tuval ana sayfası: koyu mavi duvarda oranları korunmuş eserlerden oluşan galeri" width="100%">

</div>

> "Tuval" bir çalışma adıdır; marka adı kesinleşince değişecek.

## Tuval nedir?

Resim yapan bir öğrencinin eserleri genelde bir klasörde, telefon galerisinde ya da kulüp odasının duvarında kalır. Tuval her sanatçıya kayıt olduğu anda bir portfolyo sayfası açar. Okul kulüplerine de kendi topluluklarını, duyurularını ve yarışmalarını yönetecekleri bir alan verir.

İşin zor kısmı eseri **dijitale geçirmek**. Masada, lamba ışığında, eğik açıyla çekilmiş bir fotoğraf portfolyoda kötü durur. Tuval fotoğraftaki eseri bulur, perspektifini düzeltir, ışığı dengeler ve rengini aslına yaklaştırır. Eserin kendisine dokunmaz: fırça izi, kâğıt dokusu ve bilinçli renk geçişleri korunur.

|                                     |                                                                                            |
| ----------------------------------- | ------------------------------------------------------------------------------------------ |
| 🖼️ **Galeri ve magazin**            | Herkese açık paylaşılan eserlerden oluşan ana sayfa, keşfet, kulüp ve platform haberleri   |
| 👤 **Portfolyo (`/@kullaniciadi`)** | Kayıtla birlikte otomatik oluşur; duvar rengi, asma düzeni ve künye seçilebilir            |
| 📷 **Dijitalleştirme**              | Fotoğraftan düz, dikdörtgen, renkleri doğru bir dijital esere: uygulamada ya da tarayıcıda |
| 🏫 **Kulüpler**                     | Davet bağlantısıyla katılım, duyuru/haber/etkinlik paylaşımları, jürili yarışmalar         |
| ⏱️ **Canlı etkinlikler**            | Projeksiyonlu canlı çizim yarışması: süre, gönderim, telefondan oylama, sonuç gösterisi    |

---

## Ekranlar

### Galeri ve portfolyo

Eserler **asla kırpılmaz**; galeri her eseri kendi oranıyla asar. Her sanatçı portfolyosunun duvar rengini, asma düzenini (salon, göz hizası, ızgara) ve künye biçimini kendisi seçer.

<table>
  <tr>
    <td width="50%"><img src="docs/readme/web/portfolio-mert.webp" alt="Prusya mavisi duvarlı, göz hizası düzeninde bir illüstratör portfolyosu"></td>
    <td width="50%"><img src="docs/readme/web/portfolio-defne.webp" alt="Adaçayı yeşili duvarlı, salon düzeninde bir suluboya portfolyosu"></td>
  </tr>
  <tr>
    <td><sub>Prusya mavisi duvar, göz hizası düzeni</sub></td>
    <td><sub>Adaçayı duvar, salon düzeni</sub></td>
  </tr>
  <tr>
    <td><img src="docs/readme/web/artwork.webp" alt="Eser detay sayfası: duvar rengi eserden alınmış, yanında künye ve etiketler"></td>
    <td><img src="docs/readme/web/kesfet.webp" alt="Keşfet sayfası: teknik süzgeci, salon ve ızgara görünümü"></td>
  </tr>
  <tr>
    <td><sub>Eser sayfası: künye, etiketler, beğeni ve paylaşım</sub></td>
    <td><sub>Keşfet: tekniğe göre süz, salon ya da ızgara düzeninde gez</sub></td>
  </tr>
</table>

### Fotoğraftan dijital esere

Eser web'den ya da uygulamadan eklenir. İki istemci de aynı API'yi ve `packages/shared` içindeki aynı kuralları kullanır. Fotoğraf sunucudaki Python dijitalleştiriciden geçer, sonuç kullanıcıya **önce/sonra** karşılaştırmasıyla gösterilir. Otomatik bulunan köşeler beğenilmezse elle ayarlanabilir.

<table>
  <tr>
    <td width="50%"><img src="docs/readme/web/digitize-review.webp" alt="Önce/sonra kaydırıcısı: solda eğik ve sarı ışıklı fotoğraf, sağda düzeltilmiş eser"></td>
    <td width="50%"><img src="docs/readme/web/digitize-corners.webp" alt="Köşe ayarı: masadaki fotoğrafın üzerinde dört sürüklenebilir köşe tutamacı"></td>
  </tr>
  <tr>
    <td><sub>Önce/sonra: perspektif, ışık ve renk düzeltmesi</sub></td>
    <td><sub>Köşe ayarı: fare, dokunma ve klavyeyle</sub></td>
  </tr>
  <tr>
    <td><img src="docs/readme/web/qr-dialog.webp" alt="Eser ekle diyaloğu: telefonla okutulacak QR kod ve bekleme durumu"></td>
    <td><img src="docs/readme/web/panel-portfolyo.webp" alt="Portfolyo ayarları: duvar rengi, asma düzeni ve künye seçenekleri"></td>
  </tr>
  <tr>
    <td><sub>QR köprüsü: web'de başlat, telefonda çek, web canlı güncellenir</sub></td>
    <td><sub>Portfolyo ayarları: duvar, asma düzeni, künye</sub></td>
  </tr>
</table>

Dijitalleştirme hattı (`apps/digitizer`) her aşamayı ayrı bir modül olarak çalıştırır ve her sonuca hangi aşamanın ne yaptığını kaydeder. Orijinal fotoğraf her zaman saklanır, böylece eser sonradan yeniden işlenebilir.

```
S0 ingest → S1 detect → S2 geometry → S3 light → S4 colour → S6 detail → S7 output → S8 quality
  dik çevir   kenarı bul   perspektif +   düzensiz     beyaz       doku koruyan   sRGB JPEG   puan ve
                           en-boy oranı   ışığı düzelt dengesi     keskinleştirme             uyarılar
```

Kenar tespitinde klasik görüntü işlemeyi küçük bir segmentasyon modeliyle (ONNX) birleştiren bir yaklaşım kullanılıyor. Telefondaki canlı kamera, sunucuya köşe önerisi de gönderiyor. Her değişiklik `apps/digitizer/eval` altındaki ölçüm düzeniyle (sentetik ve gerçek telefon kareleri) sınanıyor.

### Android uygulaması

Expo ile yazılmış uygulama web'le aynı API'yi kullanır. Kamera ekranı eseri karşıdan ve dağınık ışıkta çekmek için rehberlik eder; fotoğraf galeriden de seçilebilir. Sunucunun düzelttiği sonuç telefonda da önce/sonra olarak incelenir. "Web'e bağlan" seçeneği bilgisayardaki QR kodu okutur ve eklenen eser web'de anında görünür.

<p align="center">
  <img src="docs/readme/mobile/02-akis.webp" alt="Akış: koyu mavi zeminde iki sütunlu eser listesi" width="23%">
  <img src="docs/readme/mobile/03-kesfet.webp" alt="Keşfet: sıralama ve teknik süzgeçleri" width="23%">
  <img src="docs/readme/mobile/13-eser.webp" alt="Eser sayfası: eser, künye ve etiketler" width="23%">
  <img src="docs/readme/mobile/05-profil.webp" alt="Profil: sanatçının kendi portfolyosu ve düzenleme kısayolları" width="23%">
</p>
<p align="center">
  <img src="docs/readme/mobile/06-ekle.webp" alt="Eser ekle: fotoğraf çek, galeriden seç ya da web'e bağlan" width="23%">
  <img src="docs/readme/mobile/07-bilgiler.webp" alt="Bilgiler: eser adı, yıl ve teknik" width="23%">
  <img src="docs/readme/mobile/09-sonuc.webp" alt="Sonucu incele: önce/sonra kaydırıcısı" width="23%">
  <img src="docs/readme/mobile/10-koseler.webp" alt="Köşeleri düzelt: dört turuncu tutamaç" width="23%">
</p>
<p align="center"><sub>Akış · Keşfet · Eser · Profil &nbsp;—&nbsp; Eser ekle · Bilgiler · Sonucu incele · Köşeleri düzelt</sub></p>

### Kulüpler, magazin ve yarışmalar

<table>
  <tr>
    <td width="50%"><img src="docs/readme/web/kulup.webp" alt="Kulüp sayfası: kapak görseli, kulüp adı, okul ve şehir bilgisi"></td>
    <td width="50%"><img src="docs/readme/web/magazin.webp" alt="Magazin: büyük başlık, öne çıkan yazılar ve tür süzgeçleri"></td>
  </tr>
  <tr>
    <td><sub>Kulüp sayfası: üyeler, paylaşımlar, galeri</sub></td>
    <td><sub>Magazin: duyuru, haber, etkinlik ve sonuçlar</sub></td>
  </tr>
  <tr>
    <td><img src="docs/readme/web/yarisma.webp" alt="Sonuçlanmış bir suluboya yarışmasının sayfası ve tarihleri"></td>
    <td><img src="docs/readme/web/post.webp" alt="Editoryal bir magazin yazısı"></td>
  </tr>
  <tr>
    <td><sub>Yarışmalar: başvuru, jüri ve sonuç yazısı</sub></td>
    <td><sub>Editoryal yazılar</sub></td>
  </tr>
</table>

### Canlı etkinlikler

Kulüpler canlı çizim yarışması düzenleyebilir. Katılımcılar lobiye girer, sayaç başlar, herkes süre içinde çizer ve eserini fotoğraflayıp gönderir. Gönderiler projeksiyonda sırayla gösterilir, salondakiler telefonlarından oy verir, ilk beş eser bir gösteriyle açıklanır.

- Bütün süreler **sunucu saatine** göre işler, telefonlar yalnızca gösterir.
- Bağlantı koparsa telefon ya da projeksiyon yeniden bağlanınca kaldığı yerden devam eder.
- Uygulamayı indirmeyen katılımcılar telefonlarının tarayıcısından katılabilir.
- Kayıt kalıcıdır: kimin neyi ne zaman gönderdiği ve kime kaç puan verdiği saklanır, sonuç yeniden hesaplanabilir.
- 100 eşzamanlı katılımcıyla k6 yük testi yapıldı ([docs/YUK-TESTI.md](docs/YUK-TESTI.md)).

### Telefon tarayıcısında

Web arayüzü 360 px genişliğe kadar duyarlıdır. Uygulamayı indirmeyen kullanıcı eser eklemeyi de telefon tarayıcısından yapabilir.

<p align="center">
  <img src="docs/readme/web/m-home.webp" alt="Telefon tarayıcısında ana sayfa galerisi" width="30%">
  &nbsp;
  <img src="docs/readme/web/m-portfolio.webp" alt="Telefon tarayıcısında bir portfolyo" width="30%">
  &nbsp;
  <img src="docs/readme/web/m-artwork.webp" alt="Telefon tarayıcısında bir eser sayfası" width="30%">
</p>

---

## Mimari

```mermaid
flowchart LR
  subgraph clients["İstemciler"]
    W["apps/web<br/>Next.js 16"]
    M["apps/mobile<br/>Expo"]
  end
  W -- "/api/* (aynı origin)" --> A
  M -- "Hono RPC" --> A
  A["apps/api<br/>Hono + Drizzle + Better Auth"] --> P[("PostgreSQL")]
  A -- "pg-boss işleri" --> Q["worker<br/>sharp türevleri"]
  A -- "HTTP" --> D["apps/digitizer<br/>FastAPI + OpenCV"]
  W -. "presigned PUT" .-> S[("S3 uyumlu depolama<br/>R2 / RustFS")]
  M -. "presigned PUT" .-> S
  Q --> S
  D --> S
```

- **Katmanlar:** `route` (HTTP + Zod doğrulama) → `service` (iş kuralı + `assertCan` ile yetki) → `repository` (Drizzle).
- **Tek doğrulama kaynağı:** Zod şemaları `packages/shared` içinde; web, mobil ve API aynı şemaları kullanır.
- **Görseller:** İstemci dosyayı presigned URL ile doğrudan depolamaya yükler, API dosya byte'ı taşımaz. Türev boyutlar arka plan işinde sharp ile üretilir, EXIF (GPS dahil) silinir, orijinal private bucket'ta kalır.
- **Aynı origin:** Web, API'ye kendi origin'i üzerinden (`/api/*` rewrite) erişir; çerezler birinci taraf kalır.
- **Türkçe:** Slug ve arama normalizasyonu Türkçe harflere göre yapılır (`İ→i`, `ı→i`, `ş→s`…); sıralama fractional indexing ile tutulur.

Ayrıntılar: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (veri modeli, yetki matrisi, API, akışlar, güvenlik).

## Teknoloji

| Katman          | Kullanılanlar                                                                                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Web             | Next.js 16 (App Router, RSC), React 19, Tailwind CSS v4, shadcn/ui (Radix), GSAP, Lenis, next-intl, react-hook-form, Tiptap, dnd-kit |
| Mobil           | Expo SDK 58 + Expo Router, Reanimated, Gesture Handler, VisionCamera, Skia, expo-image                                               |
| API             | Hono + `@hono/zod-openapi`, Drizzle ORM, PostgreSQL, Better Auth, pg-boss, sharp, AWS S3 SDK                                         |
| Dijitalleştirme | Python 3.12, FastAPI, OpenCV, NumPy, ONNX Runtime                                                                                    |
| Altyapı         | pnpm workspaces + Turborepo, Docker Compose (Postgres, RustFS, Mailpit), GitHub Actions                                              |
| Test            | Vitest, Playwright (e2e + axe erişilebilirlik), pytest, k6                                                                           |

```
apps/
  web/         Next.js web uygulaması
  mobile/      Expo uygulaması (Android öncelikli)
  api/         Hono API + iş kuyruğu
  digitizer/   Python dijitalleştirme servisi ve ölçüm düzeni
packages/
  shared/      Zod şemaları, tipler, hata kodları, metin yardımcıları
  tokens/      Tasarım token'ları (web CSS değişkenleri + mobil TS)
  config/      tsconfig, eslint, prettier
docs/          Mimari, tasarım, yol haritası, dijitalleştirme, etkinlikler
seed/          Seed eserlerinin manifestosu (müze görselleri, CC0)
load/          k6 yük testi
```

## Yerelde çalıştırma

Gerekenler: Node.js 24+, pnpm, Docker. Dijitalleştirici için ayrıca Python 3.12 ve [uv](https://docs.astral.sh/uv/).

```bash
cp .env.example .env          # boş sırları doldur (openssl rand -base64 32)
docker compose up -d          # postgres, rustfs, mailpit
pnpm install
pnpm db:migrate
pnpm db:seed                  # 12 kurgusal sanatçı, 55 eser, kulüpler, yazılar, yarışmalar
pnpm dev                      # web :3000, api :4000
```

```bash
pnpm --filter ./apps/digitizer dev   # dijitalleştirici :8000 (isteğe bağlı)
pnpm --filter mobile start           # Expo dev server (development build gerekir)
pnpm lint && pnpm typecheck && pnpm test
pnpm --filter web test:e2e           # Playwright
```

Mobil uygulamanın kurulumu (development build, Google girişi, push bildirimleri): [apps/mobile/README.md](apps/mobile/README.md). Gerçek telefonlarla canlı etkinlik provası: [docs/TELEFON-PROVASI.md](docs/TELEFON-PROVASI.md).

## Durum

Ürün yerelde uçtan uca çalışıyor; henüz yayında değil.

- ✅ Kimlik ve otomatik portfolyo, tasarım sistemi, eser hattı
- ✅ Ana sayfa, keşfet, magazin, arama
- ✅ Kulüpler, paylaşımlar, yarışmalar, yönetim panelleri
- ✅ QR yükleme köprüsü ve Android uygulaması
- ✅ Dijitalleştirme katmanı ve ölçüm düzeni
- ✅ Canlı etkinlikler (100 kişilik yük testiyle)
- 🔄 Web'den eser ekleme: son iyileştirmeler
- ⏳ Yayına alma: prod altyapısı, izleme, yasal metinler, mağaza hazırlığı

Görev görev ilerleme ve kabul kriterleri: [docs/ROADMAP.md](docs/ROADMAP.md).

## Görseller ve veri hakkında

- Ekran görüntülerindeki ve seed verisindeki eserler, [Art Institute of Chicago](https://www.artic.edu/open-access) ve [The Metropolitan Museum of Art](https://www.metmuseum.org/about-the-met/policies-and-documents/open-access) açık erişim koleksiyonlarından alınmış **CC0** görsellerdir. Kaynakları `seed/assets/manifest.json` içinde listelenir. Platformda bu eserler kurgusal sanatçılara atanmıştır; asıl sanatçıları ve künyeleri eser kaydında saklanır.
- Sanatçı, okul ve kulüp adları **kurgusaldır**; gerçek kişilerle ilgisi yoktur.
- Dijitalleştirme ekranındaki "telefon fotoğrafı", CC0 bir eserden üretilmiş sentetik bir görüntüdür.

## Lisans

Bu depo herkese açık olarak incelenebilir, ancak açık kaynak lisansı yoktur: **tüm hakları saklıdır**. Kodu kullanmak ya da dağıtmak için izin isteyin.
