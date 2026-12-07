# Etkinlikler katmanı

Kulüplerin canlı, zamanlı etkinlikler düzenlediği katman. Mevcut **etkinlik paylaşımlarının** (Faz 6, `posts.type = 'event'`: başlangıç, bitiş, yer ve metinden oluşan duyuru) üzerine kurulur, onların yerini almaz (§1). İlk etkinlik türü **canlı çizim yarışması**: katılımcılar belirlenen sürede çizer, eserinin fotoğrafını çekip gönderir. Sonra projeksiyonda gönderiler sırayla gösterilir, herkes telefonundan oy verir (Kahoot benzeri) ve ilk 5 görsel bir gösteriyle açıklanır. ROADMAP'te Faz 11 (Faz 10'dan önce yapılır).

**Temel ilkeler**
- Her şeyin saati sunucudadır: süreler, son anlar ve oy pencereleri sunucu saatine göre işler. Telefonlar yalnızca gösterir.
- Etkinlik kaydı kalıcıdır. Kim, neyi, ne zaman gönderdi; kim, hangi gönderiye, ne zaman, kaç puan verdi: hepsi saklanır. Gösteri bittikten sonra da sonuç yeniden hesaplanabilir.
- Bağlantı kopması akışı bozmaz. Telefon ya da projeksiyon yeniden bağlanınca o anki durumu alır, kaldığı yerden devam eder.
- Kapasite hedefi: etkinlik başına en az 50, şimdilik en çok 100 eşzamanlı katılımcı (kullanıcı kararı, 2026-11-30).

Bu doküman tasarımdır. Her görev uygulanırken kesinleşen veri modeli, uçlar ve yetkiler `ARCHITECTURE.md`'ye (§5, §6, §7, §8) uygulama notu olarak taşınır.

---

## §1 Kavramlar ve kapsam

| Kavram | Açıklama |
|---|---|
| **Etkinlik paylaşımı** (mevcut) | Kulüp paylaşımının "Etkinlik" türü: başlangıç/bitiş saati, yer, metin. Kulüp sayfasında ve magazinde "Etkinlik" olarak görünür; başlangıç olmadan yayınlanmaz. "Yalnızca duyuru olan etkinlik" ihtiyacını zaten karşılar, değişmez. |
| **Canlı etkinlik** (yeni) | Bir kulübe bağlı, katılımı ve akışı olan, tek seferlik etkinlik. Teknik adı `live_events` (paylaşım türü `event` ile karışmasın diye). Yayınlanınca ona bağlı bir etkinlik paylaşımı otomatik yazılır (yarışmalardaki duyuru paylaşımı gibi, `posts.liveEventId`). Canlı etkinlik düzenlendikçe paylaşımın başlığı, metni, kapağı, başlangıcı ve yeri onu izler. Duyuru, magazin, kulüp sayfası ve bildirimler bu mevcut yoldan çalışır. |
| **Canlı etkinlik türü** | Sihirbazın ilk adımında seçilir. Şimdilik yalnızca `live_drawing` (canlı çizim yarışması); ileride başka canlı biçimler. Tür kaydı genişletilebilir kurulur: türe özgü ayarlar, Zod'da türe göre ayrılan bir birleşimdir (`discriminated union`). |
| **Kapsam** | Etkinliği kuranın seçtiği erişim: yalnızca **kulüp üyeleri** ya da uygulamadaki **tüm kullanıcılar**. |
| **Kontenjan** | Kurucunun koyduğu katılımcı sınırı (ör. 50). Platform üst sınırı `EVENT_MAX_CAPACITY` (şimdilik 100). |
| **Katılımcı** | Etkinliğe katılan (lobiye giren) kullanıcı. Giriş yapmış olmak gerekir: gönderiler portfolyoya eklenir. |
| **Gönderi** | Katılımcının çizim süresi içinde çektiği fotoğraf ve ondan oluşan eser. |
| **Sahne** | Projeksiyona yansıtılan web ekranı: lobi, sayaç, gönderi sayısı, oylama slaytları, sonuç gösterisi. |

