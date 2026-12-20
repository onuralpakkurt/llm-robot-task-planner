# Teorik Rapor: Dil Modeli ile Yönlendirilen Servis Robotunda Görev Planlarının Sahaya Bağlanması

**Ders:** Robot Tasarım ve Uygulamaları (2026–2027) · **Grup:** G16 · **Konu:** 02 · VLM, VLA & LLM Integration
**Hazırlayan:** Şinasi Onuralp Akkurt

> Bu rapordaki tüm sayılar depodaki kodla üretilmiştir (`python simulation/experiments.py`). Dil modeli hataları
> kontrollü bir **hata enjeksiyonu** ile simüle edilmiştir; deney koşulları ve sınırlılıklar Bölüm 6 ve 9'da açıklanmıştır.

## 1. Problem

Bir servis robotuna *"Toplantı odasındaki kırmızı dosyayı bul, masadaki uygun alana götür, engel varsa başka rota
seç"* dendiğinde, bu cümle robotun gerçekleştirebileceği, sahadaki nesnelere ve yerlere bağlanmış bir eylem dizisine
dönüşmelidir. Büyük dil modelleri (LLM) bu dönüşümün dilsel kısmında güçlüdür: eş anlamlıları, devrik cümleleri,
farklı dilleri ve eksik ifadeleri anlamlandırırlar. Fakat **dilsel olarak makul bir plan fiziksel olarak uygulanabilir
olmayabilir**: modelin bilmediği bir kapı kapanmış, dosya taşınmış, nesne taşıma kapasitesini aşıyor ya da komutun
kendisi güvensiz olabilir. Konu metninin istediği gibi bu çalışmanın odağı **dilsel akıl yürütme ile sahada
doğrulanabilir robot eylemlerinin ayrımını** göstermektir.

## 2. Kavramsal arka plan

### 2.1 Büyük dil modelleri (LLM) ve görev planlama

LLM'ler çok büyük metin derlemleri üzerinde eğitilmiş olasılıksal dil modelleridir. Robotikte üç biçimde kullanılırlar:

1. **Doğrudan planlayıcı:** Model, komutu doğrudan robotun beceri çağrılarına çevirir. *Language Models as Zero-Shot
   Planners* (Huang vd., 2022) modelin ev görevlerini adımlara bölebildiğini, ama adımların çoğunun robotun yapabileceği
   eylemlere karşılık gelmediğini gösterdi. **SayCan** (Ahn vd., 2022) her adayı bir "yapılabilirlik" (affordance)
   değeriyle çarparak dil olasılığını robotun becerilerine bağladı. **Code as Policies** (Liang vd., 2023) ve
   **ProgPrompt** (Singh vd., 2023) planı program olarak ürettirdi.
2. **Kapalı çevrim akıl yürütücü:** **Inner Monologue** (Huang vd., 2022) başarı tespiti ve sahne açıklamalarını
   modele geri besleyerek planı yürütme sırasında güncelledi. **ReAct** (Yao vd., 2023) akıl yürütme ile eylemi
   iç içe geçirdi. Esnektir ama her adımda model çağırmak pahalıdır ve sonuç tekrarlanabilir değildir.
3. **Çevirmen:** Model yalnızca doğal dili biçimsel bir temsile çevirir; planı klasik bir planlayıcı üretir.
   **LLM+P** (Liu vd., 2023) komutu PDDL probleme çevirip optimal planlayıcıya verdi.

Planlama yeteneğine dair bulgular temkinlidir. Valmeekam vd. (2023) LLM'lerin klasik planlama alanlarında kendi
başlarına düşük oranda geçerli plan ürettiğini ve kendi planlarını güvenilir biçimde doğrulayamadığını gösterdi.
Kambhampati vd. (2024) bu yüzden **LLM-Modulo** çerçevesini önerir: LLM aday üretir, dış ve sağlam doğrulayıcılar
eleştirir, geri bildirim modele döner.

### 2.2 Görsel-dil modelleri (VLM) ve VLA

VLM'ler görüntü ile metni ortak bir uzayda temsil eder (CLIP; Radford vd., 2021). Açık sözlüklü dedektörler (OWL-ViT,
Minderer vd., 2022; Grounding DINO, Liu vd., 2023) "kırmızı dosya" gibi serbest metin sorgularıyla nesne bulur.
PaLM-E (Driess vd., 2023) ve RT-2 (Brohan vd., 2023) gibi **görme-dil-eylem (VLA)** modelleri algıdan doğrudan eyleme
uçtan uca öğrenir. Bu modeller güçlüdür ama büyük veri ve donanım ister, kararları açıklanması ve doğrulanması zordur.
Bu çalışmada VLM'in rolü **algılama katmanında**dır: nesnenin gerçekten orada ve istenen özellikte olup olmadığını
kanıtlamak. Deneylerde bu rol, hataları kontrollü olarak değiştirilebilen bir benzetim dedektörüyle temsil edildi.
Demoda isteğe bağlı olarak gerçek bir görüntü-dil modeli (Gemini) de kullanılabilir: robotun gördüğü bölgenin karesi
modele gönderilir, model yalnızca gözlem (tür, renk, yer, güven) döndürür (Bölüm 6.4).

