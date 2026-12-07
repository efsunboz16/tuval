# Dijitalleştirme katmanı

Telefonla çekilmiş bir eser fotoğrafını; düz, dikdörtgen, renkleri aslına sadık, yüksek çözünürlüklü bir dijital görsele dönüştüren katman. ROADMAP'te Faz 9; ama Faz 8'deki mobil yükleme akışı buradaki arayüze göre kurulur ki sonradan değiştirmek gerekmesin.

**Temel ilke:** Otomatik düzeltme asla eserin kendisini "güzelleştirmez". Amaç fotoğraf hatalarını geri almak; fırça izi, kâğıt dokusu, bilinçli renk geçişleri korunur. Orijinal her zaman saklanır, tüm ayarlar parametre olarak kaydedilir (yeniden işlenebilir, geri alınabilir).

---

## §1 Kapsam

| Kapsamda (v1–v3) | Kapsam dışı (şimdilik) |
|---|---|
| Kâğıt, karton, tuval üzerindeki 2B eserler | Heykel, seramik, 3B eserler |
| Çerçeveli veya çerçevesiz | Tek kareye sığmayan büyük duvar resimleri (Backlog: parça birleştirme) |
| Mat ve yarı parlak yüzeyler; parlak vernik/cam (uyarı + çoklu kare ile) | Profesyonel reprodüksiyon kalitesi garantisi |

---

## §2 Hata kaynakları

| Sorun | Belirti | Çözüm katmanı |
|---|---|---|
| Perspektif / keystone | Dikdörtgen eser yamuk görünür | Köşe tespiti + homografi |
| Yanlış en-boy oranı | Düzeltilmiş eser basık/uzun | Kullanıcının girdiği fiziksel boyut (yükseklik × genişlik) veya kamera geometrisinden tahmin |
| Lens bozulması | Kenarlarda bükülme | Çoğu telefon düzeltiyor; gerekirse hafif radyal düzeltme |
| Düzensiz aydınlatma | Bir köşe karanlık, vinyet | Eser çevresindeki duvar/masadan ışık alanı modeli |
| Renk kayması | Sarı lamba, mavi gölge | Beyaz dengesi: kalibrasyon kartı > kâğıt kenarı > gri-dünya |
| Parlama (specular) | Vernik/camda beyaz lekeler | Uyarı + farklı açıdan çoklu kare birleştirme |
| Gölge | Telefonun/elin gölgesi | Çekim rehberi; ışık alanı modeli kısmen düzeltir |
| Bulanıklık | Titreme, odak kaçması | Laplasyen varyansı ile tespit, otomatik tekrar çekim |
| Gürültü | Düşük ışık | Hafif, doku koruyan gürültü azaltma |
| Telefonun kendi işlemesi | Aşırı HDR, keskinleştirme, "sahne iyileştirme" | Mümkünse bu modları kapalı çekim; RAW desteği araştırması |
| Arka plan / çerçeve | Eser dışı alan karede | Kırpma; çerçeve dahil/hariç seçeneği |

---

## §3 Çekim rehberi (en büyük kazanç burada)

Kötü fotoğrafı sonradan düzeltmek, iyi fotoğraf çektirmekten her zaman daha zordur. Kamera ekranı (`apps/mobile/src/app/(app)/yukle/kamera.tsx`):