Mevcut **yarışmalar** (ROADMAP 6.7: günler süren, jüri ile sonuçlanan) ayrı kalır. Canlı etkinlikler yarışmalar sayfasının altında ayrı bir bölüm olarak listelenir. Bağlı etkinlik paylaşımları sayesinde magazinin "Etkinlik" süzgecinde ve kulüp sayfasında da görünürler. Uzun süreli yarışmalarda halk oylaması Backlog'da kalır.

---

## §2 Roller ve erişim

| Eylem | Kim |
|---|---|
| Etkinlik oluştur, düzenle, iptal et | Kulübün sahibi ve yöneticileri (kulüp `active` iken) |
| Etkinliği yönet: başlat, uzat, oylamayı başlat, slayt geç, sonucu aç, gönderiyi gösteriden çıkar | Etkinliği oluşturan ve kulübün sahibi/yöneticileri |
| Sahne ekranını aç | Etkinliği yönetebilenler (projeksiyon bilgisayarında giriş yapılır) |
| Etkinliği görmek | Kapsama göre: kulüp üyeleri ya da tüm kullanıcılar (kulüp görünürlük kuralları da geçerli, §6) |
| Katılmak | Kapsamdaki, askıda olmayan, kulüpte banlı olmayan kullanıcılar; kontenjan dolana kadar ve kayıt açıkken |
| Oy vermek | Gönderi yapmış katılımcılar (kendi gönderisine oy veremez) |

Yetkiler `assertCan` ile serviste kontrol edilir, matrise yeni satırlar ve her hücre için test eklenir (`ARCHITECTURE.md §6`).

---

## §3 Canlı çizim yarışmasının akışı

```
taslak ─► yayında (duyuru, kayıt) ─► lobi ─► çizim ─► gönderim kapandı ─► oylama ─► sonuç ─► arşiv
                                                         (iptal her aşamada)
```

1. **Kurulum (web, kulüp yönetimi):** sihirbaz: tür seç → bilgiler (başlık, açıklama, kapak) → kapsam, kontenjan, tarih → süreler (çizim süresi dakika, gönderim payı, slayt süresi saniye) → önizleme → yayınla. Yayın, aynı transaction'da bağlı etkinlik paylaşımını (`type = 'event'`, `eventStartsAt`, `eventLocation`, `liveEventId`) yazar. Paylaşımın görünürlüğü kapsamı izler: kulüp üyeleri → `members`, tüm kullanıcılar → `public`. Paylaşımda "Katıl" bağlantısı vardır.
> **Kendiliğinden ilerleyen akış (kullanıcı kararı, 2026-12-02, ROADMAP 11.8):** kurucu yalnızca çizimi başlatır; sonrası kendiliğinden ilerler. Kurucunun elinde yalnızca beklenmedik durumlar için kontroller kalır: süre uzat, çizimi bitir, "Hemen oylamaya geç", duraklat, sonraki eser, eseri gösteriden çıkar. Katılımcı katılınca telefonunda **oda sayfasına** (`/etkinlikler/[slug]/oda`) geçer; akşam boyunca tek ekran orasıdır.

