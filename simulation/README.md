# Simülasyon

| Dosya | İçerik |
|---|---|
| `scenes/office.yaml` | Ofis sahnesi: odalar, kapılar, yasak bölge, yüzeyler ve yuvaları, nesneler, robot özellikleri |
| `scenarios/scenarios.yaml` | 31 senaryo: komut, kullanıcı yanıtları, yürütme sırasındaki olaylar, beklenen sonuç |
| `run.py` | Tek senaryo ya da serbest komut çalıştırır, isteğe bağlı GIF kaydeder; `--interpreter` dil modelini, `--perception sim|gemini` kamera algılamasını seçer |
| `experiments.py` | E1–E4 deneyleri, sonuçları `results/` altına yazar |
| `llm_replays.yaml` | Elle yazılmış, bozuk örnekler de içeren LLM yanıtları (çevrimdışı test için) |

Yeni senaryo eklemek için `scenarios.yaml` dosyasına bir giriş ekleyin. Olay türleri: `block_door`, `unblock_door`,
`lock_door`, `block_cells`, `unblock_cells`, `person`, `person_leave`, `move_object`, `add_object`, `remove_object`,
`recolor`, `user_says`. `world_mods` dünyaya ve robotun haritasına, `stale_mods` yalnızca dünyaya uygulanır (eski harita).