1. **Canlı köşe tespiti:** eserin dört köşesi kadmiyum tutamaçlarla gösterilir (v1: periyodik kare analizi; v2: VisionCamera frame processor + OpenCV ile gerçek zamanlı).
2. **Düzlük göstergesi:** `expo-sensors` DeviceMotion ile telefon eserle paralel mi? Duvardaki eser için telefon dik, masadaki için yatay. Sapma > 5° ise uyarı.
3. **Uzaklık ipucu:** eser kadrajın %70–90'ını kaplamalı.
4. **Kalite kontrolleri (çekmeden önce):** bulanıklık (Laplasyen varyansı eşiği), patlamış parlak alan yüzdesi, karanlık pozlama.
5. **Otomatik çekim:** köşeler 600 ms sabit ve kontroller geçerse otomatik çekim (manuel buton her zaman var).
6. **Patlama çekimi:** 3 kare (v2'de parlama için hafif farklı açılardan, kullanıcıya "telefonu hafifçe sağa kaydır" yönlendirmesi).
7. **Işık ipuçları (ilk kullanımda kısa rehber):** flaşı kapat; pencere ışığı veya dağınık ışık; doğrudan lamba altında çekme; parlak yüzeyde ışığa göre hafif açı.
8. **İsteğe bağlı kalibrasyon kartı:** eserin yanına konan gri kart veya renk referans kartı (ColorChecker). Varsa renk düzeltmesi çok daha doğru olur. Yazdırılabilir platform kartı yalnızca gri tonlu yamalarla (yazıcı renkleri güvenilmez).

Kamera ayarları: en yüksek çözünürlüklü fotoğraf formatı, kalite öncelikli; destekleniyorsa pozlama/odak kilidi ve HDR kapalı. RAW (DNG) desteği cihaza bağlıdır → araştırma maddesi.

Uygulama notu (9.5):
- **Kamera.** VisionCamera 5 (Nitro). Fotoğraf çıkışı en yüksek 4:3 çözünürlük, `qualityPrioritization: 'quality'`, JPEG 0,95, flaş kapalı, `photoHDR: false` (HDR birleştirmesi renkleri ve ışığı değiştirir). Önizleme `contain`: ekranda görülmeyen kısım fotoğrafta da yoktur. QR tarayıcı `expo-camera`'da kaldı.
- **Ön kontroller.** Fotoğrafın yanında küçük bir RGB akışı (VGA). Kamera iş parçacığında saniyede 4 kez ~320×240'lık seyrek ızgarada ölçülür (`packages/shared/src/camera/frame-quality.ts`): Laplasyen varyansı, tüm kanalları patlamış örnek yüzdesi (parlama, sunucudaki `glare_blobs` ile aynı tanım), parlamadan ayrı kırpılmış parlaklık, ortalama parlaklık. Sorun kodları sunucuyla aynıdır (`BLUR`, `GLARE`, `OVEREXPOSED`, `UNDEREXPOSED`). Bir uyarının görünmesi için son 3 ölçümün 2'sinde bulunması gerekir. Karanlık karede `BLUR` gösterilmez, ışık düzeltilmelidir. Kontroller yalnızca uyarır, deklanşör her zaman çalışır. Eşikler önizleme ölçeğindedir (kamera önizlemeyi küçültüp keskinleştirdiği için sunucu sayılarıyla aynı değildir) ve telefonda ayarlandı: basılı bir sayfa sabitken Laplasyen ~2500, odak dışında ~1300 → bulanıklık sınırı 1600 (dokusu az ama net bir eser bulanık sayılmasın diye bulanık uca yakın); parlama oda ışığında %0,12–0,15, lambaya karşı ~%2,1 → sınır %0,5. Şimdilik tek telefon ve tek sahne; başka cihazlarda yeniden bakılmalı. Geliştirme derlemesinde ham sayılar ve kare biçimi ekranda görünür. Android'de en düşük sürüm 8.0 (API 26): Nitro kareleri `HardwareBuffer` ile okur.
- **Düzlük.** `expo-sensors` ivmeölçeri (5 Hz, yumuşatılmış). Yerçekiminin kamera eksenindeki payından, telefon dik mi (duvar) yatay mı (masa) olduğuna yakın olana göre karar verilir; 5°'nin üstü uyarıdır. Duvara göre sağa-sola dönüklük yerçekimiyle ölçülemez; onu 9.6'daki köşe tespiti yakalar. Uzaklık ipucu (§3.3) da köşe tespitini beklediği için 9.6'da.
- **Işık ipuçları.** Ayrı ekran (`yukle/ipuclari`); ilk açılışta kendiliğinden gelir, sonra kameradaki "?" ile açılır.
- **Skora göre ipuçları.** İnceleme "tekrar çekmeyi düşün" derse "Yeniden çek", sunucunun sorun kodlarını akışa yazar. Kamera fotoğrafıysa doğrudan kamera açılır, galeriyse kaynak ekranı; ikisi de "Son fotoğrafta:" ile ipuçlarını gösterir ve kamera, o sorunlarla ilgili canlı uyarıları öne alır.

Uygulama notu (9.6a):
- **Canlı köşe.** OpenCV'siz, saf JS worklet (`packages/shared/src/camera/quad-detect.ts`; fast-opencv yerine, kullanıcı kararı: büyük native bağımlılık, yeni worklets ile uyumu belgelenmemiş). Aynı RGB karede, ön kontrollerle birlikte saniyede 4 kez: ~120 × 90 ızgara, parlaklık ve iki renk farkının en güçlü gradyanı, kenar inceltme, kenarın kendi yönünde oy veren Hough (3 × 3 komşulukla okunur), grup başına 6 çizgi, 2 yatay × 2 dikey adaylar; puan sunucunun `outline_support` × alan^0,5'i, çarpı kenar kanıtı: kenarın iki yanı arasındaki renk farkı (karo derzi, ahşap çizgisi ince ve iki yanı aynı renk) ve köşeyi geçen uzantıdaki kenar desteğinin cezası (derz devam eder, eserin kenarı köşede biter). 35°'den eğik çizgiler (eserin kendi çaprazları) gruplara girmez. Ekranda ve otomatik çekimde son bakışlarla yumuşatılır (yakın dörtgen ortalanır, bir iki kaçırılan bakışta son dörtgen tutulur). Worklet notları: kamera iş parçacığına yalnızca gövdede adı geçen değerler gider (varsayılan parametre değerleri ve `__DEV__` gitmez) ve bir worklet çağırdığı yardımcıları tanımlandığı anda yakalar, yani yardımcılar dosyada önce gelir; Node testleri bunları yakalamaz, telefonda denenir.
- **Ölçüm.** `node apps/mobile/scripts/eval-quad-detect.ts` aynı veri setlerinde, önizleme boyutunda (640 px) ve aynı metrikle çalışır, `--split` ile sunucuyla aynı yarılar; parametreler yalnızca A yarısında ayarlandı, bulunamayan örnek %10 hata sayılır (yoksa zor fotoğrafı atmak iyi görünür). Telefonun yorumlayıcısı (Hermes, JIT yok) için süre `node --jitless` ile ölçülür: ızgara 160 / 10 çizgiden 120 / 6 çizgiye inmek hem 2,5 kat hızlı hem A yarısında daha isabetli (%4,31 → %3,44). Sonuç (cihaz, tek başına): `real-v1` %5,43, `synthetic-v1/b` %2,84, `synthetic-v2/b` %5,88, kullanıcının çekimleri (`phone-v1`) %2,14; telefonda (Xiaomi 2311DRK48G) ~100 ms/kare. Kalan hatanın çoğu masa ve karo zeminde.
- **Ekran.** Köşeler kadmiyum çizgi ve noktalarla, `contain` önizlemeye eşlenerek (`packages/shared/src/camera/frame-space.ts`: kare yönü → dik resim → ekran, telefon yan tutulunca arayüz dönüşüyle). Çerçeveden ipuçları (`packages/shared/src/camera/framing.ts`): eser resmin %45'inden küçükse "yaklaş", %92'den büyükse ya da kenara değiyorsa "uzaklaş" (çevrede duvar kalsın, S3/S4 ondan ölçer), karşılıklı kenarlar 1,18 kattan fazla farklıysa "karşıdan dur".
- **Otomatik çekim.** Köşeler 600 ms boyunca her köşe resmin %3'ü içinde kalırsa (el titrer, ızgara köşeyi bir hücre oynatır; bir iki kaçırılan bakış sayacı sıfırlamaz) ve bulanıklık, parlama, karanlık/patlama yoksa ve eser resmin kenarına değmiyorsa kendiliğinden çekilir. "Yaklaş", "karşıdan dur" ve düzlük yalnızca öneridir (sunucu perspektifi düzeltir); ilk denemede hepsi aynı anda şart koşulunca elde neredeyse hiç sağlanmadı. Beklerken çizgi kalınlaşır, "Sabit tut" yazar. Deklanşörün yanında aç/kapa (varsayılan açık, saklanır).
- **Öneri.** Çekim anındaki köşeler (en çok 800 ms eski) fotoğrafın piksellerine çevrilip `suggestedCorners` olarak sunucuya gider; fotoğraf karelerin tersi yönde çıktıysa gönderilmez. Kişinin köşeleri (`corners`) her zaman önce gelir; öneri, fotoğrafın sonraki çalıştırmalarında da kullanılır.

Uygulama notu (9.6b):
- **Patlama.** Yalnızca canlı kontroller çekim anında parlama görürse (kullanıcı kararı: her çekimde 3 kare yükleme ve süre demek). İlk kareden sonra kamera açık kalır: "Parlama için kare 2/3 — telefonu biraz sağa kaydır", sonra "başladığın yerin biraz soluna". Eserin merkezi kadrajda genişliğin %5'i kadar kayınca (`packages/shared/src/camera/burst.ts`; sentetik sette telefon eserin %8–15'i kadar kayıyor) ve köşeler sabitlenince kare kendiliğinden çekilir (otomatik kapalıysa deklanşörle); "Atla" o ana kadarkilerle devam eder. Parlama otomatik çekimi artık durdurmaz, patlamayı başlatır.
- **Yükleme.** Taslak `extraFrames` (en çok 2, JPEG, yalnızca `source: 'raw'`) bildirir, her biri için ayrı PUT (`raw/{id}/frame-{n}.jpg`) alır. İlk çalıştırmada ek kareler de bildirimle karşılaştırılır; eksik ya da uymayan ek kare silinir ve atlanır (patlama "varsa daha iyi"), fotoğrafın kendisi eskisi gibi zorunlu. Çalıştırmalar aynı kareleri gönderir; telefondaki yedek akış yalnızca ilk kareyi kullanır.