2. **Kayıt ve lobi:** katılımcılar etkinlik sayfasından ya da sahnedeki **QR / 6 haneli katılım koduyla** katılır ve odaya geçer ("Katıldın; kurucu başlatınca burada sayaç çıkacak"). Kontenjan dolunca katılım kapanır. Sahne lobide QR'ı, kodu, katılımcı sayısını ve isimleri gösterir.
3. **Çizim:** kurucu "Başlat" der. Odada büyük bir geri sayım ve altında **"Fotoğraf yükle"**; sahnede dakika sayacı ve **"X / Y kişi yükledi"**. Hepsi sunucu saatine bağlı. Kurucu süreyi uzatabilir ya da erken bitirebilir.
4. **Gönderim:** katılımcı eserinin fotoğrafını uygulamanın rehberli kamerasıyla (ya da odadaki "Fotoğraf yükle" ile telefonun kamerasından, §9) çeker ve gönderir. Etkinlik modunda bilgi formu atlanır, başlık otomatik konur ve sonra düzenlenebilir. Gönderim, çizim süresi bitince kurucunun ayarladığı **gönderim payı** kadar (0–10 dk, varsayılan 2 dk) daha açık kalır. Sunucu, ham kare depoya ulaştığı anı gönderim zamanı sayar. Kişi başı tek gönderi; fotoğraflar kapanana dek yenisiyle değiştirilebilir. **Fotoğraflar şu üç durumdan biri olunca kapanır ve oylama hemen başlar:** katılan herkes gönderdi; süre ve pay doldu; kurucu "Hemen oylamaya geç" dedi. Hiç eser yoksa etkinlik biter.
5. **Dijitalleştirme:** gönderim anında kabul edilir, dijitalleştirme (DIGITIZATION.md) kuyrukta öncelikli çalışır. Süre sonunda 50 kişi aynı anda gönderebilir, bu yüzden oylama dijitalleştirmeyi beklemez. Bitmeyen gönderide telefonun köşe ve perspektif düzeltmesi (v0 yedeği) gösterilir. Sahne, kaç gönderinin hazır olduğunu gösterir.
6. **Oylama:** fotoğraflar kapanınca kendiliğinden başlar.
   - Sahnede ve odalarda 5 sn **"Oylama başlıyor"** girişi; sonra gönderiler sırayla (karışık sıra, kayıtlı) sahnede **en çok N saniye** (varsayılan 30) gösterilir, yanında **"X / Y oy"** sayacı.
   - Oy verebilecek herkes oyunu verince sıradaki eser **hemen** gelir; vermeyen varsa eser süresini doldurur.
   - Gönderi yapmış her katılımcının odasında yalnızca **yukarıdan aşağıya 5 renkli puan şeridi** görünür (5 en üstte; eser sahnede). Kendi gönderisinde "Bu senin eserin".
   - Oy yalnızca o slaytın penceresinde kabul edilir; her katılımcı her gönderiye bir kez oy verir.
   - Kurucu duraklatabilir, bir slaytı geçebilir ya da uygunsuz bir gönderiyi gösteriden çıkarabilir (kayıtla).
7. **Sonuç:** son eserden **10 sn** sonra sonuç oylardan bir kez hesaplanır ve kendiliğinden açılır.
   - Sahnede ilk 5, 5'ten 1'e doğru 6 sn arayla açılır: büyük görsel, profil fotoğrafı, isim, puan, asılma hareketi. Ardından **podyum**: beşi basamaklarında, birinci ortada ve en yüksekte; her birinin eseri, profil fotoğrafı, altında adı. `prefers-reduced-motion`'a uyulur.
   - Odalarda o ana kadar açılan sıralar, sonunda kişinin kendi sırası ve ilk 5 görünür.
   - Kazananlara bildirim gider, eser sayfasında rozet çıkar.
8. **Arşiv:** etkinlik sayfası sonuçları ve gönderileri gösterir (görünürlük kurallarıyla). İsteğe bağlı olarak sonuç kulüpte paylaşılır.

---

## §4 Ekranlar

| Ekran | Nerede | İçerik |
|---|---|---|
| Etkinlik listesi | Web: yarışmalar sayfasının altında "Etkinlikler" bölümü, kulüp sayfasında etkinlik sekmesi · Mobil: Kulüpler ve keşfet altında | Yaklaşan, canlı, biten |
| Etkinlik sayfası | Web `/etkinlikler/[slug]`, mobil | Açıklama, tarih, kapsam, kontenjan (dolu/boş), "Katıl", sonuçlar (bittiğinde) |
| Sihirbaz ve yönetim | Web, kulüp yönetimi | Kurulum adımları; canlıyken kontroller ve gönderilerin canlı listesi |
| Sahne | Web `/etkinlikler/[slug]/sahne`, tam ekran, yalnızca yönetenler | Lobi (QR + kod + katılımcılar), dev sayaç ve "X / Y kişi yükledi", "Oylama başlıyor" girişi, oylama slaytları ("X / Y oy", süre çubuğu), sonuç gösterisi ve podyum |
| Oda (katılımcı) | Web `/etkinlikler/[slug]/oda` (telefonun tarayıcısı, §9); uygulamada aynı adres ve aynı ekranlar (ROADMAP 11.9; açıkken ekran uyanık kalır) | Bekleme → sayaç + "Fotoğraf yükle" → "Oylama başlıyor" → 5 puan şeridi → sırası açılanlar → kendi sırası ve ilk 5 |

