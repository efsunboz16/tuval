# Tuval mobil uygulaması

Expo SDK 58 (React Native 0.88), Expo Router, development build (Expo Go değil). Yapı ve kurallar: `docs/ARCHITECTURE.md §9`, `CLAUDE.md` (Mobil kuralları).

## Telefonda çalıştırma (Android)

Native kod EAS Build ile bulutta derlenir; bu makinede Android Studio gerekmez. Development build bir kez kurulur. Sonra yalnızca JS değişiklikleri için yeniden derlemek gerekmez; yeni bir native paket eklenince yeniden derlenir.

### 1. Bir kerelik: Expo hesabı ve proje bağlantısı

```bash
cd apps/mobile
npx eas-cli@latest login     # ücretsiz Expo hesabı
npx eas-cli@latest init      # projeyi hesaba bağlar, projectId verir
```

Proje bağlı: `app.config.ts` içindeki `EAS_PROJECT` (hesap `devrim16`). Başka bir hesaba taşınırsa `eas init` dinamik yapılandırmayı kendisi düzenleyemez; verdiği `projectId`yi ve hesap adını bu sabite yaz.

### 2. Development build'i derle ve kur

```bash
pnpm --filter @tuval/mobile build:android:dev
```

Derleme bitince EAS bir bağlantı ve QR kod verir. Telefonda açıp APK'yı indir ve kur (bilinmeyen kaynaklardan yüklemeye bir kez izin vermek gerekir).

#### Lokal derleme (USB, EAS'sız)

EAS kuyruğunu beklemeden, telefon USB'ye bağlıyken bu makinede derlenebilir. Gereken: JDK 17 ve Android SDK (`%LOCALAPPDATA%\Android\Sdk`). NDK ve CMake ilk derlemede kendiliğinden iner (yaklaşık 1 GB).

```bash
export ANDROID_HOME="$LOCALAPPDATA/Android/Sdk"     # Git Bash; ortam değişkeni tanımlı değilse
adb devices                                          # telefon "device" görünmeli
cd apps/mobile && npx expo run:android --device <cihaz-kimliği> --no-bundler
```

İlk derleme 20 dakikayı bulabilir, sonrakiler birkaç dakika. Bilinen tuzaklar:

- **`ninja: manifest 'build.ninja' still dirty after 100 tries`:** pnpm'in uzun klasör adlarıyla `.cxx` yolları 260 karakteri aşıyor. CMake 3.22.1'in ninja'sı (1.10) uzun yolları göremez. SDK'dan CMake 3.31.6 kur (`sdkmanager --install "cmake/3.31.6"`, içinde ninja 1.12 var) ve `android/local.properties`'e `cmake.dir=C\:\\Users\\<kullanıcı>\\AppData\\Local\\Android\\Sdk\\cmake\\3.31.6` ekle. Windows'ta uzun yollar açık olmalı (`LongPathsEnabled=1`). `android/` git'te değil; `expo prebuild --clean` sonrası bu satırı yeniden ekle.
- **Yeni native paket bulunamıyor** (`NitroModules … could not be found`): Gradle'ın autolinking önbelleği eskide kalmış olabilir. `android/build/generated/autolinking` klasörünü silip yeniden derle.
- **`INSTALL_FAILED_UPDATE_INCOMPATIBLE`:** telefondaki uygulama EAS anahtarıyla imzalı, lokal derleme debug anahtarıyla. Önce `adb uninstall app.tuval.dev` (uygulama verisi silinir, oturum kapanır).
- **Google ile giriş:** lokal derleme React Native'in standart debug anahtarıyla imzalanır. Google Cloud'da `app.tuval.dev` için ikinci bir Android OAuth istemcisi aç, SHA-1: `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25` (yalnızca geliştirme paketi için).
- **Metro'yu Wi-Fi'sız kullanmak:** `adb reverse tcp:8081 tcp:8081` ve `adb reverse tcp:4000 tcp:4000`; uygulamayı `exp+tuval://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8081` ile aç.

