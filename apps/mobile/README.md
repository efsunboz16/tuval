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

### 3. Geliştirme sunucusu

Telefon ve bilgisayar **aynı Wi-Fi ağında** olmalı. Kökten:

```bash
docker compose up -d
pnpm dev                                  # web :3000, API :4000
pnpm --filter @tuval/mobile start         # Metro; ekrandaki QR'ı telefondaki Tuval uygulamasıyla okut
```

Komutları `pnpm --filter` ile çalıştır. Doğrudan `npx expo …` çalıştırırken Windows'ta çalışma dizini küçük harfli sürücüyle (`e:\`) başlıyorsa Metro yolları karıştırır.

Uygulama API'yi geliştirme sunucusunun LAN adresinden bulur (`<bilgisayarın IP'si>:4000`). Başka bir adres gerekiyorsa `apps/mobile/.env` içine `EXPO_PUBLIC_API_URL=http://192.168.x.x:4000` yaz.

### Sorun giderme

- **"API'ye ulaşılamadı":** Bilgisayarda `curl http://<IP>:4000/api/v1/health` çalışıyor mu? Windows Güvenlik Duvarı'nda Node.js'e gelen bağlantı izni var mı? Okul veya kurum ağları cihazların birbirini görmesini engelleyebilir; o zaman telefonun hotspot'una bağlan.
- **Metro yanlış ağ arayüzünü seçiyorsa** (örneğin VirtualBox `192.168.56.1`): `REACT_NATIVE_PACKAGER_HOSTNAME=<Wi-Fi IP'si>` ile başlat.

## Komutlar

| Komut                                            | Ne yapar                                                     |
| ------------------------------------------------ | ------------------------------------------------------------ |
| `pnpm --filter @tuval/mobile start`              | Metro geliştirme sunucusu (development build için)           |
| `pnpm --filter @tuval/mobile build:android:dev`  | EAS'ta Android development build (APK)                       |
| `pnpm --filter @tuval/mobile doctor`             | Expo bağımlılık ve yapılandırma kontrolü                     |
| `pnpm --filter @tuval/mobile typecheck` / `lint` | Kökteki `pnpm typecheck` / `pnpm lint` de bunları çalıştırır |