Uygulama notu (9.6c):
- **Kart.** Platformun yazdırılabilir kartı 12 × 8 cm: köşelerde dört ArUco işareti (4 × 4 sözlük, 0–3), ortada kâğıt beyazı ve beş gri yama (sRGB 212 / 170 / 128 / 88 / 52); renk yok, yazıcı renklerine güvenilmez. Düzeni `pipeline/card.py` tanımlar, web sayfasının sunduğu SVG (`/kalibrasyon-karti`, A4'e gerçek boyutta iki kart) `uv run python -m eval.print_card` ile ondan üretilir; bir test ikisinin aynı kaldığını denetler. ColorChecker 24 de tanınır (OpenCV'nin `mcc` modülü; ek bağımlılık yok).
- **Uygulama.** Anahtar yok: sunucu her fotoğrafta kartı arar. İpuçları ekranı kartı anlatıp web sayfasına bağlar; inceleme ekranı kart kullanıldıysa "Renkler kalibrasyon kartıyla düzeltildi", bulunup kullanılamadıysa nedenini söyler (`calibrationCard: used | unusable`).

Uygulama notu (12.2, web):
- **Tarayıcı.** Aynı modüller (`packages/shared/src/camera`) ve aynı eşikler tarayıcıda da çalışır: video karesinin uzun kenarı 640 px kopyası (`createImageBitmap`) Web Worker'da 250 ms'de bir ölçülür. Aynı sahnede ve ışıkta web ve uygulama aynı aralıkta okur (2026-12-07, Xiaomi 2311DRK48G: keskinlik web 1900–3200 / uygulama ~2050, parlaklık 115–143 / 114), eşikler ortak kalır. Çekim `ImageCapture.takePhoto` ya da tam boy video karesi; öneri, fotoğrafın oranı karelerinkinden %3'ten fazla saparsa gönderilmez (`toMatchingPhoto`). Patlama web'de yok. Ayrıntı: `ARCHITECTURE.md §8.2a`.

---

## §4 İşlem hattı

Her aşama girdisini, çıktısını ve parametrelerini `digitization` JSON'una yazar.

```
S0 Ingest ─► S1 Sınır tespiti ─► S2 Perspektif düzeltme ─► S3 Aydınlatma düzleştirme
   ─► S4 Renk / beyaz dengesi ─► S5 Parlama ─► S6 Gürültü + keskinlik ─► S7 Çıktı ─► S8 Kalite skoru
```

**S0 — Ingest:** decode, EXIF yönü, orijinali private depoya yaz, doğrusal (linear) RGB float'a çevir (sRGB gama çözülür). Renk işlemleri doğrusal uzayda yapılır.

