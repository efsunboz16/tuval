# Tasarım sistemi

> **Durum:** 2026-11-17'de `§10` referanslarına göre revize edildi ve kullanıcı tarafından onaylandı (Faz 3.0). Sonraki değişiklikler yine kullanıcı onayıyla yapılır.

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

**Kâğıt ve duvar (Faz 3.0 revizyonu):** Platformda iki tür yüzey vardır. **Duvar** eserlerin asıldığı yerdir (portfolyo, ana sayfa duvarı, galeri görünümleri); zemini duvar rengidir (`gesso` veya sahibin seçtiği renk). **Kâğıt** okunan ve yönetilen yerdir (magazin, listeler, kulüp sayfaları, panel, formlar); zemini `titanyum`, yapısı ince `cetvel` çizgileriyle kurulur. Referanslardaki (FYLLA, Iskusstvo Kino, sunsetlovercs) çizgili editoryal ızgaralar kâğıt yüzeyine aittir; krem ton alınmadı.

---

## §2 Renk

### 2.1 Temel palet (`packages/tokens/colors.ts`)

| Token | Ad | Hex | Kullanım |
|---|---|---|---|
| `gesso` | Gesso | `#E8E8E3` | Varsayılan sayfa zemini. Kremden daha gri ve serin — astarlanmış tuval |
| `titanyum` | Titanyum beyazı | `#FAFAF7` | Kâğıt sayfa zemini (§1), paspartu, kart yüzeyi, form alanları, koyu zemin üstü metin |
| `payne` | Payne grisi | `#28303B` | Ana metin, birincil buton, ikonlar. Siyah yerine kullanılır |
| `grafit` | Grafit | `#5C6067` | İkincil metin (gesso üzerinde AA geçer) |
| `prusya` | Prusya mavisi | `#16324A` | Ana sayfa duvarı, koyu bölümler, karanlık tema zemini |
| `kadmiyum` | Kadmiyum sarısı | `#E9B02B` | Tek vurgu: klavye odak halkası, aktif sekme işareti, "Seçki" işareti, yaklaşan son tarih. **Metin rengi olarak açık zeminde kullanılmaz** (kontrast yetersiz); dolgu olarak kullanılırsa üstüne `payne` metin |

