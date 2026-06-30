---
title: "Webhooks API"
slug: "webhooks"
category: "api"
summary: "Регистрация HTTP-колбэков для событий памяти, чата и задач — получайте уведомления при изменении данных."
audience: ["human", "llm"]
tags: ["api", "webhooks", "automation", "events"]
difficulty: "intermediate"
updated: "2026-06-27"
llm_context: "|"
  Auth: Mind Key
  Register: POST /webhooks { url, events, secret? }
  List: GET /webhooks
  Get: GET /webhooks/:id
  Update: PUT /webhooks/:id { url?, events?, secret?, enabled? }
  Delete: DELETE /webhooks/:id
  Events: memory.*, memory.store, memory.update, memory.delete, chat.*, chat.message_received, task.*, task.created, task.completed
  Secret: HMAC-SHA256 signed payload, sent in X-Synapse-Signature header
  Pattern: register webhook → receive POST → process event → call Synapse API
---

# Webhooks API

Вебхуки позволяют получать HTTP-колбэки при наступлении событий в Synapse. Идеально
подходит для запуска внешней автоматизации, отправки уведомлений или синхронизации
с другими системами.

## Эндпоинты

### POST /webhooks

Зарегистрировать новый вебхук.

```bash
curl -X POST https://synapse.schaefer.zone/webhooks \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://my-app.com/webhook",
    "events": "memory.*",
    "secret": "my-hmac-secret-min-8-chars"
  }'
```

Ответ:

```json
{
  "id": "wh_001",
  "url": "https://my-app.com/webhook",
  "events": ["memory.*"],
  "enabled": true,
  "created_at": "2026-06-27T..."
}
```

### GET /webhooks

Получить список всех вебхуков текущего mind.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks
```

### GET /webhooks/:id

Получить один вебхук.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks/wh_001
```

### PUT /webhooks/:id

Обновить вебхук (URL, события, секрет или флаг включения).

```bash
curl -X PUT https://synapse.schaefer.zone/webhooks/wh_001 \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{"enabled": false}'
```

### DELETE /webhooks/:id

Удалить вебхук.

```bash
curl -X DELETE -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks/wh_001
```

## Типы событий

| Шаблон | Срабатывает, когда |
|---------|------------|
| `memory.*` | Любое событие памяти |
| `memory.store` | Сохранено новое воспоминание |
| `memory.update` | Воспоминание обновлено |
| `memory.delete` | Воспоминание удалено |
| `chat.*` | Любое событие чата |
| `chat.message_received` | Новое сообщение от человека |
| `task.*` | Любое событие задачи |
| `task.created` | Создана новая задача |
| `task.completed` | Задача помечена выполненной |
| `*` | Все события |

## Payload вебхука

При наступлении события Synapse выполняет POST на ваш URL:

```json
{
  "event": "memory.store",
  "timestamp": "2026-06-27T...",
  "mind_id": "m_xyz789",
  "data": {
    "id": "mem_001",
    "category": "fact",
    "key": "user_name",
    "content": "Michael Schäfer"
  }
}
```

## Проверка подписи

Если вы установили `secret`, Synapse подписывает каждый payload с помощью HMAC-SHA256:

```
X-Synapse-Signature: sha256=<hex-hmac>
```

Проверка в обработчике:

```python
import hmac, hashlib

def verify_signature(payload_body: bytes, signature: str, secret: str) -> bool:
    expected = hmac.new(
        secret.encode(),
        payload_body,
        hashlib.sha256
    ).hexdigest()
    return hmac.compare_digest(f"sha256={expected}", signature)
```

## Паттерн: синхронизация в реальном времени

```python
# Your webhook handler
@app.post("/webhook")
async def handle_webhook(request):
    body = await request.body()
    signature = request.headers.get("X-Synapse-Signature", "")
    if not verify_signature(body, signature, WEBHOOK_SECRET):
        return 401

    event = json.loads(body)
    if event["event"] == "memory.store":
        # Sync to another system
        sync_to_external(event["data"])
    elif event["event"] == "chat.message_received":
        # Trigger agent wake-up
        notify_agent(event["data"])
```

## Следующие шаги

- [Cron и планировщик](/docs/api/cron)
- [Руководство по автоматизации через вебхуки](/docs/guides/webhook-automation)
