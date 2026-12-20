# Sistem mimarisi

## Bileşenler

```mermaid
flowchart TB
    subgraph Dil["Dil katmanı (olasılıksal)"]
        RB[Kural tabanlı TR/EN ayrıştırıcı]
        GM[Gemini]
        OL[Ollama yerel model]
        CL[Claude]
        RP[Replay: kayıtlı yanıtlar]
    end
    subgraph Det["Deterministik katman"]
        SF[safety.py<br/>metin taraması, tehlikeli nesne, yasak alan]
        BC[verifier.check_spec_against_text<br/>komutla geri kontrol]
        GR[grounding.py<br/>nesne ve yer eşleme]
        HT[htn.py<br/>görev ayrıştırma]
        VF[verifier.verify_plan<br/>sembolik yürütme]
        BT[bt.py + agent.py<br/>davranış ağacı]
        NV[navigation.py<br/>A*]
    end
    subgraph Alg["Algılama"]
        DT[perception.Detector<br/>simüle kamera]
        VL[vlm_perception.GeminiVLMDetector<br/>kamera karesi → Gemini görüntü]
        BL[belief.Belief<br/>anlamsal harita, renk oyları]
    end
    W[(world.World<br/>gerçek dünya)]
    UI[web/server.py + static/<br/>yerel arayüz]

    Dil -->|TaskSpec JSON| SF --> BC --> GR --> HT --> VF --> BT
    BT --> NV
    BT -->|eylem| W
    W --> DT --> BL --> GR
    W -->|kare| VL --> BL
    BL --> VF
    BL --> BT
    UI <--> BT
```

## Kim neye karar veriyor?

| Karar | Sorumlu | Neden |
|---|---|---|
| Kullanıcı ne istiyor (niyet, nesne tarifi, hedef) | Dil modeli | Dil çeşitliliği (eş anlamlılar, devrik cümle, İngilizce) kuralla tam karşılanamıyor (E2 saklı set: 8/12) |
| Yorum komuttaki kelimelere dayanıyor mu | Deterministik geri kontrol | Model var olan ama yanlış bir özellik uydurduğunda plan geçerli görünür; bunu yalnızca metinle karşılaştırma yakalar |
| Hangi nesne kastediliyor | Eşleme (harita) + algılama (kamera) | Dil modeli sahnenin güncel hâlini bilmez; harita eski olabilir (E4) |
| Emin değilsek ne yapılır | Deterministik politika: sor | Yanlış tahmin yanlış nesneyi taşır (E1b) |
| Adımların sırası | HTN | Atlanan ya da yer değiştiren adım riski ortadan kalkar (E3) |
| Uygulanabilirlik ve güvenlik | Doğrulayıcı + güvenlik kuralları | Model güvenlik ipucunu atlasa bile kural yakalar (E3'te güvensiz eylem %0) |
| Yürütme sırasında değişen dünya | Davranış ağacı + algılama | Kapı kapanması, taşınan nesne, dolu yuva: arama, yeni rota, bekleme, soru |

## Bir komutun yolculuğu

```mermaid
sequenceDiagram
    participant K as Kullanıcı
    participant D as Dil modeli
    participant A as Ajan (deterministik)
    participant P as Algılama
    participant R as Robot
    K->>A: "Kırmızı dosyayı masaya getir"
    A->>D: komut (+ önceki soru/cevaplar)
    D-->>A: {intent: deliver, target: red file, destination: desk}
    A->>A: güvenlik taraması, geri kontrol
    A->>A: eşleme: 2 kırmızı dosya → muğlak
    A->>K: "Toplantı odasındaki mi, depodaki mi?"
    K-->>A: "depodaki"
    A->>A: HTN: navigate → verify → pick → navigate → place
    A->>A: plan doğrulama ✓
    loop her adım (tick)
        R->>P: kamera ve engel algılama
        P-->>A: tespitler, renk oyları
        A->>R: bir hücre ilerle / al / bırak
    end
    A-->>K: "Görev tamamlandı"
```

## Davranış ağacı

HTN çıktısındaki her adım bir yaprak düğüme dönüşür; `verify` adımı arama ile birlikte bir Fallback olur:

```text
Sequence (hafızalı)
├── Navigate(object:red_file)        yeni engel → A* ile yeni rota; yol yoksa bekle, sonra sor
├── Fallback
│   ├── VerifyObject(red_file)       3 kamera bakışı; renk tutmazsa aynı odada uyan nesneye yeniden bağla
│   └── Search(red_file)             diğer yüzeyleri yakından uzağa gez; bulunca hedefi güncelle
├── Pick(red_file)                   yanında değilse önce yaklaş; nesne gerçekten orada mı
├── Navigate(surface:desk)
└── Place(red_file → desk.inbox)     yuva doluysa: robot seçtiyse başka boş yuva, kullanıcı seçtiyse sor
```
