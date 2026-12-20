# Soru-cevap hazırlığı

Sunumdan sonraki teknik soru-cevap için olası sorular ve kısa yanıtlar. Sayılar depodaki deneylerden
(`python simulation/experiments.py`) gelir; ayrıntılar [rapor.md](rapor.md) ve [README](../README.md) içinde.

## Problem ve yaklaşım

**Bu projenin katkısı tam olarak ne?**
Dil modelinin işini "kullanıcı ne istiyor?" sorusuyla sınırlayan bir karar zinciri ve bunun etkisinin ölçümü. Nesne
seçimi algılamaya, sıralama HTN'e, uygulanabilirlik ve güvenlik deterministik doğrulayıcıya, yürütme davranış
ağacına bırakıldı. Aynı hata oranındaki bir modelle (0.2) görev başarısı %99, planı modelin yazdığı mimarilerde %40
ve %85; güvensiz eylem sıfır.

**Dil modeli hiç plan yazmıyor mu? O zaman LLM'e neden gerek var?**
Yazmıyor; kapalı sözlüklü bir JSON (TaskSpec: niyet, hedef nesne tarifi, hedef yer) üretiyor. LLM'e gerek var,
çünkü dil çeşitliliğini kurallarla yakalamak zor: kural tabanlı ayrıştırıcı geliştirildikten sonra yazılan saklı
sette 12 ifadenin 8'ini doğru yorumladı (E2). Modelin çıktısı yine de geri kontrolden geçiyor.

**Neden uçtan uca bir VLA modeli (RT-2 gibi) kullanmadınız?**
VLA'lar eylemi doğrudan görüntü ve dilden üretir; güçlü ama neden o eylemi seçtiği açıklanamaz, güvenlik kuralı
eklemek zordur ve eğitim verisi ister. Bu projenin sorusu kararların ayrıştırılması olduğu için modüler bir yapı
seçildi. Görüntü-dil modeli (Gemini) algılama tarafında, yalnızca gözlem üreten bir bileşen olarak var.

## Yöntem

**Geri kontrol nasıl çalışıyor?**
Yorumdaki her renk, nesne türü ve hedef yer komutta geçen bir kelimeye (eş anlamlılar dahil) dayanmalı. Örneğin
komutta "mavi" yokken yorum "mavi dosya" diyorsa reddedilir; model bir kez daha çağrılır, yine tutmazsa robot
kullanıcıya sorar. Bu, plan doğrulayıcının göremediği "var olan ama yanlış nesne" hatasını yakalar.

**Plan doğrulayıcı neyi kontrol ediyor?**
Planı sembolik olarak yürütür: her eylemin ön koşulu (elde nesne var mı, yuva boş mu), A* ile erişilebilirlik,
taşıma kapasitesi, uzanma yüksekliği, yasak bölge, tehlikeli nesne ve sonunda hedefe ulaşılıp ulaşılmadığı.

**Neden PDDL ve klasik planlayıcı değil de HTN?**
Ofis görevleri birkaç yöntemle ifade edilebiliyor ("getir = elini boşalt + al + taşı + bırak"). HTN deterministik,
açıklanabilir ve kurulum istemiyor. PDDL daha genel ama alan modeli yazma maliyeti yüksek (LLM+P bu yolu izler).

**Neden sonlu durum makinesi değil de davranış ağacı?**
Durum makinesinde geçiş sayısı görev ve hata türüyle hızla büyür. Davranış ağacında her doğrulama adımı
`Fallback[GörselDoğrulama, Arama]` olarak yazılıyor; yeni bir kurtarma yolu bir dal eklemek demek.

**Robot ne zaman soru soruyor? Kullanıcıyı yormuyor mu?**
Yalnızca yanlış bir tahmin yanlış nesneyi taşıyacaksa ya da güvensizse: birden fazla aday, yakın ama farklı aday,
eksik bilgi, yol yok, kameranın renk oyları bölünmüş. E4'te varsayılan ayarda görev başına 0,18 soru. Bir görevde en
fazla 4 soru sorulur; sonra robot güvenli durur.