Oylamada isimler gizlidir, yalnızca görsel gösterilir; isimler sonuçta açılır. Bu sürü etkisini ve arkadaşa oy vermeyi azaltır (öneri, §11).

---

## §5 Veri modeli (taslak)

- **live_events**:
  - Temel alanlar: `id`, `clubId FK`, `type` (`'live_drawing'`), `title`, `slug UQ`, `description?`, `coverKey?`, `location?` (oda, salon; bağlı paylaşıma geçer), `audience: 'club_members'|'all_users'`, `capacity int` (≤ `EVENT_MAX_CAPACITY`), `settings jsonb` (türe göre Zod ile doğrulanır; `live_drawing`: `drawMinutes`, `submitGraceSeconds`, `slideSeconds`, `anonymousVoting`).
  - Durum: `status: 'draft'|'published'|'lobby'|'drawing'|'voting'|'results'|'finished'|'cancelled'`, `scheduledAt?`, `joinCode?` (lobi açıkken geçerli).
  - Aşama zamanları: `drawingStartedAt?`, `drawingEndsAt?`, `submitClosesAt?`, `votingStartedAt?`, `resultsAt?`.
  - Sahne durumu: `slideIndex?`, `slideStartedAt?`, `paused`.
  - Diğer: `createdBy`, `publishedAt?`, `deletedAt?`, `updatedAt` (iyimser kilit).
- **live_event_participants**: `eventId`, `userId`, `joinedAt`, `status: 'joined'|'left'|'removed'` · `UQ(eventId, userId)`. Kontenjan, transaction içinde etkinlik satırı kilitlenerek sayılır.
- **live_event_submissions**: `id`, `eventId`, `userId`, `artworkId FK` (oluşan eser), `submittedAt` (sunucu saati), `replacedAt?`, `order` (slayt sırası), `hiddenAt?` + `hiddenBy?` (gösteriden çıkarıldı) · `UQ(eventId, userId)`. Ham kare ve dijitalleştirme, eserin kendi varlıklarında (`artwork_assets`).
- **live_event_votes**: `eventId`, `submissionId`, `voterId`, `score smallint` (1–5), `createdAt` · `UQ(submissionId, voterId)`. Oy, sunucuda o anki slayt ve pencereye göre kabul edilir.
- **live_event_log** (yalnızca ekleme): `eventId`, `at`, `actorId?`, `kind` (`joined`, `drawing_started`, `extended`, `submitted`, `replaced`, `voting_started`, `slide`, `hidden`, `results_opened`, …), `payload jsonb`. "Kim neyi ne zaman" sorusunun tek kaynağı.

- **posts**: mevcut tabloya `liveEventId?` FK (`set null`), yarışmalardaki `competitionId` gibi.

Puanlama: gönderinin aldığı oyların **ortalaması** (oy vermeyen kişi gönderiyi cezalandırmasın diye). Eşitlikte sırayla: daha çok 5 puan, daha çok oy, daha erken gönderim.

---

## §6 Gerçek zamanlı kanal

- **Durum makinesi sunucudadır.** Her durum değişikliği önce veritabanına yazılır, sonra yayınlanır. Sunucu yeniden başlarsa durum veritabanından okunur, kayıp olmaz. Zamanla gelen geçişler (çizim bitti, gönderim kapandı, slayt süresi doldu) pg-boss işleriyle ve okuma anında tutarlılık kontrolüyle yapılır.
- **Kanal:** SSE (`GET /live-events/:id/stream`, Hono `streamSSE`). Her mesaj durumun tam anlık görüntüsünü taşır: aşama, sunucu saati, son anlar, o anki slayt ve görsel adresi, sayılar. Böylece kaçan mesajlar sorun olmaz.
  - Web tarayıcısı yerleşik `EventSource` kullanır.
  - Mobilde Expo'nun akış destekli `fetch`'i (`expo/fetch`) ile, yeni bağımlılık eklemeden okunur; yeterli olmazsa bağımlılık kararı plan aşamasında sorulur.
  - Kanal açılamazsa 2 sn'lik yoklama (polling) yedeğe geçilir.