Uygulamanın en düşük Android sürümü 8.0'dır (API 26, `app.config.ts`): VisionCamera kareleri Nitro'nun `HardwareBuffer` arabellekleriyle okur.

### 3. Geliştirme sunucusu

Telefon ve bilgisayar **aynı Wi-Fi ağında** olmalı. Kökten:

```bash
docker compose up -d
pnpm dev                                  # web :3000, API :4000
pnpm --filter @tuval/mobile start         # Metro; ekrandaki QR'ı telefondaki Tuval uygulamasıyla okut
```

Komutları `pnpm --filter` ile çalıştır. Doğrudan `npx expo …` çalıştırırken Windows'ta çalışma dizini küçük harfli sürücüyle (`e:\`) başlıyorsa Metro yolları karıştırır.

Uygulama API'yi geliştirme sunucusunun LAN adresinden bulur (`<bilgisayarın IP'si>:4000`). Başka bir adres gerekiyorsa `apps/mobile/.env` içine `EXPO_PUBLIC_API_URL=http://192.168.x.x:4000` yaz.

### 4. Giriş ve Google

Uygulama açılınca kayıtlı oturumu güvenli depodan (`expo-secure-store`) okur; oturum yoksa karşılama ekranı açılır. Giriş yapan biri hoş geldin adımını bitirmeden başka ekrana geçemez (API de izin vermez).

**E-posta ile kayıt (geliştirmede):** doğrulama e-postası Mailpit'e düşer (`http://localhost:8025`). Bağlantıyı bilgisayarda aç; hesap doğrulanır, tarayıcının ardından açmaya çalıştığı `tuval://` adresi bilgisayarda bir şey yapmaz. Sonra telefonda **Giriş yap**. Üretimde bağlantı telefonda açılır ve uygulamanın giriş ekranına döner.

**Google ile giriş** native hesap seçiciyle çalışır: telefon Google'dan bir ID token alır, API onu doğrular. Tarayıcı yönlendirmesi olmadığı için LAN'daki development build'de de çalışır. Bir kerelik kurulum:

1. `apps/mobile/.env` içine `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=<web istemci kimliği>` yaz (kökteki `.env`'deki `GOOGLE_CLIENT_ID_WEB` ile aynı; gizli değil).
2. Uygulamanın imza anahtarının SHA-1 parmak izini al: expo.dev → proje → **Credentials** → Android → `app.tuval.dev` → Keystore satırındaki **SHA-1**. Ya da `npx eas-cli@latest credentials -p android`.
3. Google Cloud Console → web istemcisinin olduğu projede → **APIs & Services → Credentials → Create credentials → OAuth client ID** → tür **Android** → paket adı `app.tuval.dev`, SHA-1 yukarıdaki. Kaydet. Bu istemcinin kimliği uygulamaya yazılmaz; Google, paket adı ve imzayla eşleştirir.
4. İstersen bu Android istemci kimliğini kökteki `.env`'de `GOOGLE_CLIENT_ID_ANDROID`'e yaz (API ileride doğrudan Android'e verilen token'ları da kabul eder).
5. Metro'yu yeniden başlat (`.env` değişince gerekir).

Android istemcisi yoksa ya da SHA-1 tutmuyorsa Google butonu "ayarlanmamış" der; e-posta/şifre ondan bağımsız çalışır.

### 5. Eser yükleme (kamera → köşeler → bilgiler → gönder)

Görsel API'den geçmez: telefon onu presigned URL ile doğrudan depolamaya (`localhost:9000`, RustFS) yükler. Depolama yalnızca bilgisayarın kendisine açıktır, ağa açılmaz. Telefonun `localhost:9000`'ine USB üzerinden ulaşması için:

1. Bir kerelik: Android platform-tools (`winget install Google.PlatformTools`), telefonda **Geliştirici seçenekleri → USB hata ayıklama**.
2. Telefonu USB ile bağla, gelen "USB hata ayıklamaya izin ver" sorusunu onayla.
3. `adb reverse tcp:9000 tcp:9000` (telefon her yeniden bağlandığında tekrarla; `adb reverse --list` ile kontrol et).

API ve Metro yine Wi-Fi'dan çalışır. Bu adımdan sonra kamera ve portfolyo görselleri de telefonda açılır (onlar da `localhost:9000`'den gelir).

