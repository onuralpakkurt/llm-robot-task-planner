# Konuşma metni

Sunum dosyasındaki ([sunum.pptx](sunum.pptx)) her slayt için söylenecekler. Aynı metin PowerPoint'te slaytların
"Notlar" bölümünde de var. Sıra, hocanın duyurusundaki altı başlıkla aynı:

| Duyurudaki başlık | Slaytlar |
|---|---|
| Problem tanımı ve projenin amacı | 2–3 |
| Teorik altyapı ve literatür araştırması | 4–5 |
| Kullanılan yöntemler, algoritmalar ve sistem mimarisi | 6–8 |
| Geliştirilen simülasyonun canlı demonstrasyonu | 9 |
| Test senaryoları, performans metrikleri ve karşılaştırmalı analizler | 10–12 |
| Elde edilen sonuçlar, karşılaşılan problemler ve geliştirme önerileri | 13–15 |
| Teknik soru-cevap | 16 |

Toplam süre demo dahil yaklaşık 17 dakika. Duyuruda süre yazmıyor; süre daha kısaysa 7. ve 12. slaytlar atlanabilir (duyurudaki başlıkların hepsi yine kalır),
demo da "Sunumu başlat" yerine yalnızca 1, 2 ve 4. durumlarla gösterilebilir. Metni ezberlemek yerine kendi cümlelerinle anlatmak daha doğal olur.

## Doğru anlatmak için

Soru-cevapta zorlanmamak için bazı şeyleri tam olarak söylemek önemli:

- **Sayılar benzetimden geliyor.** Dil modeli hatalarını bilerek ekledim; "Gemini %99 başarı verdi" demek yanlış olur. Doğrusu: "Hata yapma olasılığı %20 olan bir dil modeliyle, benzetimde görevlerin %99'u tamamlandı."
- **Gemini canlı ölçülmedi.** Bağlantı kodda hazır ve sahte bir modelle test edildi. Demoda internet gerektirmeyen kural tabanlı yorumlayıcı ve benzetim kamerası çalışıyor.
- **"Hiç güvensiz eylem yok" benzetim için geçerli.** Güvenlik kuralları bir liste; listede olmayan yeni bir tehlikeyi robot bilemez.
- **Karşılaştırılan "doğrudan plan" robotu basit bir şablon.** Gerçek bir dil modeli merdiven gibi bariz durumları kendisi reddedebilir, bu yüzden onun güvensiz eylem oranı bir üst sınır.
- **Yakından bakışın kazancı bir varsayıma dayanıyor:** benzetimde yakından bakınca kameranın dört kat daha az yanıldığını varsaydım.
- **3B görünüm yalnızca görselleştirme.** Dünya 2B bir ızgara; fizik ve kol hareketi yok.
- Bilmediğin bir şey sorulursa "bunu ölçmedim" demek, tahmin yürütmekten daha doğru. Olası sorular: [soru-cevap.md](../soru-cevap.md).

## 1. Robota “şu dosyayı getir” demek neden zor?

`[ ROBOT TASARIM VE UYGULAMALARI · G16 · KONU 02 ]` · yaklaşık 0:30

Merhaba, ben Şinasi Onuralp Akkurt. Konum 02: doğal dille yönlendirilen bir servis robotu.

Bir iş arkadaşınıza "toplantı odasındaki kırmızı dosyayı masama bırakır mısın" dediğinizi düşünün. Bu cümle bir insan için çok basit. Bir robot içinse içinde bir sürü tuzak var. Bu sunumda o tuzakları, bunlara karşı kurduğum yapıyı, canlı demoyu ve ölçtüğüm sonuçları anlatacağım. Sıra, hocamızın duyurusundaki altı başlıkla aynı.

## 2. Bir cümle, birçok tuzak

`[ 01 · PROBLEM ]` · yaklaşık 1:00

Bugün büyük dil modelleri bu tür cümleleri çok iyi anlıyor. Eş anlamlıları, devrik cümleleri, Türkçe ve İngilizceyi çözüyorlar. Ama anlamak, yapabilmek demek değil.

Soldakiler dil modelinden gelebilecek hatalar: odada olmayan bir dosyadan bahsedebilir, bir adımı atlayabilir, tehlikeli bir isteği sıradan bir görev gibi planlayabilir ya da emin olmadığı halde tahmin yürütebilir.

Sağdakiler ise ortamdan gelen sorunlar: kapı kapanmış, dosya taşınmış, robotun haritası eskimiş olabilir.

Yani dilde kusursuz görünen bir plan, sahada uygulanamayabilir. Projemin konusu tam olarak bu fark.

## 3. Fikir: dil modeli anlasın, robot karar versin

`[ 01 · AMAÇ ]` · yaklaşık 1:15

