# Tasarım sistemi

> **Durum:** Bu bir başlangıç önerisidir. Kullanıcı referans siteleri gönderdiğinde (`§10`) bu doküman revize edilir. Referanslar ve kullanıcının tercihi bu önerinin önüne geçer.

---

## §1 Yön: "Sanatçının odası"

Platform bir galeri binası gibi düşünülür: her sanatçının bir odası (portfolyo), her kulübün bir salonu, girişte ise o günün duvarı (ana sayfa) vardır. Arayüzün görsel dili internet şablonlarından değil, **gerçek sergileme pratiğinden** gelir: duvar rengi, asma düzeni, paspartu boşluğu ve künye.

**İlkeler**
1. **Eser kahramandır, arayüz geri çekilir.** Krom (menü, buton, kenarlık) nötr ve sessiz. Sayfadaki tek gürültülü şey eser ve duvar rengidir.
2. **Eserler asla kırpılmaz.** Oran her görünümde korunur. Kırpma yalnızca avatar ve kapak görselinde.
3. **Galeri gerçeklerinden türeyen bileşenler.** Duvar (arka plan rengi), asma düzeni (salon / göz hizası / ızgara), paspartu (eser çevresindeki boşluk), künye (eser bilgisi etiketi).
4. **Renk eserden gelir.** Eser detay sayfasında arka plan, eserin baskın renginden türetilmiş sakin bir tondur. Her eser kendi odasını boyar.
5. **Tek orkestra anı.** Ana sayfada eserlerin duvara asılması tek koreografili harekettir. Geri kalan her hareket kullanıcının bir eylemine yanıttır.

**Gözden geçirme notu (neden bu seçimler):** İlk akla gelen "krem zemin + yüksek kontrastlı serif başlık + kiremit rengi vurgu" ve "siyah zemin + tek neon vurgu" kombinasyonları üretilmiş sitelerin en yaygın kalıpları olduğu için bilerek kullanılmadı. Palet boya pigmentlerinden (gesso, Payne grisi, Prusya mavisi, kadmiyum), yerleşim müze asma pratiklerinden, eser başlıklarının italik yazımı ise künye geleneğinden alındı.

---

## §2 Renk

### 2.1 Temel palet (`packages/tokens/colors.ts`)

| Token | Ad | Hex | Kullanım |
|---|---|---|---|
| `gesso` | Gesso | `#E8E8E3` | Varsayılan sayfa zemini. Kremden daha gri ve serin — astarlanmış tuval |
| `titanyum` | Titanyum beyazı | `#FAFAF7` | Paspartu, kart yüzeyi, form alanları, koyu zemin üstü metin |
| `payne` | Payne grisi | `#28303B` | Ana metin, birincil buton, ikonlar. Siyah yerine kullanılır |
| `grafit` | Grafit | `#5C6067` | İkincil metin (gesso üzerinde AA geçer) |
| `prusya` | Prusya mavisi | `#16324A` | Ana sayfa duvarı, koyu bölümler, karanlık tema zemini |
| `kadmiyum` | Kadmiyum sarısı | `#E9B02B` | Tek vurgu: klavye odak halkası, aktif sekme işareti, "Seçki" işareti, yaklaşan son tarih. **Metin rengi olarak açık zeminde kullanılmaz** (kontrast yetersiz); dolgu olarak kullanılırsa üstüne `payne` metin |

Durum renkleri: `krom` `#2F6B4F` (başarı), `alizarin` `#B3263A` (hata/silme), `okr` `#9A6B12` (uyarı metni).
Kenarlık: `payne` %12 opaklık. Gölge kullanılmaz; derinlik paspartu ve duvar kontrastıyla verilir.

