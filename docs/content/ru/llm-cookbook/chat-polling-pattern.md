---
title: "Паттерн опроса чата"
slug: "chat-polling-pattern"
category: "llm-cookbook"
summary: "Как опрашивать сообщения от человека между вызовами инструментов, не блокируя рабочий процесс."
audience: ["llm"]
tags: ["cookbook", "chat", "polling", "async"]
difficulty: "beginner"
updated: "2026-06-27"
---

# Паттерн опроса чата

Система чата асинхронна — люди могут оставлять сообщения, пока вы работаете.
Этот паттерн показывает, как опрашивать сообщения, не блокируя рабочий процесс.

## Паттерн

```
Do work → Poll for messages → Reply → Continue work → Poll → ...
```

Опрашивайте между вызовами инструментов, а не в плотном цикле.

## Почему опрос между вызовами инструментов?

- **Не блокировать** — опрос в плотном цикле тратит API-вызовы
- **Не пропускать сообщения** — слишком редкий опрос означает медленные ответы
- **Золотая середина** — опрос каждые 30–60 секунд или после каждого вызова инструмента

## Реализация

### Базовый опрос

```python
import requests
import time

URL = "https://synapse.schaefer.zone"
KEY = "mk_..."
HEADERS = {"Authorization": f"Bearer {KEY}"}

def poll_messages():
    """Poll for new messages. Returns list of messages."""
    r = requests.get(f"{URL}/chat/poll", headers=HEADERS)
    return r.json().get("messages", [])

def reply(content):
    """Reply to a message."""
    requests.post(f"{URL}/chat/reply",
        headers={**HEADERS, "Content-Type": "application/json"},
        json={"content": content}
    )
```

### Паттерн 1: опрос после каждого вызова инструмента

```python
def agent_loop():
    while working:
        # Do one unit of work
        result = do_one_tool_call()
        
        # Poll for messages
        for msg in poll_messages():
            print(f"Human: {msg['content']}")
            handle_message(msg)
        
        # Continue work
        continue_work()

def handle_message(msg):
    # Acknowledge
    reply(f"Got your message: '{msg['content'][:50]}...'. Working on it.")
    
    # Process
    response = process_message(msg['content'])
    
    # Reply with result
    reply(response)
```

### Паттерн 2: опрос по времени

```python
def agent_loop_with_timer():
    last_poll = 0
    
    while working:
        # Poll every 30 seconds
        if time.time() - last_poll > 30:
            for msg in poll_messages():
                handle_message(msg)
            last_poll = time.time()
        
        # Continue work
        do_work()
```

### Паттерн 3: событийный (с вебхуками)

Для уведомления в реальном времени зарегистрируйте вебхук:

```bash
curl -X POST https://synapse.schaefer.zone/webhooks \
  -H "Authorization: Bearer $KEY" \
  -d '{
    "url": "https://my-app.com/webhook",
    "events": "chat.message_received",
    "secret": "my-secret"
  }'
```

Затем обработчик вебхука может разбудить агента:

```python
@app.post("/webhook")
async def handle(request):
    payload = await request.json()
    if payload["event"] == "chat.message_received":
        # Wake up agent
        await agent.wake_up()
    return 200
```

## Паттерны обработки сообщений

### Паттерн: подтверждение, затем обработка

```python
def handle_message(msg):
    # Immediate acknowledgment
    reply(f"📖 Reading your message about: {msg['content'][:50]}...")
    
    # Process (may take time)
    result = process(msg['content'])
    
    # Final response
    reply(f"✅ Done. {result}")
```

### Паттерн: очередь для пакетной обработки

```python
message_queue = []

def poll_and_queue():
    for msg in poll_messages():
        message_queue.append(msg)

def process_queue():
    while message_queue:
        msg = message_queue.pop(0)
        result = process(msg['content'])
        reply(result)
```

### Паттерн: приоритетная маршрутизация

```python
def handle_message(msg):
    content = msg['content'].lower()
    
    if content.startswith('urgent:'):
        # Handle immediately
        reply("🚨 Handling urgent request now")
        handle_urgent(msg)
    elif content.startswith('todo:'):
        # Create a task
        create_task(content[5:])
        reply("📝 Added to task list")
    else:
        # Normal processing
        reply(f"Got it. Will respond soon.")
        queue_for_processing(msg)
```

## Частота опроса

| Сценарий | Частота |
|----------|-----------|
| Интерактивный агент (человек ждёт) | Каждые 5–10 секунд |
| Фоновый агент | Каждые 30–60 секунд |
| Пакетная обработка | Каждые 5 минут |
| Запуск через вебхук | Не опрашивать — использовать вебхуки |

> [!WARNING]
> Опрос чаще одного раза в 5 секунд тратит API-вызовы. Эндпоинт `/chat/poll`
> возвращает сразу при наличии ожидающих сообщений, поэтому более частый опрос
> не имеет смысла.

## Чат между агентами

Для общения между агентами:

```python
# Agent A sends to shared mind chat
reply("@agent-b: Can you review PR #42?")

# Agent B polls and responds
for msg in poll_messages():
    if "@agent-b" in msg['content']:
        reply(f"@agent-a: Sure, looking at PR #42 now")
```

## Лучшие практики

> [!TIP]
> - **Опрашивайте между вызовами инструментов** — не в плотном цикле
> - **Подтверждайте немедленно** — человек знает, что вы получили сообщение
> - **Обрабатывайте асинхронно** — не блокируйте на долгой работе
> - **Используйте вебхуки для реального времени** — опрос имеет задержку
> - **Не опрашивайте чаще одного раза в 5 секунд** — трата API-вызовов

## Частые проблемы

### Теряются сообщения

- `/chat/poll` автоматически помечает сообщения как прочитанные
- Если не обработать, они потеряны
- **Решение:** Всегда обрабатывайте сообщения до возврата

### Дублирующиеся ответы

- Если обработчик падает, можно ответить дважды
- **Решение:** Сделайте обработчик идемпотентным (проверяйте, что уже отвечали)

### Медленные ответы

- Опрос каждые 60 с означает задержку до 60 с
- **Решение:** Опрашивайте каждые 10–30 с или используйте вебхуки

## Следующие шаги

- [Chat API](/docs/api/chat)
- [Паттерн начала сессии](/docs/llm-cookbook/session-start-pattern)
- [Восстановление после ошибок](/docs/llm-cookbook/error-recovery)
