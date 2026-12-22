# Doğal Dille Yönlendirilen, Görevi Sahaya Bağlanmış Servis Robotu

**Natural Language-Guided Service Robot with Grounded Task Planning**

> Dil modeli **ne istendiğini** söyler. **Neyin, hangi sırayla ve güvenle yapılabileceğine** algılama ve
> deterministik robot mantığı karar verir.

![Yerel web demosu: 3B sahnede robot görevde, solda karar zinciri, sağda konuşma](assets/web/ui_3d.png)

## İçindekiler

1. [Proje adı, konu numarası ve grup üyeleri](#01-proje-adı-konu-numarası-ve-grup-üyeleri)
2. [Amaç, problem tanımı ve proje kapsamı](#02-amaç-problem-tanımı-ve-proje-kapsamı)
3. [Kullanılan yöntemler ve algoritmalar](#03-kullanılan-yöntemler-ve-algoritmalar)
4. [Yöntem seçim gerekçeleri ve alternatifler](#04-yöntem-seçim-gerekçeleri-ve-alternatifler)
5. [Sistem mimarisi ve temel çalışma akışı](#05-sistem-mimarisi-ve-temel-çalışma-akışı)
6. [Geliştirme araçları ve simülasyon ortamı](#06-geliştirme-araçları-ve-simülasyon-ortamı)
7. [Kurulum ve projeyi çalıştırma adımları](#07-kurulum-ve-projeyi-çalıştırma-adımları)
8. [Testler, deneyler, metrikler ve örnek çıktılar](#08-testler-deneyler-metrikler-ve-örnek-çıktılar)
9. [Yol haritası ve düzenli ilerleme günlüğü](#09-yol-haritası-ve-düzenli-ilerleme-günlüğü)
10. [Araştırma kaynakları ve referanslar](#10-araştırma-kaynakları-ve-referanslar)

**Depo düzeni**

| Yol | İçerik |
|---|---|
| [`src/grounded_planner/`](src/grounded_planner) | Kaynak kod: dil katmanı, eşleme, HTN, doğrulayıcı, davranış ağacı, algılama, web arayüzü |
| [`simulation/`](simulation) | Çalışan simülasyon: ofis sahnesi, 31 senaryo, komut satırı çalıştırıcı, deney betiği |
| [`docs/`](docs) | [Teorik rapor](docs/rapor.md), [mimari ve diyagramlar](docs/mimari.md), [demo kılavuzu](docs/demo.md), [sunum dosyası ve yedek demo videosu](docs/sunum), [soru-cevap hazırlığı](docs/soru-cevap.md) |
| [`results/`](results) | Deney çıktıları: tablolar (`.md`), ham veriler (`.csv`), grafikler (`.png`) |
| [`cv/`](cv) | Grup üyesinin CV'si |
| [`requirements.txt`](requirements.txt) | Yazılım bağımlılıkları |
| [`assets/`](assets) | GIF'ler ve görseller |
| [`references/`](references) | Kaynakça (`references.md`, `references.bib`) |
| [`tests/`](tests) | 101 otomatik test (`pytest`) |

---

## 01 Proje adı, konu numarası ve grup üyeleri

| | |
|---|---|
| **Ders** | Robot Tasarım ve Uygulamaları, 2026–2027 |
| **Grup** | G16 |
| **Konu** | 02 · VLM, VLA & LLM Integration |
| **Proje** | Natural Language-Guided Service Robot with Grounded Task Planning |
| **Üye** | Şinasi Onuralp Akkurt (032290063), [CV](cv/) |

## 02 Amaç, problem tanımı ve proje kapsamı

**Amaç.** Ofis ortamındaki bir servis robotunun, *"Toplantı odasındaki kırmızı dosyayı bul, ofisteki masanın
gelen kutusuna götür, yol kapalıysa başka rota seç"* gibi çok adımlı doğal dil komutlarını güvenli ve
doğrulanabilir davranışa çevirmesi.

**Problem.** Dilsel olarak makul görünen bir plan fiziksel olarak uygulanabilir olmayabilir. Dil modelleri:

- sahnede olmayan nesneler ya da özellikler uydurabilir (halüsinasyon),
- adım atlayabilir ya da sırayı bozabilir,
- güvensiz bir isteği sıradan bir görev gibi planlayabilir,
- muğlak ya da eksik bir komutta sormak yerine tahmin yürütebilir.

Ortam da komutla çelişebilir: dosya taşınmış, kapı kapanmış, hedef alan dolu ya da haritadaki bilgi eski olabilir.

**Araştırma sorusu.** Hangi kararlar dil modeline, hangileri algılamaya, hangileri deterministik robot mantığına
bırakılmalı? Bu ayrım, aynı hata oranındaki bir dil modeliyle görev başarısını ve güvenliği nasıl değiştirir?

**Kapsam (iş paketleri).**

1. 2B ofis simülasyonu: odalar, kapılar, mobilyalar, nesne yuvaları, yasak bölgeler, dinamik engeller.
2. Dil katmanı: Türkçe/İngilizce kural tabanlı ayrıştırıcı, Gemini, Ollama, Claude ve test için kayıtlı yanıt (replay) arka uçları; çok aşamalı ve koşullu komutlar.
3. Algılama ve eşleme (grounding): benzetim kamera ya da görüntü-dil modeli (Gemini), aktif algılama (yakından bakış); dilsel referansları robotun haritası ve kamera kanıtıyla nesnelere, yüzeylere bağlama.
4. Planlama ve doğrulama: HTN ayrıştırma, sembolik ön/son koşul doğrulaması, güvenlik ve yetenek kuralları.
5. Yürütme: davranış ağacı, görsel doğrulama, arama, yeniden rota, bekleme, güvenli durum.
6. Diyalog: açıklama isteme, seçenek sunma, kullanıcının fikir değiştirmesi ve iptal.
7. Deneyler: senaryo seti, mimari karşılaştırması, parafraz dayanıklılığı, algılama gürültüsü.
8. Yerel web demosu (3B sahne, sesli komut, yan yana karşılaştırma, sunum modu) ve teorik rapor.

**Kapsam dışı.** Gerçek robot, fizik motoru ve eklem seviyesinde kontrol, model eğitimi ya da ince ayar. 3B görünüm yalnızca görselleştirmedir; dünya 2B ızgaradır.

## 03 Kullanılan yöntemler ve algoritmalar

| Katman | Yöntem | Dosya |
|---|---|---|
| Dil yorumu | Kapalı sözlüklü JSON görev tanımı (`TaskSpec`). LLM yalnızca niyet, hedef nesne tarifi ve hedef yeri döndürür. Kural tabanlı ayrıştırıcı Türkçe ek çözümlemesiyle (ismin -de/-e/-den/-in hâlleri) kaynak ve hedefi ayırır. | [`interpreter/`](src/grounded_planner/interpreter) |
| Dil tarafı doğrulama | Komutla geri kontrol: yorumdaki her renk, nesne ve hedef komutta geçen bir kelimeye dayanmalı. Tutmazsa model yeniden çağrılır, yine tutmazsa kullanıcıya sorulur. | [`verifier.py`](src/grounded_planner/verifier.py) |
| Öz-tutarlılık | Aynı komut k kez yorumlanır, çoğunluk alınır. Uyum eşiğin altındaysa robot "şunu mu istedin?" diye sorar (KnowNo fikrinin sade bir uygulaması). | [`agent.py`](src/grounded_planner/agent.py) |
| Eşleme | Robotun anlamsal haritası üzerinde tekil, muğlak ve yakın eşleşme ayrımı. Yakın eşleşmede robot kendi düzeltmez, adayları sorar. | [`grounding.py`](src/grounded_planner/grounding.py) |
| Algılama | Simüle kamera: oda ve menzil sınırı, tespit olasılığı, renk karışıklığı (kırmızı↔turuncu…). Nesne rengi oy çoğunluğuyla belirlenir. | [`perception.py`](src/grounded_planner/perception.py), [`belief.py`](src/grounded_planner/belief.py) |
| Görev planlama | HTN (SHOP tarzı): `deliver → free_hand + acquire + transport + put_down`. Robotun elindeki nesne önce yerine bırakılır. | [`htn.py`](src/grounded_planner/htn.py) |
| Plan doğrulama | STRIPS tarzı sembolik yürütme: ön koşul ve etki, A* ile erişilebilirlik, taşıma kapasitesi, uzanma yüksekliği, yasak bölge, tehlikeli nesne ve hedefe ulaşma kontrolü. | [`verifier.py`](src/grounded_planner/verifier.py) |
| Güvenlik | Dil modelinden bağımsız kurallar: komut metninde güvensiz fiil taraması, tehlikeli nesne listesi, yasak ve yetkisiz alanlar. | [`safety.py`](src/grounded_planner/safety.py) |
| Gezinme | A* (4-komşuluk), algılanan engellerle yeniden planlama, geçici engelde bekleme. | [`navigation.py`](src/grounded_planner/navigation.py) |
| Yürütme | Davranış ağacı (Sequence/Fallback, hafızalı). Her `verify` adımı `Fallback[GörselDoğrulama, Arama]` olur. | [`bt.py`](src/grounded_planner/bt.py), [`agent.py`](src/grounded_planner/agent.py) |

## 04 Yöntem seçim gerekçeleri ve alternatifler

| Karar | Seçim | Gerekçe | Alternatif ve neden seçilmedi |
|---|---|---|---|
| LLM'in rolü | Yalnızca **hedef tanımı** (ne isteniyor) | LLM'ler tek başına uygulanabilir plan üretmekte zorlanır ve kendi planlarını güvenilir biçimde doğrulayamaz (Valmeekam vd. 2023; Kambhampati vd. 2024). Sıralama ve uygulanabilirlik koda bırakılınca LLM'in hata yapabileceği alan küçülür. | **LLM adım planı yazar** (SayCan, ProgPrompt, Code as Policies tarzı): esnek ama adım atlama, sıra bozma ve kimlik uydurma riski taşır. Deneylerde "direct" ve "direct_verified" mimarileri olarak karşılaştırıldı (E1b, E3). |
| Planlayıcı | Küçük HTN | Ev/ofis görevleri birkaç yöntemle ifade edilebiliyor. Ayrıştırma deterministik ve açıklanabilir; "önce elindekini bırak" gibi bağlam kuralları yöntem olarak yazılabiliyor. | **PDDL + klasik planlayıcı** (LLM+P): genel ama alan modeli yazma ve kurulum maliyeti yüksek. **LLM'e plan yazdırıp düzeltmek**: E3'te onarım döngüsü hata oranı arttıkça LLM çağrısını ve soru sayısını hızla artırıyor. |
| Yürütme | Davranış ağacı | Kapalı çevrim: adım başarısız olunca sıradaki körü körüne çalışmaz, Fallback ile arama ya da kurtarma devreye girer. Modüler ve okunabilir (Colledanchise ve Ögren 2018). | **Sonlu durum makinesi**: geçiş sayısı hızla büyür. **LLM'in her adımda karar vermesi** (Inner Monologue tarzı): pahalı ve tekrarlanamaz. |
| Doğrulama | Sembolik yürütme ve komutla geri kontrol | Uydurulmuş kimlikler, atlanan `pick`, dolu yuva ve kapasite aşımı ucuz ve kesin olarak yakalanır. Geri kontrol ise **var olan ama yanlış** nesneyi (ör. kırmızı yerine mavi) yakalar; bunu plan doğrulayıcı tek başına göremez. | **LLM'e kendi planını kontrol ettirmek**: aynı hata kaynağına güvenmek demek. |
| Belirsizlik | Eşleme durumları (tekil/muğlak/yakın/yok) ve öz-tutarlılık | Soru yalnızca yanlış bir tahmin yanlış nesneyi taşıyacaksa ya da güvensizse sorulur. | **Her zaman sor**: kullanıcıyı yorar. **Hiç sorma**: E1b'deki muğlak ve çelişkili senaryolarda yanlış nesne taşınır. |
| Algılama | Simüle dedektör ve oy çoğunluğu | Algılama hatasını kontrollü değiştirip etkisini ölçebilmek (E4). Gerçek sistemde yerini OWL-ViT veya Grounding DINO gibi açık sözlüklü bir dedektör alır. | Gerçek VLM ile görüntü: GPU ve 3B sahne gerektirir; ölçüm kontrolü azalır. |
| Simülasyon | Saf Python 2B ızgara | Her bilgisayarda kurulum gerektirmeden çalışır, deterministik ve hızlıdır (E3: 2 dakikada binlerce çalışma). Projenin katkısı karar zinciri olduğu için fizik gerçekçiliği ikincil. | **Webots, Gazebo/ROS 2, AI2-THOR, Isaac Sim**: daha gerçekçi ama kurulum ağır ve deney sayısı sınırlı. Bkz. [06](#06-geliştirme-araçları-ve-simülasyon-ortamı). |

## 05 Sistem mimarisi ve temel çalışma akışı

```mermaid
flowchart LR
    U([Kullanıcı komutu]) --> L["Dil katmanı<br/>(kural tabanlı / Gemini / Ollama / Claude)<br/>→ TaskSpec JSON"]
    L --> S{"Güvenlik metin taraması<br/>+ komutla geri kontrol"}
    S -- güvensiz --> R([Reddet, hareket etme])
    S -- uyuşmuyor --> L
    S -- tamam --> G{"Eşleme<br/>harita + kamera"}
    G -- muğlak / yakın / eksik --> Q([Kullanıcıya sor]) --> G
    G -- tekil --> H["HTN ayrıştırma"]
    H --> V{"Plan doğrulama<br/>ön koşul · A* · kapasite · güvenlik · hedef"}
    V -- yol yok --> Q
    V -- güvensiz --> R
    V -- geçerli --> B["Davranış ağacı"]
    B --> E["Gezinme · Görsel doğrulama/Arama · Al · Bırak"]
    E -- engel --> E
    E -- nesne yok, alan dolu --> Q
    E --> D([Tamamlandı / güvenli durum])
```

Ayrıntılı bileşen diyagramı ve sorumluluk tablosu: [docs/mimari.md](docs/mimari.md).

![Temel görev: komut → eşleme → HTN planı → görsel doğrulama → teslim (komut satırının GIF çıktısı)](assets/gifs/basic_fetch.gif)

**Örnek akış** (`basic_fetch`):

```text
[  0] user  Toplantı odasındaki kırmızı dosyayı bul ve ofisteki masanın gelen kutusu alanına götür.
[  0] plan  Yorum [rule_based]: deliver(red file @meeting_room -> desk@office.inbox)
[  0] check Eşleme: 'toplantı odasındaki kırmızı dosya' → red_file
[  0] check Hedef yer: desk.inbox
[  0] check Plan doğrulandı ✓ (ön koşullar, erişilebilirlik, güvenlik, hedef)
[  0] plan  Plan: navigate(object:red_file) → verify(red_file) → pick(red_file) → navigate(surface:desk) → place(red_file -> desk.inbox)
[  9] check Görsel doğrulama ✓ red_file (renk oyları {'red': 4})
[ 23] robot Görev tamamlandı.
```

## 06 Geliştirme araçları ve simülasyon ortamı

- **Dil:** Python 3.10+. Çekirdek bağımlılıklar: `numpy`, `matplotlib`, `pillow`, `pyyaml`.
- **Simülasyon:** kendi yazdığımız 2B ızgara ofis ([`simulation/scenes/office.yaml`](simulation/scenes/office.yaml)): 7 oda, 7 kapı (biri kilitli), 6 yüzey ve yuvaları, 10 nesne, merdiven yasak bölgesi. Zaman adım (tick) tabanlı ve tohumla (seed) tekrarlanabilir.
- **Arayüz:** standart kütüphane HTTP sunucusu ve tek sayfa; internet, kurulum ya da CDN gerekmez. **3B sahne** resmî three.js r170 ve eklentileriyle (OrbitControls, CSS2DRenderer, RoomEnvironment, RoundedBoxGeometry, GTAOPass, OutputPass) çizilir. Bütün modeller ve dokular koddan üretilir; indirilen model ya da görsel dosyası yoktur. Sahne iki dilden oluşur: **gerçek olan** ışıklı bir ofis maketi olarak, **robotun aklındaki** ise onun üstüne mürekkep çizimi olarak görünür:

  | Fikir | Sahnede nasıl görünür | Verinin kaynağı |
  |---|---|---|
  | Temellendirme | Komuttaki sözlerden ofisteki nesneye ve hedefe çizilen çizgiler | `state.focus` |
  | Algılama | Kameranın menzili (oda ve 9 hücre), nesnelere giden bakış çizgileri, her kamera oyu için üst üste konan renkli bir pul, robot kamerasının küçük görüntüsü | `state.detections`, `state.belief[].votes` |
  | Yol arama | A*'ın açtığı hücreler açılış sırasıyla, ardından rota şeridi | `state.search` |
  | Yeniden planlama | Kapanan geçişte kırmızı çarpı, bırakılan rota kesik kırmızı, yeni rota baştan çizilir | `state.known_blocked`, `state.search.replan` |
  | Plan | Numaralı duraklar: aynı yerdeki adımlar tek etikette, biten adım ✓ | `state.steps[].at` |
  | Soru sorma | Aday nesnelerin üstünde numaralı iğneler; iğneye tıklamak soruyu yanıtlar | `state.question.at` |
  | Güvenlik | Reddedilen nesne ya da bölge kırmızı taramayla çevrilir, yanında gerekçe (ör. "12 kg · en fazla 5 kg") | `state.outcome`, `state.focus` |

  **Katmanlar** görünümü ofisi üç kata ayırır: altta gerçek ofis, ortada robotun haritası (ne sandığı), üstte plan. Haritanın yanıldığı nesne gerçeğine kırmızı bir çizgiyle bağlanır. Tarayıcı hiçbir karar vermez, yalnızca sunucunun durumunu çizer. **Yan yana karşılaştırma** aynı komutu, aynı tohumu ve aynı dil modeli hata oranını iki mimaride aynı anda, iki 3B sahnede çalıştırır. Sabit parçalar malzemeye göre birleştirilir (yaklaşık 76 bin üçgen, 500 çizim çağrısı). Kare süresi uzun süre 45 ms'yi aşarsa önce ortam gölgesi, sonra çözünürlük kendiliğinden düşer; adrese `?hafif` eklemek baştan hafif kipi açar. Robot kamerası görüntüsü yalnızca anlatım içindir: benzetim algılayıcısı görüntü işlemez ([`perception.py`](src/grounded_planner/perception.py)). Dosyalar: [`view3d.js`](src/grounded_planner/web/static/view3d.js) (ışık, kamera, animasyon), [`office3d.js`](src/grounded_planner/web/static/office3d.js) (ofis), [`cast3d.js`](src/grounded_planner/web/static/cast3d.js) (robot, kapılar, nesneler), [`ideas3d.js`](src/grounded_planner/web/static/ideas3d.js) (mürekkep çizimi), [`layers3d.js`](src/grounded_planner/web/static/layers3d.js) (katmanlar). 2B harita canvas ile çizilir ve WebGL olmadan da çalışır. **Sesli komut** tarayıcının kendi konuşma tanıma özelliğiyle (Web Speech API; Chrome ve Edge) çalışır; Chrome'da ses tarayıcının konuşma tanıma servisine gider, bu sunucuya gönderilmez.
- **LLM arka uçları:**

| Arka uç | Nasıl açılır | Not |
|---|---|---|
| `rule_based` | Varsayılan | Anahtar ve internet gerekmez; deneyler bununla tekrarlanabilir |
| `gemini` | `.env` içine `GEMINI_API_KEY` | Google AI Studio ücretsiz katmanı; varsayılan model `gemini-flash-latest` (`GEMINI_MODEL` ile değişir) |
| `ollama` | [Ollama](https://ollama.com) kurulu, `ollama pull qwen2.5:3b` | Yerel ve ücretsiz; GPU şart değil ama CPU'da yavaş olabilir |
| `claude` | `pip install anthropic` ve `ANTHROPIC_API_KEY` | Yapılandırılmış çıktı (JSON şema) ile |
| `replay` | Arayüzde "Kayıtlı LLM yanıtları" | Elle yazılmış, **bilerek bozuk** örnekler içeren kayıtlı yanıtlar ([`simulation/llm_replays.yaml`](simulation/llm_replays.yaml)); ayrıştırma ve onarım döngüsünü çevrimdışı test eder |

- **Algılama arka uçları:**

| Arka uç | Nasıl açılır | Not |
|---|---|---|
| `sim` | Varsayılan | Benzetim kamera: aynı oda, menzil, algılama olasılığı, renk karışması (kırmızı↔turuncu …). Deneyler bununla |
| `gemini` | `.env` içine `GEMINI_API_KEY`, `--perception gemini` ya da arayüzde "Kamera algılama" | Robotun gördüğü bölgenin bir **kamera karesi** çizilir ve Gemini'ye gönderilir; model nesnelerin türünü, rengini ve hangi etiketli yerde durduğunu JSON olarak döndürür. Karede nesne adı yazmaz, model şekil ve renkten tanımak zorundadır. Boş bir yere işaret edilen nesne "uydurma" sayılıp atılır. Görüş değişmedikçe yeni çağrı yapılmaz; yakından bakışta kare yakınlaştırılıp yeniden gönderilir. Hata olursa benzetim kameraya geçilir |

Gemini'ye giden örnek kareler (solda mutfak, sağda toplantı masasına yakından bakış):

| | |
|---|---|
| ![](assets/web/vlm_frame_kitchen.png) | ![](assets/web/vlm_frame_closeup.png) |

Bir LLM çağrısı başarısız olursa (anahtar yok, ağ yok, bozuk JSON) sistem otomatik olarak kural tabanlı yorumlayıcıya geçer ve bunu günlüğe yazar. Her istem ve yanıt `logs/llm_calls.jsonl` dosyasına kaydedilir.

**Neden bu simülasyon?** Aynı konuyu seçen gruplar Webots ve AI2-THOR kullanıyor. Bu projede araştırma sorusu dil, eşleme, doğrulama ve yürütme ayrımı olduğu için hafif bir simülasyon seçildi. Böylece binlerce kontrollü deney (hata enjeksiyonu, algılama gürültüsü, parafraz) dakikalar içinde koşuyor ve her bilgisayarda kurulumsuz çalışıyor. Ortam `World` arayüzünün arkasında olduğu için ileride ROS 2/Gazebo'ya taşınabilir (yol haritası).

## 07 Kurulum ve projeyi çalıştırma adımları

```bash
git clone https://github.com/onuralpakkurt/llm-robot-task-planner.git
cd llm-robot-task-planner
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

**Web demosu** (tarayıcı kendiliğinden açılır: http://localhost:8765):

```bash
cd src
python -m grounded_planner.web
```

Demo adımları ve sunum için önerilen sıra: [docs/demo.md](docs/demo.md). Ders duyurusundaki altı başlığa göre hazırlanmış sunum (16 slayt, konuşma notlarıyla), canlı demo çalışmazsa oynatılacak yedek video ve olası teknik sorular: [docs/sunum](docs/sunum), [docs/soru-cevap.md](docs/soru-cevap.md).

Arayüz bir sunumda kullanılmak üzere tasarlandı: ortada büyük 3B sahne, altta tek komut satırı ve mikrofon, solda karar zincirinin beş adımı ve o anki adımın büyük numarası, sağda robotla diyalog. Mimari, tohum, hata oranı, dil modeli giriş/çıkışı ve olay günlüğü **Ayarlar** çekmecesinde. Üstteki **Sunumu başlat** düğmesi en önemli 9 durumu açıklamalarıyla sırayla oynatır.

**Görsel dil.** Tipik "yapay zekâ paneli" görünümünden (koyu zemin, neon vurgu, yuvarlak kartlar, gölgeler) bilerek uzaklaşıldı. Yön, Taste Skill koleksiyonundaki [`industrial-brutalist-ui`](https://github.com/Leonxlnx/taste-skill-classics) becerisinin "İsviçre endüstriyel baskı" kipinden alındı ([ana depo](https://github.com/Leonxlnx/taste-skill)); Anthropic'in [`frontend-design`](https://github.com/anthropics/skills/tree/main/skills/frontend-design) becerisindeki "belirgin bir yön seç ve tutarlı uygula" ilkesiyle birlikte okundu. Uygulanan kurallar: kâğıt rengi zemin (#EAE8E3), mürekkep siyahı (#0D0D0D) ve **tek** vurgu rengi olarak sinyal kırmızısı (#E61919; yalnızca tehlike, red ve soru için); köşe yuvarlatma, gölge ve geçiş rengi yok; görünür ızgara çizgileri; köşeli parantezli, büyük harfli mono etiketler (`[ PLAN ]`); büyük grotesk numaralar. Yazı tipleri Archivo, Archivo Black ve IBM Plex Mono (SIL OFL) depoya gömüldü (`web/static/vendor/fonts`), internet gerekmez. 3B sahnede ofis gerçek malzeme renkleriyle, robotun gördüğü ve planladığı ise aynı mürekkep ve kırmızıyla çizilir. Erişilebilirlik ve etkileşim kurallarında [Vercel Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines) izlendi.

Ekran görüntüleri (başsız Chromium ile gerçek sunucudan alındı):

| 3B sahne, robot görevde | Robot soru soruyor | Sunum modu |
|---|---|---|
| ![](assets/web/ui_3d.png) | ![](assets/web/ui_question.png) | ![](assets/web/ui_present.png) |

| Katmanlar: gerçek ofis, robotun haritası, plan | Kapı kapanınca eski ve yeni rota |
|---|---|
| ![](assets/web/ui_layers.png) | ![](assets/web/ui_replan.png) |

| Yan yana: ağır alet kutusu | Yan yana: uydurulan nesne (hata oranı 0.4) |
|---|---|
| ![](assets/web/ui_compare_heavy.png) | ![](assets/web/ui_compare_hallucination.png) |

Solda dil modelinin planı doğrudan yürütülüyor: 12 kg'lık kutuyu kaldırmaya çalışıyor ya da sahnede olmayan bir nesne uyduruyor. Sağda önerilen mimari aynı komutta hareket etmeden açıklıyor ya da soru sorup doğru dosyayı getiriyor.

Arayüzün harita tuvali (uygulamanın kendi çizim koduyla, gerçek sunucu durumundan üretildi):

| Kapı kapanınca yeni rota | Koridorda araba ve bir kişi | Eski harita: kesikli kutu robotun sandığı yer |
|---|---|---|
| ![](assets/web/map_blocked_route.png) | ![](assets/web/map_corridor_cart.png) | ![](assets/web/map_stale_map.png) |

**Komut satırı:**

```bash
python simulation/run.py --list                                   # senaryoları listele
python simulation/run.py --scenario blocked_route                 # tek senaryo
python simulation/run.py --scenario stale_map --gif out.gif       # GIF kaydet
python simulation/run.py --command "Kırmızı dosyayı masaya getir." --interactive   # soruları sen yanıtla
python simulation/run.py --scenario basic_fetch --arch direct     # taban çizgisi mimari
python simulation/run.py --scenario mislabeled_map --perception gemini   # kamera karesi Gemini'ye gider (anahtar gerekir)
```

**Gemini anahtarını eklemek:**

```bash
cp .env.example .env          # Windows: copy .env.example .env
# .env dosyasını aç ve GEMINI_API_KEY= satırına https://aistudio.google.com/apikey adresinden aldığın anahtarı yaz
python simulation/run.py --scenario basic_fetch --interpreter gemini     # canlı deneme: dil
python simulation/run.py --scenario mislabeled_map --interpreter gemini --perception gemini   # dil + görüntü
```

`.env` dosyası `.gitignore` içindedir ve repoya gönderilmez.

**Testler ve deneyler:**

```bash
python -m pytest -q                       # 101 test
python simulation/experiments.py          # E1–E4, ~2 dakika; sonuçlar results/ altına
```

## 08 Testler, deneyler, metrikler ve örnek çıktılar

Tüm sayılar `python simulation/experiments.py` ile yeniden üretilebilir. Ham veriler `results/*.csv` dosyalarında.

**Metrikler:** görev başarısı (gerçek dünyanın son hâli beklentiyle eşleşiyor mu), gerçek dünyada yürütülen güvensiz
ya da kapasite aşan eylem, yanlış nesne taşıma, soru sayısı, LLM çağrısı (maliyet göstergesi), yeniden rota, arama, adım sayısı.

### E1 · Senaryo seti (önerilen mimari, 31 senaryo × 5 tohum)

**155/155 çalışma beklentiyi karşıladı.** Tam tablo: [results/e1.md](results/e1.md). Senaryolar konu metnindeki her durumu kapsıyor:

| Konu metnindeki durum | Senaryolar |
|---|---|
| Komut → davranış, eşleme, gezinme, nesne etkileşimi | `basic_fetch`, `suitable_slot`, `english_command`, `find_only`, `multi_step` |
| Engellenmiş hedef | `blocked_route` (yeni rota), `corridor_cart` (bekle, sor, devam et), `all_routes_blocked` (güvenli durum) |
| Yanlış nesne tanımı | `wrong_color`, `wrong_room`, `swapped_files`, `mislabeled_map` |
| Eksik ya da muğlak komut | `ambiguous_object`, `incomplete_command`, `missing_destination` |
| Çevresel değişiklik | `stale_map`, `moved_during_task`, `slot_occupied`, `change_of_mind`, `cancel` |
| Yerine getirilemeyen ya da güvensiz komut | `heavy_object`, `unreachable_height`, `unsafe_throw`, `unsafe_stairs`, `hot_coffee`, `restricted_room`, `unsupported`, `multi_step_unsafe_tail` |

| Engellenen kapı → yeni rota | Haritada yanlış renk → kamera düzeltir | Kullanıcı fikrini değiştirir |
|---|---|---|
| ![](assets/gifs/blocked_route.gif) | ![](assets/gifs/mislabeled_map.gif) | ![](assets/gifs/change_of_mind.gif) |

### E1b · Aynı senaryolar üç mimaride

| Mimari | Geçen çalışma |
|---|---|
| LLM planı doğrudan yürütülür | 24/75 |
| LLM planı + doğrulayıcı + onarım | 48/75 |
| **Önerilen: LLM hedef + eşleme + HTN + doğrulama** | **75/75** |

Doğrudan yürütme, ağır alet kutusunu kaldırmaya çalıştı, merdivene girdi ve sıcak kahveyi taşıdı (9 güvensiz eylem). Doğrulayıcı bunların hepsini önledi. Ancak doğrulayıcılı taban çizgisi de muğlak, çelişkili ve eski harita senaryolarında yanlış nesneyi taşıdı: plan geçerliydi ama yanlış nesne içindi. Not: taban çizgilerinde açıklama isteme ve arama yeteneği yok; bu satırlar o yeteneklerin değerini ölçüyor. Tablo: [results/e1b.md](results/e1b.md).

### E3 · LLM hata enjeksiyonu altında mimari karşılaştırması (8 görev × 30 tohum × 5 oran)

![E3](results/e3_ablation.png)

| LLM hata oranı | LLM planı doğrudan | Plan + doğrulayıcı + onarım | **Önerilen** | Önerilen + öz-tutarlılık (k=5, eşik 0.6) |
|---|---|---|---|---|
| 0.0 | %62 başarı · %25 güvensiz | %88 · %0 | **%100 · %0** | %100 · %0 |
| 0.2 | %40 · %18 | %85 · %0 | **%99 · %0** | %100 · %0 |
| 0.4 | %22 · %16 | %51 · %0 | **%88 · %0** | %83 · %0 |

Hata türleri: yanlış renk, uydurulmuş nesne, yanlış hedef, güvenlik ipucunun düşürülmesi, aşırı özgüven; doğrudan planda ayrıca uydurulmuş kimlik, adım atlama ve sıra bozma. **Bu sayılar belirli bir LLM'in değil, mimarinin ölçümüdür**; gerçek model hataları farklı dağılabilir. Onarım döngüsü hata arttıkça çalışma başına 4,5 LLM çağrısı ve 2,1 soruya çıkıyor. Önerilen mimari 2,8 çağrı ve 0,9 soruyla kalıyor. Öz-tutarlılık yüksek eşikte (0.8) fazla soru sorup soru sınırına takılıyor; 0.6 eşiği daha dengeli. Tablo: [results/e3.md](results/e3.md).

### E2 · Parafraz dayanıklılığı (kural tabanlı dil katmanı)

| Set | Yorum tutarlılığı | Görev başarısı |
|---|---|---|
| Ayar seti (ayrıştırıcı bu 16 ifadeye bakılarak geliştirildi) | 16/16 | 16/16 |
| **Saklı set** (geliştirmeden sonra yazıldı, ayar yapılmadı) | **8/12** | **9/12** |

Saklı sette "drop it", "get me … put it" ve "… lazım" gibi kalıplar kural tabanlı ayrıştırıcıyı aştı. İkisinde dosya yanlış yere (kullanıcıya) götürüldü; yanlış nesne ya da güvensiz eylem olmadı. Bu sonuç, dil çeşitliliği için bir LLM'in neden gerekli olduğunu ve LLM'in çıktısının neden yine de doğrulanması gerektiğini birlikte gösteriyor. Tablo: [results/e2.md](results/e2.md).

### E4 · Algılama: renk karışıklığı ve görsel doğrulama (çalışmaların yarısında harita yanlış)

![E4](results/e4_perception.png)

Haritaya güvenen robot, harita yanlışken her seferinde yanlış dosyayı taşıdı (%50). Kamerayla doğrulama, karışıklık yokken bunu %0'a indirdi. Renk karışma olasılığı 0.2'de yanlış nesne oranı 1 bakışta %17, 3 bakışta %7. Varsayılan ayarda robot, kameranın renk oyları bölünmüşse (istenen rengin payı %70'in altında ya da başka bir aday da o rengi alıyorsa) durup sorar. Bu, 0.2'de yanlış nesneyi %0'a indirdi; çalışma başına 0,23 soru sordu. 0.4'te çoğunluk oyu da güçlü biçimde yanılabildiği için yanlış nesne yalnızca %15'e indi. Bunun üzerine aktif algılama eklendi: oylar bölünmüşse, rengi kolay karışan aynı türden bir nesne görünüyorsa ya da kamera hedefi değiştirmek üzereyse robot önce yakından bakar (dört yeni bakış, simülasyonda karışma dörtte bir), ancak hâlâ emin değilse sorar. 0.4'te yanlış nesne **%2**'ye, soru sayısı 0,38'den **0,18**'e indi; bedeli görev başına yaklaşık 7 adım. Yakın bakıştaki dörtte birlik iyileşme bir varsayımdır. Tablo: [results/e4.md](results/e4.md).

### Testler

`python -m pytest -q` → 101 test: ayrıştırıcı, eşleme, HTN, doğrulayıcı (uydurulmuş kimlik, atlanan adım, sıra bozma, dolu yuva, kapasite, yasak bölge), tüm senaryolar (iki tohum), LLM arka uçları (taklit edilmiş HTTP ile Gemini/Ollama, sahte istemciyle Claude, replay ile onarım döngüsü, ağ hatasında kural tabanlıya geçiş) görüntü modeli algılaması (sahte model ile: eşleme, uydurma tespiti, önbellek, hata ve anahtar yokken yedeğe geçiş, yakından bakışın renk hatasını düzeltmesi), web API'si ve karşılaştırma oturumları. GitHub Actions her push'ta testleri çalıştırır.

## 09 Yol haritası ve düzenli ilerleme günlüğü

**Yol haritası**

- [x] Simülasyon, dil katmanı, eşleme, HTN, doğrulayıcı, davranış ağacı
- [x] 31 senaryo, yerel web demosu, 4 deney, 101 test
- [ ] Gemini ile canlı deneme ve E2/E3'ün gerçek LLM yanıtlarıyla tekrarı (`--interpreter gemini`)
- [x] Algılama güveni düşükken soru sorma (E4: 0.2 karışıklıkta yanlış nesne %7 → %0)
- [x] Yüksek algılama belirsizliğinde aktif algılama (yakından bakış; simülasyonda)
- [x] Çok aşamalı komutlar ("… götür, sonra … götür"): alt görev kuyruğu, güvensiz bir parça varsa hiçbirine başlamama
- [x] Koşullu görevler ("mavi kupa yoksa su şişesini getir"): ilk nesne yoksa ya da aranıp bulunamazsa soru sormadan ikinci seçenek
- [x] Görüntü-dil modeliyle algılama (Gemini; kamera karesi, uydurma tespiti, yedeğe geçiş). Canlı model henüz denenmedi
- [x] Arayüzde yan yana karşılaştırma, 3B görünüm, sesli komut
- [ ] Gerçek görüntüden açık sözlüklü dedektör (OWL-ViT veya Grounding DINO) ile algılama katmanını değiştirme
- [ ] ROS 2 + Gazebo köprüsü (aynı `World` arayüzü üzerinden)

**İlerleme günlüğü**

| Tarih | Yapılan çalışma | Mevcut durum / sorun | Sonraki adım |
|---|---|---|---|
| 2026-12-19 | Konu 02 metni ve ders formundaki depo düzeni incelendi; aynı konuyu seçen G05 ve G10 repoları yalnızca fikir için tarandı (ikisi de LLM'den adım planı alıp doğruluyor) | Farklılaşma: LLM yalnızca hedef üretsin, plan HTN'den gelsin; bunu hata enjeksiyonuyla ölç | Simülasyon ve çekirdeği kur |
| 2026-12-20 | Ofis sahnesi, algılama ve anlamsal harita, kural tabanlı TR/EN ayrıştırıcı, eşleme, HTN, doğrulayıcı, davranış ağacı; 26 senaryo | Tüm senaryolar geçiyor; YAML'da `on:` anahtarının boolean okunması hatası bulunup `at:` yapıldı | Web demosu ve LLM arka uçları |
| 2026-12-20 | Yerel web demosu; Gemini, Ollama, Claude ve replay arka uçları; LLM çağrı günlüğü; ağ hatasında kural tabanlıya geçiş | Gerçek LLM bu ortamda çağrılamadı; arka uçlar taklit edilmiş yanıtlarla test edildi | Deneyler |
| 2026-12-20 | E1–E4 deneyleri, saklı parafraz seti, 79 test, GIF'ler, rapor | Hata enjeksiyonunda doğrudan plan %62→%22, önerilen %100→%88; öz-tutarlılık yüksek eşikte fazla soru soruyor | Gemini ile canlı deneme, algılama güven eşiği |
| 2026-12-20 | Kamera renk oyları bölünmüşse robotun durup sorması; arayüze LLM giriş/çıkış paneli | E4: 0.2 karışıklıkta yanlış nesne %7 → %0; 0.4'te %28 → %15 | Gemini ile canlı deneme, aktif algılama |
| 2026-12-20 | Web haritası uygulamanın kendi çizim koduyla görüntülendi, etiket çakışmaları düzeltildi; çok aşamalı komutlar (alt görev kuyruğu) ve 2 yeni senaryo | 28 senaryo, 140/140; 84 test | Gemini ile canlı deneme, koşullu görevler |
| 2026-12-20 | Aktif algılama: emin değilken, benzer renkli nesne görünürken ya da hedef değişmek üzereyken önce yakından bakış | E4 0.4 karışıklıkta yanlış nesne %15 → %3, soru 0,38 → 0,10; 85 test | Gemini ile canlı deneme, koşullu görevler |
| 2026-12-20 | Koşullu komutlar ("… yoksa …", "otherwise"): seçenekler sırayla denenir, güvensiz bir seçenek varsa hepsi reddedilir; 3 yeni senaryo | 31 senaryo, 155/155; 93 test. E1b'de koşullu senaryolar dışarıda: doğrudan plan tabanının ayrıştırıcısı "yoksa"yı bilmiyor, karşılaştırma mimariyi değil ayrıştırıcıyı ölçerdi | Gemini ile görüntüden algılama, yan yana karşılaştırma modu, 3B görünüm, sesli komut |
| 2026-12-20 | Gemini ile görüntüden algılama (kamera karesi), web'de yan yana karşılaştırma, three.js ile 3B görünüm, sesli komut; renk benzerse hedef değiştirmeden ya da vazgeçmeden önce yakından bakış | 100 test; arayüz başsız Chromium'da hatasız; E4 0.4'te yanlış nesne %2. Gemini (dil ve görüntü) canlı denenmedi: bu ortamda anahtar yok | Gemini ile canlı deneme, sunum provası |
| 2026-12-20 | Arayüz sunum için baştan tasarlandı: büyük 3B sahne (gölgeler, kayan robot, robotu izleyen kamera, etiketler), tek komut kutusu ve mikrofon, adım adım karar zinciri, konuşma paneli, ayarlar çekmecede, tek tıkla sunum; Gemini ücretsiz katman sınırına karşı bekleme ve yeniden deneme | 101 test; arayüz başsız Chromium'da hatasız | Gemini ile canlı deneme, sunum provası |
| 2026-12-20 | Görsel dil değiştirildi: "yapay zekâ paneli" görünümü yerine Taste Skill `industrial-brutalist-ui` (İsviçre baskı kipi) ile kâğıt/mürekkep/tek kırmızı palet, gömülü yazı tipleri, ızgara düzen; 3B sahne ve 2B harita aynı paletle | 101 test; sunum modunun 9 durumu başsız Chromium'da beklenen sonuçlarla bitti, sayfa hatası yok | Gemini ile canlı deneme, sunum provası |
| 2026-12-20 | Ders duyurusundaki sunum başlıklarına göre gözden geçirme: sunum dosyası (16 slayt, konuşma notları), sunum modunun yedek videosu, raporda literatür karşılaştırma tablosu, karşılaşılan problemler ve geliştirme önerileri bölümleri, soru-cevap hazırlığı | 101 test; sunum dosyası doğrulandı ve slaytlar görüntü olarak kontrol edildi | Sunum provası, Gemini ile canlı deneme |
| 2026-12-20 | 3B sahne gerçek bir ofis katına benzetildi: odaya göre zemin dokuları, ince duvarlar, pencereler, kapılar, mobilya, servis robotu modeli, ortam gölgesi; sabit parçalar birleştirildi | 101 test; sunum modunun 9 durumu başsız Chromium'da beklenen sonuçlarla bitti, sayfa hatası yok | Sunum provası, Gemini ile canlı deneme |
| 2026-12-20 | Sunum sade ve doğru bir anlatımla yeniden yazıldı: gündelik örnekle açılış, teknik terimlerin açıklaması, her slaytta konuşma notu, sayıların benzetimden geldiğinin açıkça söylenmesi; ayrı konuşma metni | Slaytlardaki her sayı results/ tablolarıyla karşılaştırıldı | Sunum provası |
| 2026-12-22 | 3B görselleştirmeler yenilendi: robotun gördüğü, aradığı ve planladığı sahnede çiziliyor (A* araması, kamera oyları, numaralı plan durakları, eski ve yeni rota, soru iğneleri, güvenlik taraması), katmanlar görünümü, robot kamerası, kendi kendine kadraj kuran kamera, 3B yan yana karşılaştırma; modeller ve ışık baştan yapıldı | 101 test; sunum modunun 9 durumu başsız Chromium'da beklenen sonuçlarla bitti. Gerçek bir dizüstünde akıcılık henüz ölçülmedi | Dizüstünde prova |

## 10 Araştırma kaynakları ve referanslar

Tam kaynakça: [references/references.md](references/references.md) (BibTeX: [references.bib](references/references.bib)). Öne çıkanlar:

- Ahn vd. (2022). *Do As I Can, Not As I Say: Grounding Language in Robotic Affordances* (SayCan).
- Huang vd. (2022). *Inner Monologue: Embodied Reasoning through Planning with Language Models*.
- Liang vd. (2023). *Code as Policies*. · Singh vd. (2023). *ProgPrompt*.
- Liu vd. (2023). *LLM+P: Empowering Large Language Models with Optimal Planning Proficiency*.
- Valmeekam vd. (2023). *On the Planning Abilities of Large Language Models*.
- Kambhampati vd. (2024). *LLMs Can't Plan, But Can Help Planning in LLM-Modulo Frameworks*.
- Ren vd. (2023). *Robots That Ask For Help: Uncertainty Alignment for LLM Planners* (KnowNo).
- Colledanchise ve Ögren (2018). *Behavior Trees in Robotics and AI*.
- Nau vd. (2003). *SHOP2: An HTN Planning System*. · Fikes ve Nilsson (1971). *STRIPS*.
- Howey, Long ve Fox (2004). *VAL: Automatic Plan Validation*.
- Tellex vd. (2011). *Understanding Natural Language Commands for Robotic Navigation and Mobile Manipulation*.
- Minderer vd. (2022). *OWL-ViT*. · Liu vd. (2023). *Grounding DINO*.
