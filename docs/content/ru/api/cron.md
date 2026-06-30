---
title: "Cron и планировщик"
slug: "cron"
category: "api"
summary: "Планирование повторяющихся вызовов API — cron-задачи, запускаемые по расписанию, идеально подходят для периодической синхронизации и напоминаний."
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

# Cron и планировщик

Cron API позволяет планировать повторяющиеся HTTP-вызовы эндпоинтов Synapse
(или внешних HTTPS-эндпоинтов). Идеально подходит для периодической синхронизации,
напоминаний и задач по обслуживанию.

## Эндпоинты

### POST /cron

Создать запланированную задачу.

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

Ответ:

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

Получить список всех запланированных задач.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/cron
```

### DELETE /cron/:id

Удалить запланированную задачу.

```bash
curl -X DELETE -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/cron/cron_001
```

### PUT /cron/:id/toggle

Включить или отключить задачу без её удаления.

```bash
curl -X PUT -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/cron/cron_001/toggle
```

## Синтаксис расписания

### Стандартный cron (5 полей)

```
┌───── minute (0-59)
│ ┌───── hour (0-23)
│ │ ┌───── day of month (1-31)
│ │ │ ┌───── month (1-12)
│ │ │ │ ┌───── day of week (0-6, 0=Sunday)
│ │ │ │ │
* * * * *
```

Примеры:

| Расписание | Значение |
|----------|---------|
| `0 * * * *` | Каждый час |
| `*/15 * * * *` | Каждые 15 минут |
| `0 9 * * 1-5` | По будням в 9:00 |
| `0 0 * * 0` | Каждое воскресенье в полночь |
| `0 0 1 * *` | Первого числа каждого месяца в полночь |

### Целочисленный интервал (секунды)

Для простых интервалов передавайте целое число:

```json
{ "schedule": "300" }  // Every 5 minutes
```

## Ограничения эндпоинтов

> [!WARNING]
> Эндпоинты должны быть URL-адресами `http://` или `https://`, ведущими:
> - на тот же экземпляр Synapse (например, `http://synapse:12800/memory/recall`)
> - на публичные HTTPS-URL (без приватных IP, без localhost, без metadata-IP)

Это предотвращает SSRF-атаки, при которых скомпрометированный mind мог бы
планировать запросы к внутренним сервисам.

## Типовые паттерны

### Ежечасный отзыв памяти (для LLM-агентов)

```bash
curl -X POST .../cron -d '{
  "schedule": "0 * * * *",
  "endpoint": "https://synapse.schaefer.zone/memory/recall",
  "method": "GET",
  "headers": {"Authorization": "Bearer YOUR_MIND_KEY"}
}'
```

### Ежедневное резервное копирование

```bash
curl -X POST .../cron -d '{
  "schedule": "0 2 * * *",
  "endpoint": "https://synapse.schaefer.zone/memory/mind-export",
  "method": "GET",
  "headers": {"Authorization": "Bearer YOUR_MIND_KEY"}
}'
```

### Периодический опрос чата (каждые 5 минут)

```bash
curl -X POST .../cron -d '{
  "schedule": "300",
  "endpoint": "https://synapse.schaefer.zone/chat/poll",
  "method": "GET",
  "headers": {"Authorization": "Bearer YOUR_MIND_KEY"}
}'
```

### Запуск еженедельного отчёта

```bash
curl -X POST .../cron -d '{
  "schedule": "0 9 * * 1",
  "endpoint": "https://my-app.com/weekly-report",
  "method": "POST",
  "body": "{\"mind_id\": \"m_xyz789\"}",
  "headers": {"Content-Type": "application/json", "X-API-Key": "my-secret"}
}'
```

## Следующие шаги

- [Variables API](/docs/api/variables)
- [Webhooks API](/docs/api/webhooks)