- **Çok sunucu:** API birden fazla örnek olursa yayın Postgres `LISTEN/NOTIFY` üzerinden yapılır. Tek örnekte de aynı yol kullanılır, taşımada değişiklik gerekmez.
- **Saat:** istemci her mesajdaki sunucu saatiyle kendi saat farkını hesaplar, sayaçlar bu farkla gösterilir. Telefon saati yanlış olsa da sayaç doğru kalır.
- **Arka plan:** uygulama arka plandaysa oylama ve sonuç için push bildirimi gider; oylamanınki odayı açar. Ekran açılınca durum anında yenilenir.
- **Telefon başına tek akış (11.9):** uygulamada kanal yalnızca önde olan ekranda açıktır (oda; etkinlik sayfası arkada kalınca kendi akışını kapatır), gönderim ekranının akışı yoktur.

---

## §7 Portfolyoya ekleme

Her gönderi katılımcının eseri olarak oluşur (`artworks`) ve **Eserlerim**'de görünür.
- Başlık otomatik: "Etkinlik adı — tarih"; sonra düzenlenebilir.
- Eser, etkinliğe bağlı kalır: eser sayfasında "Etkinlik: X" ve varsa sonuç rozeti görünür.
- Varsayılan görünürlük (öneri, §11): `private` (yalnızca sahibi). Katılımcılar arasında reşit olmayanlar olabilir; eseri portfolyoda yayınlamak kişinin kararıdır.
- Etkinlik sürerken gönderiye bağlı eser silinemez (yarışmalardaki `ARTWORK_IN_COMPETITION` gibi). Etkinlik bitince silinebilir; arşivde yeri boş kalır.

---

## §8 Kapasite ve dayanıklılık

| Konu | Hedef |
|---|---|
| Eşzamanlı katılımcı | Etkinlik başına ≥ 50 sorunsuz, 100'e kadar (`EVENT_MAX_CAPACITY`) |
| Durum değişikliği gecikmesi | Tüm bağlı istemcilere ≤ 1 sn |
| Oy | Her oy tam bir kez sayılır (`UQ` + pencere kontrolü); 100 kişinin aynı slaytta oylaması hatasız |
| Gönderim yoğunluğu | Süre sonunda 50–100 eşzamanlı gönderim kaybolmadan kaydedilir; dijitalleştirme kuyruğunun boşalma süresi ölçülür ve raporlanır |
| Yeniden bağlanma | Telefon kilitlenip açılınca, ağ değişince ya da sahne sayfası yenilenince doğru durum ≤ 3 sn |
| Barındırma | Uyuyan ücretsiz katman yok: API, iş kuyruğu ve digitizer her zaman açık bir sunucuda (ROADMAP 10.1) |

Doğrulama: k6 ile **100 sanal katılımcının** uçtan uca senaryosu: katıl, kanala bağlan, gönder, her slaytta oy ver, sonucu al. Ölçütler: hata yok, yanıtların %95'i ≤ 500 ms, durum gecikmesi ≤ 1 sn, oy sayısı birebir doğru. Önce lokalde, sonra prod'da (10.1) çalışır. Ayrıca birkaç gerçek telefonla prova yapılır. Senaryo, çalıştırma ve sonuçlar: `docs/YUK-TESTI.md` (lokal, 2026-12-02: 100 katılımcı, hata 0, API p95 365 ms, durum gecikmesi p95 30 ms, 9.900 oyun hepsi kayıtlı).

---

## §9 Telefonun web tarayıcısından katılım

