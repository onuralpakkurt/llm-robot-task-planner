# Dönem projesi sunumu

Ders duyurusunda sunumda beklenen altı başlık ve bu depoda her birinin karşılığı:

| Duyurudaki başlık | Slayt ([sunum.pptx](sunum.pptx)) | Ayrıntı |
|---|---|---|
| Problem tanımı ve projenin amacı | 2–3 | [README 02](../../README.md#02-amaç-problem-tanımı-ve-proje-kapsamı), [rapor 1](../rapor.md#1-problem) |
| Teorik altyapı ve literatür araştırması | 4–5 | [rapor 2 ve 7](../rapor.md#2-kavramsal-arka-plan), [kaynakça](../../references/references.md) (26 kaynak) |
| Kullanılan yöntemler, algoritmalar ve sistem mimarisi | 6–8 | [README 03–05](../../README.md#03-kullanılan-yöntemler-ve-algoritmalar), [mimari.md](../mimari.md) |
| Geliştirilen simülasyonun canlı demonstrasyonu | 9 | [demo.md](../demo.md), yedek video [demo_yedek.mp4](demo_yedek.mp4) |
| Test senaryoları, performans metrikleri ve karşılaştırmalı analizler | 10–12 | [README 08](../../README.md#08-testler-deneyler-metrikler-ve-örnek-çıktılar), [results/](../../results) |
| Sonuçlar, karşılaşılan problemler ve geliştirme önerileri | 13–15 | [rapor 8, 10 ve 11](../rapor.md#8-karşılaşılan-problemler-ve-çözümler) |
| Teknik soru-cevap | 16 | [soru-cevap.md](../soru-cevap.md) |

Her slayt için söylenecekler [konusma-metni.md](konusma-metni.md) içinde; aynı metin PowerPoint'te "Notlar" bölümünde de var.
Belgenin başında, soru-cevapta zorlanmamak için neyin tam olarak nasıl söylenmesi gerektiği de yazıyor
(örneğin sayıların benzetimden geldiği ve Gemini'nin canlı ölçülmediği). Sunum süresi duyuruda yazmıyor; 16 slayt ve demo
yaklaşık 17 dakika sürer. Süre daha kısaysa 7. ve 12. slaytlar atlanabilir; duyurudaki başlıkların hepsi yine kalır.

## Sunumdan önce

1. Depoyu son hâline çek, `pip install -r requirements.txt`.
2. Bir terminalde `cd src` ve `python -m grounded_planner.web`; tarayıcıda http://localhost:8765 açılır.
3. "Sunumu başlat" düğmesini bir kez baştan sona dene. Dokuz durum yaklaşık iki buçuk dakika sürer.
4. Gemini ile göstermek istersen `.env` içine `GEMINI_API_KEY` yaz ve sunucuyu yeniden başlat; Ayarlar'da dil modeli
   ve kamera algılama olarak Gemini seç. İnternet yoksa kural tabanlı mod aynı demoyu çevrimdışı oynatır.
5. Sesli komut için Chrome ya da Edge kullan; mikrofon iznini önceden ver.

## Demo sırasında

- En güvenlisi **Sunumu başlat**: dokuz durumu açıklamalarıyla oynatır (← → ileri geri, Esc çıkış).
- Elle anlatmak istersen sıra [demo.md](../demo.md#önerilen-sunum-sırası-6-dakika) içinde.
- Bilgisayar ya da tarayıcı sorun çıkarırsa [demo_yedek.mp4](demo_yedek.mp4) aynı dokuz durumun kaydıdır
  (2 dakika 29 saniye, sessiz).

## Dosyalar

| Dosya | İçerik |
|---|---|
| `sunum.pptx` | 16 slayt, konuşma notlarıyla |
| `konusma-metni.md` | Her slayt için konuşma metni ve doğru anlatım notları |
| `demo_yedek.mp4` | Sunum modunun ekran kaydı (yerel sunucudan, başsız tarayıcıyla) |