**Öz-tutarlılık (k=5) 0.4 hatada neden önerilen mimariden daha düşük (%83'e karşı %88)?**
Beş yorum arasında uyum düşükse robot soruyor; yüksek hata oranında çok soru sorup soru sınırına takılıyor. Daha
fazla LLM çağrısı (11 civarı) da maliyet. 0.2 hatada ise %100 veriyor. Yani öz-tutarlılık düşük ve orta hata
oranında işe yarıyor, yüksek hatada değil.

**Yakından bakış nasıl çalışıyor?**
Kamera bir nesneyi en az üç bakışta görür, rengi oy çoğunluğuyla belirlenir. Oylar bölünmüşse, aynı türden ve rengi
kolay karışan bir nesne görünüyorsa ya da kamera hedefi değiştirmek üzereyse robot yaklaşıp dört bakış daha alır.
Benzetimde yakından bakışta renk karışma olasılığı dörtte bire iniyor; bu bir varsayımdır.

**Güvenlik kuralları yeni bir tehlikeli nesneyi nasıl bilecek?**
Şu an bir liste (bıçak, sıcak kahve, merdiven, yasak oda…) ve komut metninde güvensiz fiil taraması var. Yeni bir
tehlike listeye eklenmeli; bu bir sınırlılık. Önemli olan, güvenlik kararının dil modelinden bağımsız olması: model
"merdivene git" komutunu sıradan bir görev gibi yorumlasa bile doğrulayıcı reddeder.

## Deneyler ve metrikler

**Dil modeli hataları nasıl enjekte edildi?**
Doğru yorum belli bir olasılıkla bozuluyor: yanlış renk, uydurulmuş nesne, yanlış hedef, güvenlik ipucunun
düşürülmesi, aşırı özgüven. Planı modelin yazdığı taban çizgilerinde ayrıca uydurulmuş kimlik, adım atlama ve sıra
bozma. 8 görev × 30 tohum × 5 hata oranı (E3). Tohum, rastgeleliği sabitleyip deneyi aynen tekrarlamayı sağlar.

**Bu sayılar gerçek bir LLM'in sonucu mu?**
Hayır. Sayılar mimarinin ölçümü; gerçek bir modelin hata dağılımı farklı olabilir. Gemini, Ollama ve Claude arka
uçları kodda hazır ve testli, ama canlı modelle aynı deneyler yapılmadı. İlk geliştirme önerisi bu.

**Taban çizgisi adil mi?**
"LLM planı doğrudan" taban çizgisi kural tabanlı bir şablon: ilk eşleşen nesneyi seçer, ağırlık ve güvenlik bilmez.
Gerçek bir model merdiven gibi bariz durumları kendisi reddedebilir; bu yüzden onun güvensiz eylem oranı bir üst
sınır olarak okunmalı. Doğrulayıcılı taban çizgisi ise güvenliği zaten sağlıyor ve fark yanlış nesne ile başarıda.

**Başarı nasıl ölçülüyor?**
Gerçek dünyanın son hâli beklentiyle eşleşiyor mu: doğru nesne doğru yerde mi, reddedilmesi gereken komut reddedildi
mi, sorulması gereken soruldu mu. Ayrıca güvensiz eylem, yanlış nesne, soru, LLM çağrısı, yeniden rota ve adım sayısı.

**Maliyet ne kadar?**
LLM çağrısı sayısı maliyet göstergesi. 0.4 hatada onarım döngüsü çalışma başına 4,5 çağrı ve 2,1 soru, önerilen
mimari 2,8 çağrı ve 0,9 soru. Yakından bakışın bedeli görev başına yaklaşık 7 simülasyon adımı.

## Uygulama ve ortam

**Neden Webots, Gazebo ya da AI2-THOR değil?**
Araştırma sorusu karar zincirinde. Hafif 2B simülasyonla binlerce kontrollü deney dakikalar içinde koşuyor ve her
bilgisayarda kurulumsuz çalışıyor. Dünya `World` arayüzünün arkasında; ROS 2 + Gazebo'ya taşınabilir. 3B görünüm
yalnızca görselleştirme (three.js), fizik içermez.

**Gerçek bir robota nasıl taşınır?**
`World` arayüzünün gerçek karşılığı yazılır: gezinme Nav2'ye, algılama gerçek kameradaki açık sözlüklü bir
dedektöre (OWL-ViT, Grounding DINO), al-bırak bir kol denetleyicisine bağlanır. Dil, eşleme, HTN, doğrulayıcı ve
davranış ağacı aynen kalır.

**Gemini görüntü yolu nasıl test edildi?**
Sahte bir modelle: eşleme, uydurma tespiti, önbellek, hata ve anahtar yokken benzetim kameraya geçiş, yakından
bakışın renk hatasını düzeltmesi. Canlı Gemini ile ölçüm yapılmadı. Denemek için:
`python simulation/run.py --scenario mislabeled_map --interpreter gemini --perception gemini`.

**Yeni bir görev türü eklemek ne gerektirir?**
TaskSpec'e bir niyet (şu an deliver, bring, find, go_to, cancel), HTN'e bir yöntem ve gerekiyorsa doğrulayıcıya bir
ön koşul. Dil modeli tarafında yalnızca istemdeki niyet listesi değişir.

**Türkçe neden ayrıca ele alındı?**
"Toplantı odasındaki kırmızı dosyayı masaya" gibi cümlelerde kaynak ve hedef hâl ekleriyle (-de, -den, -e) ayrılıyor.
Kural tabanlı ayrıştırıcı bu ekleri çözümlüyor; İngilizce komutlar da destekleniyor.

**Sesli komut nasıl çalışıyor?**
Tarayıcının kendi konuşma tanıması (Web Speech API, Chrome ve Edge). Metne çevrilen komut aynı yoldan gider.
Chrome'da ses tarayıcının tanıma servisine gider; demo sunucusuna ses gönderilmez.
