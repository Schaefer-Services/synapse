---
title: "Cron i Scheduler"
slug: "cron"
category: "api"
summary: "Planowanie cyklicznych wywołań API — zadania cron uruchamiane wg harmonogramu, idealne do okresowej synchronizacji i przypomnień."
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

# Cron i Scheduler

Cron API umożliwia planowanie cyklicznych wywołań HTTP do endpointów Synapse
(lub zewnętrznych endpointów HTTPS). Idealne do okresowej synchronizacji,
przypomnień i zadań porządkowych.

## Endpointy

### POST /cron

Tworzy zaplanowane zadanie.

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

Odpowiedź:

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

Lista wszystkich zaplanowanych zadań.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/cron
```

### DELETE /cron/:id

Usuwa zaplanowane zadanie.

```bash
curl -X DELETE -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/cron/cron_001
```

### PUT /cron/:id/toggle

Włącza lub wyłącza zadanie bez jego usuwania.

```bash
curl -X PUT -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/cron/cron_001/toggle
```

## Składnia harmonogramu

### Standardowy cron (5 pól)

```
┌───── minute (0-59)
│ ┌───── hour (0-23)
│ │ ┌───── day of month (1-31)
│ │ │ ┌───── month (1-12)
│ │ │ │ ┌───── day of week (0-6, 0=Sunday)
│ │ │ │ │
* * * * *
```

Przykłady:

| Harmonogram | Znaczenie |
|----------|---------|
| `0 * * * *` | Co godzinę |
| `*/15 * * * *` | Co 15 minut |
| `0 9 * * 1-5` | Dni robocze o 9:00 |
| `0 0 * * 0` | Co niedzielę o północy |
| `0 0 1 * *` | Pierwszego dnia każdego miesiąca o północy |

### Przedział całkowitoliczbowy (sekundy)

Dla prostych interwałów należy podać liczbę całkowitą:

```json
{ "schedule": "300" }  // Co 5 minut
```

## Ograniczenia endpointów

> [!WARNING]
> Endpointy muszą być adresami URL `http://` lub `https://` wskazującymi na:
> - tę samą instancję Synapse (np. `http://synapse:12800/memory/recall`)
> - publiczne adresy URL HTTPS (bez prywatnych IP, bez localhost, bez IP metadanych)

Zabezpiecza to przed atakami SSRF, w których przejęty umysł mógłby planować
żądania do usług wewnętrznych.

## Typowe wzorce

### Godzinowe recall pamięci (dla agentów LLM)

```bash
curl -X POST .../cron -d '{
  "schedule": "0 * * * *",
  "endpoint": "https://synapse.schaefer.zone/memory/recall",
  "method": "GET",
  "headers": {"Authorization": "Bearer YOUR_MIND_KEY"}
}'
```

### Codzienna kopia zapasowa

```bash
curl -X POST .../cron -d '{
  "schedule": "0 2 * * *",
  "endpoint": "https://synapse.schaefer.zone/memory/mind-export",
  "method": "GET",
  "headers": {"Authorization": "Bearer YOUR_MIND_KEY"}
}'
```

### Okresowe odpytywanie czatu (co 5 minut)

```bash
curl -X POST .../cron -d '{
  "schedule": "300",
  "endpoint": "https://synapse.schaefer.zone/chat/poll",
  "method": "GET",
  "headers": {"Authorization": "Bearer YOUR_MIND_KEY"}
}'
```

### Wyzwalacz raportu tygodniowego

```bash
curl -X POST .../cron -d '{
  "schedule": "0 9 * * 1",
  "endpoint": "https://my-app.com/weekly-report",
  "method": "POST",
  "body": "{\"mind_id\": \"m_xyz789\"}",
  "headers": {"Content-Type": "application/json", "X-API-Key": "my-secret"}
}'
```

## Następne kroki

- [Variables API](/docs/api/variables)
- [Webhooks API](/docs/api/webhooks)
