# Deney çıktıları

`python simulation/experiments.py` ile üretilir (yaklaşık 2 dakika, yalnızca CPU). Her deneyin tablosu `.md`,
ham verisi `.csv`, grafiği `.png` dosyasındadır. Deneylerin açıklaması ve yorumu: [docs/rapor.md](../docs/rapor.md).

| Dosya | İçerik |
|---|---|
| `e1.md`, `e1_scenarios.csv` | 31 senaryo × 5 tohum, önerilen mimari |
| `e1b.md`, `e1b_arch_scenarios.csv` | Aynı senaryolar üç mimaride |
| `e2.md`, `e2_paraphrases.csv` | Parafraz dayanıklılığı (ayar seti + saklı set) |
| `e3.md`, `e3_summary.csv`, `e3_ablation.csv`, `e3_ablation.png` | LLM hata enjeksiyonu altında mimari karşılaştırması |
| `e4.md`, `e4_perception.csv`, `e4_perception.png` | Renk karışıklığı ve görsel doğrulama |