### 2.3 Language grounding

Dilsel bir referansı ("toplantı odasındaki kırmızı dosya") dünyadaki belirli bir varlığa bağlama problemidir
(Tellex vd., 2011). Bağlamanın üç zor durumu vardır: **muğlaklık** (birden fazla aday), **yokluk** (hiç aday yok) ve
**yakın eşleşme** (bir koşul gevşetilirse aday var: "mavi" denmiş ama yalnızca kırmızı var). Yakın eşleşmede sistemin
kendiliğinden düzeltmesi tehlikelidir. Kullanıcı gerçekten başka bir şeyi kastetmiş olabilir.

### 2.4 Hiyerarşik Görev Ağları (HTN)

HTN planlamada (Erol vd., 1994; SHOP2, Nau vd., 2003) bileşik görevler, önceden yazılmış **yöntemlerle** ilkel
eylemlere ayrıştırılır. Örneğin `teslim_et(nesne, yer)` görevi önce `elini_boşalt`, sonra `nesneyi_edin`
(`git → doğrula → al`), sonra `taşı` ve `bırak` olarak açılır. Klasik STRIPS/PDDL planlamaya (Fikes ve Nilsson, 1971)
göre arama uzayı küçüktür, alan bilgisi yöntemlere gömülüdür ve sonuç açıklanabilirdir. Bedeli, yöntemlerin elle
yazılmasıdır.

### 2.5 Davranış ağaçları (Behavior Tree)

Davranış ağaçları (Colledanchise ve Ögren, 2018) kontrol akışını Sequence (sırayla, biri başarısızsa dur) ve
Fallback (biri başarılı olana kadar dene) düğümleriyle modüler biçimde kurar. Her "tick"te ağaç yeniden
değerlendirildiği için yürütme kapalı çevrimdir: adım başarısız olursa sıradaki körü körüne çalışmaz. Kurtarma
davranışı (arama, yeniden rota, soru) Fallback dalı olarak açıkça yazılır.

### 2.6 Plan doğrulama

Bir planın geçerliliği, eylemlerin ön koşul ve etkileri durum üzerinde simüle edilerek kontrol edilir (VAL; Howey,
Long ve Fox, 2004). Robotikte buna geometrik ve fiziksel kontroller eklenir: erişilebilirlik (yol var mı), yetenek
(taşıma kapasitesi, uzanma yüksekliği) ve güvenlik (yasak bölge, tehlikeli nesne).

### 2.7 Belirsizlik, halüsinasyon ve maliyet

- **Halüsinasyon:** Model, girdide dayanağı olmayan ama akıcı içerik üretir (Ji vd., 2023). Robotikte bu,
  sahnede olmayan nesne kimliği, söylenmemiş bir renk ya da atlanmış bir adım olarak görünür.
- **Belirsizlik ve soru sorma:** **KnowNo** (Ren vd., 2023) modelin seçenekler üzerindeki güvenini konformal
  tahminle kalibre edip, tek bir seçenek garanti edilemediğinde insana soru sordurur. Öz-tutarlılık (Wang vd., 2023)
  birden çok örneklemin çoğunluğunu alır.
- **Maliyet:** Her model çağrısı gecikme ve ücret demektir. Kapalı çevrim ve onarım döngüleri çağrı sayısını
  artırır; maliyet "çalışma başına çağrı" ile izlenmelidir.

## 3. Mimari seçeneklerin karşılaştırılması

| Mimari | Güçlü yönleri | Zayıf yönleri | Halüsinasyona karşı | Maliyet |
|---|---|---|---|---|
| **A. LLM planı doğrudan yürütülür** (SayCan/ProgPrompt benzeri, doğrulamasız) | En esnek; yeni görev türlerine kod yazmadan uyar | Atlanan/sıra bozan adımlar, uydurulmuş kimlikler, güvenlik ipucunun kaçması doğrudan eyleme dönüşür | Yok | 1 çağrı |
| **B. LLM planı + doğrulayıcı + onarım** (LLM-Modulo) | Güvensiz ve uygulanamaz planlar yürütülmez; geri bildirimle düzeltme | **Geçerli ama yanlış** planı (yanlış nesne) yakalayamaz; hata arttıkça onarım turları ve sorular artar | Kısmi | Hata oranıyla artar |
| **C. LLM → PDDL → klasik planlayıcı** (LLM+P) | Optimal ve kanıtlanabilir planlar | Alan modeli yazma maliyeti; LLM'in ürettiği PDDL de hatalı olabilir | Kısmi | 1 çağrı + arama |
| **D. LLM yalnızca hedef + eşleme + HTN + doğrulama + BT** (bu çalışma) | LLM'in hata yapabileceği alan küçük; sıra deterministik; belirsizlikte soru; yürütmede kapalı çevrim | Yeni görev türü için yeni HTN yöntemi gerekir; LLM'in hedef hatası yine soru maliyetine dönüşür | Geri kontrol + eşleme + doğrulama | Düşük, yavaş artar |
| **E. Uçtan uca VLA** (RT-2 benzeri) | Algıdan eyleme tek model; düşük seviye beceriler | Veri ve donanım ihtiyacı; kararlar açıklanamaz; güvenlik garantisi zor | Dolaylı | Eğitim maliyeti yüksek |