**S1 — Eser sınırı tespiti**
- Klasik (v1): küçült → bilateral filtre → Canny + morfolojik kapama → `findContours` → `approxPolyDP` ile en büyük dışbükey dörtgen; olmazsa LSD çizgi segmentleri + Hough + dörtgen puanlama (alan, dik açıya yakınlık, kenar gücü).
  - Uygulama notu (1.0.0): kenar haritası Lab kanallarının piksel başına en güçlü gradyanından, sabit eşikle (eserin kendi fırça izleri eşiği yükseltmesin; gri duvarda gri çizim gibi yalnız renkte ayrışan kenarlar kaçmasın). Aday dörtgenler kontur ve LSD çizgilerinden (açıklık ve sarı-mavi kanalı) gelir; puan = kenar üzerinde kalan çevre payı × alan^0,5. Kazanan, tam çözünürlükte her kenara dik en güçlü gradyana çizgi oturtularak incelir.
  - Uygulama notu (1.1.0): eser çoğu zaman düz bir zemin üstünde çekilir (beyaz karton, paspartu, duvar, ekrandaki sayfa) ve en güçlü dörtgen o zemindir. Kazanan dörtgenin kenar şeridi tek renkse bu renk içeri doğru komşudan komşuya doldurulur (yumuşak ışık geçişi geçer, eserin keskin kenarı durdurur). Geriye dörtgen biçimli bir bölge kalırsa eser odur; serbest bir çizim gibi dörtgen olmayan bir bölgede kâğıt kenarı korunur. Zeminin dörtgeni `alternateCorners` olarak döner; uygulama bunu "Kenar boşluğunu dahil et" anahtarıyla sunar.
  - Uygulama notu (1.2.0, kullanıcının ahşap masa çekimleri): uzun ahşap damarı ve karo derzleri en uzun çizgi gruplarını dolduruyordu; eserin kendi kenarı aday bile olamıyor, sonuç başlık bandı ya da hiçbir şey (bütün kare, "köşelerden emin olunamadı") oluyordu. Üç değişiklik: (1) çizgiler grubuna uzunluk × kenarın iki yanı arasındaki Lab farkıyla girer (taban %15; damar ince ve iki yanı aynı renk), grup başına 12 çizgi; (2) dörtgen puanı kenar kanıtıyla çarpılır: her kenarın iki yanı arasındaki fark (`fullContrast` 15'e kadar) ve köşeyi geçen uzantıdaki kenar desteğinin cezası (damar köşeyi geçip sürer, eserin kenarı biter); bu yalnızca sıralar, "eser var mı" eşiği (`minScore`) eski ölçekte kalır; (3) telefonun canlı köşeleri (`suggestedCorners`) bir öneridir, emir değil: öneriyle aynı alanı kaplayan adaylar (IoU ≥ 0,85; köşe uzaklığı değil: önizlemenin köşeleri birkaç yüzde kaymıştır ve onlara en yakın aday çoğu zaman kaba olanıdır) puanlarında 1,2 kat alır, kendi aralarındaki sıra değişmez; yalnızca dış çizgisi kenarlarca kazananınki kadar (en az %95'i) izlenen adaylar: masa deseninde birkaç yüzde kaymış bir önizleme dörtgeni, keskin bir kazananı daha belirsiz bir kenara çekiyordu. Telefon dedektörünün kendi güveni bunu ayırmıyor (iyi dörtgenlerde 1,00, kötülerde 0,98), sunucunun kazananı "zaten eminse öneriyi yok say" kuralı da yan yana iki eserde kameranın hangisini çerçevelediğini siliyordu. Öneri yalnızca hiçbir aday bulunamazsa kendisi kullanılır, tam çözünürlükte %1,5 içinde kenarlara oturtularak: adaylarla yarıştırılınca fırça izlerine kapılıp sonucu kötüleştirmişti. Bozuk bir öneri (fotoğraf dışı) hata değil, yok sayılır. A yarısında yalnızca S1: ortalama %5,11 → %4,96, medyan %0,46 → %0,25; öneriyle %4,77. Raporlar (B yarıları, `v1_auto` → `v1_suggested`): `real-v1` %5,73 → %5,46, `synthetic-v1/b` %2,31 → %2,26, `synthetic-v2/b` %3,43 → %3,52 (masa zeminli dört örnek, en çok biri: cihaz %7,6 kaymış, sunucu tek başına %0,02 buluyordu), `phone-v1` %0,72 = %0,72. 1.1.0'a göre tek başına: `real-v1` %5,83 → %5,73, `synthetic-v1/b` %2,24 → %2,31, `synthetic-v2/b` %4,09 → %3,43. Kullanıcının dört çekiminde (`phone-v1`, köşeler elle): %28,5 / %1,56 / %0,01 / %14,4 → %0,77 / %0,50 / %1,02 / %0,58 (üçüncüde elle konan üst köşeler kareden taşıyor).
  - Uygulama notu (1.6.0, ROADMAP 12.3a, 12.2 telefon provası): loş ışıkta ya da yanında kenarlı bir nesne (defter, laptop) olan bir kitapta sunucu, kameranın kitabı saran önerisini bırakıp komşu nesneyi de içine alan bir dörtgen seçti ve sonuç yine "İyi görünüyor" dedi. Prova yeniden çekildi (`phone-v2`: 6 kare, köşeler elle, `device-quads.json` kameranın gerçekte gönderdiği öneri; veri git dışında). Bulgular: model bu sahnelerde kitabı bulamıyor (IoU 0,15–0,38); öneri gevşek (kitapla IoU 0,53–0,73), kitaba oturan adaylar öneriyle ancak 0,55–0,77 örtüştüğü için bonus (≥ 0,85) devreye girmiyor; öneriye yakın adaylar arasından seçmek de kitabı bulmuyor (en iyileri kitapla 0,51 / 0,63). Anlaşmazlıkta öneriyle ≥ 0,85 örtüşen adaya geçen bir kurtarma da denendi, 78 aday örnekte hiç devreye girmedi: sentetik setlerdeki anlaşmazlıklar, öneriyle uyuşan kazananın düz zemin adımında içeri kaymasından doğuyor (ayrı bir sınır, aşağıda). Bu yüzden yalnızca uyarı: sonucun öneriyle IoU'su 0,5'in altındaysa (`suggestDisagree`) köşeler aynen kalır, güven 0,45'e iner (`CORNERS_UNCERTAIN`) ve S8 köşelerden emin olunamayan sonucu artık "iyi" saymaz (`uncertainCornersRetake`: puan ne olursa olsun "yeniden çekmeyi düşün"; eskiden bu uyarı en çok 30 puan düşürüp "iyi" bırakabiliyordu, bütün kareye düşülen "eser bulunamadı" durumu dahil). Kayıtta `S1.suggestionOverlap`. Ölçüm (öneri olan 239 örnek, hata > %2 = yanlış): uyarı alan yeni örnekler 11; 5'i gerçekten yanlış (`phone-v2` defterli iki kare, sentetik 3), 6'sı yanlış alarm (hepsi sentetik, öneri %11–23 kaymış, sunucu haklı; `real-v1` ve `phone-v1`'de hiç yok). Köşe metrikleri değişmez: `v1_auto` `real-v1` %4,13, `phone-v1` %0,72, `synthetic-v1/b` %1,03, `v2/b` %1,19 (1.5.0 ile aynı, SSIM/LPIPS/ΔE de); `v1_suggested` %4,09 / %0,72 / %1,03 / %1,25; `phone-v2` `v1_auto` %14,62, `v1_suggested` %13,15 (Loş 3'te öneri yanılıyor, sunucu haklı: uyarı yok). Kalan sınırlar: öneri yokken komşu nesneyi saran dörtgen (`phone-v2` cüzdanlı kare, %17,9) ve düz zemin adımının öneriyle uyuşan kazananı içeri kaydırması (`synthetic-v1` `aic-41098-1`, `aic-27-0`).
  - Bilinen belirsizlik: paspartu ile kâğıt kenarı fotoğrafta aynı görünür (ikisi de düz bir şerit). Varsayılan, yalnızca resmin alınmasıdır (kullanıcı kararı, 9.4); kâğıdı eserden sayan durumda anahtar açılır. Ölçüm: `synthetic-v1`'de kâğıt kenarları doğru cevaba dahil olduğundan varsayılan köşe hatası %0,32'den %2,11'e çıkar, anahtar açıkken (`v1_auto_margin`) yine %0,32'dir.
- ML (v3): hafif bir segmentasyon modeli (ör. MobileNet tabanlı U-Net/DeepLab, belge hizalama modelleri veya merkez noktası ipucuyla MobileSAM) → maske → en iyi uyan dörtgen.
  - Uygulama notu (1.5.0, ROADMAP 9.7, `pipeline/segment.py`, eğitim `apps/digitizer/train/`):
    - **Model.** torchvision LR-ASPP MobileNetV3-Large; omurga ImageNet ağırlıklarıyla başlar, tek çıktısı "eser". Fotoğraf 512 px'te okunur. ONNX'e çevrilir (`models/work-seg-2.onnx`, 12,9 MB, git'te) ve sunucuda `onnxruntime` ile CPU'da çalışır: 16 MP fotoğrafta ~31 ms (4 iş parçacığı). ONNX ile PyTorch çıktısı dışa aktarmada karşılaştırılır (fark ≤ 1e-3). Kayda model adı ve sha256'sı yazılır. Model dosyası yoksa S1 klasiktir ve kayıt bunu söyler. Cihazda çıkarım yok (kullanıcı kararı, 2026-11-30): canlı köşe JS worklet'te kalır.
    - **Veri.** Eğitim yalnızca sentetik. Ölçüm simülatörü (`eval/synth.py`) eğitim sırasında değil önceden, 640 px'e küçültülerek 15.016 sahne çizer (`train.make_data`).
      - Kaynak eserler: AIC'den indirilen 500 CC0 eser (`train.fetch_works`; seed eserleri hariç) ve A yarısındaki seed eserleri. B yarısının eserleri hiç görülmez.
      - Koşullar: v1, v2 ve kart koşulları karışık. Çerçeve modelin kendi sorunu çıktı, o yüzden 5.000 sahnenin %75'i çerçeveli: yaldız, süslemeli, ahşap, siyah, gümüş, boyalı; bazısında iç pervaz. Çerçeve ve paspartu eserden sayılmaz.
      - Eğitimde telefon bozulmaları da uygulanır: pozlama eğrisi, beyaz dengesi, doygunluk, keskinleştirme ya da bulanıklık, gürültü, JPEG.
      - Kayıp: kenar bandında 5 kat ağırlıklı BCE ile Dice.
    - **Eğitim.** RTX 5050'de (`torch 2.15 + cu132`) önce 10.000 çerçevesiz sahnede 30 tur (`seg-1`), sonra 15.016 sahnede 15 tur ince ayar (`seg-2`); toplam ~70 dk.
      - `seg-1` müze fotoğraflarında çerçeveyi eser sanıyordu: `real-v1` A yarısında model tek başına %7,53, klasik %4,82.
      - `seg-2`'de bu %4,30'a, maskeden dörtgene geçişte eşik 0,85 ve hafif açmayla (%2) %2,99'a indi. İnce bantlar maskeye köprüyle bağlanıp köşeleri dışarı çekiyordu.
      - Canlı izleme: `train.monitor` (127.0.0.1:8765).
    - **Maskeden dörtgen.** En büyük bölgenin dışbükey zarfı alınır; zarfın en büyük alanlı dört noktası dörtgendir. Maskeyle IoU'su modelin güvenidir.
    - **S1'e giriş** (A yarısında seçildi, `train.tune_s1`):
      - Model eminse (güven ≥ 0,95), yalnızca onun dörtgeniyle %90+ örtüşen klasik adaylar yarışır. Bu yalnızca sıralamayı ve aday kümesini değiştirir; kenarı yine klasik bulur ve tam boyutta oturtur.
      - Örtüşen aday yoksa modelin dörtgeni %1 içinde kenarlara oturtulur.
      - Model emin değilse uyuştuğu adaylar 1,5 kat puan alır.
      - Hiçbir aday yoksa ve güven ≥ 0,8 ise bütün kare yerine modelin dörtgeni kullanılır.
      - Kâğıt kenarı adımı (1.1.0, kullanıcı kararı 9.4: varsayılan yalnızca resim) korunur. Ama model eminken içeri adım ancak bulunan iç bölge sayfaya paralel bir dikdörtgense atılır (kare görünümde köşe sapması ≤ kenarın %5'i).
        - Neden: `synthetic-burst/b`'de bir örnekte (`aic-49629-1`) içeri adım eserin çarpık bir onda birini bırakıyordu (%0,16 → %28,25).
        - Önce denenen "iç bölge modelin yarısından büyük olsun" kuralı, geniş kenarlı baskıların gerçek kesimlerini de engelleyip 9.4 kararını sessizce değiştiriyordu; bırakıldı.
        - Sınır geometriden seçildi. Çarpıklık dağılımına ise iki yarıda birlikte bakıldı: düzgün kesimler 0,00–0,03, çarpıklar 0,05–0,50.
      - Model tek başına (`v3_model`) sentetikte çok daha iyi görünür ama bunun çoğu kâğıt kenarı tanımındandır: ölçüm etiketleri kenarı eserden sayar, 9.4 kararı keser. `phone-v1`'de de kötüdür (%0,72 → %1,15). Bu yüzden model bir aday olarak giriyor, tek başına karar vermiyor.
    - **Ölçüm** (`v1_classic` = modelsiz → `v1_auto` = 1.5.0; köşe hatası %):

      | Set | `v1_classic` | `v1_auto` |
      |---|---|---|
      | `real-v1` | 5,73 | 4,13 |
      | `real-v1`, yalnızca B yarısı | 6,46 | 4,47 |
      | `phone-v1` | 0,72 | 0,72 |
      | `synthetic-v1/b` | 2,31 | 1,03 |
      | `synthetic-v2/b` | 3,43 | 1,19 |
      | `synthetic-card/b` | 3,91 | 0,74 |
      | `synthetic-burst/b` | 2,75 | 0,92 |

      - SSIM, LPIPS ve ΔE her sentetik sette iyileşir; örneğin `v2/b`'de ΔE 11,02 → 8,58, p95 24,89 → 16,56.
      - Örnek bazında 0,3 puandan fazla kötüleşen tek örnek `synthetic-burst/b`'de: %0,48 → %1,54.
      - Kalan hata: koyu ya da kırmızı süslü çerçevenin tamamını eser sanması (`commons-001`, `-003`). Daha çok gerçek çerçeveli fotoğraf ya da gerçek fotoğrafla ince ayar gerekir.
- **Kullanıcı her zaman köşeleri düzeltebilir** (düzenle ekranı, Skia ile büyüteçli tutamaçlar).

**S2 — Perspektif düzeltme**
- `getPerspectiveTransform` + `warpPerspective` (Lanczos).
- En-boy oranı önceliği: (1) kullanıcının girdiği `heightCm × widthCm`, (2) kamera iç parametreleriyle dörtgenden oran tahmini (beyaz tahta tarama yöntemi), (3) dörtgen kenar ortalamaları.
- Bu yüzden boyut alanı yükleme formunda "boyutu biliyorsan gir, düzeltme daha doğru olur" diye istenir.
- 1.1.0: girilen oran (ya da ters çevrilmişi) fotoğrafta görülen orandan %25'ten fazla farklıysa uygulanmaz (yazım hatası veya yanlış dörtgen; zorlamak eseri ezer). Görülen oran kullanılır, kayda `sizeIgnored` yazılır.

**S3 — Aydınlatma düzleştirme**
- Eserin içeriğinden ışık tahmin etmek tehlikelidir (eserdeki bilinçli koyu alanlar "gölge" sanılır). Bunun yerine **eserin hemen çevresindeki duvar/masa pikselleri** kullanılır: dörtgenin dışındaki şeritten parlaklık örnekleri → 2B düşük dereceli polinom yüzey uydur → eserin içine ekstrapole et → bölerek düzleştir.
- Güç sınırlı (varsayılan %60), kullanıcıda aç/kapa. Çevre çok karışıksa (desenli masa) aşama atlanır ve skor notuna yazılır.

**S4 — Renk ve beyaz dengesi** (öncelik sırası)
1. Kalibrasyon kartı bulunduysa (ör. `colour-checker-detection`): doğrusal RGB'de en küçük kareler ile 3×3 renk düzeltme matrisi.
2. Eserin boş kâğıt kenarı veya paspartu varsa: o bölgeyi nötr kabul eden beyaz nokta.
3. Yoksa eserin çevresindeki duvar: düzgünse (parlaklık artığı küçük; ahşap, fayans, dağınıklık değil) ve rengi bir ışık kaynağının beyaz duvara verebileceği renkse. Işık kaynakları log(R/G)–log(B/G) düzleminde sıcak–soğuk doğrusu üzerindedir; çevre rengi bu doğruya izdüşürülür, doğru boyunca kalan kısım ışığın rengi, dik kalan kısım duvarın kendi tonu sayılır. Doğrudan çok uzak (yeşil, lacivert, kiremit boya) ya da aşırı sıcak (ahşap) çevre kullanılmaz. Sınırlı güçte (1.0.0'da %40).
4. Yoksa: yalnızca nötre yakın piksellerle kısıtlı gri-dünya. **1.0.0'da varsayılan gücü 0 (kapalı):** müze eserlerinde gri-dünya tahmini ortalama (0,23; −0,34) sıcak yöne kayık ve bu kayma düşülse bile saçılması (0,19) gölge ışığının kendisi kadar; ölçümde gün ışığı ve gölgedeki eserleri bozdu. Güvenilir referans yoksa renk olduğu gibi kalır.
- Bilinen belirsizlik: krem rengi duvar, sıcak ışık altındaki beyaz duvardan renkle ayırt edilemez; duvar adımının gücü bu yüzden sınırlı tutulur (`synthetic-v2` raporu).
- Uygulama notu (1.4.0, kalibrasyon kartı, `pipeline/card.py`):
  - **Bulma.** Kart, S1'den önce bulunur. Önce ArUco işaretleri (en az 2), sonra ColorChecker aranır. İşaretlerden kartın homografisi çıkar ve yamalar kartın kendi düzleminde okunur: patlamış, çok karanlık ya da düzensiz (parlama) yama kullanılmaz.
  - **Yanlış ColorChecker.** `mcc` desenli zeminde (karo) ve kareli eserlerde de "kart" buluyordu: kartsız `synthetic-v2`'de 16 örnek. Kendi maliyet değeri ayırmıyor. Gerçek kart iki şeyle doğrulanır: gri sırası beyazdan siyaha her adımda en az 1,2 kat koyulaşır, ve tek bir 3×3 matris yamaları bilinen renklerine 6 ΔE içinde getirir. Bundan sonra kartsız beş sette (`real-v1`, `phone-v1`, `synthetic-v1`, `-v2`, `-burst`) hiç kart bulunmuyor; kartsız fotoğrafın sonucu 1.3.0 ile bit bit aynı (test).
  - **Çevre.** S1 kartın kendisini eser saymaz. 1.3.0'da düz zemin yolu bir ColorChecker'ı eser diye seçiyordu. S3 ve S4 kartı (biraz büyütülmüş hâliyle) çevre ölçümüne katmaz.
  - **Eserin üstündeki kart.** Kartın çoğu eserin dörtgeninin içindeyse kart değil eserin parçasıdır, yok sayılır. Eser bulunamayıp bütün kareye düşüldüyse kart yine kullanılır.
  - **Gri kart.** Yamaların renk sapması (log R/G, log B/G) medyan ve sağlam saçılmayla ölçülür. Tek aykırı yama (parlama lekesi, en koyu yamanın gürültüsü) dışarıda kalır, kalanların ağırlıklı ortalaması ışığın rengidir. Yamalar topluca uyuşmuyorsa (renkli yazıcının karışım grileri) kart kullanılmaz; sınır A yarısında ayarlandı: dürüst baskıların saçılması 0,06'ya çıkabiliyor, sınır 0,08.
  - **ColorChecker.** Kanal kazançları ve tam 3×3 matris uydurulur. Matris, yamalardaki ΔE'yi kazançlardan en az 0,3 daha düşürürse ve makulse (pozitif köşegen ve determinant, köşegen dışı ≤ 0,6) kullanılır. Kamera kanalları karıştırıyorsa matris buna gerek duyar.
  - **Parlaklık.** Her iki durumda kartın grisinin parlaklığı korunur: kart rengi düzeltir, pozlamayı değil.
  - **Doygunluk.** Kartın ölçtüğü matris, kameranın kaybettiği doygunluğu geri verebilir. Bu ölçümdür, tahmin değil (kullanıcı kararı, 2026-11-28). Aşağıdaki kural tahmine dayalı adımlar içindir.
  - **Ölçüm.** `synthetic-card` (`eval.synth --variant card`): v1 sahneleri ve eserin düzleminde, yanında bir kart. %60 gri kart (kâğıt optik beyazlatıcıdan hafif mavi, her gri %1,2 tonlu), %40 cep boyu ColorChecker. Örneklerin yarısında kamera kanallarını %4–14 karıştırıyor; nötrler nötr kalıyor, doygunluk düşüyor. Raporlar B yarısında, kartsız (`v1_no_card`) → kartlı:
    - Doğru köşelerle ΔE 4,78 → 3,24, p95 6,55 → 4,85, LPIPS 0,057 → 0,044.
    - Otomatik köşelerle ΔE 10,08 → 8,47, köşe hatası %4,33 → %3,91.
    - Kart 66 örneğin 64'ünde kullanıldı. Kaçan ikisi, 2000 px'lik fotoğrafta işaretleri ~6 px kalan, uzun ince eserin yanındaki karttır.
    - Kötüleşen tek örnek (ΔE +0,96, gün ışığına yakın lamba): kâğıdın mavisi ışığın rengi sanılıyor. Optik beyazlatıcılı kâğıt bilinen sınırdır; sayfa mat ve sade beyaz kâğıt önerir.
    - "Bütün kareye düşüldüyse kart yine kullanılır" kuralı B yarısı incelenirken bulunan bir hatanın düzeltmesidir. Parametre değil, ölçümü değiştirmedi; A yarısındaki sonuçlar aynı.
- Doygunluk tahminle asla artırılmaz. Çıktı sRGB + gömülü ICC profili (Display P3 Backlog).

**S5 — Parlama**
- Tespit: yüksek parlaklık + düşük doygunluk + patlamış kanallar → bağlantılı bölgeler → alan yüzdesi.
- v1: alan > eşik ise "Sol üstte parlama var, ışığa göre biraz açıyla tekrar çek" uyarısı.
- v2: çoklu kare birleştirme — kareleri düzeltilmiş referansa hizala (ORB/AKAZE + homografi, ardından ECC ince hizalama); yansıma bakış açısıyla yer değiştirir, eserin kendisi değiştirmez → parlama bölgelerinde piksel bazında kareler arası minimum/medyan parlaklık → Laplasyen piramit ile kenarsız harmanlama.
  - Uygulama notu (1.3.0, `pipeline/glare.py`): yalnızca patlamada ve iyileştirme açıkken, S2'den sonra S3'ten önce. Hizalama SIFT (AKAZE OpenCV 5'in ana paketinden çıktı) + RANSAC homografisi, parlak bölgeler maskeli; **ECC yok**: sentetik setin gerçek köşelerine göre öznitelikler ortalama 0,2 px'e oturuyor, ECC ise maskenin yakalamadığı parlama kuyruğuna kapılıp bazı kareleri onlarca piksel kaydırdı. Kareler parlama dışındaki alanda kanal başına ilk karenin pozlamasına eşitlenir; ortanca fark 6 sRGB seviyesini aşan ya da yeterince örtüşmeyen kare atılır (nedeni kaydedilir). Parlama: ilk kare, en koyu hizalı karenin yakın komşuluğundaki en parlak değerden belirgin parlaksa (piksel kayması kenarlarda fark yaratır, parlama ise çevresinin hepsinden parlaktır); eserin en dış şeridi (duvar sızıntısı) hariç. Bölgenin tamamı, ortası ve soluk kuyruğuyla, en koyu kareden alınır ve yumuşak kenarlı maskeyle karıştırılır. **Laplasyen piramit yok**: parlamanın dik kenarını kaba bantlara taşıyıp çevresinde koyu halka bırakıyordu. Bütün karelerde aynı yere düşen parlama kalır (S8 bildirir).
  - Ölçüm: `synthetic-burst` (`eval.synth --variant burst`): parlak eser (cam ya da vernikli tuval), sahne eserin düzleminde bir kez çizilir, telefon her karede yana kayıp esere döner, parlama yansıma gibi kameranın kaydığı yöne, kaymanın bir payı kadar (%30–70) hareket eder; 1–2 leke, kısmen örtüşebilir.
- v3: öğrenilmiş yansıma giderme modeli (yalnızca çoklu kare yetmediğinde).

**S6 — Gürültü ve keskinlik:** düşük güçlü `fastNlMeansDenoisingColored` veya bilateral; küçük yarıçaplı unsharp mask, hale kontrolü. Doku (fırça izi, kâğıt lifi) içeriktir — agresif yumuşatma yok. 1.0.0: gürültü (Immerkær tahmini) σ ≥ 4 ise bilateral; keskinleştirme yarıçap 1, miktar 0,3, sonuç her pikselin 3×3 komşuluk aralığında tutulur (hale olmaz).

**S7 — Çıktı:** isteğe bağlı kenar kırpma; uzun kenar ≤ 4096 px JPEG kalite 92 (arşiv için ≤ 6000 px, Backlog), sRGB. `digitization` JSON'una: pipeline sürümü, köşeler, oran kaynağı, her aşamanın parametresi ve süresi.

**S8 — Kalite skoru (0–100):** keskinlik, parlama alanı, pozlama kırpılması, köşe güveni, hizalama artığı. Skor < 60 ise somut ipucuyla yeniden çekim önerilir. Skor kullanıcıya rakam olarak değil "İyi / Tekrar çekmeyi düşün" ve ipucu olarak gösterilir. Sorun kodları sabittir (`GLARE`, `BLUR`, `UNDEREXPOSED`, `OVEREXPOSED`, `CORNERS_UNCERTAIN`, `LOW_RESOLUTION`; parlama için bölge kutusu); uygulama metni koda göre kendi `tr.json`'ından gösterir.

---

## §5 Nerede çalışır

| Seçenek | Artı | Eksi |
|---|---|---|
| A — Tamamen cihazda | Çevrimdışı, sunucu maliyeti yok, hızlı önizleme | Cihaz performansı değişken, karmaşık algoritmalar (çoklu kare) zor |
| B — Tamamen sunucuda (Python) | OpenCV/NumPy ekosistemi, kolay iterasyon, ölçüm düzeniyle aynı kod | Ağ gecikmesi, ücretsiz barındırma CPU'su sınırlı |
| **C — Hibrit (önerilen)** | Canlı köşe tespiti ve basit düzeltme cihazda; ağır işler (çoklu kare, ışık, renk) sunucuda | İki uygulama bakımı |

Hibrit akış:
```
Mobil: rehberli çekim → 1–3 ham kare + cihazın köşe önerisi
  → POST /artworks/drafts (raw_frame varlıkları, private)
  → API: digitize.run işi → Digitizer (FastAPI) presigned GET ile kareleri alır
  → işlem → sonuç presigned PUT ile depoya, parametreler + skor API'ye
  → Mobil: önce/sonra karşılaştırma, köşe ayarı, "otomatik iyileştirme" aç/kapa
  → onay → normal artwork.process hattı (varyantlar)
Çevrimdışı/sunucu yoksa: cihazda yalnızca S1+S2 (köşe + perspektif) ile devam.
```
Uygulama notu (9.4):
- **Sıra.** Kaynak → bilgiler formu → inceleme. Form önce gelir: boyut ve yüzey S2'ye ipucu olur (`tuval` → `canvas`, diğerleri `paper`), taslak da başlık ister.
- **Taslak.** `source: 'raw'`; eser inceleme boyunca `uploading` durumunda kalır. Çalıştırmalar `artworks.digitization.server` alanında tutulur (`run` sayacı, istenen köşeler, `enhance`, digitizer yanıtının tamamı); işçi yalnızca son çalıştırmanın sonucunu yazar.
- **Önce/sonra.** "Önce", sunucunun köşeleriyle telefonda düzeltilmiş ham görüntü; "sonra", sunucu çıktısı. Köşe ayarı ve iyileştirme anahtarı yeni bir çalıştırma başlatır; döndürme onayda `artwork.process`'e geçer.
- **Yedek akış.** Yedeğe şu durumlarda geçilir: digitizer yapılandırılmamış (503, uygulama hiç sormadan cihaza geçer), ağ yok, iş başarısız ya da 90 sn'yi geçti. Bu durumda telefon v0 düzenle ekranını sunucunun bulduğu köşelerle (bulduysa) açar ve sunucu taslağını siler; kalırsa gece temizliği siler.
- **Yeniden deneme.** `digitize.run` iki deneme alır (5 sn arayla, 2 dk zaman aşımı). Doğrulama ve bozuk kare hataları yeniden denenmez.

Uygulama notu (12.3, web): web'in inceleme adımı uygulamanınkiyle aynı kuralları izler (önce/sonra, köşe ayarı, "otomatik iyileştirme", kenar boşluğu, yeniden çek; her değişiklik yeni bir çalıştırma, yalnızca sonuncusu kabul edilir). Fark: "önce" görüntüsü üretilmez; tarayıcı fotoğrafı çalıştırmanın köşelerinden hesaplanan homografiyle CSS `matrix3d` olarak çizer (`cssMatrix3d`, `packages/shared/src/upload/homography.ts`). Web'de çevrimdışı/cihazda düzeltme yedeği yok: sunucu düzeltemezse fotoğraf olduğu gibi eklenir.

Digitizer servis sözleşmesi:
```
POST /v1/digitize                      (Header: X-Signature = HMAC-SHA256(body, DIGITIZER_SECRET))
{
  "artworkId": "…",
  "issuedAt": "2026-11-23T10:00:00Z",          // 5 dk'dan eskisi reddedilir (tekrar oynatma)
  "frames": ["<presigned GET>", "..."],        // fotoğraf, sonra patlamanın gelen kareleri (S5, 1.3.0)
  "hints": { "corners": [[x,y]×4] | null,             // kişinin köşeleri: olduğu gibi kullanılır
             "suggestedCorners": [[x,y]×4] | null,    // kameranın canlı köşeleri: tartılır (1.2.0)
             "physicalSize": { "h": 42, "w": 30 } | null,
             "surface": "paper|canvas|glass", "calibrationCard": true|false,  // bilgi; kart her fotoğrafta aranır (1.4.0)
             "enhance": true },                // false: yalnızca S1+S2 ("otomatik iyileştirme" kapalı)
  "output": { "putUrl": "<presigned PUT>", "maxLongEdge": 4096 }
}
→ 200 { "corners": [...], "alternateCorners": [...] | null, "cornerConfidence": 0.93, "aspectSource": "user|camera|quad",
        "calibrationCard": "used|unusable" | null,                                   // 1.4.0
        "width": 3000, "height": 2200, "params": {...},
        "quality": { "score": 78, "verdict": "good|retake",
                     "issues": [{ "code": "GLARE", "region": [x0,y0,x1,y1], "tip": "..." }] },
        "timingsMs": { "S1": 120, ... }, "bytes": 812345, "sha256": "…", "pipelineVersion": "1.6.0" }
```
Barındırma: geliştirmede lokal (`uvicorn`, port 8000); yayında ücretsiz CPU seçenekleri (Hugging Face Spaces, Render) veya API ile aynı VPS. ML eğitimi lokal NVIDIA GPU'da yapılabilir (RTX 50 serisi için CUDA 12.8+ destekli PyTorch sürümü gerekir); çıkarım için model ONNX'e çevrilir.

---

## §6 Ölçüm düzeni (`apps/digitizer/eval/`)

"En hatasız" iddiasını sayıyla takip etmek için:

- **Veri seti:** 50–100 eser × farklı koşullar (pencere ışığı, lamba, gölge, farklı telefonlar, çerçeveli/çerçevesiz). A4/A3'e kadar kâğıt eserler için **düz yataklı tarayıcı taraması = referans görüntü**. Büyük eserlerde ColorChecker'lı referans çekim.
- **Etiketler:** elle işaretlenmiş köşeler, fiziksel boyut, yüzey tipi.
- **Metrikler:**
  - Köşe hatası (köşegenin yüzdesi olarak ortalama piksel)
  - Referansa hizaladıktan sonra SSIM ve LPIPS
  - Renk doğruluğu: CIEDE2000 ΔE ortalama ve 95. yüzdelik (kart yamaları veya eşleşen bölgeler)
  - Parlama alanı yüzdesi (önce/sonra)
  - İşlem süresi (cihazda / sunucuda)
  - Ürün metriği: kullanıcının otomatik sonucu kabul oranı, köşe düzeltme oranı
- **Kural:** pipeline değişikliği ancak ölçüm raporu önceki sürümden kötü değilse birleştirilir. `eval/reports/{tarih}-{sürüm}.md`.
- Bu düzen ileride akademik bir çalışma veya proje başvurusu için de temel olur.

---

## §7 Sürüm planı

| Sürüm | Faz | İçerik | Çıkış ölçütü |
|---|---|---|---|
| **v0 — temel** | Faz 8 | Düz çekim veya galeriden seçim + elle 4 köşe + perspektif düzeltme (cihazda) + döndür. Karşılaştırma için sistem belge tarayıcısı (`expo-camera` `scanDocumentAsync`, güncel SDK'da; ya da `react-native-document-scanner-plugin`) deneysel seçenek olarak. **Not:** belge tarayıcıları metin belgeleri için temizlik/filtre uygulayabilir; renkli eserlerde renk sadakati ölçülmeden varsayılan yapılmaz | Akış uçtan uca çalışıyor |
| **v1 — sunucu klasik** | Faz 9.1–9.4 | Rehberli kamera, S1–S4, S6–S8 Python'da, önce/sonra ekranı | Ölçüm setinde köşe hatası < %1, ΔE ort. referans çekime göre belirgin iyileşme |
| **v2 — canlı + çoklu kare** | Faz 9.5–9.6 | VisionCamera + fast-opencv ile gerçek zamanlı köşe; otomatik çekim; çoklu kare parlama giderme; kalibrasyon kartı | Parlama alanında belirgin azalma, otomatik kabul oranı artışı |
| **v3 — ML** | Faz 9.7 | Segmentasyon modeli (9.7'de yapıldı: sunucuda S1 adayı); öğrenilmiş beyaz dengesi, gerekirse yansıma giderme, cihazda ONNX/TFLite sonraya | Klasik yöntemin başarısız olduğu vakalarda iyileşme |

---

## §8 Kütüphaneler

**Mobil:** `react-native-vision-camera` 5 (Nitro; frame processor için `react-native-vision-camera-worklets`, `react-native-worklets` üstünde), `@shopify/react-native-skia` (köşe tutamaçları, canlı köşe çizgisi, önizleme, önce/sonra), `expo-sensors`, `expo-image-manipulator` (v0 kırp/döndür), `react-native-fast-tflite` veya ONNX Runtime Mobile (v3). Canlı köşe tespiti `react-native-fast-opencv` yerine saf JS worklet (9.6a, kullanıcı kararı); ölçümde yetersiz kalırsa yeniden değerlendirilir.
**Python:** `opencv-python-headless` (kalibrasyon kartı için `aruco` ve `mcc` modülleri de; `colour-checker-detection` gerekmedi, 9.6c), `numpy`, `scikit-image`, `colour-science`, `fastapi`, `uvicorn`, `onnxruntime` (1.32, S1 modeli, 9.7), `pytest`; ölçüm için `lpips`, eğitim için `torch` + `torchvision` (CUDA 13.2 derlemesi; RTX 50 serisi CUDA 12.8+ ister), `onnx`, `onnxscript` (`uv sync --extra lpips --extra train`; servis imajına girmez).

Hepsinin güncel sürümü ve Expo SDK uyumluluğu kurulumdan önce kontrol edilir.