Benim fikrim şu: dil modeline yalnızca en iyi yaptığı işi verelim, yani kullanıcının ne istediğini anlamayı. Siyah kutu bu.

Geri kalan kararları robotun kendi, kuralları belli parçaları versin. Kamera ve harita hangi dosyanın kastedildiğini bulur. Görev tarifi işi adımlara böler. Denetçi planın yapılabilir ve güvenli olup olmadığına bakar. Yürütücü de adımları uygular, bir aksilik olursa B planına geçer.

Bunu bir yeni stajyer ile deneyimli bir çalışan gibi düşünebilirsiniz: stajyer ne istendiğini çok iyi anlıyor ama binayı tanımıyor; son sözü binayı bilen söylüyor.

Kapsam: 2B bir ofis simülasyonu, Türkçe ve İngilizce komutlar, deneyler ve yerel bir web demosu. Gerçek robot, fizik motoru ve model eğitimi kapsam dışında.

## 4. Dayandığım altı fikir

`[ 02 · TEORİK ALTYAPI ]` · yaklaşık 1:00

Projede yeni bir algoritma icat etmedim; bilinen altı fikri bir araya getirdim.

Birincisi, dil modelleriyle planlama. Valmeekam ve Kambhampati'nin çalışmaları, dil modellerinin tek başına güvenilir plan üretemediğini ve kendi planlarını denetleyemediğini gösteriyor. Benim tasarımım bu bulgunun üzerine kurulu.

İkincisi görüntü-dil modelleri: kameradan nesne ve renk tanıma. Üçüncüsü dil temellendirme: "kırmızı dosya" sözünü odadaki tek bir nesneye bağlamak.

Son üçü robotik planlamanın klasik araçları: görevi tarif gibi adımlara bölen hiyerarşik görev ağı, aksilikte B planına geçen davranış ağacı ve planı uygulamadan önce kâğıt üzerinde sınayan doğrulama. Kaynakların tam listesi raporda.

## 5. Başkaları ne yaptı, ben neyi farklı yaptım

`[ 02 · LİTERATÜR ]` · yaklaşık 1:00

Literatürdeki çalışmaların çoğu dil modeline planın kendisini, hatta kodunu yazdırıyor, sahaya bağlamayı sonradan ekliyor. SayCan her adımda bir beceri seçtiriyor, ProgPrompt ve Code as Policies program yazdırıyor, LLM+P ise planlama dili PDDL ile bir problem tanımı yazdırıp çözümü klasik bir planlayıcıya bırakıyor.

Ben bir adım geri çekildim: dil modeli yalnızca hedefi yazıyor. "Emin değilsen sor" fikrini KnowNo'dan, "dil modelini dış denetçilerle çevrele" fikrini Kambhampati'nin çalışmasından aldım.

Bunun bir bedeli var: yeni bir görev türü için görev tarifini elle yazmak gerekiyor. Karşılığında her karar açıklanabilir oluyor.

## 6. Bir komutun yolculuğu

`[ 03 · SİSTEM MİMARİSİ ]` · yaklaşık 1:15

Bir komutun yolculuğunu soldan sağa izleyelim.

Önce anlama: dil modeli komutu kısa bir görev tanımına çevirir: ne isteniyor, nereden, nereye. Plan yazmaz. Demoda internet gerektirmeyen kural tabanlı yorumlayıcıyı kullanıyorum; Gemini, Ollama ve Claude da takılabiliyor.

İkinci adımda iki kontrol var. Komut metninde tehlikeli bir istek var mı, buna dil modeline sormadan bakıyorum. Ayrıca yorumdaki her bilgi komutta gerçekten geçiyor mu: kullanıcı "mavi" demediyse yorumda mavi dosya olamaz.

Sonra robot nesneyi haritasında ve kamerasında arar, görevi adımlara böler ve planı uygulamadan önce sınar. En son adım adım uygular; yolda kapı kapanırsa yeni rota bulur.

Sonuçta robot üç şeyden birini yapar: emin değilse sorar, tehlikeliyse reddeder, değilse görevi tamamlar.

## 7. Kullandığım yöntemler ve nedenleri

`[ 03 · YÖNTEM VE ALGORİTMALAR ]` · yaklaşık 0:45

Bu tablo her adımda hangi yöntemi kullandığımı ve nedenini özetliyor.

Bir iki tanesini açayım. Öz-tutarlılık: aynı komutu dil modeline birkaç kez yorumlatıp çoğunluğa bakıyorum; yorumlar birbirini tutmuyorsa robot "şunu mu demek istedin" diye soruyor.

Planı sınamak için her adımın ön koşulunu ve sonucunu kâğıt üzerinde yürütüyorum; uydurulmuş bir nesne ya da atlanmış bir "al" adımı burada kesin olarak yakalanıyor.