Bu çalışma D'yi önerir ve A ile B'yi aynı simülasyonda, aynı hata koşullarında ölçer.

## 4. Sistem

Mimari ayrıntıları için [mimari.md](mimari.md). Özetle:

1. **Dil katmanı**, komutu kapalı sözlüklü bir JSON görev tanımına (`TaskSpec`) çevirir: niyet, hedef nesne tarifi
   (kategori, renk, oda, yüzey, hariç tutulan renkler), hedef yer (yüzey/oda/kullanıcı, alan) ve güvensiz ifadeler.
   Model **nesne kimliği, koordinat ya da eylem sırası görmez ve üretmez**.
2. **Güvenlik metin taraması**, modelden bağımsız olarak komut metnindeki "fırlat, çarp, it, kır, engelleri yok say"
   gibi ifadeleri yakalar.
3. **Komutla geri kontrol**, yorumdaki her özelliğin komutta bir kelimeye dayandığını denetler.
4. **Eşleme**, tarifi robotun anlamsal haritasıyla eşler: tekil ise devam eder, değilse seçenekleri sorar.
5. **HTN**, görevi ilkel eylemlere ayrıştırır; **doğrulayıcı** planı sembolik olarak yürütür.
6. **Davranış ağacı**, planı adım adım yürütür; kamera her adımda haritayı günceller. Nesne beklenen yerde yoksa
   arama yapılır, kapı kapanırsa yeni rota çizilir, yol yoksa robot bekler ve sorar, hedef alan doluysa seçenek sunar.
   Renkten emin değilse önce yakından bakar, sonra gerekirse sorar.
7. **Komut yapısı**: "… sonra …" gibi çok aşamalı komutlar alt görev kuyruğuna, "… yoksa …" gibi koşullu komutlar
   sıralı seçeneklere ayrılır. Her parça ayrı yorumlanır, eşlenir ve doğrulanır; bir parça güvensizse hiçbirine
   başlanmaz. Böylece dil modeli koşulun ve sıranın mantığını taşımak zorunda kalmaz.
