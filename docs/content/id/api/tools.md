---
title: "Utility Tools (waktu, kalkulator, acak)"
slug: "tools"
category: "api"
summary: "Endpoint utilitas publik — waktu server, kalkulator aman, generator nilai acak. Tanpa autentikasi."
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

# Utility Tools

Endpoint `/tools` adalah utilitas publik — tidak memerlukan autentikasi.
Berguna untuk agen LLM yang membutuhkan waktu sisi server, matematika aman,
atau nilai acak.

## GET /tools/time

Mengambil waktu server saat ini, zona waktu, dan offset UTC.

```bash
curl https://synapse.schaefer.zone/tools/time
```

Respons:

```json
{
  "time": "2026-06-27T14:30:00.000Z",
  "timezone": "Europe/Berlin",
  "offset": 120
}
```

Kasus penggunaan: agen LLM yang perlu tahu "jam berapa sekarang" untuk
penjadwalan, timestamp, atau perhitungan tanggal relatif.

## GET /tools/calc

Kalkulator aman — hanya aritmetika, tanpa `eval()`. Mendukung `+`, `-`, `*`,
`/`, `%`, `(`, `)`, dan angka.

```bash
curl "https://synapse.schaefer.zone/tools/calc?expr=(10+5)*3"
```

Respons:

```json
{
  "result": 45,
  "expr": "(10+5)*3"
}
```

> [!TIP]
> Gunakan ini alih-alih mencoba melakukan matematika di kepala Anda atau melalui
> parsing string. Ini aman (tidak mungkin injeksi kode) dan akurat.

### Operator yang didukung

- `+` penjumlahan
- `-` pengurangan
- `*` perkalian
- `/` pembagian
- `%` modulo
- `(` `)` tanda kurung
- Angka (bilangan bulat dan desimal)

### Contoh

```bash
curl ".../tools/calc?expr=2+2"          # → 4
curl ".../tools/calc?expr=3.14*100"     # → 314
curl ".../tools/calc?expr=100%7"        # → 2
curl ".../tools/calc?expr=(2+3)*4-1"    # → 19
```

## GET /tools/random

Membuat nilai acak.

```bash
# UUID v4
curl "https://synapse.schaefer.zone/tools/random?type=uuid"
# → { "value": "a1b2c3d4-...", "type": "uuid" }

# Integer (rentang default 0-100)
curl "https://synapse.schaefer.zone/tools/random?type=int&min=1&max=10"
# → { "value": 7, "type": "int" }

# Float
curl "https://synapse.schaefer.zone/tools/random?type=float&min=0&max=1"
# → { "value": 0.7234, "type": "float" }

# String hex
curl "https://synapse.schaefer.zone/tools/random?type=hex&min=8&max=16"
# → { "value": "a3f7b2c1", "type": "hex" }

# String alfabet
curl "https://synapse.schaefer.zone/tools/random?type=alpha&min=8&max=12"
# → { "value": "kQmzPwXn", "type": "alpha" }
```

### Parameter tipe

| Tipe | Parameter | Output |
|------|-----------|--------|
| `uuid` | tidak ada | String UUID v4 |
| `int` | `min`, `max` (default 0-100) | Integer |
| `float` | `min`, `max` (default 0-100) | Float |
| `hex` | `min`, `max` (rentang panjang, default 8-16) | String hex |
| `alpha` | `min`, `max` (rentang panjang, default 8-16) | String alfabet |

## Kasus Penggunaan untuk Agen LLM

### Membuat ID unik

```bash
ID=$(curl -s .../tools/random?type=uuid | jq -r .value)
curl -X POST .../memory -d "{\"key\": \"task_$ID\", ...}"
```

### Menghitung persentase

```bash
TOTAL=142
DONE=87
PERCENT=$(curl -s ".../tools/calc?expr=($DONE*100)/$TOTAL" | jq -r .result)
echo "Progress: $PERCENT%"
```

### Mengambil timestamp saat ini

```bash
NOW=$(curl -s .../tools/time | jq -r .time)
curl -X POST .../var -d "{\"key\": \"last_run\", \"value\": \"$NOW\"}"
```

### Membuat data uji

```bash
for i in {1..10}; do
  NAME=$(curl -s ".../tools/random?type=alpha&min=5&max=10" | jq -r .value)
  curl -X POST .../memory -d "{\"key\": \"test_$i\", \"content\": \"$NAME\"}"
done
```

## Langkah Berikutnya

- [Ikhtisar API](/docs/api/overview) — semua grup endpoint
- [Errors & Error Handling](/docs/api/errors)