### 2.2 Karanlık tema: "Gece galerisi"
Zemin `#0F2233` (Prusya'nın koyusu), yüzey `#16324A`, metin `titanyum`, ikincil metin `#A9B4C0`, vurgu yine `kadmiyum`. Eserin çevresindeki paspartu karanlıkta `#1C3B55` olur — saf siyah kullanılmaz.

### 2.3 Duvar renkleri (portfolyo sahibi seçer)

| Token | Ad | Hex | Künye metni |
|---|---|---|---|
| `gesso` | Beyaz küp | `#E8E8E3` | `payne` |
| `adacayi` | Adaçayı | `#AEB8A6` | `payne` |
| `okr` | Okr | `#C9A867` | `payne` |
| `kursun` | Kurşun grisi | `#4B5058` | `titanyum` |
| `viridyan` | Viridyan | `#1F4A41` | `titanyum` |
| `prusya` | Prusya mavisi | `#16324A` | `titanyum` |
| `venedik` | Venedik kırmızısı | `#5B2127` | `titanyum` |

Künye metin rengi kontrasta göre otomatik seçilir (`packages/tokens/contrast.ts`, WCAG AA testi). Yeni duvar eklenirse test zorunlu.

### 2.4 Eserden türeyen zemin (detay sayfası)
`dominantColor` → OKLCH'ye çevir → açıklığı (L) 0.92 (açık tema) veya 0.22 (koyu tema) değerine sabitle, kromayı (C) en fazla 0.03'e indir → sayfa zemini. Sonuç: eserin "havası", ama eseri bastırmayan bir ton. Hesaplama sunucuda yapılır ve `artworks` yanıtında `wallTint` olarak döner.

---

## §3 Tipografi

### 3.1 Aileler
- **Schibsted Grotesk** (değişken, 400–900): arayüz, başlıklar, navigasyon, künyede sanatçı adı ve teknik bilgisi. Bir gazete grubu için tasarlanmış editoryal bir grotesk — ne steril ne süslü.
- **Newsreader** (değişken, optik boyut 6–72, italikli): magazin yazılarının gövde metni, **eser başlıkları (her zaman italik — künye geleneği)**, alıntılar.

Yedek eşleşme (Türkçe karakter testinden biri geçemezse): Bricolage Grotesque + Literata.
**Zorunlu test:** `Ğğ Iı İi Şş Çç Öö Üü` tüm ağırlıklarda ve italikte doğru görünmeli. `/tasarim` sayfasında bu satır her zaman durur.
`next/font/google` ile kendi sunucundan, `latin-ext` alt kümesiyle yüklenir.

### 3.2 Ölçek (klasik tipografi ölçeği, px)
`12 · 14 · 16 · 18 · 21 · 24 · 36 · 48 · 60 · 72`

| Rol | Aile | Boyut / satır yüksekliği | Ağırlık | Not |
|---|---|---|---|---|
| Display (sanatçı adı, portfolyo) | Schibsted | 60–72 / 1.02 | 800 | Harf aralığı −0.02em; sanatçı adı sayfanın tipografik olayıdır |
| H1 | Schibsted | 48 / 1.08 | 700 | −0.015em |
| H2 | Schibsted | 36 / 1.12 | 700 | |
| H3 | Schibsted | 24 / 1.25 | 600 | |
| Manşet başlığı (magazin) | Newsreader | 48–60 / 1.08 | 500, opsz 72 | |
| Gövde (arayüz) | Schibsted | 16 / 1.5 | 400 | |
| Gövde (yazı) | Newsreader | 18–21 / 1.65 | 400, opsz 16–24 | Satır uzunluğu 60–72 karakter |
| Eser başlığı (künye) | Newsreader italik | 18–21 / 1.3 | 500 | |
| Künye bilgi satırı | Schibsted | 14 / 1.45 | 400, `grafit` | |
| Küçük not | Schibsted | 12 / 1.4 | 500 | |

**Yapılmayacaklar:** başlıkta tek kelimeyi farklı renk/italik ile vurgulamak; büyük harfli, harf aralığı açılmış etiketler (eyebrow); her başlığın üstüne küçük kategori etiketi. Kategori gerekiyorsa cümle düzeninde, sade metinle yazılır.
Metin hizası: sola dayalı. Ortalı metin yalnızca davet sayfası ve boş durumlar gibi tek mesajlı ekranlarda.

---

## §4 Künye (wall label)

Müzelerde eserin yanındaki etiket. Platformun imza bileşeni: eser detayında, salon duvarında dokunma/hover'da, yarışma katılımlarında, magazin içi eser gömmelerinde aynı bileşen.

```
Elif Aydın                                  ← Schibsted 14/500, payne
Sabah Kuşları, 2026                         ← Newsreader italik 21/500 (yıl roman)
Kâğıt üzerine suluboya                      ← Schibsted 14/400, grafit
42 × 30 cm                                  ← yükseklik × genişlik
[Resim Kulübü] [Bahar Yarışması ikincisi]  ← rozet bileşenleri (yalnızca varsa)
```
- Varyantlar: `kunye` (tam), `minimal` (yalnızca başlık + sanatçı), `none`. Portfolyo sahibi seçer.
- Boş alan gösterilmez (yıl yoksa virgül de yok).
- Bileşen: `components/art/WallLabel.tsx` + mobil karşılığı.

---

## §5 Yerleşim

### 5.1 Izgara
12 sütun, maksimum içerik genişliği 1440 px, kenar boşluğu `clamp(16px, 4vw, 64px)`, oluk 24 px (mobilde 16 px). Boşluk ölçeği 4'ün katları: `4 8 12 16 24 32 48 64 96 128`. Köşe yarıçapı: butonlar ve girdiler 6 px; **eserler ve paspartu 0 px** (çerçeve köşesi yuvarlanmaz); diyaloglar 12 px.

### 5.2 Asma düzenleri (`components/art/`)

**Salon (`SalonWall`)** — 19. yy Paris Salonu gibi yoğun, farklı boyutlarda eserler. Algoritma: oranları koruyan "justified rows" (Flickr `justified-layout` MIT paketi veya kendi uygulaman), satır yüksekliği eserin fiziksel boyutundan etkilenir (büyük eser daha büyük asılır, `heightCm` varsa), satır içinde dikey ortalama, eserler arası boşluk duvar genişliğinin ~%1.5'i. Mobilde 2 sütunlu oran korumalı akış.
```
┌──────────────────────────────────────────────────────────────┐
│ ┌────┐  ┌──────────┐  ┌───┐  ┌───────┐   ┌──┐   ┌─────────┐  │
│ │    │  │          │  │   │  │       │   │  │   │         │  │
│ └────┘  │          │  └───┘  └───────┘   └──┘   └─────────┘  │
│ ┌──────┐└──────────┘ ┌────────────┐  ┌─────┐  ┌──┐ ┌──────┐  │
│ │      │ ┌───┐       │            │  │     │  └──┘ │      │  │
│ └──────┘ └───┘       └────────────┘  └─────┘       └──────┘  │
└──────────────────────────────────────────────────────────────┘
```

**Göz hizası (`LineHang`)** — müzelerdeki tek sıra asma: tüm eserlerin **merkezleri aynı yatay çizgide**. Masaüstünde yatay kaydırma (GSAP ScrollTrigger ile sabitlenmiş bölüm, dikey kaydırma yatay harekete dönüşür — yalnızca platform sayfalarında; portfolyoda native yatay kaydırma + scroll-snap). Mobilde yatay kaydırma, snap.
```
┌──────────────────────────────────────────────────────────────►
│        ┌──────┐                ┌────┐
│ ┌───┐  │      │   ┌────────┐   │    │   ┌──────────┐
│─┼───┼──┼──────┼───┼────────┼───┼────┼───┼──────────┼──── göz hizası
│ └───┘  │      │   └────────┘   │    │   └──────────┘
│        └──────┘                └────┘
└──────────────────────────────────────────────────────────────►
```

**Izgara (`GridHang`)** — eşit hücreler, eser hücrede `contain`, çevresinde paspartu. Arşiv/katalog görünümü, yarışma katılımları, panel listeleri.

### 5.3 Sayfa iskeletleri

**Ana sayfa `/`**
```
┌ header: logo · Keşfet · Magazin · Yarışmalar · Kulüpler · [Ara] · [Giriş] ┐
│████████████████████ PRUSYA DUVAR (tam genişlik, ~90vh) ██████████████████│
│██  salon düzeninde bugünün eserleri; dokununca künye açılır          ████│
│██                                                                    ████│
│██  sol alt, küçük: "Bugün duvarda 18 sanatçıdan 24 eser var."  [Keşfet]██│
│███████████████████████████████████████████████████████████████████████│
│ Magazin                                                                  │
│ ┌─────────────── manşet (geniş görsel + Newsreader başlık) ┐ ┌ yazı ┐     │
│ │                                                           │ ├ yazı ┤     │
│ └───────────────────────────────────────────────────────────┘ └ yazı ┘     │
│ Açık yarışmalar (son tarihe göre)                                          │
│ ┌ kapak │ başlık │ kulüp │ "Son başvuru 3 gün sonra" ┐  × 3, yatay kaydır  │
│ Kulüplerden                                                                │
│ duyuru/haber/etkinlik listesi (kulüp logosu + başlık + tarih)              │
│ Yeni sanatçılar                                                            │
│ avatar + ad + unvan + 3 eser küçük görünüm  × 4                            │
└ footer: hakkında · kvkk · gizlilik · kullanım şartları · uygulamayı indir ┘
```

**Portfolyo `/@kullaniciadi`** (duvar rengi sahibinin seçimi)
```
┌──────────────────────────────────────────────────────────────┐
│ ┌──────┐  Elif Aydın                     ← Display 72/800     │
│ │ foto │  İllüstratör, Ankara             ← H3 grafit          │
│ └──────┘  [Takip et*] [Paylaş]            (*Backlog)           │
│                                                              │
│  ── seçilen asma düzeninde eserler (salon / göz hizası / ızgara) │
│                                                              │
│ Hakkında (Newsreader gövde, ≤ 72 karakter satır)              │
│ Kulüpler: logo listesi                                        │
│ İletişim: linkler                                             │
└──────────────────────────────────────────────────────────────┘
```
Sahibi kendi sayfasındayken sağ altta sabit "Sayfayı düzenle" ve "Eser ekle" (QR diyaloğunu açar).

**Eser detay `/@kullaniciadi/[eser]`** (zemin = eserden türeyen ton)
```
┌──────────────────────────────────────────────────────────────┐
│ ← Elif Aydın                                       [♡] [Paylaş]│
│                                                              │
│        ┌──────────────────────────────┐   Elif Aydın           │
│        │                              │   Sabah Kuşları, 2026  │
│        │      eser (yakınlaştırılabilir)│   Kâğıt üzerine suluboya│
│        │                              │   42 × 30 cm           │
│        └──────────────────────────────┘   açıklama…            │
│                                           etiketler            │
│ Sanatçının diğer eserleri (göz hizası şeridi)                  │
└──────────────────────────────────────────────────────────────┘
```

**Magazin yazısı `/magazin/[slug]`**: tek sütun, Newsreader gövde 21/1.65, kapak tam genişlik, kulüp künyesi (logo + ad + tarih) başlığın altında, metin içinde eser gömmeleri künyeli.

**Kulüp sayfası `/kulupler/[slug]`**: kapak + logo + ad + okul/şehir + üye sayısı + [Katıl]/[Katılma isteği]; sekmeler: Paylaşımlar · Galeri · Yarışmalar · Üyeler.

**Kulüp yönetimi `/kulupler/[slug]/yonetim`**: sol dikey menü (Genel bakış, Paylaşımlar, Yarışmalar, Üyeler, Davetler, Ayarlar), sağda içerik. Panel ekranları sade: tablo + form, dekorasyon yok.

**"Eser ekle" diyaloğu (web)**
```
┌──────────── Eser ekle ─────────────┐
│ Eserleri telefonundan ekliyorsun.  │
│        ┌───────────┐                │
│        │  QR KOD   │                │
│        └───────────┘                │
│ 1. Tuval uygulamasını aç            │  ← gerçek sıralı adımlar, numara uygun
│ 2. "Web'e bağlan"a dokun ya da       │
│    telefon kamerasıyla kodu okut    │
│ 3. Eserini çek, bilgilerini gir     │
│ Kodun süresi 9:42 sonra doluyor     │
│ ── durum: Telefon bekleniyor ●       │
│    → Telefon bağlandı → 2 eser hazır │
│ [Uygulamayı indir]        [Kapat]   │
└─────────────────────────────────────┘
```

### 5.4 Mobil
- 5 sekme: Akış · Keşfet · **Ekle** (ortada, büyük, `payne` dolgu) · Kulüpler · Profil.
- Kamera ekranları koyu (`#0F2233`): stüdyo hissi, eserin renkleri ekran parlaklığından etkilenmez.
- Düzenle ekranında köşe tutamaçları `kadmiyum` (tek vurgu rengi burada da işlevsel).
- Dokunma hedefi ≥ 44 pt; eylem butonları başparmak bölgesinde (alt).

---

## §6 Bileşen notları
- **`ArtworkImage`**: `thumbhash` → bulanık yer tutucu → `srcset` (`w320…w2048`, AVIF/WebP) → yüklenince 220 ms opaklık geçişi. `sizes` doğru verilir. Alt metin: `"{başlık}, {sanatçı}, {teknik}"`.
- **`Lightbox`**: tekerlek/pinch yakınlaştırma, sürükleme, çift dokunma, `Esc` kapatır, odak tuzağı.
- **Boş durumlar**: bir cümle + tek eylem. "Henüz eser yok. İlk eserini telefonundan ekle." [Eser ekle]
- **İskelet yükleme**: eser oranında gesso blokları (thumbhash varsa thumbhash). Dönen spinner yok.
- **Toast**: eylemin adıyla: "Yayınla" → "Yayınlandı".

---

## §7 Hareket

### 7.1 Token'lar
| Token | Değer | Kullanım |
|---|---|---|
| `quick` | 140 ms | buton basma, toggle |
| `base` | 220 ms | görsel yüklenme, menü |
| `slow` | 420 ms | sayfa geçişi, duvar rengi geçişi |
| `hang` | yay (stiffness 140, damping 18) | eserin duvara asılması |
| `ease.standard` | `cubic-bezier(.2, 0, 0, 1)` | giriş |
| `ease.exit` | `cubic-bezier(.4, 0, 1, 1)` | çıkış |

### 7.2 İzin verilen hareket anları (bu liste dışı hareket eklenmez)
1. **Duvara asılma (tek orkestra anı):** ana sayfa ilk yüklemede eserler soldan sağa 40 ms aralıkla belirir; her biri 8 px yukarıdan ve 0.4° eğik gelip yay ile oturur. Oturum başına bir kez (`sessionStorage`).
2. **Eserden detaya ortak öğe geçişi:** küçük görsel büyüyerek detaydaki yerine gider (View Transitions API, `view-transition-name: artwork-{id}`; Next 16'da React `<ViewTransition>` deneysel desteği kontrol edilir; yoksa crossfade).
3. **Duvar rengi geçişi:** sayfalar arası arka plan, sonraki sayfanın duvar rengine 420 ms'de geçer. Galeride bir odadan diğerine yürümek gibi.
4. **Göz hizası kaydırma:** platform sayfalarında dikey kaydırmanın yatay harekete dönüşmesi (GSAP ScrollTrigger, scrub).
5. **Yanıt hareketleri:** künyenin açılması, diyalog/sheet, beğeni (kalp 1 kez ölçeklenir), sürükle-sırala, toast.
6. **Yumuşak kaydırma:** Lenis yalnızca masaüstü, ana sayfa ve magazinde; panel ve formlarda kapalı.

**Yapılmayacaklar:** her bölüme fade-up; her karta hover-scale; arka planda sürekli dönen öğeler; otomatik kayan karuseller; özel imleç takipçileri; sayfanın her yerinde paralaks.

### 7.3 Azaltılmış hareket
`prefers-reduced-motion: reduce` → asılma animasyonu yok, ortak öğe geçişi yerine 0 ms, duvar rengi anında, Lenis kapalı, ScrollTrigger yatay şerit yerine normal yatay kaydırma.

### 7.4 Mobil
Reanimated 4 + Gesture Handler. Ortak öğe geçişi kullanılan sürümde kararlıysa; değilse opaklık + ölçek. Haptik: çekim anında (`impactMedium`), yükleme bitince (`notificationSuccess`).

---

## §8 Metin dili (arayüz yazımı)

- Cümle düzeni ("Eser ekle", "Eser Ekle" değil). Etken çatı, sade fiiller.
- Bir eylemin adı akış boyunca aynı kalır:

| Buton | Sonuç mesajı |
|---|---|
| Eser ekle | Eser eklendi |
| Yayınla | Yayınlandı |
| Zamanla | {tarih} için zamanlandı |
| Davet bağlantısı oluştur | Bağlantı oluşturuldu · Kopyala → Kopyalandı |
| Kulübe katıl | {kulüp} kulübüne katıldın |
| Yarışmaya katıl | Katılımın alındı |
| Geri çek | Katılımın geri çekildi |

- Hatalar özür dilemez, ne olduğunu ve ne yapılacağını söyler: "Bu davet bağlantısının süresi dolmuş. Kulüp yöneticisinden yeni bir bağlantı iste."
- Sistem dili değil kullanıcı dili: "yükleme oturumu" değil "telefon bağlantısı"; "visibility" değil "Kimler görebilir?".

**Sözlük:** eser · künye · duvar · asma düzeni (salon, göz hizası, ızgara) · seçki (platformun öne çıkardığı) · kulüp · paylaşım (duyuru, haber, etkinlik) · yarışma · katılım · jüri · sonuçlar.

Görünürlük seçimi metni:
- **Yalnızca ben** — sadece sen görürsün.
- **Portfolyomda** — sayfanı ziyaret eden herkes görür.
- **Herkese açık galeride** — portfolyonun yanında ana sayfa ve Keşfet'te de görünebilir. *(Seçerken: "Bu eserin Tuval'in herkese açık galerisinde gösterilmesine izin veriyorum." onay kutusu.)*

---

## §9 Kalite tabanı (her ekran için)
- 360 / 768 / 1024 / 1440 px'te kırılmadan çalışır.
- Görünür odak: 2 px `kadmiyum` halka, 2 px boşluk.
- Kontrast AA (duvar renkleri dahil, otomatik test).
- LCP < 2.5 s (ana sayfa duvarı için ilk 6 eser `fetchpriority="high"` + doğru `sizes`), CLS < 0.1 (oranlar önceden bilinir).
- Lighthouse erişilebilirlik ve performans ≥ 90.
- Her yeni ekran için 360 ve 1440 px ekran görüntüsü alınıp kontrol edilir.

---

## §10 Referanslar (kullanıcı dolduracak)

Referans sitelerin ekran görüntülerini `docs/design/refs/` klasörüne koy (`01-ana-sayfa.png` gibi). Claude Code görselleri okuyabilir; UI görevinden önce bu klasöre bakar.

| # | Site / URL | Hangi sayfa | Ne alıyoruz (yerleşim, tipografi, hareket, renk) | Ne almıyoruz |
|---|---|---|---|---|
| 1 | Patta (`01-topluluk-seridi-patta.jpg`) | "Let's connect" topluluk bölümü | Kavisli yatay görsel şeridi; kulüpler veya yeni sanatçılar bölümü için | Görsellerin kırpılması (eserlerde yasak) |
| 2 | Numéro (`02-magazin-numero.jpg`) | Magazin ana sayfası | Dev başlığın üstüne binen kapaklar; tarih + görsel + başlık satır listesi | Eğik serpiştirilmiş küçük görseller |
| 3 | FYLLA (`03-blog-fylla.jpg`) | Blog listesi | Krem zemin, ince çizgili bölmeler, 2+3 kart ızgarası, küçük mono etiketler | Yuvarlatılmış köşeli kırpılmış kartlar |
| 4 | Iskusstvo Kino (`04-etkinlikler-iskusstvo-kino.jpg`) | Etkinlikler listesi | Çizgili ızgara, büyük tarih rakamları, kategori rozeti; duyuru ve yarışma listeleri için | Siyah-beyaz soğukluk, reklam alanı |
| 5 | sunsetlovercs (`05-editoryal-izgara-sunsetlovercs.jpg`) | Editoryal tek sayfa | Çerçeveli hücre ızgarası, dev bölüm numaraları; portfolyo blokları için | Tamamı büyük harf metin |
| 6 | WeTransfer Paper (`06-sayfa-yelpazesi-wetransfer.jpg`) | Defter sayfaları görünümü | Koyu mavi zeminde yelpaze gibi açılan sayfalar; sergi veya mobil eser geçişi için | Kolaj kesimleri |
| 7 | Shelter Skin (`07-profil-karti-shelter-skin.jpg`) | Ekip tanıtım kartı | Form alanlı kart + ataçlı fotoğraf; profil kartı ve künye için | El yazısı font |

Kaynak URL'ler bilinmiyor (görseller ekran görüntüsü olarak geldi). "Ne alıyoruz / almıyoruz" sütunları görsellerden çıkarılmış taslaktır; kullanıcı 2026-11-16'da onayladı, Faz 3.0'da yeniden gözden geçirilir.

**Hareket yönü (kullanıcı isteği, 2026-11-16):** Referans siteler GSAP + Lenis ile hareketli. Bu sitelerdeki animasyonlar web sitesinde dağınık değil, tutarlı bir örüntü olarak kullanılacak; yalnızca ücretsiz araçlarla (GSAP ve Lenis ücretsiz, bkz. `ARCHITECTURE.md §14`). Bu istek §7.2'deki kapalı hareket listesini genişletebilir: Faz 3.0'da hangi referans hareketinin hangi sayfada kullanılacağı çıkarılır, §7.2 ve "Yapılmayacaklar" ile çelişkiler listelenir, kullanıcı onayıyla §7 güncellenir.

**Seçim yetkisi (kullanıcı kararı, 2026-11-16):** Kullanıcı referans animasyon veya ek örnek görsel vermeyecek. Elimizdeki referanslar durağan ekran görüntüsü olduğundan, sitede kullanılacak modern örnek görselleri (seed için §11 kuralları geçerli) ve animasyonları Claude seçer: referansların havasına ve §1 ilkelerine uygun, tutarlı bir örüntü olarak. Seçimler Faz 3.0 planında liste halinde sunulur.

Referanslar eklendikten sonra Claude'a: *"docs/design/refs içindeki referanslara ve tabloya bak; DESIGN.md'yi bunlara göre revize et. Çelişen yerleri bana listele, sonra güncelle."*

---

## §11 Görsel kaynakları (seed ve tanıtım)
- **Eserler (demo):** Art Institute of Chicago API (`is_public_domain=true`), The Met Open Access, Rijksmuseum — kamu malı eserler. Kaynak ve lisans seed kaydına yazılır.
- **Arayüz fotoğrafları** (atölye, malzeme dokuları, kulüp kapakları): Unsplash, Pexels.
- **Sahte sanatçılar:** kurgusal adlar; avatar olarak baş harf veya soyut doku. Gerçek kişi fotoğrafı yok.