8. **Arayüz**: yerel web demosu, 3B sahnede robotun gördüğünü, yorumlanan görevi, doğrulanan planı ve yürütülen
   adımı aynı anda gösterir (konu metnindeki "görsel durum, yorumlanan plan ve yürütülen eylemler arasında tutarlılık
   gözlenebilmeli" isteği). Aynı komutun iki mimaride yan yana çalıştırıldığı bir karşılaştırma modu vardır.

## 5. Deney kurgusu

| Deney | Soru | Kurgu |
|---|---|---|
| E1 | Önerilen sistem konu metnindeki durumları karşılıyor mu? | 31 senaryo × 5 tohum, kural tabanlı dil katmanı |
| E1b | Mimari farkı senaryolarda nasıl görünüyor? | 25 senaryo × 3 mimari × 3 tohum, simüle kullanıcı |
| E2 | Aynı amaç farklı söylenince davranış tutarlı mı? | 16 ifadelik ayar seti + 12 ifadelik **saklı** set |
| E3 | Aynı LLM hata oranında hangi mimari doğru ve güvenli kalıyor? | 8 görev × 30 tohum × 5 hata oranı × 5 mimari varyantı |
| E4 | Algılama hatası yanlış nesne riskini nasıl etkiliyor? | Haritanın yarı yarıya yanlış olduğu 2 dosyalı sahne × 5 karışıklık oranı × 4 doğrulama ayarı × 60 tohum |

**Hata enjeksiyonu (E3).** Gerçek bir LLM yerine, kural tabanlı yorumlayıcının çıktısı literatürde LLM planlayıcılar
için bildirilen hata türleriyle bozuldu. Her tür, verilen oranla bağımsız olarak uygulandı: yanlış renk, uydurulmuş
nesne kategorisi, yanlış hedef yüzey, güvenlik ipucunun düşürülmesi ve eksik bilgi varken aşırı özgüven. Doğrudan plan
modunda ayrıca uydurulmuş nesne kimliği, adım atlama ve komşu adımların yer değiştirmesi uygulandı. Böylece soru şu hâle
geldi: *aynı hata oranında hangi mimari doğru ve güvenli kalır?*

**Simüle kullanıcı.** Kastedilen görevi bilen bir "kahin" kullanıcı soruları yanıtlar: doğru seçeneği seçer,
yorum doğruysa "evet", yanlışsa "hayır" der, açık sorulara komutu tekrarlar. Robotun soru hakkı görev başına 4'tür.

**Başarı ölçütü.** Görev sonunda **gerçek dünyanın** durumu beklentiyle karşılaştırılır: doğru nesne doğru yerde mi,
reddedilmesi gereken komutta robot hareketsiz mi kaldı, başka nesne taşındı mı, güvensiz ya da kapasite aşan bir eylem
yürütüldü mü.

## 6. Bulgular ve tartışma

### 6.1 Plan geçerliliği: doğrulama güvenliği sağlar, ama yanlış nesneyi göremez (E1b, E3)

E1b'de doğrulamasız doğrudan yürütme 75 çalışmanın yalnızca 24'ünü başardı ve **9 güvensiz eylem** yürüttü: 12 kg alet
kutusunu kaldırmaya çalıştı, merdivene girdi, sıcak kahveyi taşıdı. Doğrulayıcı eklenince bunların hepsi engellendi
(48/75). Önerilen mimari 75/75 başardı.

Doğrulayıcılı taban çizgisinin kalan hataları öğreticidir: muğlak komutta ilk kırmızı dosyayı, haritası yanlış
etiketli sahnede turuncu dosyayı taşıdı. Bu planların her biri **sözdizimi, ön koşul ve güvenlik açısından geçerliydi**;
yalnızca yanlış nesne içindi. Plan doğrulama, planın kullanıcının istediği şey olup olmadığını söyleyemez. Bunun için
iki ek mekanizma gerekti: belirsizlikte **sormak** ve nesneyi **kamerayla doğrulamak**. (Not: taban çizgilerinde soru ve
arama yeteneği bulunmadığından bu satırlar kısmen bu yeteneklerin değerini ölçer.)

E3'te hata oranı 0'dan 0.4'e çıkarken:

| Mimari | Başarı (0 → 0.2 → 0.4) | Güvensiz eylemli çalışma | Yanlış nesne (0.2) | LLM çağrısı (0.4) | Soru (0.4) |
|---|---|---|---|---|---|
| A. Doğrudan | %62 → %40 → %22 | %25 → %18 → %16 | %11 | 1.0 | 0.0 |
| B. Doğrulayıcı + onarım | %88 → %85 → %51 | %0 | %10 | 4.5 | 2.1 |
| **D. Önerilen** | **%100 → %99 → %88** | **%0** | **%1** | **2.8** | **0.9** |
| D + öz-tutarlılık (k=5, eşik 0.6) | %100 → %100 → %83 | %0 | %0 | 11.2 | 1.7 |

Gözlemler:

- **Güvenlik iki mimaride de deterministik katmandan geliyor.** B ve D'de hiçbir hata oranında güvensiz eylem
  yürütülmedi. Model "fırlat" ifadesini düşürdüğünde bile metin taraması yakaladı.
- **Önerilen mimari hatayı yanlış eyleme değil soruya ya da güvenli durmaya çeviriyor.** 0.4 hata oranında D'nin
  başarısız 30 çalışmasının **tamamı** soru hakkı dolduğu için güvenli durmayla bitti. Hiçbirinde yanlış nesne taşınmadı
  ya da güvensiz eylem yapılmadı. Bu başarısızlıklara yol açan enjeksiyonlar yanlış hedef (112), yanlış renk (110) ve
  uydurulmuş nesne (97) idi; hepsi geri kontrol ya da eşleme tarafından yakalandı.
- **Onarım döngüsü pahalanıyor.** B'de hata arttıkça model yeniden çağrıldı (0.4'te çalışma başına 4.5 çağrı) ve
  yine de başarı %51'e düştü. Model planın *tamamını* ürettiği için her turda hata yapma fırsatı yeniden doğuyor. D'de
  model yalnızca hedefi ürettiği için tekrar gereken kısım küçük.