Bekleyen yüklemeler uygulamanın belgeler klasöründe (`uploads/`) durur. Uygulamayı kapatıp açınca kaldığı adımdan devam eder; süresi dolan yükleme adresi API'den yeniden alınır.

### 6. Web'e bağlanma (QR) ve deep link'ler

Bilgisayarda **Eser ekle** diyaloğunu aç, telefonda **Ekle → Web'e bağlan** ile QR'ı okut (aynı hesap). Geliştirmede QR `http://localhost:3000/m/yukle/…` gösterir; telefonun kendi kamera uygulaması bunu açamaz, uygulama içi tarayıcı okur. https bağlantılarının doğrudan uygulamayı açması (App Links) gerçek domain ile Faz 10'da.

Deep link'i elle denemek için:

```bash
adb shell am start -a android.intent.action.VIEW -d "tuval://m/yukle/<token>" app.tuval.dev
adb shell am start -a android.intent.action.VIEW -d "tuval://davet/<token>" app.tuval.dev
```

Oturum yoksa link saklanır, girişten sonra kendiliğinden açılır.

### 7. Push bildirimleri (Firebase, bir kerelik)

Android'de Expo push, Google'ın FCM'i üzerinden gider; ikisi de ücretsiz. Bu adımlar yapılmadan uygulama çalışır, ama telefon push token alamaz ("Bu telefon bildirim alamıyor").

1. [Firebase konsolunda](https://console.firebase.google.com) bir proje aç (Analytics gerekmez).
2. **Android uygulaması ekle**, paket adı `app.tuval.dev`. İndirilen `google-services.json`'ı `apps/mobile/` altına koy. Dosya `.gitignore`'da, commit edilmez.
3. EAS derlemesi de görsün diye dosya değişkeni olarak yükle:
   `npx eas-cli@latest env:set --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json --environment development --visibility secret`
4. Firebase'de **Proje ayarları → Hizmet hesapları → Yeni özel anahtar oluştur** (JSON). Bu bir sırdır: repoya koyma.
5. `npx eas-cli@latest credentials -p android` → `development` profili → **Google Service Account → Push Notifications (FCM V1)** → az önce indirdiğin JSON'u yükle. Sonra anahtar dosyasını bilgisayardan silebilirsin.
6. Yeni development build derle ve kur (yerel modül `expo-notifications` eklendi).

Uygulamada **Profil → Bildirimler → ⚙** ile aç/kapa. Push'lar API'nin dakikalık `notifications.send-push` işiyle gider, yani bildirim yazıldıktan en çok yaklaşık bir dakika sonra gelir. Çıkış yapınca bu telefonun token'ı sunucudan silinir.

### Sorun giderme

- **"API'ye ulaşılamadı":** Bilgisayarda `curl http://<IP>:4000/api/v1/health` çalışıyor mu? Windows Güvenlik Duvarı'nda Node.js'e gelen bağlantı izni var mı? Okul veya kurum ağları cihazların birbirini görmesini engelleyebilir; o zaman telefonun hotspot'una bağlan.
- **Metro yanlış ağ arayüzünü seçiyorsa** (örneğin VirtualBox `192.168.56.1`): `REACT_NATIVE_PACKAGER_HOSTNAME=<Wi-Fi IP'si>` ile başlat.

## Komutlar

| Komut                                                     | Ne yapar                                                                                               |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `pnpm --filter @tuval/mobile start`                       | Metro geliştirme sunucusu (development build için)                                                     |
| `pnpm --filter @tuval/mobile build:android:dev`           | EAS'ta Android development build (APK)                                                                 |
| `pnpm --filter @tuval/mobile doctor`                      | Expo bağımlılık ve yapılandırma kontrolü                                                               |
| `pnpm --filter @tuval/mobile typecheck` / `lint` / `test` | Kökteki `pnpm typecheck` / `lint` / `test` de bunları çalıştırır; typecheck önce rota tiplerini üretir |
