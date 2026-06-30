---
title: "Cron & Zamanlayıcı"
slug: "cron"
category: "api"
summary: "Tekrarlayan API çağrılarını zamanlayın — bir zamanlamaya göre çalışan cron işleri, periyodik senkronizasyon ve hatırlatmalar için ideal."
audience: ["human", "llm"]
tags: ["api", "cron", "scheduler", "automation"]
difficulty: "intermediate"
updated: "2026-06-27"
llm_context: "|"
  Auth: Mind Key
  Create: POST /cron { schedule, endpoint, method?, body?, headers?, enabled? }
  List: GET /cron
  Delete: DELETE /cron/:id
  Toggle: PUT /cron/:id/toggle
  Schedule: 5-field cron (minute hour day month day-of-week) OR integer interval (seconds)
  Endpoint: must be http(s) URL, same Synapse instance OR public HTTPS (no private IPs)
  Pattern: schedule /memory/recall every hour, /chat/poll every 5 min, etc.
---

# Cron & Zamanlayıcı

Cron API, Synapse uç noktalarına (veya harici HTTPS uç noktalarına) tekrarlayan HTTP çağrıları zamanlamanızı sağlar. Periyodik senkronizasyon, hatırlatmalar ve bakım görevleri için idealdir.

## Uç Noktalar

### POST /cron

Zamanlanmış bir görev oluştur.

```bash
curl -X POST https://synapse.schaefer.zone/cron \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "schedule": "0 * * * *",
    "endpoint": "https://synapse.schaefer.zone/memory/recall",
    "method": "GET",
    "headers": {"Authorization": "Bearer YOUR_MIND_KEY"}
  }'
```

Yanıt:

```json
{
  "id": "cron_001",
  "schedule": "0 * * * *",
  "endpoint": "https://synapse.schaefer.zone/memory/recall",
  "method": "GET",
  "enabled": true,
  "next_run": "2026-06-27T13:00:00Z",
  "created_at": "2026-06-27T..."
}
```

### GET /cron

Tüm zamanlanmış görevleri listele.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/cron
```

### DELETE /cron/:id

Zamanlanmış bir görevi sil.

```bash
curl -X DELETE -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/cron/cron_001
```

### PUT /cron/:id/toggle

Bir görevi silmeden etkinleştir veya devre dışı bırak.

```bash
curl -X PUT -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/cron/cron_001/toggle
```

## Zamanlama Sözdizimi

### Standart cron (5 alan)

```
┌───── minute (0-59)
│ ┌───── hour (0-23)
│ │ ┌───── day of month (1-31)
│ │ │ ┌───── month (1-12)
│ │ │ │ ┌───── day of week (0-6, 0=Sunday)
│ │ │ │ │
* * * * *
```

Örnekler:

| Zamanlama | Anlamı |
|----------|---------|
| `0 * * * *` | Her saat |
| `*/15 * * * *` | Her 15 dakikada bir |
| `0 9 * * 1-5` | Hafta içi sabah 9'da |
| `0 0 * * 0` | Her Pazar gece yarısı |
| `0 0 1 * *` | Her ayın birinde gece yarısı |

### Tamsayı aralığı (saniye)

Basit aralıklar için bir tamsayı geçirin:

```json
{ "schedule": "300" }  // Every 5 minutes
```

## Uç Nokta Kısıtlamaları

> [!WARNING]
> Uç noktalar, aşağıdakilere işaret eden `http://` veya `https://` URL'leri olmalıdır:
> - Aynı Synapse örneği (örn. `http://synapse:12800/memory/recall`)
> - Herkese açık HTTPS URL'leri (özel IP yok, localhost yok, metadata IP'leri yok)

Bu, ele geçirilmiş bir mind'in dahili servislere istek zamanlayabileceği SSRF saldırılarını önler.

## Yaygın Desenler

### Saatlik bellek geri çağırma (LLM ajanlar için)

```bash
curl -X POST .../cron -d '{
  "schedule": "0 * * * *",
  "endpoint": "https://synapse.schaefer.zone/memory/recall",
  "method": "GET",
  "headers": {"Authorization": "Bearer YOUR_MIND_KEY"}
}'
```

### Günlük yedekleme

```bash
curl -X POST .../cron -d '{
  "schedule": "0 2 * * *",
  "endpoint": "https://synapse.schaefer.zone/memory/mind-export",
  "method": "GET",
  "headers": {"Authorization": "Bearer YOUR_MIND_KEY"}
}'
```

### Periyodik sohbet poll'u (her 5 dakikada bir)

```bash
curl -X POST .../cron -d '{
  "schedule": "300",
  "endpoint": "https://synapse.schaefer.zone/chat/poll",
  "method": "GET",
  "headers": {"Authorization": "Bearer YOUR_MIND_KEY"}
}'
```

### Haftalık rapor tetikleyicisi

```bash
curl -X POST .../cron -d '{
  "schedule": "0 9 * * 1",
  "endpoint": "https://my-app.com/weekly-report",
  "method": "POST",
  "body": "{\"mind_id\": \"m_xyz789\"}",
  "headers": {"Content-Type": "application/json", "X-API-Key": "my-secret"}
}'
```

## Sonraki Adımlar

- [Variables API](/docs/api/variables)
- [Webhooks API](/docs/api/webhooks)