Durum renkleri: `krom` `#2F6B4F` (başarı), `alizarin` `#B3263A` (hata/silme), `okr` `#835B0F` (uyarı metni; 3.1'de `#9A6B12`'den koyulaştırıldı, eski değer gesso üstünde 3.81 ile AA'yı geçmiyordu).
Kenarlık: `payne` %12 opaklık (kartlar, ayırıcı yüzeyler).
**Girdi kenarlığı (`girdi`):** form alanlarının sınırı WCAG 1.4.11 gereği 3:1'i geçmeli; %12 kenarlık geçmez. Değer `payne`'in gesso'ya doğru 3:1'i koruyan en açık karışımıdır (`#7E8387`), `packages/tokens` hesaplar.
**Cetvel (`cetvel`):** 1 px tam opak `payne` (karanlık temada `titanyum` %80). Yalnızca kâğıt yüzeyinde yapısal bölücüler için: bölüm başlığının üst çizgisi, liste satırları arası, çizgili ızgara hücre sınırları, envanter fişi alanları. Duvar yüzeyinde ve eserin çevresinde kullanılmaz.
Gölge kullanılmaz; derinlik paspartu ve duvar kontrastıyla verilir. Saf siyah (`#000`) kullanılmaz; referanslardaki siyahın karşılığı `payne`'dir.

### 2.2 Karanlık tema: "Gece galerisi"
Zemin `#0F2233` (Prusya'nın koyusu), yüzey `#16324A`, metin `titanyum`, ikincil metin `#A9B4C0`, vurgu yine `kadmiyum`. Eserin çevresindeki paspartu karanlıkta `#1C3B55` olur — saf siyah kullanılmaz. Durum renkleri koyu zeminde AA'yı geçmediği için karanlık temada `titanyum`'a doğru yeterince açılmış karşılıkları kullanılır (`krom-gece`, `alizarin-gece`, `okr-gece`; en açık koyu yüzey olan paspartuya göre hesaplanır). Girdi kenarlığı da aynı şekilde türetilir (`girdi-gece`). Koyu mavi zemin üstünde açık yüzeyler ve yuvarlak `titanyum` eylem butonları (WeTransfer referansı) bu temanın doğal görünümüdür.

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
**Duvarda ikincil metin:** künyenin bilgi satırı (teknik, ölçü) duvarda `grafit` ile yazılmaz; `grafit` adaçayı (3.07), okr (2.79) ve koyu duvarlarda AA'yı geçmez. Her duvarın `muted` rengi, künye metin renginin duvara doğru AA'yı koruyan en açık karışımıdır (ör. gesso `#62676D`, adaçayı `#3D464C`, Prusya `#8F9CA6`); `packages/tokens` hesaplar, CSS'te `--color-wall-{ad}-muted`.

### 2.4 Eserden türeyen zemin (detay sayfası)
`dominantColor` → OKLCH'ye çevir → açıklığı (L) 0.92 (açık tema) veya 0.22 (koyu tema) değerine sabitle, kromayı (C) en fazla 0.03'e indir → sayfa zemini. Sonuç: eserin "havası", ama eseri bastırmayan bir ton. Hesaplama sunucuda yapılır ve `artworks` yanıtında `wallTint` olarak döner.

---

## §3 Tipografi

### 3.1 Aileler
- **Schibsted Grotesk** (değişken, 400–900): arayüz, başlıklar, navigasyon, künyede sanatçı adı ve teknik bilgisi. Bir gazete grubu için tasarlanmış editoryal bir grotesk — ne steril ne süslü.
- **Newsreader** (değişken, optik boyut 6–72, italikli): magazin yazılarının gövde metni, **eser başlıkları (her zaman italik — künye geleneği)**, alıntılar.
- **IBM Plex Mono** (400, 500; italik yok): yalnızca **meta bilgi** — tarih ve saat, ölçü (`42 × 30 cm`), envanter fişi alan adları ("Ad", "Unvan", "Teknik"), sayfa ve sayı göstergeleri. Müzelerdeki daktiloyla yazılmış envanter fişinden gelir (Shelter Skin referansı). Başlık, gövde, buton veya navigasyon metninde kullanılmaz; cümle düzeninde yazılır, büyük harfe çevrilmez.

Yedek eşleşme (Türkçe karakter testinden biri geçemezse): Bricolage Grotesque + Literata; mono için JetBrains Mono.
**Zorunlu test:** `Ğğ Iı İi Şş Çç Öö Üü` tüm ağırlıklarda ve italikte doğru görünmeli. `/tasarim` sayfasında bu satır her zaman durur.
`next/font/google` ile kendi sunucundan, `latin-ext` alt kümesiyle yüklenir.

### 3.2 Ölçek (klasik tipografi ölçeği, px)
`12 · 14 · 16 · 18 · 21 · 24 · 36 · 48 · 60 · 72` + `poster` (`clamp(72px, 12vw, 176px)`)

| Rol | Aile | Boyut / satır yüksekliği | Ağırlık | Not |
|---|---|---|---|---|
| Poster (sayfa başlığı) | Schibsted | `clamp(72px, 12vw, 176px)` / 0.92 | 800 | Harf aralığı −0.03em. **Yalnızca platform sayfalarında** (`/magazin`, `/yarismalar`, `/kulupler`) ve sayfa başına bir kez. Portfolyoda, eser detayında, panelde kullanılmaz. Taşarsa satır kırılır, kelime kesilmez |
| Büyük tarih | Schibsted | 36–48 / 1 | 500 | `font-variant-numeric: tabular-nums`. Yarışma son başvuru ve etkinlik tarihi (`06.09`). Iskusstvo Kino referansı |
| Display (sanatçı adı, portfolyo) | Schibsted | 60–72 / 1.02 | 800 | Harf aralığı −0.02em; sanatçı adı sayfanın tipografik olayıdır |
| H1 | Schibsted | 48 / 1.08 | 700 | −0.015em |
| H2 | Schibsted | 36 / 1.12 | 700 | |
| H3 | Schibsted | 24 / 1.25 | 600 | |
| Kart / satır başlığı | Schibsted | 18–21 / 1.25 | 600 | Magazin ve yarışma satırları, envanter fişindeki ad (3.5'te eklendi) |
| Manşet başlığı (magazin) | Newsreader | 48–60 / 1.08 | 500, opsz 72 | |
| Gövde (arayüz) | Schibsted | 16 / 1.5 | 400 | |
| Etiket (kontrol) | Schibsted | 14 / 1.3 | 500 | Buton metni, form etiketi, menü öğesi, sekme (3.3'te eklendi) |
| Gövde (yazı) | Newsreader | 18–21 / 1.65 | 400, opsz 16–24 | Satır uzunluğu 60–72 karakter |
| Eser başlığı (künye) | Newsreader italik | 18–21 / 1.3 | 500 | |
| Künye bilgi satırı | Schibsted | 14 / 1.45 | 400, `grafit` | |
| Küçük not | Schibsted | 12 / 1.4 | 500 | |
| Meta | IBM Plex Mono | 12 / 1.4 | 400 (alan adı 500) | `grafit`; harf aralığı normal |

**Kullanım (web):** her rol tek bir sınıftır: `type-poster`, `type-display`, `type-h1`…`type-h3`, `type-title`, `type-headline`, `type-body`, `type-label`, `type-prose`, `type-artwork-title`, `type-label-info`, `type-date`, `type-small`, `type-meta`. Sınıf aileyi, boyutu, satır yüksekliğini, ağırlığı ve rolün ek özelliklerini (italik, `tabular-nums`, `opsz`) birlikte verir; `packages/tokens` `TYPE_ROLES`'tan üretilir. Renk ayrıca verilir. Tailwind'in `text-sm font-semibold` gibi ham boyut/ağırlık sınıfları yeni kodda kullanılmaz.

**Yapılmayacaklar:** başlıkta tek kelimeyi farklı renk/italik ile vurgulamak; büyük harfli, harf aralığı açılmış etiketler (eyebrow) — referanslarda olsa da alınmadı, Türkçe büyük harf dönüşümü (`i → İ`) de ayrıca risklidir; her başlığın üstüne küçük kategori etiketi. Kategori gerekiyorsa cümle düzeninde, sade metinle yazılır. **Tür rozeti** (duyuru, haber, etkinlik, sonuçlar, yarışma) yalnızca liste satırlarında, başlığın üstünde değil tarihin yanında durur (`Badge`, cümle düzeni).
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
- Varyantlar: `kunye` (tam), `fis` (envanter fişi), `minimal` (yalnızca başlık + sanatçı), `none`. Portfolyo sahibi seçer.
- **`fis` varyantı:** aynı bilgiler, `cetvel` çizgili alan kutularında; her kutunun sol üstünde mono alan adı ("Sanatçı", "Eser", "Teknik", "Ölçü"), içinde değer (eser başlığı yine Newsreader italik). Shelter Skin referansından; el yazısı font ve ataç gibi süsler alınmadı.
- Boş alan gösterilmez (yıl yoksa virgül de yok).
- Bileşen: `components/art/WallLabel.tsx` + mobil karşılığı.

---

## §5 Yerleşim

### 5.1 Izgara
12 sütun, maksimum içerik genişliği 1440 px, kenar boşluğu `clamp(16px, 4vw, 64px)`, oluk 24 px (mobilde 16 px). Boşluk ölçeği 4'ün katları: `4 8 12 16 24 32 48 64 96 128`. Köşe yarıçapı: butonlar ve girdiler 6 px; **eserler, paspartu, kapak ve paylaşım görselleri 0 px** (çerçeve köşesi yuvarlanmaz; referanslardaki yuvarlak köşeli kartlar alınmadı); diyaloglar 12 px.

**Çizgili ızgara (kâğıt yüzeyi):** hücreler arasında oluk yerine `cetvel` çizgisi; hücre iç boşluğu 16–24 px. Satırlar yatay, sütunlar dikey çizgiyle ayrılır; dış çerçeve çizilmez (yalnızca bölüm üst çizgisi). FYLLA, Iskusstvo Kino ve sunsetlovercs referanslarının ortak dili.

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

**Rotunda (`LineHang` varyantı `curved`)** — platform sayfalarında göz hizası şeridi hafif içbükey, kavisli bir duvara asılır (müzelerdeki yuvarlak salon; Patta referansı). Eserler **aynı yükseklikte**, genişlik oranla belirlenir; her eser paspartulu ve kırpılmadan. Kavis CSS `perspective` + `rotateY` ile verilir (merkezden uzaklaştıkça en fazla ±18°), kaydırma GSAP ScrollTrigger scrub ile (§7.2-4). **768 px altında ve azaltılmış harekette düz şerit** (native yatay kaydırma + snap). Kullanım: ana sayfa "Yeni sanatçılar", eser detayında "Sanatçının diğer eserleri" (platform sayfası olduğu için). Portfolyoda kullanılmaz.
```
     ╲ ┌──┐                                        ┌──┐ ╱
      ╲│  │ ┌────┐  ┌──────────┐  ┌──────┐  ┌────┐ │  │╱
       │  │ │    │  │          │  │      │  │    │ │  │
      ╱└──┘ └────┘  └──────────┘  └──────┘  └────┘ └──┘╲
     ╱                                                  ╲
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
│ Açık yarışmalar (son tarihe göre) — çizgili 3 sütun, /yarismalar hücresi    │
│ Kulüplerden                                                                │
│ duyuru/haber/etkinlik listesi (kulüp logosu + başlık + tür rozeti + tarih) │
│ Yeni sanatçılar — rotunda şeridi: her sanatçıdan 1–2 eser, altında         │
│ minimal künye (eser + sanatçı adı, sanatçı adı portfolyoya bağlanır)       │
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
│ ┌──────────────────────────────┬───────────────┬─────────────┐ │
│ │ Hakkında (Newsreader gövde,   │ Kulüpler      │ İletişim    │ │
│ │ ≤ 72 karakter satır)          │ logo listesi  │ linkler     │ │
│ └──────────────────────────────┴───────────────┴─────────────┘ │
└──────────────────────────────────────────────────────────────┘
```
Bilgi blokları (Hakkında, Kulüpler, İletişim, Metin) `cetvel` çizgili hücre ızgarasında durur (sunsetlovercs referansı); mobilde tek sütun, hücreler yatay çizgiyle ayrılır. Eserler hücreye girmez, duvarda kalır. Dev bölüm numaraları portfolyoda kullanılmaz.
Sahibi kendi sayfasındayken sağ altta sabit "Sayfayı düzenle" ve "Eser ekle" (ekleme diyaloğunu açar).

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

**Magazin `/magazin`** (kâğıt; Numéro referansı)
```
┌──────────────────────────────────────────────────────────────┐
│ Magazin  ← poster boyutu, sola dayalı, cümle düzeni            │
│      ┌──────┐ ┌──────┐ ┌──────┐                                │
│      │manşet│ │manşet│ │manşet│  ← 3 manşet kapağı başlığın     │
│      │kapağı│ │kapağı│ │kapağı│    alt yarısına biner (§7.2-7)  │
│      └──────┘ └──────┘ └──────┘                                │
│ [Tümü] [Duyuru] [Haber] [Etkinlik] [Sonuçlar]  ← tür filtresi   │
│ ───────────────────────────────────────────────────────────── │
│ 4 Haz.     ┌────────┐   Başlık (Schibsted 21/600)               │
│ (mono)     │ kapak  │   özet, 2 satır (grafit)                  │
│            └────────┘   Resim Kulübü · Oku                      │
│ ───────────────────────────────────────────────────────────── │
│ 1 Haz.     ┌────────┐   …                                       │
└──────────────────────────────────────────────────────────────┘
```
Mobilde kapaklar başlığın altına, yatay kaydırılır; satır listesi tarih + başlık üstte, kapak altta.

**Magazin yazısı `/magazin/[slug]`**: tek sütun, Newsreader gövde 21/1.65, kapak tam genişlik, kulüp künyesi (logo + ad + tarih) başlığın altında, metin içinde eser gömmeleri künyeli.

**Yarışmalar `/yarismalar`** (kâğıt; Iskusstvo Kino referansı) — poster başlık "Yarışmalar", altında "Açık" ve "Sonuçlananlar" bölümleri, her biri çizgili 3 sütun (768 px'te 2, 360 px'te 1):
```
┌──────────────────┬──────────────────┬──────────────────┐
│ Bahar Yarışması:  │ Kâğıt Üstünde    │ …                │
│ Kuşlar            │ Işık             │                  │
│                   │                  │                  │
│ [Yarışma] ⓡ   06.09│ [Yarışma] ⓡ  11.10│                  │
│ ┌──────────────┐  │ ┌──────────────┐ │                  │
│ │    kapak     │  │ │    kapak     │ │                  │
│ └──────────────┘  │ └──────────────┘ │                  │
├──────────────────┼──────────────────┼──────────────────┤
```
Başlık üstte (Schibsted 21/600), altında tür rozeti + kulüp logosu (ⓡ) solda, **büyük tarih** (son başvuru) sağda, kapak en altta. Sonuçlananlarda kapak `grafit` tonlu değil, renkli kalır (Iskusstvo Kino'nun gri arşivi alınmadı); tarih yerine "Sonuçlar açıklandı". Reklam alanı yok.

**Kulüp sayfası `/kulupler/[slug]`**: kapak + logo + ad + okul/şehir + üye sayısı + [Katıl]/[Katılma isteği]; sekmeler: Paylaşımlar · Galeri · Yarışmalar · Üyeler.
- **Paylaşımlar sekmesi** (FYLLA referansı): çizgili ızgara, ilk satır 2 büyük (son iki paylaşım), sonraki satırlar 3'lü; kart = kapak (0 px köşe) + mono tarih ve tür rozeti + başlık. Sütunlar arası dikey `cetvel`. Sayfalama "Önceki / Sonraki" ile, sonsuz kaydırma yok.
- **Üyeler sekmesi**: envanter fişi kartları (aşağıda), ızgara.

**Envanter fişi (`ProfileCard`)** (Shelter Skin referansı) — kulüp üyeleri, arama sonuçlarında sanatçılar, portfolyo paylaşım önizlemesi:
```
┌─────────────────────────────────┐
│ ┌─────────┐  Ad                  │ ← mono alan adı
│ │ avatar  │  Elif Aydın          │ ← Schibsted 18/600
│ │paspartu │ ─────────────────── │
│ └─────────┘  Unvan               │
│              İllüstratör         │
│ ─────────────────────────────── │
│ Teknik         Kulüp             │
│ Suluboya       Resim Kulübü      │
└─────────────────────────────────┘
```
Avatar paspartulu kare çerçevede (kırpma avatarda serbest). El yazısı, ataç, eğik polaroid yok.

**Kulüp yönetimi `/kulupler/[slug]/yonetim`**: sol dikey menü (Genel bakış, Paylaşımlar, Yarışmalar, Üyeler, Davetler, Ayarlar), sağda içerik. Panel ekranları sade: tablo + form, dekorasyon yok.

**"Eser ekle" diyaloğu (web)** — önce seçim (ROADMAP 12.1): iki satır kart, ilki **Bu cihazdan ekle** (`/panel/eser-ekle` bağlantısı), ikincisi **Uygulamayla ekle** (aşağıdaki QR görünümü, "Geri" ile seçime döner).
```
┌──────────── Eser ekle ─────────────┐
│ Eserini bu cihazdan ekleyebilir ya │
│ da telefondaki uygulamaya bağlan.  │
│ ┌ Bu cihazdan ekle ──────────────┐ │
│ │ Fotoğrafını seç ya da çek…     │ │
│ └────────────────────────────────┘ │
│ ┌ Uygulamayla ekle ──────────────┐ │
│ │ QR kodu okut, eserleri orada…  │ │
│ └────────────────────────────────┘ │
│                           [Kapat]  │
└─────────────────────────────────────┘
┌──────────── Eser ekle ─────────────┐
│ Eserleri telefonundaki uygulamayla │
│ ekliyorsun.                        │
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
│ [Geri] [Uygulamayı indir] [Kapat]   │
└─────────────────────────────────────┘
```

**Tarayıcıdan eser ekle `/panel/eser-ekle`** (ROADMAP 12.1): panel düzeninde, üstte sıralı adımlar (1. Fotoğraf · 2. Bilgiler · 3. Sonuç), her adımın başlığı odağı alır. Fotoğraf: kesikli çizgili bırakma alanı, telefonda önce **Fotoğraf çek**, sonra **Fotoğraf seç**; altında üç çekim ipucu. Bilgiler: geniş ekranda solda fotoğraf (kırpılmaz), sağda uygulamanın künye alanları. Sonuç (12.3, uygulamanın inceleme ekranıyla aynı): `muted` zeminde sığdığı en büyük boyda **önce/sonra** karşılaştırması (döndürülünce kutu yeniden boyutlanır, eser kırpılmaz). Çizginin solunda yalnızca köşesi ve perspektifi düzeltilmiş fotoğraf, sağında sunucunun sonucu; çizgi 2 px `kadmiyum`, ortasında 36 px `kadmiyum` tutamaç, köşelerde `gece` zeminli "Önce" / "Sonra" etiketleri. Altında sunucunun kalite notları, **Kenar boşluğunu dahil et** (sunucu önerdiyse) ve **Otomatik iyileştirme** anahtarları açıklamalarıyla, **Sola / Sağa döndür**, **Köşeleri ayarla**; ayraçtan sonra birincil **Bu hâliyle ekle**, sunucu "yeniden çek" dediyse yanında **Yeniden çek**. Sunucu düzeltemezse hata satırı + **Fotoğrafı olduğu gibi ekle**.
```
┌─ Sonucu incele ───────────────────────┐
│ ┌ muted ────────────────────────────┐ │
│ │ [Önce]        ┃          [Sonra]  │ │
│ │   düzeltilmiş ┃ sunucunun         │ │
│ │   fotoğraf   (‹›) sonucu          │ │  ← kadmiyum çizgi, sürükle / ok tuşları
│ │               ┃                   │ │
│ └───────────────────────────────────┘ │
│ Yeniden çekmeyi düşün.                │
│ • Parlama var. …                      │
│ (○ ) Kenar boşluğunu dahil et         │
│ ( ●) Otomatik iyileştirme             │
│ [↺ Sola] [↻ Sağa] [Köşeleri ayarla]   │
│ ───────────────────────────────────── │
│ [Bu hâliyle ekle] [Yeniden çek]       │
│        Bilgilere dön · Başka fotoğraf │
└───────────────────────────────────────┘
```
**Köşe ayarı** sonuç kutusunun yerinde açılır: üstte tek satır ipucu, `muted` zeminde fotoğrafın tamamı (kırpılmaz, tutamaçlar taşabilsin diye 24 px pay), köşelerin dışı `gece` %45 ile kısılır, köşeler 2 px `kadmiyum` çizgi (çapraz ya da bir çizgideyse `alizarin` ve uyarı). Tutamaçlar 44 px dokunma hedefi, 22 px `kadmiyum` nokta `payne` kenarlı; fare ve parmakla sürüklenir, odaktayken ok tuşlarıyla 2 px, Shift ile 20 px taşınır. Açılınca odak sol üst köşeye gider. Altta birincil **Köşelerle yeniden düzelt**, **Sıfırla** (sunucunun köşeleri), **Vazgeç** (odak "Köşeleri ayarla"ya döner). **Yeniden çek** fotoğraf adımına döner, künye korunur; fotoğraf adımında ve canlı kamerada "Son fotoğrafta:" ile sunucunun sebepleri görünür.

**Tarayıcı kamerası** (ROADMAP 12.2; eser ekleme ve canlı etkinlik gönderisi): tam ekran, koyu (`gece`), uygulamanın kamera ekranıyla aynı dil. Video kırpılmadan (`contain`); eserin köşeleri `kadmiyum` çizgi ve noktalarla, otomatik çekim yaklaştıkça çizgi kalınlaşır. Üstte solda düzlük göstergesi (sensör yoksa yok), sağda kapat. Altta uyarı çipleri (`gece` %70), durum satırı ("Sabit tut, otomatik çekiliyor…"), ortada 76 px deklanşör, sağında **Otomatik çekim** anahtarı. Kamera açılamazsa sebep + **Telefonun kamerasıyla çek**.
```
┌──────────────────────────┐
│ Telefon masaya paralel  ✕│
│ ┌──────────────────────┐ │
│ │   ●────────────●     │ │  ← kadmiyum köşe çizgisi
│ │   │   eser     │     │ │
│ │   ●────────────●     │ │
│ └──────────────────────┘ │
│   [ Biraz yaklaş… ]      │
│ Sabit tut, otomatik…     │
│        (◯)   [⏻] Otomatik│
└──────────────────────────┘
```

### 5.4 Mobil
- 5 sekme: Akış · Keşfet · **Ekle** (ortada, büyük, `payne` dolgu) · Kulüpler · Profil.
- Kamera ekranları koyu (`#0F2233`): stüdyo hissi, eserin renkleri ekran parlaklığından etkilenmez.
- Düzenle ekranında köşe tutamaçları `kadmiyum` (tek vurgu rengi burada da işlevsel).
- Dokunma hedefi ≥ 44 pt; eylem butonları başparmak bölgesinde (alt).
- **Yelpaze (WeTransfer Paper referansı):** eser gezinme (kendi portfolyon ve başkasının portfolyosu) ve yükleme sonrası özet ekranı. Koyu Prusya zeminde eserler defter sayfaları gibi yan yana dizilir; ortadaki tam görünür, yanlardakiler perspektifle daralır. Her sayfa paspartulu, eser kırpılmaz, köşe 0. Altta yuvarlak `titanyum` eylem butonları (Paylaş, Düzenle, Sil, Ekle). Yalnızca kullanıcı kaydırmasıyla hareket eder (§7.2-5). Web'de kullanılmaz.

---

## §6 Bileşen notları
- **`ArtworkImage`**: `thumbhash` → bulanık yer tutucu → `srcset` (`w320…w2048`, AVIF/WebP) → yüklenince 220 ms opaklık geçişi. `sizes` doğru verilir. Alt metin: `"{başlık}, {sanatçı}, {teknik}"`.
- **`Lightbox`**: tekerlek/pinch yakınlaştırma, sürükleme, çift dokunma, `Esc` kapatır, odak tuzağı.
- **Boş durumlar**: bir cümle + tek eylem. "Henüz eser yok. İlk eserini ekle." [Eser ekle]
- **İskelet yükleme**: eser oranında gesso blokları (thumbhash varsa thumbhash). Dönen spinner yok.
- **Toast**: eylemin adıyla: "Yayınla" → "Yayınlandı". `payne` zemin, alt ortada, gölgesiz, dönen yükleme simgesi yok (sonner).
- **Temel bileşenler (3.3, `components/ui/`)**: kontroller 40 px yükseklik (`sm` 32, `lg` 48), 6 px köşe, gölge yok. Açılır yüzeyler (menü, Select, Dialog, Sheet) gölge yerine 1 px `cetvel` kenarla ayrılır; perde `payne` %40, bulanıklık yok. Hata durumu yalnızca `alizarin` kenar, parlama yok.
- **Odak**: `focus-ring` sınıfı (boşluk + `kadmiyum` + hale, §9). Bileşen kullanmayan her odaklanabilir öğe aynı halkayı genel kuraldan alır. İstisna: menü ve liste öğeleri (`menuitem`, `option`) odağı ters vurguyla gösterir (`payne` zemin, `titanyum` metin; silme öğesinde `alizarin` zemin), çünkü gesso vurgusu titanyum üstünde 1.18:1'de kalır.
- **Rozet**: hap biçimi (tam yuvarlak), böylece butondan ayrılır. Varyantlar: varsayılan (gesso), `outline`, `strong` (payne), `secki` (kadmiyum + payne metin; yalnızca seçki ve yaklaşan son tarih).
- **Sekme**: tek satır, alt çizgili; aktif sekmede `payne` metin ve 3 px `kadmiyum` çubuk.
- **Sınıf birleştirme**: `cn` her zaman `@/lib/utils`'ten alınır; `type-*` rollerini ve token yarıçaplarını tanır, sonra gelen sınıf kazanır (`cn('type-label', 'type-h3')` → `type-h3`).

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
4. **Göz hizası kaydırma (rotunda):** platform sayfalarında dikey kaydırmanın yatay harekete dönüşmesi (GSAP ScrollTrigger, scrub). Şerit kavisli duvar boyunca akar: merkeze gelen eser düzleşir, kenara giden döner (§5.2 Rotunda; Patta referansı). 768 px altında kavis ve sabitleme yok, native yatay kaydırma.
5. **Yanıt hareketleri:** künyenin açılması, diyalog/sheet, beğeni (kalp 1 kez ölçeklenir), sürükle-sırala, toast. Mobilde yelpaze gezinmesi (§5.4; Reanimated, parmağı izler, bırakınca `hang` yayıyla yerine oturur).
6. **Yumuşak kaydırma:** Lenis yalnızca masaüstü, ana sayfa, magazin ve yarışmalar sayfalarında; panel ve formlarda kapalı.
7. **Manşet katmanı:** yalnızca `/magazin` girişinde, manşet kapakları kaydırmayla poster başlığın üstüne biner (kapaklar başlıktan ~%30 daha hızlı yükselir; GSAP ScrollTrigger, scrub, yalnızca ilk ekran yüksekliği boyunca). Sitedeki **tek paralaks** budur (Numéro referansı).
8. **Cetvel çizimi:** platform sayfalarında (ana sayfa, magazin, yarışmalar, kulüp dizini) bölüm başlığının üstündeki `cetvel` çizgisi, bölüm görünür olduğunda bir kez soldan sağa çizilir (`scaleX` 0 → 1, `slow` 420 ms, `ease.standard`). **Yalnızca çizgi hareket eder**; başlık ve içerik yerinde, opak durur. Çizgili ızgaraların iç çizgileri hareket etmez.

9. **Sonuç açılışı (yalnızca canlı etkinlik sahnesi, ROADMAP 11.5, 11.8):** son eserden 10 sn sonra ilk 5 beşinciden birinciye, saatle kendiliğinden (6 sn arayla) açılır. Açılan eser ana sayfa duvarındaki gibi asılır (8 px yukarıdan, 0.4° eğik, `hang` yayıyla); sıra numarası, profil fotoğrafı, ad ve puan `slow` gecikmeyle belirir. Birinci sıra büyük ve `kadmiyum` numarayla gösterilir. Sonra **podyum**: beşi basamaklarına (4-2-1-3-5 dizilişi, birinci ortada ve en yüksekte) 120 ms arayla `hang` yayıyla yükselir, birinci en son; her birinde eser, profil fotoğrafı, altında ad ve puan. Projeksiyon için tek orkestra anı budur; sahne dışında kullanılmaz.
10. **"Oylama başlıyor" (canlı etkinlik sahnesi ve katılımcının telefonu, web ve uygulama, ROADMAP 11.8–11.9):** fotoğraflar kapanınca 5 sn'lik giriş: beş puan pigmenti (alizarin, okr, kadmiyum, krom, prusya) alttan 90 ms arayla yükselir, yazı asılma hareketiyle oturur. Başka yerde kullanılmaz.

Tutarlı örüntü: platform sayfalarında hareket = **asılma** (ana sayfa duvarı, bir kez), **kaydırmaya bağlı yatay akış** (rotunda, manşet katmanı) ve **çizgi** (cetvel). Panel, form, portfolyo ve eser detayında yalnızca 2, 3 ve 5. maddeler.

**Yapılmayacaklar:** her bölüme fade-up; her karta hover-scale; arka planda sürekli dönen öğeler; otomatik kayan karuseller; özel imleç takipçileri; manşet katmanı dışında paralaks; referanslardaki eğik serpiştirilmiş yüzen görseller (Numéro).

### 7.3 Azaltılmış hareket
`prefers-reduced-motion: reduce` → asılma animasyonu yok, ortak öğe geçişi yerine 0 ms, duvar rengi anında, Lenis kapalı, ScrollTrigger yatay şerit yerine normal yatay kaydırma (rotunda düz şerit olur), manşet kapakları başlığın altında sabit durur, cetvel çizgileri baştan çizili gelir, sahnedeki sonuç açılışında sıra ve podyum anında görünür, "Oylama başlıyor" pigmentleri baştan durur. Mobil yelpaze parmağı izlemeye devam eder ama bırakınca yay yerine anında oturur.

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
- Görünür odak: 2 px boşluk, 2 px `kadmiyum` halka ve dışında 2 px **hale** (yüzeyin metin rengi: açık zeminde `payne`, koyu zeminde `titanyum`). `kadmiyum` tek başına açık zeminlerde 3:1'i geçmez (gesso 1.60, titanyum 1.88); hale kontrastı taşır, `kadmiyum` kimliği korur. Test: `packages/tokens/src/contrast.test.ts`.
- Kontrast AA (duvar renkleri dahil, otomatik test).
- LCP < 2.5 s (ana sayfa duvarı için ilk 6 eser `fetchpriority="high"` + doğru `sizes`), CLS < 0.1 (oranlar önceden bilinir).
- Lighthouse erişilebilirlik ve performans ≥ 90.
- Her yeni ekran için 360 ve 1440 px ekran görüntüsü alınıp kontrol edilir.

---

## §10 Referanslar (kullanıcı dolduracak)

Referans sitelerin ekran görüntülerini `docs/design/refs/` klasörüne koy (`01-ana-sayfa.png` gibi). Claude Code görselleri okuyabilir; UI görevinden önce bu klasöre bakar.

| # | Site / URL | Hangi sayfa | Ne alıyoruz (yerleşim, tipografi, hareket, renk) | Ne almıyoruz | Kullanım yeri (Faz 3.0) |
|---|---|---|---|---|---|
| 1 | Patta (`01-topluluk-seridi-patta.jpg`) | "Let's connect" topluluk bölümü | Kavisli yatay görsel şeridi | Görsellerin kırpılması (eserlerde yasak); büyük harfli üst etiket | Rotunda şeridi (§5.2, §7.2-4): ana sayfa "Yeni sanatçılar", "Sanatçının diğer eserleri" |
| 2 | Numéro (`02-magazin-numero.jpg`) | Magazin ana sayfası | Dev başlığın üstüne binen kapaklar; tarih + görsel + başlık satır listesi | Eğik serpiştirilmiş küçük görseller; büyük harfli başlık | `/magazin` girişi ve listesi (§5.3), manşet katmanı (§7.2-7), `poster` kademesi (§3.2) |
| 3 | FYLLA (`03-blog-fylla.jpg`) | Blog listesi | İnce çizgili bölmeler, 2+3 kart ızgarası, küçük mono etiketler | Krem zemin; yuvarlatılmış köşeli kartlar; büyük harfli mono | Kulüp Paylaşımlar sekmesi (§5.3), `cetvel` (§2.1), mono meta (§3.1) |
| 4 | Iskusstvo Kino (`04-etkinlikler-iskusstvo-kino.jpg`) | Etkinlikler listesi | Çizgili ızgara, büyük tarih rakamları, kategori rozeti | Siyah-beyaz soğukluk ve gri arşiv; reklam alanı; büyük harf | `/yarismalar` ve ana sayfa "Açık yarışmalar" (§5.3), "Büyük tarih" (§3.2), tür rozeti |
| 5 | sunsetlovercs (`05-editoryal-izgara-sunsetlovercs.jpg`) | Editoryal tek sayfa | Çerçeveli hücre ızgarası | Tamamı büyük harf metin; dev bölüm numaraları (portfolyoda); eserlerin hücreye girmesi | Portfolyo bilgi blokları (§5.3) |
| 6 | WeTransfer Paper (`06-sayfa-yelpazesi-wetransfer.jpg`) | Defter sayfaları görünümü | Koyu mavi zeminde yelpaze gibi açılan sayfalar, yuvarlak eylem butonları | Kolaj kesimleri; yuvarlak köşeli sayfalar | Mobil eser gezinme ve yükleme özeti (§5.4, §7.2-5); web'de yok |
| 7 | Shelter Skin (`07-profil-karti-shelter-skin.jpg`) | Ekip tanıtım kartı | Çizgili alanlı fiş + çerçeveli fotoğraf, daktilo hissi | El yazısı font; ataç, eğik polaroid; büyük harfli alan adları | Envanter fişi `ProfileCard` (§5.3), künye `fis` varyantı (§4), mono aile (§3.1) |

Kaynak URL'ler bilinmiyor (görseller ekran görüntüsü olarak geldi). Tablo 2026-11-16'da onaylandı, 2026-11-17'de Faz 3.0'da "Kullanım yeri" sütunuyla revize edildi.

**Faz 3.0'da çözülen çelişkiler (2026-11-17, kullanıcı onaylı):**
1. Krem zemin (FYLLA, Shelter) ↔ §1 → krem alınmadı; "kâğıt ve duvar" ayrımı, kâğıt zemini `titanyum`.
2. Tam koyulukta ince çizgiler ↔ %12 kenarlık → yapısal bölücüler için `cetvel` token'ı.
3. Dev başlıklar ↔ ölçek en fazla 72 → `poster` kademesi, yalnızca platform sayfalarında, sayfa başına bir.
4. Mono ve büyük harfli etiketler ↔ eyebrow yasağı → büyük harf yasağı sürüyor; IBM Plex Mono yalnızca meta bilgi için, cümle düzeninde.
5. Kategori rozeti ↔ "başlık üstüne etiket yok" → rozet tarihin yanında, liste satırlarında.
6. Kırpılmış ve yuvarlak köşeli görseller ↔ eser kuralları → eserler `contain` + paspartu; kapak kırpılabilir; tüm görsellerde köşe 0.
7. Siyah ↔ payne → payne.
8. Hücre ızgarası portfolyoda ↔ "eser kahramandır" → yalnızca bilgi blokları, eserler duvarda.
9. Referans hareketleri ↔ §7.2 kapalı liste → 4. madde rotunda ile genişledi, 7 (manşet katmanı) ve 8 (cetvel çizimi) eklendi, 5. maddeye mobil yelpaze eklendi.

**Hareket yönü (kullanıcı isteği, 2026-11-16):** Referans siteler GSAP + Lenis ile hareketli. Bu sitelerdeki animasyonlar web sitesinde dağınık değil, tutarlı bir örüntü olarak kullanılacak; yalnızca ücretsiz araçlarla (GSAP ve Lenis ücretsiz, bkz. `ARCHITECTURE.md §14`). Faz 3.0'da uygulandı: §7.2 madde 4, 5, 7, 8 ve "Tutarlı örüntü" paragrafı.

**Seçim yetkisi (kullanıcı kararı, 2026-11-16):** Kullanıcı referans animasyon veya ek örnek görsel vermeyecek. Elimizdeki referanslar durağan ekran görüntüsü olduğundan, sitede kullanılacak modern örnek görselleri (seed için §11 kuralları geçerli) ve animasyonları Claude seçer: referansların havasına ve §1 ilkelerine uygun, tutarlı bir örüntü olarak. Faz 3.0'da yapılan seçimler: hareketler §7.2, görseller §11.

Referanslar eklendikten sonra Claude'a: *"docs/design/refs içindeki referanslara ve tabloya bak; DESIGN.md'yi bunlara göre revize et. Çelişen yerleri bana listele, sonra güncelle."*

---

## §11 Görsel kaynakları (seed ve tanıtım)
- **Eserler (demo):** Art Institute of Chicago API (`is_public_domain=true`), The Met Open Access, Rijksmuseum — kamu malı eserler. Kaynak ve lisans seed kaydına yazılır.
  - **Seçim yönü (Faz 3.0, Claude'un seçimi, kullanıcı onaylı):** ağırlık kâğıt işlerinde — çizim, suluboya, gravür, ukiyo-e baskı, pastel ve birkaç küçük yağlı boya. Gerekçe: öğrencilerin yükleyeceği işlere yakın; site gerçek kullanımda nasıl görüneceğini göstersin. Oranlar karışık olmalı (dikey, yatay, kare, en az bir panoramik), böylece salon düzeni ve rotunda gerçekçi test edilir. Fiziksel ölçüsü (`heightCm`) bilinen kayıtlar tercih edilir.
- **Arayüz fotoğrafları** (kulüp kapakları, magazin kapakları, atölye): Unsplash, Pexels. Konu: atölye masası, boya tüpleri ve paletler, kâğıt ve tuval dokusu, boş sergi salonu, çerçeve ve asma detayları. **Yüzü tanınan kişi içeren fotoğraf kullanılmaz.**
- **Sahte sanatçılar:** kurgusal adlar; avatar olarak baş harf veya soyut doku. Gerçek kişi fotoğrafı yok.
