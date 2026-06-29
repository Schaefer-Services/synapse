---
title: "Автоматизация через вебхуки"
slug: "webhook-automation"
category: "guides"
summary: "Запускайте внешние системы при изменении памяти — синхронизация, уведомления, автоматизация."
audience: ["human", "llm"]
tags: ["guide", "webhooks", "automation", "integration"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# Автоматизация через вебхуки

Вебхуки позволяют запускать внешние системы при наступлении событий Synapse.
Это руководство описывает типовые паттерны автоматизации.

## Частые паттерны

### Паттерн 1: уведомление о критичной памяти

Отправка Slack-сообщения при сохранении критичной памяти:

```python
# Webhook handler (your server)
@app.post("/webhook")
async def handle(request):
    payload = await request.json()
    
    # Verify signature
    if not verify_signature(payload, request.headers):
        return 401
    
    if payload["event"] == "memory.store":
        memory = payload["data"]
        if memory.get("priority") == "critical":
            # Send Slack notification
            await slack.post(
                f"🚨 Critical memory stored: {memory['key']}\n{memory['content'][:200]}"
            )
    
    return 200
```

Регистрация вебхука:

```bash
curl -X POST https://synapse.schaefer.zone/webhooks \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://my-app.com/webhook",
    "events": "memory.store",
    "secret": "my-hmac-secret"
  }'
```

### Паттерн 2: синхронизация с внешней системой

Синхронизация памяти с Notion, Obsidian или любой внешней базой знаний:

```python
@app.post("/webhook")
async def sync_to_notion(request):
    payload = await request.json()
    
    if payload["event"] == "memory.store":
        memory = payload["data"]
        # Create Notion page
        await notion.create_page(
            title=memory["key"],
            content=memory["content"],
            tags=memory.get("tags", [])
        )
    
    elif payload["event"] == "memory.delete":
        # Delete from Notion
        await notion.delete_page(memory_id=payload["data"]["id"])
    
    return 200
```

### Паттерн 3: запуск CI/CD

Запуск развёртывания при сохранении памяти о «релизе»:

```python
@app.post("/webhook")
async def trigger_deploy(request):
    payload = await request.json()
    
    if payload["event"] == "memory.store":
        memory = payload["data"]
        if memory.get("key", "").startswith("release_"):
            # Trigger GitLab pipeline
            await gitlab.trigger_pipeline(
                project="synapse",
                ref="main",
                variables={"RELEASE_MEMORY_ID": memory["id"]}
            )
    
    return 200
```

### Паттерн 4: пробуждение агента при сообщении человека

Запуск LLM-агента, когда человек отправляет сообщение в чат:

```python
@app.post("/webhook")
async def wake_agent(request):
    payload = await request.json()
    
    if payload["event"] == "chat.message_received":
        message = payload["data"]
        # Queue agent processing job
        await job_queue.enqueue(
            "process_message",
            message_id=message["id"],
            content=message["content"]
        )
    
    return 200
```

### Паттерн 5: агрегация метрик

Отслеживание роста памяти, активности чата, завершения задач:

```python
@app.post("/webhook")
async def track_metrics(request):
    payload = await request.json()
    event = payload["event"]
    
    metrics = {
        "memory.store": "memories_stored_total",
        "memory.delete": "memories_deleted_total",
        "chat.message_received": "messages_received_total",
        "task.created": "tasks_created_total",
        "task.completed": "tasks_completed_total",
    }
    
    if event in metrics:
        await prometheus.increment(metrics[event])
    
    return 200
```

## Проверка подписи

Всегда проверяйте подписи вебхуков для предотвращения подмены:

```python
import hmac
import hashlib

def verify_signature(payload_body: bytes, headers, secret: str) -> bool:
    signature = headers.get("X-Synapse-Signature", "")
    if not signature.startswith("sha256="):
        return False
    
    expected = hmac.new(
        secret.encode(),
        payload_body,
        hashlib.sha256
    ).hexdigest()
    
    return hmac.compare_digest(f"sha256={expected}", signature)
```

## Логика повторов

Synapse повторяет неудачные вебхуки с экспоненциальной задержкой. Ваш обработчик должен:

1. **Быстро возвращать 200** — не делайте тяжёлую работу синхронно
2. **Ставить работу в очередь** — используйте фоновую систему задач
3. **Быть идемпотентным** — одно событие может быть доставлено дважды

```python
@app.post("/webhook")
async def handle(request):
    payload = await request.json()
    # Queue for async processing
    await job_queue.enqueue("process_webhook", payload)
    # Return immediately
    return 200
```

## Отладка вебхуков

### Проверка истории доставок

Доставки вебхуков логируются. Проверьте недавние доставки вашего вебхука:

```bash
# Get webhook details including recent deliveries
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks/wh_001
```

### Ручное тестирование вебхука

```bash
# Trigger a test event
curl -X POST https://synapse.schaefer.zone/webhooks/wh_001/test \
  -H "Authorization: Bearer YOUR_MIND_KEY"
```

### Частые проблемы

| Проблема | Решение |
|-------|-----|
| 4xx ответы | Проверьте, что обработчик возвращает 200 |
| 5xx ответы | Ошибка сервера — проверьте логи приложения |
| Тайм-аут | Возвращайте 200 быстро, ставьте работу в очередь асинхронно |
| Дублирующиеся доставки | Сделайте обработчик идемпотентным |
| Несовпадение подписи | Проверьте, что секрет корректен |

## Лучшие практики

> [!TIP]
> - **Всегда проверяйте подписи** — никогда не пропускайте это
> - **Возвращайте 200 быстро** — не блокируйте Synapse
> - **Будьте идемпотентны** — обрабатывайте дублирующиеся доставки
> - **Используйте конкретные события** — `memory.store`, а не `*`
> - **Мониторьте неудачи доставки** — настройте оповещения

## Следующие шаги

- [Webhooks API](/docs/api/webhooks)
- [Cron и планировщик](/docs/api/cron)
- [Постоянный LLM-агент](/docs/guides/persistent-llm-agent)
