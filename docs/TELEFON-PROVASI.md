# Telefonla prova (canlı etkinlik, ROADMAP 11.6)

Uygulaması olmayan katılımcının akışını gerçek telefonlarda denemek için: bilgisayar ve telefonlar aynı Wi-Fi'da, web ve depolama bilgisayarın yerel ağ adresinden açılır. Prod ayarları değişmez; bu tarif yalnızca geliştirme içindir.

## 0. En kısa yol: Android, USB ile

USB hata ayıklaması açık bir Android telefon bilgisayara takılıysa yerel ağa, `.env` değişikliğine ve güvenlik duvarına gerek yok: telefonun `localhost`'u bilgisayara yönlenir.

```bash
adb devices                                   # telefon "device" olarak görünmeli
for p in 3000 4000 9000 8025; do adb reverse tcp:$p tcp:$p; done
pnpm dev                                      # web :3000, api :4000
pnpm --filter @tuval/digitizer dev
```

Telefonun Chrome'unda `http://localhost:3000`. `localhost` güvenli bağlam sayılır (kamera, `crypto.subtle`); QR'daki adres de `localhost:3000` olduğundan telefonda açılır. Doğrulama e-postası için telefonda `localhost:8025` (Mailpit). Sonra doğrudan **5. Prova akışı**. Wi-Fi tarifi (1–4) iOS ve birden çok telefon için.

### Uygulamayla (ROADMAP 11.9)

Telefonda geliştirme sürümü (`app.tuval.dev`, `pnpm --filter mobile android` ile bir kez kurulur) varsa aynı USB yolu uygulamaya da yeter; Metro için 8081 de yönlendirilir:

```bash
adb reverse tcp:8081 tcp:8081
pnpm --filter mobile start                    # uygulamayı aç, Metro'ya bağlanır
```

Uygulamada **Kulüpler** sekmesinde **Kodla katıl** → sahnedeki kodu yaz → oda açılır (QR okutulursa etkinlik ekranı açılır, **Katıl** → oda). Akış web odasıyla aynıdır (5. Prova akışı); farklar: çekim uygulamanın rehberli kamerasıyla, gönderince 1,5 sn sonra odaya dönülür; oda açıkken ekran kararmaz; uygulama arkadayken oylama başlarsa gelen bildirim odayı açar.

### Odayı botlarla doldurmak

Tek telefonla oy verilecek başka eser olmaz (kendi eserine oy yok). Kurucunun açtığı etkinliğe prova botları katılıp eser gönderir ve her slaytta oy verir; kurucu yine sensin:

```bash
pnpm --filter @tuval/api load:event prepare -- --event <etkinlik-slug> --count 3
docker build -t tuval-k6 load                 # bir kez
MSYS_NO_PATHCONV=1 docker run --rm -v "$(pwd -W)/load:/scripts:ro" -v "$(pwd -W)/load/.run:/run" tuval-k6 run -q /scripts/live-event.js
pnpm --filter @tuval/api load:event clean     # prova bitince: botlar ve eserleri gider, etkinlik kalır
```

Botlar lobi açılana dek bekler, fotoğraf alımı açılınca (çizim bitince) gönderir. Kapsamı "Kulüp üyeleri" olan etkinlikte botlar kulübe üye olarak eklenir; "Tüm kullanıcılar" daha temiz.

## 1. Adres

Bilgisayarın yerel IP'sini bul (`ipconfig` → "IPv4 Address", ör. `192.168.1.20`). Aşağıda `IP` yazan her yere bunu koy.

## 2. Depolama yerel ağa açılır

```bash
docker compose -f docker-compose.yml -f docker-compose.phone.yml up -d
```

Depolama (RustFS) `9000` portunda tüm arayüzlerden dinler ve özel bucket'ın CORS ayarı her origin'e izin verir (`docker/storage/private-cors.phone.xml`). Prova bitince normale dönmek için yalnızca `docker compose up -d`.

## 3. `.env` (kök) — prova süresince

```env
BETTER_AUTH_URL=http://IP:3000
NEXT_PUBLIC_APP_URL=http://IP:3000
S3_ENDPOINT=http://IP:9000
PUBLIC_ASSET_BASE_URL=http://IP:9000/tuval-public
NEXT_PUBLIC_ASSET_BASE_URL=http://IP:9000/tuval-public
DIGITIZER_STORAGE_HOSTS=IP:9000
DEV_ALLOWED_ORIGINS=IP
```

Web artık `http://IP:3000` adresinde yaşar: bilgisayarda da (kurucu, sahne) bu adresi kullan, `localhost` ile giriş çerezleri tutmaz.

## 4. Çalıştır

```bash
pnpm dev                                   # web :3000, api :4000
pnpm --filter @tuval/digitizer dev         # sunucu dijitalleştirmesi (köşeler sunucuda bulunur)
```

Windows güvenlik duvarı ilk açılışta soracak: **Özel ağ** için 3000 ve 9000'e izin ver.

## 5. Prova akışı

Akış kendiliğinden ilerler (ROADMAP 11.8); kurucu yalnızca başlatır.

1. Bilgisayarda kurucu hesabıyla etkinliği yayınla, lobiyi aç, **Sahneyi aç** (tam ekran için F).
2. Telefonda sahnedeki QR'ı okut ya da `/etkinlikler/katil` adresine kodu yaz; hesap aç / giriş yap, **Katıl** → telefon **odaya** geçer ("Katıldın").
3. Kurucu çizimi başlatır. Odada büyük sayaç ve **Fotoğraf yükle** → telefonun kamerası açılır → önizleme → **Gönder**; "Eserin … itibarıyla gönderildi". Sahnede "X / Y kişi yükledi" artar.
4. Katılan herkes yükleyince (ya da süre ve pay dolunca, ya da kurucu "Hemen oylamaya geç" deyince) sahnede ve odada **"Oylama başlıyor"**; 5 sn sonra ilk eser sahnede, odada yalnızca **5 renkli puan şeridi** (5 en üstte). Kendi eserinde "Bu senin eserin". Herkes oy verince sıradaki eser hemen gelir; sahnede "X / Y oy".
5. Son eserden 10 sn sonra sahnede sıralar 5'ten 1'e kendiliğinden açılır, ardından podyum. Oda açılan sıraları gösterir; sonunda kendi sıran ve ilk 5.

Kontrol edilecekler: iOS'ta HEIC fotoğraf JPEG olarak gider (sayfa yeniden kodlar), dikey çekim dik görünür, ekran kilitlenip açılınca sayfa durumu birkaç saniyede yakalar.

## Notlar

- Sayfa HTTP üzerinden açıldığı için tarayıcının `crypto.subtle`'ı yoktur; dosya özeti `packages/shared/src/sha256.ts` ile hesaplanır.
- Prod'da (ROADMAP 10.1) R2'nin özel bucket'ının CORS ayarında yalnızca web origin'i (PUT, GET, HEAD) bulunmalıdır; sahne ve telefonlar eser görsellerini presigned GET ile oradan alır, web'in CSP'si (`img-src`, `connect-src`) bu origin'i içerir.