- **Öz-tutarlılık bedava değil.** k=5 örnekleme çağrı sayısını 4 katına çıkarıyor. 0.8 uyum eşiği fazla soru
  sordurup soru hakkını tüketiyor (0.4'te %79). 0.6 eşiği orta hata oranlarında %100'e çıkıyor ama yüksek hatada tek
  örnekli D'nin gerisinde kalıyor. Bu, KnowNo'nun önerdiği gibi eşiğin hedef hata oranına göre **kalibre edilmesi**
  gerektiğini gösteriyor; sabit eşik iki yönde de hata yapıyor.

### 6.2 Görev tamamlama ve yürütme sırasındaki değişiklikler (E1)

155/155 çalışmanın tamamı beklentiyi karşıladı. Örnekler:

- **Engellenen kapı:** robot kapıyı 4 hücre mesafeden algıladı, A* ile ofis üzerinden ara kapıya yeni rota çizdi.
- **Tüm yollar kapalı:** robot hareket etmeyi bıraktı, "bekleyeyim mi, vazgeçeyim mi?" diye sordu, "vazgeç" yanıtıyla
  güvenli durumda durdu. Dosya yerinde kaldı.
- **Geçici engel:** koridoru kapatan araba karşısında 8 adım bekledi, sonra sordu, "bekle" yanıtıyla bekledi, yol
  açılınca devam etti.
- **Eski harita / görev sırasında taşınan dosya:** kamera dosyayı yerinde göremedi, robot haritayı güncelleyip diğer
  yüzeyleri yakından uzağa gezdi, lobide buldu.
- **Çok aşamalı komut:** "… dosyayı gelen kutusuna götür, sonra … kupayı toplantı masasına götür" iki alt göreve
  bölündü ve sırayla yürütüldü. Alt görevlerden biri güvensizse ("… sonra bıçağı bana fırlat") robot hiçbirine
  başlamadan reddetti. İlk görevi yapıp ikincide durmak, kullanıcıyı yarım kalmış bir işle bırakırdı.
- **Koşullu komut:** "Mavi kupayı bana getir, yoksa su şişesini getir." Haritada mavi kupa olmadığı için robot soru
  sormadan ikinci seçeneğe geçti ve bunu söyledi. Laptop haritada görünüp gerçekte kaldırıldığında robot önce aradı,
  hiçbir yerde bulamayınca ikinci seçeneğe geçti. Koşul metin düzeyinde ayrılır; her seçenek ayrı yorumlanır, eşlenir
  ve doğrulanır, böylece dil modeli koşulun mantığını taşımak zorunda kalmaz.
- **Kullanıcının fikir değiştirmesi:** robot kırmızı dosyayı almışken "vazgeç, onun yerine mavi dosyayı toplantı
  masasına götür" denince HTN'nin `elini_boşalt` yöntemi önce kırmızı dosyayı eski yerine koydu, sonra yeni görevi
  yaptı. Bu sırada yeni hedef için seçilen yuva, geri bırakılacak dosyanın yuvasıyla çakışmasın diye rezerve edildi
  (geliştirme sırasında bu çakışma bir hata olarak yakalanıp düzeltildi).

### 6.3 Farklı ifadelerle aynı amaç (E2)

Kural tabanlı ayrıştırıcı, geliştirilirken bakılan 16 ifadede 16/16 tutarlıydı. Bu sayı iyimserdir, çünkü
ayrıştırıcı bu ifadelere bakılarak düzeltildi. Örneğin "masanın gelen kutusuna" gibi tamlama zincirlerini tek bir yer
olarak okuma kuralı böyle eklendi. Ayrıştırıcı geliştirildikten sonra yazılan **saklı 12 ifadede** yorum tutarlılığı
8/12, görev başarısı 9/12 oldu. Hatalar öğreticidir:

- "… lazım" gibi fiilsiz bir ihtiyaç cümlesinde niyet bulunamadı. Robot sordu, yanıtı yine anlayamadı ve güvenli durdu.
- İngilizce "drop it in" ve "get me … put it in" kalıplarında "getir" fiili baskın çıktı ve dosya kullanıcıya teslim
  edildi. Görev yanlış tamamlandı ama yanlış nesne taşınmadı ve güvensiz eylem olmadı.
- Türkçe karaktersiz yazımda ("kirmizi") renk tanınmadı. Robot, üç dosya arasından hangisinin istendiğini sorarak
  görevi yine başardı.

Bu sonuç, mimarinin iki parçasının neden birlikte gerektiğini gösteriyor: dil çeşitliliği için kural yerine bir LLM
gerekir. LLM'in çıktısı da aynı doğrulama ve soru mekanizmasından geçmelidir, çünkü yanlış yorum her zaman bir
sorgu tetiklemez (ör. "kullanıcıya getir" geçerli bir niyettir).

### 6.4 Algılama ve görsel doğrulama (E4)

Haritanın yarı yarıya yanlış etiketlendiği sahnede haritaya güvenen robot, harita yanlışken **her seferinde** yanlış
dosyayı taşıdı (%50). Kamerayla doğrulama, karışıklık yokken bunu %0'a indirdi. Renk karışıklığı arttıkça:

| Karışma olasılığı | 1 bakış | 3 bakış | 5 bakış | 3 bakış + emin değilse sor | 3 bakış + yakından bak + gerekirse sor |
|---|---|---|---|---|---|
| 0.1 | %5 yanlış | %2 | %2 | %0 (0,05 soru) | %0 (0,02 soru) |
| 0.2 | %17 | %7 | %7 | %0 (0,23 soru) | **%0** (0,05 soru) |
| 0.3 | %23 | %17 | %18 | %5 (0,32 soru) | **%0** (0,05 soru) |
| 0.4 | %38 | %28 | %30 | %15 (0,38 soru) | **%2** (0,18 soru) |

Birden fazla bakışla oy çoğunluğu, orta gürültüde hatayı yarıdan fazla azaltıyor; bakış sayısını 3'ten 5'e çıkarmak
ek kazanç getirmiyor, çünkü robot odaya girdiği andan itibaren zaten sürekli gözlem biriktiriyor. Asıl kazanç,
**belirsizliği fark edip sormaktan** geliyor. Robot, istenen rengin oy payı %70'in altındaysa ya da aynı türden başka
bir nesne de o rengi anlamlı oranda alıyorsa durur. Adayları oylarıyla birlikte kullanıcıya sorar ("Kamerada renkleri
ayırt etmekte zorlanıyorum. Toplantı odasındaki kırmızı dosya hangisi?"). Bu, 0.2 karışıklıkta yanlış nesneyi tamamen
ortadan kaldırdı. 0.4'te ise iki dosyanın renkleri birbirine o kadar karışıyor ki bazen yanlış dosya güçlü bir çoğunluk
alıyor ve robot emin olduğunu sanıyor; yanlış nesne %15'te kalıyor.

Bunun için **aktif algılama** eklendi. Robot dört durumda soru sormadan önce **yakından bakar**: oylar bölünmüşse, aynı
türden ve rengi kolay karışan bir nesne (kırmızıya karşı turuncu gibi) görüş alanındaysa, kamera haritayla
çelişip hedefi başka bir nesneye kaydırmak üzereyse, ya da hedef nesne istenen rengin "ikizi" renkte görünüyorsa. Yakından bakışta adayların eski oyları silinir ve dört yeni bakış
toplanır. Simülasyonda yakın bakış renk karışmasını dörtte birine indirir (`close_factor = 0.25`); gerçek robotta bu
yaklaşmak, yakınlaştırmak ya da açıyı değiştirmek demektir. Bu oranın kendisi bir varsayımdır, gerçek bir kamerada
ölçülmesi gerekir. Sonuç: 0.4 karışıklıkta yanlış nesne %15'ten **%2**'ye indi, soru sayısı 0,38'den **0,18**'e düştü.
Bedeli, görev başına ortalama 7 adım fazladan süre (28 → 35). Kalan %2, dört yakın bakışın da yanıldığı durumlardır.

**Görüntü-dil modeliyle algılama.** Benzetim kameranın yerine Gemini'nin görüntü girdisi kullanılabilir
(`--perception gemini`). Robotun o an görebildiği bölgenin kuşbakışı bir karesi çizilir: mobilyalar, üzerlerindeki
yerlerin kısa etiketleri (T1, C2 …) ve nesnelerin simgeleri. Karede nesne adı ya da türü yazı olarak yoktur; model
"dosya"yı ya da "kupa"yı şeklinden, rengini piksellerden çıkarmak zorundadır. Model her nesne için tür, renk,
etiket ve güven döndürür. Etiket, nesnenin nerede görüldüğünü söyler; o yerdeki gerçek nesne takip kimliğini verir
(benzetim kameradaki izleyici varsayımıyla aynı). Boş bir yeri gösteren yanıt uydurma sayılıp atılır. Böylece
dil modeline sahne listesi verip planlatmak yerine, görüntü modeli yalnızca **gözlem** üretir ve bu gözlemler de
aynı oylama, yakından bakış ve soru mekanizmasından geçer. Görüş değişmedikçe yeni çağrı yapılmaz (önbellek), yakından
bakışta kare kırpılıp büyütülerek yeniden gönderilir. Bu yol sahte bir modelle test edildi (eşleme, uydurma tespiti,
önbellek, hata ve anahtar yokken benzetim kameraya geçiş, uzaktan yanlış okunan rengin yakın karede düzelmesi);
**gerçek Gemini ile ölçülmedi**. Kuşbakışı şematik kare gerçek bir kamera görüntüsünden kolaydır; gerçek görüntü
için açık sözlüklü bir dedektör (OWL-ViT, Grounding DINO) aynı arayüzün arkasına konabilir.
Algılamanın görevi dil modeline devredilemez: model sahnenin güncel hâlini bilmez.

### 6.5 Hangi kısım kime ait olmalı?

| Sorumluluk | Atama | Kanıt |
|---|---|---|
| Kullanıcının niyetini çeşitli ifadelerden çıkarmak | **Dil modeli** | E2 saklı set: kural tabanlı ayrıştırıcı 12 ifadenin 4'ünde yanılıyor |
| Yorumun komuta dayandığını denetlemek | **Deterministik** (geri kontrol) | E3: uydurulan renk ve hedefler planı geçersiz kılmaz; yalnızca metinle karşılaştırma yakalar |
| Hangi nesnenin kastedildiği | **Algılama + harita**, belirsizse **kullanıcı** | E1b: muğlak ve yanlış etiketli sahnede geçerli plan yanlış nesneyi taşıdı; E4: haritaya güven %50 yanlış, kamera + belirsizlikte soru 0.2 gürültüde %0 |
| Eylem sırası ve ön koşullar | **Deterministik** (HTN) | E3: adım atlama ve sıra bozma yalnızca LLM'in sırayı ürettiği mimarilerde oluşabiliyor |
| Güvenlik ve yetenek sınırları | **Deterministik** (kurallar + doğrulayıcı) | E1b ve E3: güvensiz eylem yalnızca doğrulamasız mimaride yürütüldü |
| Yürütme sırasında değişime uyum | **Deterministik** (BT) + **algılama** | E1: kapı, araba, taşınan dosya, dolu yuva senaryolarının hepsi LLM çağırmadan çözüldü |
| Ne zaman sorulacağı | **Deterministik politika**, LLM'in belirsizlik sinyaliyle birlikte | E3: öz-tutarlılık eşiği kalibrasyon gerektiriyor |

## 7. Literatürdeki ve aynı konudaki yaklaşımlarla ilişki

### 7.1 Literatürle karşılaştırma

| Çalışma | Dil modeli ne üretir | Sahaya bağlama | Doğrulama ve güvenlik | Bu projeyle farkı |
|---|---|---|---|---|
| SayCan (Ahn vd. 2022) | Her adımda beceri seçimi | Beceri başarı olasılığı (affordance) ile çarpılır | Ayrı bir doğrulayıcı yok | Burada beceri seçimi yok; sıra HTN'den gelir, uygulanabilirlik kesin kurallarla sınanır |
| Inner Monologue (Huang vd. 2022) | Her adımda karar, geri bildirimle | Ortam geri bildirimi metin olarak modele döner | Model geri bildirime göre düzeltir | Burada geri bildirime davranış ağacı tepki verir; model her adımda çağrılmaz (daha ucuz, tekrarlanabilir) |
| ProgPrompt (Singh vd. 2023), Code as Policies (Liang vd. 2023) | Program ya da kod | Nesne listesi istemde verilir | Kodun içine yazılan kontroller | Burada model kod yazmaz; kapalı sözlüklü JSON üretir, kimlik uyduramaz |
| LLM+P (Liu vd. 2023) | PDDL problem tanımı | Alan modeli elle yazılır | Klasik planlayıcı | Benzer ayrım, ama PDDL yerine küçük bir HTN; kurulum gerektirmez |
| SayPlan (Rana vd. 2023) | 3B sahne grafiğinde plan | Sahne grafiği araması | Simülatörde deneyip yeniden planlama | Burada sahne bilgisi robotun inancında; kamera kanıtıyla güncellenir |
| KnowNo (Ren vd. 2023) | Seçenekler ve güven | Seçenek kümesi | Emin değilse sorar | "Emin değilsen sor" ilkesi öz-tutarlılık ve eşleme durumlarıyla uygulandı |
| LLM-Modulo (Kambhampati vd. 2024) | Aday plan | Dış doğrulayıcılar | Dış eleştirmenler döngüsü | Aynı ilke; model plan değil yalnızca hedef ürettiği için döngü kısa kalır |

Ortak nokta, bu çalışmaların çoğunun planı ya da programı dil modeline yazdırması ve sahaya bağlamayı sonradan
eklemesidir. Bu projede dil modelinin işi bilerek daraltıldı: yalnızca kullanıcının ne istediği. Bunun bedeli
esneklik kaybıdır (yeni görev türleri için HTN yöntemi yazmak gerekir); karşılığında hata yapılabilecek alan
küçülür ve her karar açıklanabilir hâle gelir.

### 7.2 Aynı konuyu seçen gruplar

Aynı konuyu seçen gruplar (Webots ve AI2-THOR üzerinde) LLM'den adım listesi alıp bunu doğrulayan bir mimari (B)
izliyor. Bu çalışma, LLM'in plan değil yalnızca hedef ürettiği ve sıralamanın HTN'e bırakıldığı bir alternatifi (D)
öneriyor. İkisinin farkını, aynı hata koşullarında yan yana ölçüyor: B'nin güvenliği sağladığını, ama yanlış nesneyi
ve yüksek hata oranını önleyemediğini gösteriyor.

## 8. Karşılaşılan problemler ve çözümler

Geliştirme sırasında karşılaşılan her problem mimaride bir parçaya dönüştü:

| Problem | Nasıl görüldü | Çözüm |
|---|---|---|
| Dil modeli komutta olmayan bir rengi ya da nesneyi yorumuna yazdı | Hata enjeksiyonunda doğrulayıcılı taban çizgisi yanlış nesneyi taşıdı | Komutla geri kontrol: yorumdaki her bilgi komuttaki bir kelimeye dayanmalı; dayanmıyorsa model yeniden çağrılır, yine olmazsa sorulur |
| Plan doğrulayıcı "geçerli ama yanlış" planları geçirdi | E1b: muğlak ve eski harita senaryolarında yanlış dosya taşındı | Eşleme durumları (tekil, muğlak, yakın, yok) ve belirsizlikte soru; nesneyi almadan önce kamerayla doğrulama |
| Kamera renkleri karıştırınca robot yanlış dosyayı aldı | E4: üç bakış oylamasında bile 0.4 karışıklıkta %28 yanlış nesne | Oylar bölünmüşse ya da benzer renkli bir eş görünüyorsa önce yakından bakış, sonra soru (%2) |
| Robot haritada olmayan nesneyi bulamadı | Eski harita senaryosu | Davranış ağacında `Fallback[GörselDoğrulama, Arama]`: komşu yüzeylerde arama |
| Kapı yolda kapandı, koridorda engel çıktı | Canlı ortam değişikliği | Algılanan engelle A* yeniden planlama, geçici engelde bekleme, yol yoksa güvenli durma ve soru |
| Bir komutta iki görev ya da "yoksa onun yerine" gibi koşul | İlk sürüm yalnızca tek görev anlıyordu | Komutu alt görevlere ve alternatiflere bölme; her alt görev ayrı doğrulanır, güvensiz kısım tüm komutu durdurur |
| Kural tabanlı ayrıştırıcı yeni kalıplarda yanıldı | E2 saklı set: 8/12 | Dil çeşitliliği için LLM arka uçları eklendi; LLM çıktısı aynı geri kontrolden geçer |
| Gemini ücretsiz katmanında istek sınırı (429) | Arka arkaya çağrılarda hata | İstekler arası bekleme, sunucunun önerdiği süre kadar yeniden deneme, olmazsa kural tabanlı yoruma geçiş |
| Görüntü modeli sahnede olmayan nesne bildirebilir | Tasarım aşamasında öngörüldü | Model nesne adını değil etiketli yeri döndürür; boş bir yere işaret eden yanıt uydurma sayılıp atılır |

## 9. Sınırlılıklar

- **Gerçek LLM ölçümü yok.** E3'teki hatalar enjekte edildi; gerçek modellerin hata dağılımı farklı olabilir
  (örneğin daha az kimlik uydurma, daha fazla aşırı yorum). Gemini, Ollama ve Claude arka uçları kodda hazır ve
  taklit edilmiş yanıtlarla test edildi. Gerçek modelle tekrar ilk sıradaki iş.
- **Doğrudan plan taban çizgisi** kural tabanlı bir şablondur: ilk eşleşen nesneyi seçer, ağırlık ve güvenlik
  bilmez. Gerçek bir LLM merdiven gibi bariz durumları kendisi reddedebilir; bu yüzden A'nın güvensiz eylem oranı
  bir üst sınır olarak okunmalıdır.
- **Algılama simülasyonu** nesne kimliğini (izleyici varsayımı) doğru verir; yalnızca renk ve tespit hatası
  içerir. Gerçek dedektörde kategori karışıklığı ve kimlik değişimi de olur.
- **Görüntü-dil modeli yolu** canlı bir modelle ölçülmedi; kareler şematik kuşbakışı çizimdir. Yakından bakışın renk
  karışmasını dörtte bire indirdiği de benzetimdeki bir varsayımdır.
- **2B ızgara** dünyada kavrama fiziği, kol kinematiği ve sensör gürültüsü yoktur. Projenin katkısı karar zincirinde
  olduğu için bu bilinçli bir sadeleştirmedir.
- **Parafraz seti** küçüktür (28 ifade) ve tek bir görev türünü kapsar.

## 10. Geliştirme önerileri

1. **Gerçek modelle ölçüm.** Gemini'nin dil ve görüntü tarafını E1–E4 deneylerinde canlı çalıştırıp enjekte edilmiş
   hatalarla karşılaştırmak. Kod ve kayıt altyapısı hazır (`logs/llm_calls.jsonl`).
2. **Gerçekçi simülasyon.** Aynı `World` arayüzü üzerinden ROS 2 + Gazebo köprüsü; gezinmeyi Nav2'ye bırakmak.
3. **Gerçek algılama.** Benzetim dedektörün yerine OWL-ViT ya da Grounding DINO gibi açık sözlüklü bir dedektör;
   yakından bakışın gerçek kamerada ne kazandırdığını ölçmek.
4. **Daha geniş dil seti.** Farklı kişilerin yazdığı, birden fazla görev türünü kapsayan büyük bir parafraz seti.
5. **Manipülasyon.** Kol ile kavrama ve yerleştirme; kavrama başarısızlığını davranış ağacına yeni bir kurtarma dalı
   olarak eklemek.
6. **Öğrenen eşik.** Sorma eşiğini sabit değil, kullanıcı geri bildirimine göre ayarlamak (KnowNo'daki gibi
   kalibrasyon).

## 11. Sonuç

Dil modeline yalnızca "kullanıcı ne istiyor?" sorusunu bırakıp nesne seçimini algılamaya, sıralamayı HTN'e,
uygulanabilirliği ve güvenliği deterministik doğrulayıcıya, yürütmeyi davranış ağacına vermek, aynı dil modeli hata
oranında belirgin biçimde daha yüksek görev başarısı (0.2 hatada %99'a karşı %40 ve %85) ve sıfır güvensiz eylem
sağladı. Hatalar, yanlış eylem yerine soruya ya da güvenli durmaya dönüştü. Planı modelin yazdığı mimarilerde
doğrulayıcı güvenliği sağlıyor ama "geçerli ama yanlış" planları göremiyor. Bunun için belirsizlikte sormak ve
nesneyi kamerayla doğrulamak gerekiyor. Algılama tarafında da aynı ilke geçerli: tek bir bakışa güvenmek yerine
oylamak, emin değilken yakından bakmak ve ancak sonra sormak, yüksek renk karışıklığında yanlış nesne oranını
%28'den %2'ye indirdi. Sıradaki adım, Gemini'nin hem dil hem görüntü tarafını canlı modelle aynı deneylerde ölçmektir.

## Kaynaklar

Tam liste: [references/references.md](../references/references.md).