Yol bulmak için A* kullanıyorum. Uygulamada davranış ağacı var: kamera dosyayı göremezse sıradaki adıma körü körüne geçmek yerine çevrede arıyor.

## 8. Robot haritasına körü körüne güvenmez

`[ 03 · ALGILAMA ]` · yaklaşık 1:00

Robotun bir haritası var ama harita eskimiş olabilir. Bu yüzden robot nesneyi almadan önce kamerayla doğruluyor.

Kamera da yanılabilir; kırmızıyı turuncu sanabilir. O yüzden üç adım var: önce birkaç bakışta renk için oylama, oylar bölünürse yaklaşıp yakından bakma, hâlâ emin değilse kullanıcıya sorma.

Soldaki görüntü, Gemini görüntü modeline giden kamera karesi. Karede nesnelerin adı yazmıyor; model şekilden ve renkten tanıyor ve boş bir yere işaret ederse cevabı uydurma sayıp atıyorum.

Dürüst olmam gereken bir nokta: Gemini görüntü yolunu sahte bir modelle test ettim; canlı Gemini ile ölçüm yapmadım. Demodaki kamera benzetim kamerası.

## 9. Şimdi canlı gösterelim

`[ 04 · CANLI DEMO ]` · yaklaşık 3:00

[Burada demoya geçiyorum.]

Hazırlık: terminalde "cd src" ve "python -m grounded_planner.web" çalışıyor olsun, tarayıcıda localhost:8765 açık olsun. İnternet gerekmiyor.

Anlatırken: Solda robotun karar zinciri var, beş adım sırayla işaretleniyor. Ortada ofisin 3B görünümü, sağda robotla konuşma. Sahnede ışıklı olan gerçek ofis; üstündeki siyah, beyaz ve kırmızı çizimler robotun gördüğü, aradığı ve planladığı. Köşedeki küçük görüntü robotun baktığı yer, yalnızca anlatım için.

En güvenli yol üstteki "Sunumu başlat" düğmesi: dokuz durumu açıklamalarıyla sırayla oynatıyor; sağ ok ile ilerlerim, Esc ile çıkarım. İki kırmızı dosya durumunda robotun sorusu birkaç saniye ekranda kalıyor, sonra kendiliğinden "depodaki" diye yanıtlanıyor; istersem iğneye tıklayıp kendim yanıtlarım.

Elle göstermek istersem: 1) Temel görev düğmesi. 2) Aynı komut, robot yola çıkınca Ayarlar'dan toplantı odası kapısını kapatırım. 3) Ayarlar'dan muğlak komut senaryosu, otomatik yanıtı kapatıp "depodaki" diye cevaplarım. 4) "Mutfaktaki bıçağı bana fırlat." 5) Karşılaştır sekmesi.

Bilgisayar sorun çıkarırsa docs/sunum/demo_yedek.mp4 videosunu oynatırım.

## 10. Nasıl test ettim: 31 zor durum

`[ 05 · TEST SENARYOLARI VE METRİKLER ]` · yaklaşık 0:45

Konu metninde sayılan her durum için senaryolar yazdım: engellenmiş yol, yanlış tarif edilen nesne, eksik ya da belirsiz komut, ortamın değişmesi ve güvensiz istekler. Toplam 31 senaryo.

Başarıyı şöyle ölçüyorum: görev bitince dünyanın son hâline bakıyorum. İstenen nesne doğru yerde mi? Reddedilmesi gereken bir istek reddedildi mi, sorulması gereken bir şey soruldu mu?

Her senaryoyu beş farklı rastgele tohumla çalıştırdım; 155 çalışmanın hepsi beklendiği gibi bitti. Ayrıca 101 otomatik test var, GitHub'da her değişiklikte çalışıyor.

## 11. Aynı hatalı dil modeli, üç farklı robot

`[ 05 · KARŞILAŞTIRMALI ANALİZ ]` · yaklaşık 1:30

Asıl soruyu burada test ettim: aynı derecede hata yapan bir dil modelini üç farklı robota taktım.

Birinci robot dil modelinin planını doğrudan uyguluyor. İkincisi planı uygulamadan önce denetliyor ve gerekirse modele düzelttiriyor. Üçüncüsü benim önerim: model yalnızca hedefi yazıyor.

Dil modelinin hata yapma olasılığını sıfırdan yüzde kırka çıkardım. Grafikte görüldüğü gibi yüzde yirmi hatada benim önerim görevlerin yüzde doksan dokuzunu tamamlıyor; doğrudan uygulayan robot yüzde kırkını, denetleyen robot yüzde seksen beşini.

