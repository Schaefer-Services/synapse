---
title: "Webhooks API"
slug: "webhooks"
category: "api"
summary: "Реєстрація HTTP-зворотних викликів для подій пам'яті, чату та завдань — отримуйте сповіщення при зміні даних."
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

Webhooks дозволяють отримувати HTTP-зворотні виклики, коли в Synapse відбуваються
події. Ідеально підходить для запуску зовнішньої автоматизації, надсилання
сповіщень або синхронізації з іншими системами.

## Кінцеві точки

### POST /webhooks

Зареєструвати новий webhook.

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

Відповідь:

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

Список усіх webhook-ів для поточного mind-у.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks
```

### GET /webhooks/:id

Отримати один webhook.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks/wh_001
```

### PUT /webhooks/:id

Оновити webhook (URL, події, секрет або прапорець enabled).

```bash
curl -X PUT https://synapse.schaefer.zone/webhooks/wh_001 \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{"enabled": false}'
```

### DELETE /webhooks/:id

Видалити webhook.

```bash
curl -X DELETE -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks/wh_001
```

## Типи подій

| Шаблон | Спрацьовує коли |
|---------|------------|
| `memory.*` | Будь-яка подія пам'яті |
| `memory.store` | Збережено новий спогад |
| `memory.update` | Спогад оновлено |
| `memory.delete` | Спогад видалено |
| `chat.*` | Будь-яка подія чату |
| `chat.message_received` | Нове повідомлення від людини |
| `task.*` | Будь-яка подія завдання |
| `task.created` | Створено нове завдання |
| `task.completed` | Завдання позначено як виконане |
| `*` | Усі події |

## Корисне навантаження webhook

Коли подія спрацьовує, Synapse надсилає POST на ваш URL:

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

## Перевірка підпису

Якщо ви встановили `secret`, Synapse підписує кожне корисне навантаження через HMAC-SHA256:

```
X-Synapse-Signature: sha256=<hex-hmac>
```

Перевірка у вашому обробнику:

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

## Шаблон: синхронізація в реальному часі

```python
# Ваш обробник webhook
@app.post("/webhook")
async def handle_webhook(request):
    body = await request.body()
    signature = request.headers.get("X-Synapse-Signature", "")
    if not verify_signature(body, signature, WEBHOOK_SECRET):
        return 401

    event = json.loads(body)
    if event["event"] == "memory.store":
        # Синхронізація з іншою системою
        sync_to_external(event["data"])
    elif event["event"] == "chat.message_received":
        # Запуск пробудження агента
        notify_agent(event["data"])
```

## Наступні кроки

- [Cron та планувальник](/docs/api/cron)
- [Посібник з автоматизації webhook-ів](/docs/guides/webhook-automation)
