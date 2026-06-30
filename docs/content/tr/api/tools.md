---
title: "Yardımcı Program Araçları (saat, hesap, rastgele)"
slug: "tools"
category: "api"
summary: "Herkese açık yardımcı program uç noktaları — sunucu saati, güvenli hesap makinesi, rastgele değer üreteci. Kimlik doğrulama gerektirmez."
audience: ["human", "llm"]
tags: ["api", "tools", "utility", "public"]
difficulty: "beginner"
updated: "2026-06-27"
llm_context: "|"
  No auth required for any /tools/* endpoint.
  GET /tools/time → { time, timezone, offset }
  GET /tools/calc?expr=(10+5)*3 → { result, expr } (safe, no eval, arithmetic only)
  GET /tools/random?type=uuid → { value, type } (types: uuid, int, float, hex, alpha)
  Use case: LLM agents that need current time, safe math, or random values.
---

# Yardımcı Program Araçları

`/tools` uç noktaları herkese açık yardımcı programlardır — kimlik doğrulama gerektirmez. Sunucu tarafında saat, güvenli matematik veya rastgele değerlere ihtiyaç duyan LLM ajanları için yararlıdır.

## GET /tools/time

Mevcut sunucu saati, saat dilimi ve UTC sapmasını alın.

```bash
curl https://synapse.schaefer.zone/tools/time
```

Yanıt:

```json
{
  "time": "2026-06-27T14:30:00.000Z",
  "timezone": "Europe/Berlin",
  "offset": 120
}
```

Kullanım senaryosu: zamanlama, zaman damgaları veya göreli tarih hesaplamaları için "şu an saat kaç" bilmeye ihtiyaç duyan LLM ajanları.

## GET /tools/calc

Güvenli hesap makinesi — yalnızca aritmetik, `eval()` yok. `+`, `-`, `*`, `/`, `%`, `(`, `)` ve sayıları destekler.

```bash
curl "https://synapse.schaefer.zone/tools/calc?expr=(10+5)*3"
```

Yanıt:

```json
{
  "result": 45,
  "expr": "(10+5)*3"
}
```

> [!TIP]
> Kafanızda veya dize ayrıştırma yoluyla matematik yapmaya çalışmak yerine bunu kullanın. Güvenlidir (kod enjeksiyonu mümkün değil) ve doğrudur.

### Desteklenen operatörler

- `+` toplama
- `-` çıkarma
- `*` çarpma
- `/` bölme
- `%` modül
- `(` `)` parantezler
- Sayılar (tamsayılar ve ondalıklar)

### Örnekler

```bash
curl ".../tools/calc?expr=2+2"          # → 4
curl ".../tools/calc?expr=3.14*100"     # → 314
curl ".../tools/calc?expr=100%7"        # → 2
curl ".../tools/calc?expr=(2+3)*4-1"    # → 19
```

## GET /tools/random

Rastgele değerler üret.

```bash
# UUID v4
curl "https://synapse.schaefer.zone/tools/random?type=uuid"
# → { "value": "a1b2c3d4-...", "type": "uuid" }

# Integer (default range 0-100)
curl "https://synapse.schaefer.zone/tools/random?type=int&min=1&max=10"
# → { "value": 7, "type": "int" }

# Float
curl "https://synapse.schaefer.zone/tools/random?type=float&min=0&max=1"
# → { "value": 0.7234, "type": "float" }

# Hex string
curl "https://synapse.schaefer.zone/tools/random?type=hex&min=8&max=16"
# → { "value": "a3f7b2c1", "type": "hex" }

# Alphabetic string
curl "https://synapse.schaefer.zone/tools/random?type=alpha&min=8&max=12"
# → { "value": "kQmzPwXn", "type": "alpha" }
```

### Tip parametreleri

| Tip | Parametreler | Çıktı |
|------|-----------|--------|
| `uuid` | yok | UUID v4 dizesi |
| `int` | `min`, `max` (varsayılan 0-100) | Tamsayı |
| `float` | `min`, `max` (varsayılan 0-100) | Ondalık |
| `hex` | `min`, `max` (uzunluk aralığı, varsayılan 8-16) | Hex dizesi |
| `alpha` | `min`, `max` (uzunluk aralığı, varsayılan 8-16) | Alfabetik dize |

## LLM Ajanları için Kullanım Senaryoları

### Benzersiz ID'ler üret

```bash
ID=$(curl -s .../tools/random?type=uuid | jq -r .value)
curl -X POST .../memory -d "{\"key\": \"task_$ID\", ...}"
```

### Yüzdeleri hesapla

```bash
TOTAL=142
DONE=87
PERCENT=$(curl -s ".../tools/calc?expr=($DONE*100)/$TOTAL" | jq -r .result)
echo "Progress: $PERCENT%"
```

### Mevcut zaman damgasını al

```bash
NOW=$(curl -s .../tools/time | jq -r .time)
curl -X POST .../var -d "{\"key\": \"last_run\", \"value\": \"$NOW\"}"
```

### Test verisi üret

```bash
for i in {1..10}; do
  NAME=$(curl -s ".../tools/random?type=alpha&min=5&max=10" | jq -r .value)
  curl -X POST .../memory -d "{\"key\": \"test_$i\", \"content\": \"$NAME\"}"
done
```

## Sonraki Adımlar

- [API Genel Bakış](/docs/api/overview) — tüm uç nokta grupları
- [Hatalar & Hata Yönetimi](/docs/api/errors)