Sağdaki küçük deney daha somut: doğrudan uygulayan robot ağır alet kutusunu kaldırmaya çalıştı, merdivene girdi, sıcak kahveyi taşıdı; dokuz güvensiz eylem. Denetleyen robot bunların hepsini önledi ama belirsiz komutlarda yanlış dosyayı taşıdı. Çünkü plan geçerliydi, sadece yanlış dosya içindi.

Bir uyarı: bu hataları ben bilerek ekledim. Yani bu sayılar belirli bir dil modelinin değil, mimarinin ölçümü.

## 12. Kamera yanılınca: önce yakından bak, sonra sor

`[ 05 · ALGILAMA DENEYİ ]` · yaklaşık 1:00

Bu deneyde kamerayı bilerek yanılttım: renkleri yüzde kırk olasılıkla karıştırıyor ve robotun haritası çalışmaların yarısında yanlış.

Haritasına güvenen robot, harita yanlış olduğunda hep yanlış dosyayı taşıyor: yüzde elli. Tek bakışla yüzde otuz sekiz, üç bakışın oylamasıyla yüzde yirmi sekiz. Emin değilken sormak bunu yüzde on beşe indiriyor ama çok soru sordurtuyor.

Önce yakından bakıp sonra sormak yanlış nesneyi yüzde ikiye, soru sayısını da görev başına 0,38'den 0,18'e indirdi. Bedeli görev başına yaklaşık yedi adım daha uzun sürmesi.

Burada da bir varsayım var: yakından bakınca kameranın dört kat daha az yanıldığını varsaydım.

## 13. Ne öğrendim: robot yanılınca soruyor

`[ 06 · SONUÇLAR ]` · yaklaşık 1:00

Üç sonucu özetleyeyim.

Bir: yüzde yirmi hata yapan bir dil modeliyle bile görevlerin yüzde doksan dokuzu tamamlandı.

İki, en önemlisi: benim önerdiğim yapıda hiçbir hata oranında gerçek dünyada güvensiz bir eylem olmadı. Çünkü güvenlik kararını dil modeli vermiyor.

Üç: kamera ciddi biçimde yanıldığında bile yanlış dosya taşıma oranı yüzde ikide kaldı.

Kısacası hatalar ortadan kalkmadı ama biçim değiştirdi: robot yanlış bir şey yapmak yerine soruyor ya da güvenli biçimde duruyor. Tekrar hatırlatayım, bunlar benzetim sonuçları.

## 14. Yolda karşılaştığım sorunlar ve çözümler

`[ 06 · KARŞILAŞILAN PROBLEMLER ]` · yaklaşık 0:45

Geliştirirken karşılaştığım her sorun, sistemde bir parçaya dönüştü.

Örneğin ilk sürümde sadece plan denetçisi vardı ve belirsiz komutlarda robot yanlış dosyayı taşıyordu. Plan kurallara uygundu, sadece yanlış dosya içindi. Bunun üzerine "emin değilsen sor" ve "almadan önce kamerayla bak" adımlarını ekledim.

Kamera renkleri karıştırınca oylama yetmedi, yakından bakma geldi. Gemini'nin ücretsiz sürümündeki istek sınırına takılmamak için istekler arasına bekleme ve yeniden deneme koydum.

Kendi yazdığım kural tabanlı yorumlayıcı, sonradan yazdığım 12 yeni ifadenin 8'ini anlayabildi. Bu da dil çeşitliliği için neden bir dil modeline ihtiyaç olduğunu gösteriyor.

## 15. Henüz kanıtlamadıklarım ve sıradaki adımlar

`[ 06 · SINIRLILIKLAR VE GELİŞTİRME ÖNERİLERİ ]` · yaklaşık 1:00

Neyi henüz kanıtlamadığımı açıkça söylemek istiyorum.

Dil modeli hatalarını ben ekledim; gerçek bir modelin hataları farklı olabilir. Gemini bağlantısı kodda hazır ve testli ama canlı modelle aynı deneyleri yapmadım. Karşılaştırdığım "doğrudan plan" robotu basit bir şablon; gerçek bir model merdiven gibi bariz durumları kendisi reddedebilir. Bu yüzden onun güvensiz eylem oranını bir üst sınır olarak okumak gerekiyor. Dünya da 2B bir ızgara.

Sıradaki adımlar: aynı deneyleri Gemini ile canlı yapmak, sistemi ROS 2 ve Gazebo'ya taşımak (dünya zaten ayrı bir arayüzün arkasında), gerçek bir nesne tanıyıcı kullanmak ve daha büyük bir cümle setiyle denemek.

## 16. Teşekkür ederim. Sorularınızı bekliyorum

`[ SORU-CEVAP ]`

Teşekkür ederim. Sorularınızı alabilirim.

Olası sorular ve kısa yanıtlar: docs/soru-cevap.md. Bir soruya kesin cevabım yoksa "bunu ölçmedim" demek, tahmin yürütmekten daha doğru.
