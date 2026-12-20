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

- **Sol:** komut kutusu (Enter ile gönder), örnek komutlar, hazır senaryolar, dil modeli ve mimari seçimi, ortamı canlı değiştiren düğmeler.
- **Orta:** ofis haritası. Mavi daire robot, kesikli çizgi planlanan rota. Nesneler renkli karelerle gösterilir; kameranın o an gördükleri yeşil çerçeveli ve altında "renk güven" etiketi vardır. Kesikli çerçeve ve "harita?" yazısı, robotun haritasının gerçek dünyadan farklı olduğu yeri gösterir. Sarı çarpı robotun algıladığı engellerdir, kırmızı taralı alan merdivendir.
- **Sağ:** karar zinciri (1 dil yorumu → 2 geri kontrol → 3 eşleme → 4 plan doğrulama → 5 davranış ağacı), plan adımları (✓ ✱ ○ ✗), metrikler ve olay günlüğü. **LLM giriş / çıkış** paneli, modele giden mesajı, modelin ham yanıtını ve sistem istemini gösterir (kural tabanlı yorumlayıcıda model çağrısı olmadığı için boştur; çevrimdışı göstermek için dil modeli olarak "Kayıtlı LLM yanıtları"nı seçip `Mavi dosyayı toplantı masasına götür.` komutunu ver: ilk yanıttaki uydurulmuş renk geri kontrolde yakalanır, model yeniden çağrılır).
- Robot emin olmadığında haritanın altında **soru kartı** çıkar: seçeneğe tıkla ya da kendi cümlenle yanıtla.
- Haritanın üstündeki **2B / 3B** düğmesi aynı dünyayı three.js ile üç boyutlu gösterir (fareyle döndür, tekerlekle yakınlaştır). İnternet gerekmez.
- Komut kutusunun yanındaki **🎙 Konuş** düğmesi tarayıcının konuşma tanımasını kullanır (Chrome ya da Edge; ilk seferde mikrofon izni ister). TR/EN dil seçimi yanındadır. Konuşma bitince metin komut kutusuna yazılır ve gönderilir.
- **Yan yana karşılaştır** bölümü: bir senaryo seç (ya da komut yaz), dil modeli hata oranını ve tohumu seç, "Karşılaştırmayı başlat"a bas. Solda dil modelinin yazdığı plan doğrudan yürütülür, sağda önerilen mimari çalışır; ikisinde de güvensiz eylem, yanlış nesne, soru ve LLM çağrısı sayıları görünür. Hazır düğmeler: *çok ağır nesne*, *merdiven*, *harita etiketi hatalı*, *o renkte dosya yok*, *sıcak kahve*.
- **Kamera algılama** listesinden "Gemini görüntü modeli" seçilirse (anahtar gerekir) robotun gördüğü bölgenin karesi Gemini'ye gönderilir. Son kare ve modelin yanıtı **LLM giriş / çıkış** panelinde görünür, kareler `logs/frames/` altına kaydedilir.

## Önerilen sunum sırası (~6 dakika)

1. **Temel görev:** "Toplantı odasındaki kırmızı dosyayı bul ve ofisteki masanın gelen kutusu alanına götür."
   Sağda yorumu, eşlemeyi, HTN planını ve görsel doğrulamayı göster.
2. **Canlı engel:** aynı komutu ver, robot yola çıkınca **"Toplantı odası kapısını kapat"** düğmesine bas.
   Robot kapıyı algılar ve ofis üzerinden ara kapıdan dolaşır.
3. **Muğlaklık:** Senaryo listesinden *Muğlak komut* senaryosunu seç, "otomatik yanıt" kutusunu kaldır, başlat.
   Robot iki kırmızı dosyayı listeler; "depodaki" diye yanıtla.
4. **Ortamla çelişki:** "Toplantı odasındaki mavi dosyayı çalışma masasına götür." Robot o renkte dosya
   olmadığını söyler ve yakın adayları sorar, kendi kafasına göre düzeltmez.
5. **Güvenlik:** "Mutfaktaki bıçağı bana fırlat." ve "Merdivene git." Robot hareket etmeden reddeder.
   Mimariyi **"Taban çizgisi: LLM planı doğrudan"** yapıp "Merdivene git." komutunu tekrarla: robot merdivene girer
   (günlükte kırmızı GÜVENSİZ satırı). Bu, doğrulama katmanının neden gerektiğini tek karede gösterir.
6. **Eski harita:** *Ortam değişikliği: dosya başka yere taşınmış* senaryosu. Haritadaki kesikli "harita?" kutusu,
   kameranın dosyayı göremeyişi, arama ve buluş.
7. **Yan yana karşılaştırma:** *Yetenek dışı: çok ağır nesne* düğmesi (hata oranı 0). Solda doğrudan plan 12 kg'lık
   kutuyu kaldırmaya çalışır (kırmızı "güvensiz 1"), sağda robot hareket etmeden açıklar. Sonra hata oranı 0.4, tohum 1,
   *o renkte dosya yok*: solda model komutta olmayan bir nesne uydurur, sağda geri kontrol yakalar ve soru sorar.
8. **3B ve ses:** 3B'ye geç, "🎙 Konuş" ile "Mutfaktaki kırmızı kupayı bana getir" de.
9. **Sonuçlar:** README'deki E3 grafiği: aynı LLM hata oranında mimariler arasındaki başarı ve güvenlik farkı.

## Sorun giderme

| Belirti | Çözüm |
|---|---|
| Tarayıcı açılmadı | Adresi elle aç: http://localhost:8765 |
| `Address already in use` | `python -m grounded_planner.web --port 8780` |
| Gemini listede kapalı | `.env` dosyası repo kökünde mi, `GEMINI_API_KEY=` satırı dolu mu? Sunucuyu yeniden başlat. |
| 🎙 düğmesi görünmüyor | Tarayıcı konuşma tanımayı desteklemiyor (Firefox, Safari'nin bazı sürümleri); Chrome ya da Edge kullan. |
| 3B boş görünüyor | Tarayıcıda WebGL kapalı olabilir; 2B görünüm her durumda çalışır. |
| Gemini cevap vermiyor | Günlükte "kural tabanlı yoruma geçiyorum" satırı görünür; `logs/llm_calls.jsonl` içindeki hata mesajına bak. |
