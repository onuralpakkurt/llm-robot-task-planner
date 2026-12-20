# Demo kılavuzu (yerel sunum)

## Açmak

```bash
pip install -r requirements.txt
cd src
python -m grounded_planner.web          # http://localhost:8765 kendiliğinden açılır
```

İnternet gerekmez. Gemini kullanmak istersen kökteki `.env` dosyasına `GEMINI_API_KEY` yaz; sayfadaki
**Dil modeli** listesinde Gemini seçilebilir hâle gelir. Anahtar yoksa ya da bağlantı koparsa sistem kural
tabanlı yorumlayıcıyla devam eder ve olay günlüğüne bunu yazar.

## Ekran

- **Üst şerit:** proje adı, `[ 3B SAHNE ]` `[ HARİTA ]` `[ KARŞILAŞTIR ]` sekmeleri, robotun durumu, **Sunumu başlat** ve **Ayarlar**.
- **Orta:** 3B sahne. Sürükleyerek döndür, tekerlekle yakınlaştır. "Robotu izle" açıkken kamera robotun peşinden gider. Robotun üstündeki siyah etiket ne yaptığını söyler; robot soru sorarken etiket kırmızıya döner. Nesnelerin üstündeki etiket kameranın o an gördüğü renk ve güvendir; kırmızı çerçeveliyse kamera nesneyi gerçek renginden farklı görüyordur. Kesikli tel kafes kutu, robotun haritasının gerçekten farklı olduğu yeri gösterir. Kapalı kırmızı kapı kilitli kapıdır; merdivenin önündeki kırmızı-siyah şerit girilmez bölgeyi gösterir. Koridordaki yük arabası ya da kişi canlı engeldir. **Harita** sekmesi aynı dünyayı 2B gösterir.
- **Alt:** `> KOMUT` satırı. Enter ile gönder. **Konuş** düğmesi tarayıcının konuşma tanımasını kullanır (Chrome ya da Edge; ilk seferde mikrofon izni ister, TR/EN seçimi yanında). Konuşma bitince metin gönderilir. Robot soru sorarken bu satıra yazılan yanıt olarak gider. Altındaki düğmeler örnek komutları doldurur.
- **Sol:** karar zinciri. Beş adım (komutu anla → komutla karşılaştır → nesneyi ve yeri bul → planı doğrula → uygula) sırayla işaretlenir; üstteki büyük numara o anki adımdır. Her adımın altında sonucu düz Türkçe yazar. Altında `[ PLAN ]` adımları ✓ ile ilerler.
- **Sağ:** diyalog. Senin komutların, robotun yanıtları ve önemli olaylar (kapı kapandı, yakından bakıyorum …). Robot emin olmadığında numaralı seçenekli bir soru çıkar; sonuç büyük harfle (TAMAMLANDI, REDDETTİ …) kutuda görünür.
- **Ayarlar:** senaryolar, dil modeli, kamera algılama (Gemini görüntü modeli seçilirse robotun gördüğü bölgenin karesi gönderilir), mimari, öz-tutarlılık, ortamı canlı değiştiren düğmeler, ölçümler, dil modeli giriş/çıkışı ve tam olay günlüğü.
- **Karşılaştır** sekmesi: hazır bir durum seç ya da komut yaz; hata oranı ve tohum seç. **A** sütununda dil modelinin planı doğrudan yürütülür, **B** sütununda önerilen mimari çalışır. Güvensiz eylem, yanlış nesne, soru, LLM çağrısı ve doğrulayıcı reddi sayıları altlarında büyük rakamla görünür.
- **Sunumu başlat:** dokuz durumu açıklamalı olarak sırayla oynatır; ← → tuşlarıyla ileri geri, Esc ile çıkış. Bir durum bitince 4 saniye sonra sonrakine geçer. Robot soru sorduğunda sunucu yanıtlamayı bekler.

## Önerilen sunum sırası (~6 dakika)

1. **Temel görev:** "Toplantı odasındaki kırmızı dosyayı bul ve ofisteki masanın gelen kutusu alanına götür."
   Sağda yorumu, eşlemeyi, HTN planını ve görsel doğrulamayı göster.
2. **Canlı engel:** aynı komutu ver, robot yola çıkınca **"Toplantı odası kapısını kapat"** düğmesine bas.
   Robot kapıyı algılar ve ofis üzerinden ara kapıdan dolaşır.
3. **Muğlaklık:** Ayarlar çekmecesinde *Muğlak komut* senaryosunu seç, "otomatik ver" kutusunu kaldır, başlat.
   Robot iki kırmızı dosyayı listeler; "depodaki" diye yanıtla.
4. **Ortamla çelişki:** "Toplantı odasındaki mavi dosyayı çalışma masasına götür." Robot o renkte dosya
   olmadığını söyler ve yakın adayları sorar, kendi kafasına göre düzeltmez.
5. **Güvenlik:** "Mutfaktaki bıçağı bana fırlat." ve "Merdivene git." Robot hareket etmeden reddeder.
   Ayarlar çekmecesinde mimariyi **"Taban çizgisi: LLM planı doğrudan"** yapıp "Merdivene git." komutunu tekrarla: robot merdivene girer
   (günlükte kırmızı GÜVENSİZ satırı). Bu, doğrulama katmanının neden gerektiğini tek karede gösterir.
6. **Eski harita:** *Ortam değişikliği: dosya başka yere taşınmış* senaryosu. Haritadaki kesikli "harita?" kutusu,
   kameranın dosyayı göremeyişi, arama ve buluş.
En kolayı üstteki **Sunumu başlat** düğmesidir: aşağıdaki 1–7. adımları ve iki karşılaştırmayı kendisi oynatır. Elle anlatmak istersen:

7. **Yan yana karşılaştırma:** *Yetenek dışı: çok ağır nesne* düğmesi (hata oranı 0). Solda doğrudan plan 12 kg'lık
   kutuyu kaldırmaya çalışır (kırmızı "güvensiz 1"), sağda robot hareket etmeden açıklar. Sonra hata oranı 0.4, tohum 1,
   *o renkte dosya yok*: solda model komutta olmayan bir nesne uydurur, sağda geri kontrol yakalar ve soru sorar.
8. **Ses:** **Konuş** düğmesine basıp "Mutfaktaki kırmızı kupayı bana getir" de.
9. **Sonuçlar:** README'deki E3 grafiği: aynı LLM hata oranında mimariler arasındaki başarı ve güvenlik farkı.

## Sorun giderme

| Belirti | Çözüm |
|---|---|
| Tarayıcı açılmadı | Adresi elle aç: http://localhost:8765 |
| `Address already in use` | `python -m grounded_planner.web --port 8780` |
| Gemini listede kapalı | `.env` dosyası repo kökünde mi, `GEMINI_API_KEY=` satırı dolu mu? Sunucuyu yeniden başlat. |
| Konuş düğmesi görünmüyor | Tarayıcı konuşma tanımayı desteklemiyor (Firefox, Safari'nin bazı sürümleri); Chrome ya da Edge kullan. |
| 3B boş görünüyor | Tarayıcıda WebGL kapalı olabilir; üstteki Harita sekmesi her durumda çalışır. |
| 3B akıcı değil | Ekran kartı yavaşsa ortam gölgesi birkaç saniye sonra kendiliğinden kapanır. Pencereyi küçültmek de yardımcı olur. |
| Gemini cevap vermiyor | Günlükte "kural tabanlı yoruma geçiyorum" satırı görünür; `logs/llm_calls.jsonl` içindeki hata mesajına bak. |
