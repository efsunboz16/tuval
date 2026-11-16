---
description: ROADMAP'teki sıradaki (veya verilen numaralı) görevi planla, onaydan sonra uygula ve doğrula
argument-hint: "[görev no, ör. 2.3]"
---

Görev: $ARGUMENTS

1. `docs/ROADMAP.md`'yi oku. Argüman verildiyse o numaralı görevi, verilmediyse işaretlenmemiş (`[ ]`) ilk görevi seç. Önceki görevler bitmemişse bana söyle.
2. Görevin açıklamasını, kabul kriterlerini ve fazın "Okunacak" satırındaki doküman bölümlerini oku (yalnızca o bölümleri). UI görevi ise `docs/design/refs/` klasörüne de bak.
3. Mevcut kodu incele: bu görevin dokunacağı dosyalar, var olan desenler, yeniden kullanılabilecek yardımcılar.
4. Bana Türkçe, kısa bir plan sun:
   - Oluşturulacak / değişecek dosyalar
   - Yeni bağımlılıklar (güncel sürüm ve neden gerektiği)
   - Veri modeli / API değişiklikleri
   - Riskler ve açık sorular
   Sonra **onayımı bekle**. Onay gelmeden kod yazma.
5. Onaydan sonra küçük adımlarla uygula. Her anlamlı adımdan sonra `pnpm typecheck`.
6. Bitince çalıştır: `pnpm lint && pnpm typecheck && pnpm test`. UI değiştiyse ilgili sayfayı çalıştır, 360 ve 1440 px ekran görüntüsü alıp DESIGN.md'ye göre kontrol et.
7. Kabul kriterlerini tek tek ✅ / ❌ ile raporla. ❌ varsa düzeltmeyi öner, işaretleme yapma.
8. Hepsi ✅ ise ROADMAP'te görevin kutusunu `[x]` yap ve "İlerleme notları" tablosuna tarih, görev no ve 1 satırlık not ekle.
9. Conventional Commits formatında İngilizce commit mesajı öner. Commit ve push için onayımı bekle.
