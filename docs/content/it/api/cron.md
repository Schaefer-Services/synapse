---
title: "Cron & Scheduler"
slug: "cron"
category: "api"
summary: "Pianifica chiamate API ricorrenti — cron job che si attivano secondo una pianificazione, perfetti per sync periodici e promemoria."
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

# Cron & Scheduler

La Cron API permette di pianificare chiamate HTTP ricorrenti agli endpoint di
Synapse (o a endpoint HTTPS esterni). Perfetta per sync periodici, promemoria e
attività di manutenzione.

## Endpoint

### POST /cron

Crea un'attività pianificata.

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

Risposta:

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

Elenca tutte le attività pianificate.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/cron
```

### DELETE /cron/:id

Elimina un'attività pianificata.

```bash
curl -X DELETE -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/cron/cron_001
```

### PUT /cron/:id/toggle

Abilita o disabilita un'attività senza eliminarla.

```bash
curl -X PUT -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/cron/cron_001/toggle
```

## Sintassi della pianificazione

### Cron standard (5 campi)

```
┌───── minute (0-59)
│ ┌───── hour (0-23)
│ │ ┌───── day of month (1-31)
│ │ │ ┌───── month (1-12)
│ │ │ │ ┌───── day of week (0-6, 0=Sunday)
│ │ │ │ │
* * * * *
```

Esempi:

| Pianificazione | Significato |
|----------|---------|
| `0 * * * *` | Ogni ora |
| `*/15 * * * *` | Ogni 15 minuti |
| `0 9 * * 1-5` | Giorni feriali alle 9:00 |
| `0 0 * * 0` | Ogni domenica a mezzanotte |
| `0 0 1 * *` | Il primo di ogni mese a mezzanotte |

### Intervallo intero (secondi)

Per intervalli semplici, passi un intero:

```json
{ "schedule": "300" }  // Every 5 minutes
```

## Restrizioni sugli endpoint

> [!WARNING]
> Gli endpoint devono essere URL `http://` o `https://` che puntano a:
> - La stessa istanza Synapse (es. `http://synapse:12800/memory/recall`)
> - URL HTTPS pubblici (no IP privati, no localhost, no IP di metadata)

Questo previene attacchi SSRF in cui una mente compromessa potrebbe pianificare
richieste a servizi interni.

## Modelli comuni

### Richiamo memoria orario (per agenti LLM)

```bash
curl -X POST .../cron -d '{
  "schedule": "0 * * * *",
  "endpoint": "https://synapse.schaefer.zone/memory/recall",
  "method": "GET",
  "headers": {"Authorization": "Bearer YOUR_MIND_KEY"}
}'
```

### Backup giornaliero

```bash
curl -X POST .../cron -d '{
  "schedule": "0 2 * * *",
  "endpoint": "https://synapse.schaefer.zone/memory/mind-export",
  "method": "GET",
  "headers": {"Authorization": "Bearer YOUR_MIND_KEY"}
}'
```

### Polling chat periodico (ogni 5 minuti)

```bash
curl -X POST .../cron -d '{
  "schedule": "300",
  "endpoint": "https://synapse.schaefer.zone/chat/poll",
  "method": "GET",
  "headers": {"Authorization": "Bearer YOUR_MIND_KEY"}
}'
```

### Attivazione report settimanale

```bash
curl -X POST .../cron -d '{
  "schedule": "0 9 * * 1",
  "endpoint": "https://my-app.com/weekly-report",
  "method": "POST",
  "body": "{\"mind_id\": \"m_xyz789\"}",
  "headers": {"Content-Type": "application/json", "X-API-Key": "my-secret"}
}'
```

## Prossimi passi

- [API Variables](/docs/api/variables)
- [API Webhooks](/docs/api/webhooks)
