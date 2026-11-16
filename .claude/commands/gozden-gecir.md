---
description: Commit edilmemiş değişiklikleri proje kurallarına, güvenliğe ve tasarım sistemine göre denetle (düzeltme yapmadan rapor et)
---

`git diff` ve `git status` ile commit edilmemiş tüm değişiklikleri incele. **Hiçbir dosyayı değiştirme**, yalnızca rapor ver.

Kontrol listesi:
1. **CLAUDE.md kuralları:** katman ayrımı (route → service → repository), Zod doğrulaması, çıktı şemaları, hata formatı, i18n (sabit Türkçe metin var mı), Server/Client Component ayrımı.
2. **Yetki:** her yeni/değişen service fonksiyonunda `assertCan` var mı; `ARCHITECTURE.md §6` matrisiyle uyumlu mu; testi var mı.
3. **Güvenlik (`ARCHITECTURE.md §11`):** girdi doğrulama, görünürlük filtreleri (private eser, members paylaşım sızıyor mu), rate limit, sanitize edilmemiş HTML, loglarda kişisel veri, sırlar.
4. **Veri:** migration'lar yeni dosya mı (eskisi düzenlenmemiş mi), indeks gerekiyor mu, soft delete'e uyuluyor mu, transaction gereken yerde var mı.
5. **Tasarım (`docs/DESIGN.md`):** token dışı renk/boyut, eser kırpılıyor mu, izin listesi dışı animasyon, reduced-motion, odak görünürlüğü, kontrast, metin dili (§8).
6. **Testler:** yeni davranışın testi var mı, kenar durumları (Türkçe karakter, süre dolması, eşzamanlılık) kapsanıyor mu.
7. **Performans:** N+1 sorgu, gereksiz client bileşeni, büyük paket importu, `sizes`/`srcset` eksik görseller.

Çıktı formatı (Türkçe):
- **Kritik** (birleştirmeden önce düzeltilmeli)
- **Önemli**
- **Küçük / öneri**
Her madde: dosya:satır, sorun, önerilen düzeltme. Sorun yoksa açıkça "Bu kategoride sorun yok" yaz. Sonunda düzeltmeleri uygulamamı ister misin diye sor.