Uygulamayı indirmeyen biri, etkinlik sayfasını telefonun tarayıcısında açıp katılabilir, fotoğraf çekebilir ve oy verebilir.
- Çekim, eser eklemedeki tarayıcı rehberli kamerasıyla yapılır (ROADMAP 12.2, `ARCHITECTURE.md §8.2a`): canlı köşe, uyarılar, otomatik çekim. Köşeler sunucuya öneri olarak gider (`suggestedCorners`). Tarayıcı kamerayı açamazsa ya da izin verilmezse `<input type="file" accept="image/*" capture="environment">` ile telefonun kendi kamerası açılır.
- Ham fotoğraf presigned PUT ile depoya gider, köşe ve dijitalleştirme sunucuda yapılır.

**Kural değişikliği (karar, 2026-12-01):** kullanıcı öneriyi onayladı ve `CLAUDE.md` güncellendi: web'den yükleme yalnızca etkinlik gönderileri için. **2026-12-04'te kaldırıldı** (ROADMAP Faz 12): portfolyoya eser de web'den eklenir, iki istemci eşittir.

---

## §10 KVKK ve güvenlik notları

- Katılımcılar arasında reşit olmayanlar olabilir. Sahnede ve sonuçlarda gösterilen ad, kişinin portfolyo görünen adıdır. Oylamada isimler gizlidir. Varsayılan eser görünürlüğü `private`.
- Etkinlik kaydı (`live_event_log`, oylar) kişisel veridir: KVKK aydınlatma metninde (10.5) yer alır. Saklama süresi 10.5'te belirlenir, hesap silinince kişinin kayıtları anonimleştirilir.
- Rate limit: katılım, gönderim ve oy uçlarında kullanıcı başına sınır. Katılım kodu tahmine karşı kısa ömürlüdür (yalnızca lobi açıkken geçerli) ve denemeler sınırlanır.
- Uygunsuz gönderi: kurucu gösteriden çıkarır (kayıtla), şikâyet akışı (6.9) eser için çalışmaya devam eder.

---

## §11 Açık sorular (plan aşamasında netleşir; önerim parantez içinde)

**Karar (2026-11-30, 11.1 planı):** kullanıcı aşağıdaki önerilerin hepsini onayladı. Ayrıca katılım yayından çizim başlayana kadar açık (yayında ve lobide); ayrılma da o zamana kadar.

1. **5 seçenek ne?** (Öneri: her görsel için 1–5 puan, Kahoot gibi beş büyük renkli düğme; sonuç ortalamaya göre.) Alternatif: her slaytta "beğendim" gibi tek oy.
2. **Oylamada isimler gizli mi?** (Öneri: gizli, sonuçta açılır.)
3. **Gönderim payı:** çizim süresi bitince fotoğraf için ek süre? (Öneri: 2 dk, kurucu değiştirebilir.)
4. **Kim oy verir:** yalnızca gönderi yapanlar mı, gönderi yapmamış katılımcılar ve izleyiciler de mi? (Öneri: şimdilik yalnızca gönderi yapanlar, isteğe göre sonra izleyici oyu.)
5. **Eserin varsayılan görünürlüğü:** (Öneri: `private`; kişi sonra açar.)
6. **Web'den yükleme kapsamı:** yalnızca etkinlik gönderileri mi, genel olarak mı? (Öneri: yalnızca etkinlikler.)
7. **Etkinlik açabilenler:** kulüp sahibi ve yöneticileri mi, editörler de mi? Platform genelinde kulüpsüz etkinlik olacak mı? (Öneri: sahip + yönetici; kulüpsüz etkinlik yok.)
8. **Sahne girişi:** projeksiyon bilgisayarında kurucunun hesabıyla giriş mi, tek kullanımlık "sahne bağlantısı" mı? (Öneri: hesapla giriş; sahne bağlantısı gerekirse sonra.)
9. **Sonuç paylaşımı:** kulüpte otomatik paylaşım mı, kurucunun seçimi mi? (Öneri: sonuç ekranında "Kulüpte paylaş" düğmesi.)
