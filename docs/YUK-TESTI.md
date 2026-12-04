# Yük testi: canlı etkinlik (ROADMAP 11.7)

`EVENTS.md §8` hedefinin ölçümü: **100 sanal katılımcı** katılır, kanala (SSE) bağlanır, eserini gönderir, her slaytta oy verir, sonucunu alır. Ölçütler: hata yok, yanıtların %95'i ≤ 500 ms, durum gecikmesi ≤ 1 sn, oy sayısı birebir doğru. Önce lokalde (bu belge), sonra prod'da (ROADMAP 10.1) aynı test.

## Nasıl çalışır

| Parça | Ne yapar |
|---|---|
| `load/live-event.js` | k6 senaryosu. 100 katılımcı (her biri bir VU) + 1 kurucu. Katılımcı akıştan gelen duruma göre davranır: fotoğraf alımı açılınca eserini yükler (bilet → depoya iki presigned PUT → tamam), her slaytta kendi eseri değilse 1–5 puan verir, `finished` gelince sonucunu (`results.mine`) okur. Kurucu yalnızca çizimi başlatır ve bitirir (11.8): son gönderi oylamayı başlatır, her eser herkes oy verince hemen geçer (her 10. eserde bir katılımcı bilerek oy vermez, o eser süresini doldurur: saatle ilerleyen slayt da ölçülür), sıralar son eserden 10 sn sonra saatle açılır, podyumdan sonra etkinlik biter. (11.7'deki ilk sürümde kurucu her adımı elle atıyordu.) |
| `load/Dockerfile` | SSE eklentili k6 (`xk6-sse`). Bilgisayara k6 kurulmaz. |
| `pnpm --filter @tuval/api load:event prepare` | Kulüp, kurucu, e-postası doğrulanmış 100 üye; her birine oturum satırı + imzalı Better Auth çerezi; lobide, kontenjanı 100 olan etkinlik. k6'nın okuyacağı her şey `load/.run/`'a (git'e girmez): çerezler, etkinlik, fotoğraflar (digitizer değerlendirme fotoğrafları + tarayıcının ürettiği gibi 1600 px önizlemeleri). |
| `… load:event verify` | Veritabanını k6'nın gördüğüyle karşılaştırır: gönderiler, oylar (k6'nın kabul edilen oy sayısı ve 100 × 99), saklanan sıralamanın oylardan yeniden hesaplananla eşitliği, dijitalleştirme kuyruğunun boşalma süresi, varyantların hazır olması. |
| `… load:event clean` | Hazırlanan her şeyi (eserler ve dosyaları dahil) siler. |

Ölçütler k6 eşiği olarak senaryoda: `api_duration p(95)<500`, `state_lag p(95)<1000`, `slide_lag p(95)<1000`, `request_failures==0`, `stream_errors==0`, `checks==100%`. Eşik geçilmezse k6 sıfırdan farklı kodla çıkar.

- `api_duration`: API yanıtları (depoya PUT'lar hariç; onlar `storage_put_duration`, prod'da R2'ye telefonun kendi ağından gider).
- `state_lag`: mesajın gelişi − içindeki `serverNow`. `slide_lag`: yeni slaytın gelişi − sunucuda başladığı an (`slideStartedAt`); elle geçişte ve saatle ilerlemede (`live-event.advance`) uçtan uca gecikme.
- Saatler: konteynerin saati aynı makinede bile birkaç yüz ms kayık. Her katılımcı bağlanmadan önce `GET /state`'i 5 kez okuyup en kısa gidiş-dönüşten farkı hesaplar (NTP yöntemi); gecikmeler sunucunun saatiyle ölçülür (± birkaç ms; ortanca hafif negatif çıkabilir).
- Eklenti akışı yalnızca geri çağrılar arasında okur: VU kendi isteğini yaparken gelen mesaj bekler. Kendi isteğinin hemen ardından okunan mesaj gecikme ölçümüne katılmaz (o gecikme sunucunun değil, VU'nun).
- Oylar: kişi bakar, sonra dokunur: slayt geldikten 0,3–2,5 sn sonra (`VOTE_WITHIN`); ilk eser "Oylama başlıyor" girişinin bitişini bekler. Katılım lobiye 30 sn'de yayılır (`JOIN_WITHIN`; gerçek bir lobi dakikalarla dolar). `BURST=1` herkesi aynı anda katıltır ve oylatır (en sert durum). Gönderimler her zaman aynı anda: süre bitince herkes birden.

## Lokal çalıştırma

```bash
docker compose up -d
docker build -t tuval-k6 load                      # bir kez
pnpm --filter @tuval/api start                     # API (+ WORKER_INLINE ile iş kuyruğu)
pnpm --filter @tuval/digitizer dev                 # sunucu dijitalleştirmesi
pnpm --filter @tuval/api load:event prepare -- --count 100

# Git Bash'te MSYS_NO_PATHCONV=1 ve $(pwd -W); PowerShell'de ${PWD}
MSYS_NO_PATHCONV=1 docker run --rm \
  -v "$(pwd -W)/load:/scripts:ro" -v "$(pwd -W)/load/.run:/run" \
  tuval-k6 run --summary-export=/run/summary.json /scripts/live-event.js

pnpm --filter @tuval/api load:event verify
pnpm --filter @tuval/api load:event clean
```

Ayarlar (`docker run -e …`): `API_URL` (varsayılan `http://host.docker.internal:4000`), `STORAGE_FROM` / `STORAGE_TO` (presigned URL'deki depo host'u / konteynerden erişilen; `Host` başlığı imzalı olan kalır), `SKIP_AFTER` (4 sn), `TIMED_EVERY` (10; 1 = gerçek akşam gibi her slayt kendi süresini doldurur, 100 slayt ≈ 17 dk), `VOTE_WITHIN` (2,5 sn), `APP_SHARE` (0,5; uygulama gibi davranan telefonların payı), `BURST=1`.

**k6 sürümü:** 2.3.0. `xk6-sse` 0.2.0 k6 2.4'te çalışmıyor (istemci betiğe boş nesne olarak geçiyor, phymbert/xk6-sse#90); düzeltme yayımlanınca `Dockerfile` yükseltilir.

## Sonuç: lokal, 2026-12-02 (11.7, kurucunun elle ilerlettiği akış)

Ortam: Windows 11, 20 mantıksal çekirdek; Postgres 18 ve RustFS Docker Desktop'ta; API geliştirme kipinde (`tsx`, okunur log, `WORKER_INLINE=true`, tek süreç), digitizer aynı makinede. Prod'dan kötü koşul: her şey tek makinede, k6 dahil. Süre 8,5 dk (100 slayt, 90'ı elle, 10'u süreyle).

| Ölçüt | Hedef | Sonuç |
|---|---|---|
| Hata | yok | ✅ 11.793 kontrolün hepsi geçti; başarısız istek 0, akış hatası 0 |
| API yanıtı p95 | ≤ 500 ms | ✅ 365 ms (ortanca 18 ms, p99 1,14 sn, en kötü 2,0 sn) |
| Durum gecikmesi p95 | ≤ 1 sn | ✅ 30 ms (p99 34 ms) |
| Slayt gecikmesi p95 | ≤ 1 sn | ✅ 263 ms (p99 654 ms, en kötü 712 ms; süreyle ilerleyen slaytlar 1 sn'lik iş yoklamasıyla) |
| Oy sayısı | birebir | ✅ 9.900 kabul edildi = 9.900 kayıtlı = 100 × 99; saklanan sıralama oylardan yeniden hesaplananla aynı |
| Gönderim | kayıpsız | ✅ 100/100, hepsi aynı anda |
| Sonuç | herkes alır | ✅ 100 katılımcının hepsi `finished` ve kendi yerini aldı |
| Dijitalleştirme kuyruğu | ölçülür | Son gönderiden **319 sn** sonra boş (100 eser, tek işçi, eser başına ~3,2 sn; 100'ünde sunucunun sonucu tutuldu). O ana kadar sahne telefonun önizlemesini gösterir (§3.4) |
| Portfolyo varyantları | ölçülür | Etkinlik bittikten 337 sn sonra 100/100 hazır (aşağıda: etkinlik süresince ertelenir) |

Uç bazında (API logundan, sunucu tarafı süre):

| Uç | Adet | Ortanca | p95 | En kötü |
|---|---:|---:|---:|---:|
| `POST /votes` | 9.900 | 16 ms | 35 ms | 108 ms |
| `POST /skip-slide` | 90 | 32 ms | 53 ms | 85 ms |
| `POST /reveal-result` | 5 | 32 ms | 53 ms | 53 ms |
| `GET /state` | 993 | 313 ms | 1.021 ms | 1.816 ms |
| `POST /join` | 100 | 1.245 ms | 1.663 ms | 1.769 ms |
| `POST /submissions` | 100 | 664 ms | 825 ms | 840 ms |
| `POST /submissions/complete` | 100 | 702 ms | 1.162 ms | 1.310 ms |

Yavaş kalanlar yalnızca iki **aynı saniye** anı: 100 kişinin aynı saniyede katılması (her katılım etkinlik satırını kilitleyip kanala duyurulur, sırayla işlenir; `GET /state` de bu sırada her katılımcının saat ölçümü) ve 100 gönderimin aynı anda gelmesi. Gerçek bir lobide katılım dakikalara yayılır; gönderim yoğunluğunda hedef kayıpsızlık ve o da ✅. Depoya PUT'lar (`storage_put_duration` p95 4,4 sn) 100 × ~4,5 MB'ın aynı anda aynı makinedeki RustFS'e yazılması; prod'da R2.

## Sonuç: kendiliğinden ilerleyen akış (ROADMAP 11.8), lokal, 2026-12-02

Aynı ortam (API `pnpm --filter @tuval/api start`, okunur log, `WORKER_INLINE=true`, digitizer aynı makinede). Kurucu yalnızca başlatıp bitirdi; 100 eserin 90'ı herkes oy verince, 10'u süresiyle geçti; sıralar ve podyum saatle geldi. Süre 7 dk.

| Ölçüt | Hedef | Sonuç |
|---|---|---|
| Hata | yok | ✅ 11.490 kontrolün hepsi geçti; başarısız istek 0, akış hatası 0 |
| API yanıtı p95 | ≤ 500 ms | ✅ 99 ms (ortanca 33 ms, p99 837 ms) |
| Durum gecikmesi p95 | ≤ 1 sn | ✅ 14 ms |
| Slayt gecikmesi p95 | ≤ 1 sn | ✅ 328 ms (en kötü 471 ms; erken geçişte son oy → yeni slayt) |
| Oy sayısı | birebir | ✅ 9.890 kabul = 9.890 kayıtlı = 100 × 99 − 10 bilerek verilmeyen; sıralama yeniden hesaplananla aynı |
| Gönderim | kayıpsız | ✅ 100/100 aynı anda; son gönderi oylamayı başlattı |
| Dijitalleştirme kuyruğu | ölçülür | Son gönderiden 738 sn sonra boş (digitizer'ın kendi süresi bu koşuda ortanca 5,3 sn/eser; aynı gün 2,9–7,6 sn arasında değişti: makineye bağlı, 11.8 o koda dokunmadı). Akış artık kuyruktan kısa sürebilir: sahne o ana dek telefonun önizlemesini gösterir. |

| Uç | Adet | Ortanca | p95 | En kötü |
|---|---:|---:|---:|---:|
| `POST /votes` | 9.890 | 30 ms | 80 ms | 260 ms |
| `GET /state` | 798 | 20 ms | 41 ms | 649 ms |
| `POST /join` | 100 | 40 ms | 74 ms | 155 ms |
| `POST /submissions` | 100 | 902 ms | 1.029 ms | 1.041 ms |
| `POST /submissions/complete` | 100 | 693 ms | 1.080 ms | 1.118 ms |

Bu turda bulunan ve düzeltilenler:

1. **Oy sayacı kanalı boğuyordu.** Sahnedeki "X / Y oy" için her oy kanala bildiriliyor; her bildirim tüm durumu okuyup 100 bağlantıya gönderiyordu (slayt başına ~100 okuma, ~10.000 mesaj): API ortancası 18 ms'den 103 ms'ye, p95'i 682 ms'ye çıktı. Oy bildirimi artık `id:votes` yükü taşır ve kanal bunları etkinlik başına 250 ms'de bir okumada birleştirir (`LIVE_VOTES_READ_MS`); revizyonlu durum değişiklikleri yine anında okunur. Sonrasında oy p95 35–88 ms.
2. **Son gönderiyi bekleyen kilit kuyruğu.** "Herkes gönderdi mi" her gönderimde etkinlik satırının kilidi altında sayılıyordu; 100 eşzamanlı gönderim kilitte sıraya giriyordu (`complete` ortanca 1,3 sn). Önce kilitsiz sayılır (aynı anda gelenlerden en son commit eden hepsini görür), yalnızca hepsi gelmişse kilit altında yeniden: ortanca 0,7 sn.
3. **Lobide aynı saniye.** 100 katılım ve her botun saat ölçümü için 5 durum okuması aynı saniyede: API p95'i 690 ms'ye çekiyordu (katılım ortanca 1,7 sn). Gerçek lobi gibi 30 sn'ye yayıldı (`JOIN_WITHIN`, yukarıda); `BURST=1` aynı saniyeyi yine sınar.

## Sonuç: uygulamanın istek düzeniyle (ROADMAP 11.9), lokal, 2026-12-04

11.8'in senaryosu, telefonların yarısı uygulama gibi (`APP_SHARE`, varsayılan 0,5): her oda açılışta etkinlik sayfasını okur (web'inki kendi sunucusunda); uygulamadakiler ayrıca katılınca, gönderim ekranı açılınca, gönderince ve bitişte bir kez daha okur (`GET /live-events/:slug`; toplam 300 okuma = 100 + 50 × 4). Uygulamanın akışı web'inkiyle aynı uç; telefon başına tek akış (11.9: etkinlik ekranı arkadayken kendi akışını kapatır, gönderim ekranının akışı yok). Bu koşuda API `pnpm dev` ile (tsx, derlenmemiş; önceki koşular `start`), digitizer aynı makinede.

| Ölçüt | Hedef | Sonuç |
|---|---|---|
| Hata | yok | ✅ tüm kontroller geçti; başarısız istek 0, akış hatası 0 |
| API yanıtı p95 | ≤ 500 ms | ✅ 139 ms (ortanca 36 ms, p99 1,03 sn) |
| Durum gecikmesi p95 | ≤ 1 sn | ✅ 14 ms |
| Slayt gecikmesi p95 | ≤ 1 sn | ✅ 309 ms (en kötü 554 ms) |
| Oy sayısı | birebir | ✅ 9.890 kabul = 9.890 kayıtlı = 100 × 99 − 10 bilerek verilmeyen; sıralama yeniden hesaplananla aynı |
| Gönderim | kayıpsız | ✅ 100/100 |
| Dijitalleştirme kuyruğu | ölçülür | Son gönderiden 1.088 sn sonra boş (100/100 sunucunun sonucu); portfolyo varyantları etkinlik bittikten 716 sn sonra 100/100. Digitizer'ın hızı makineye bağlı (11.8'de 738 sn); akış kuyruğu beklemez. |

Sunucu tarafı süreler (API'nin istek logu):

| Uç | Adet | Ortanca | p95 | En kötü |
|---|---:|---:|---:|---:|
| `POST /votes` | 9.890 | 33 ms | 90 ms | 278 ms |
| `GET /state` | 795 | 23 ms | 96 ms | 486 ms |
| `GET /live-events/:slug` (etkinlik sayfası) | 300 | 130 ms | 663 ms | 1.203 ms |
| `POST /join` | 100 | 45 ms | 164 ms | 278 ms |
| `GET /stream` (açılış) | 100 | 16 ms | 49 ms | 133 ms |
| `POST /submissions` | 100 | 970 ms | 1.066 ms | 1.089 ms |
| `POST /submissions/complete` | 100 | 1.243 ms | 1.819 ms | 1.959 ms |

En yavaşı etkinlik sayfası: okumaların çoğu 100 gönderimin aynı saniyesine düşüyor (uygulamanın gönderim ekranı açılırken ve gönderince okuması); `complete` da bu yüzden 11.8'den ~0,5 sn uzun. Gerçek akşamda gönderimler süreye yayılır; burada hepsi aynı anda (en sert durum). Uygulama durum her değiştiğinde sayfayı yeniden okusaydı (11.9 öncesi), her geçişte 100 okuma daha aynı ana düşerdi.

## Bulunan ve düzeltilenler (11.7)

Üç koşu: düzeltmeler öncesi, ara, son.

| Koşu | Başarısız istek | API p95 | Oy p95 (sunucu) |
|---|---:|---:|---:|
| 1. (düzeltmesiz) | 42 (41 oy, 1 durum: 500) | 3,43 sn | ~4 sn, havuz zaman aşımı |
| 2. (keep-alive, imza önbelleği, `slidesAround`) | 0 | 775 ms | 561 ms |
| 3. (+ canlı etkinlikte varyant erteleme) | 0 | 365 ms | 35 ms |

1. **Kopan bağlantıda kaybolan oy.** Node'un `keepAliveTimeout` varsayılanı 5 sn: istemci boşta bekleyen bağlantıyı yeniden kullanırken sunucu onu kapatıyor, istek `EOF` ile düşüyor (5 kişilik ilk denemede bir oy). `apps/api/src/index.ts`: 65 sn (`headersTimeout` 66 sn), proxy'lerin olağan 60 sn'sinden uzun.
2. **Her okumada 100 imza.** Kanal her değişiklikte (her gönderim bir değişiklik) durumu yeniden okuyor ve her eserin görsel bağlantısını yeniden imzalıyordu; tek okumanın en pahalı kısmı buydu. Bağlantılar depo başına önbellekte, 3 saatlik ömrünün yarısına kadar yeniden verilir (`state.ts`). SSE düşüp 2 sn'lik yoklamaya geçen telefonların yükü de böylece düştü.
3. **Oy 100 slaytı okuyordu.** Pencere kontrolü için tüm slayt listesi okunuyordu; artık yalnızca o anki ve önceki (`slidesAround`, gizlenenler sayılmaz).
4. **Varyant üretimi oylamayı boğuyordu.** İlk koşuda oylar 4 sn'ye çıkıp veritabanı havuzu zaman aşımıyla 500 döndü; ikincisinde de oy kuyruğu yalnızca `artwork.process` işleri çalışırken uzadı (işler başlamadan en kötü oy 225 ms). AVIF/WebP üretimi tüm çekirdekleri dolduruyor. Sahne bu varyantları kullanmaz (dijitalleştirilmiş görüntü ya da önizleme), bu yüzden canlı etkinliğin eserinin `artwork.process`'i etkinlik `drawing`…`results` arasındayken 60 sn'de bir ertelenir, bitince çalışır (`jobs/artwork-process.ts`). Dijitalleştirme (`digitize.run`) ertelenmez: öncelikli kalır.
5. **Ölçüm düzeltmeleri** (sistem değil, test): konteyner saati ~270 ms kayıktı (saat farkı hesabı eklendi); k6 2.4 + `xk6-sse` uyumsuzluğu (2.3.0'a sabitlendi).

## Prod'da tekrar (ROADMAP 10.1)

- `prepare` / `verify` / `clean` prod veritabanına ve depoya bağlanır (`DATABASE_URL`, `S3_*`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` prod değerleriyle; https'te çerez adı `__Secure-` önekli, betik bunu kendisi seçer). Test kullanıcıları gerçek kullanıcıların yanında oluşur: iş biter bitmez `clean`.
- k6: `-e API_URL=https://… -e STORAGE_FROM=<R2 host> -e STORAGE_TO=<R2 host>`. k6 prod'dan ayrı bir makinede çalışmalı; gecikmeler saat farkı hesabıyla yine sunucunun saatiyle ölçülür.
- `docs/` altındaki bu belgeye prod sonucu ayrı bir "Sonuç: prod" bölümü olarak eklenir.

## Gerçek telefonlarla prova

Yük testi tarayıcıyı ve uygulamayı değil, sunucuyu ölçer. Birkaç gerçek telefonla prova `docs/TELEFON-PROVASI.md`'deki tarifle yapılır (uygulama + telefonun tarayıcısı, Android Chrome ve iOS Safari). 11.7'nin kutusu bu provadan sonra işaretlenir.
