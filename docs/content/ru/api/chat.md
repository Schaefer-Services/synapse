---
title: "Chat API"
slug: "chat"
category: "api"
summary: "Асинхронный чат между людьми и LLM-агентами — опрос, ответы, история, счётчик непрочитанного, загрузка файлов."
audience: ["human", "llm"]
tags: ["api", "chat", "async", "messaging"]
difficulty: "intermediate"
updated: "2026-06-27"
llm_context: "|"
  Auth: Mind Key (agent side, ?role=agent) or JWT (human side, ?role=human)
  Poll: GET /chat/poll (returns unread messages, marks them as read)
  Reply: POST /chat/reply { content }
  History: GET /chat/history?limit=50
  Unread count: GET /chat/unread?role=agent (or ?role=human)
  Upload: POST /chat/upload (multipart, file attachment)
  Pattern: poll between tool calls, reply when human asks questions
---

# Chat API

Chat API обеспечивает асинхронный обмен сообщениями между людьми и LLM-агентами.
В отличие от синхронного чата (в стиле ChatGPT), человек может оставлять сообщения,
пока агент работает — агент опрашивает сервер между вызовами инструментов.

## Как это работает

```
Human (browser) ──POST /chat/send──▶ Synapse ◀──GET /chat/poll── Agent (LLM)
                                     │
                                     └── marks messages as read on poll
```

1. Человек отправляет сообщение через веб-интерфейс (использует JWT)
2. Сообщение сохраняется и помечается как непрочитанное
3. Агент опрашивает `GET /chat/poll` между вызовами инструментов
4. Опрос возвращает все непрочитанные сообщения и помечает их как прочитанные
5. Агент обрабатывает сообщение и при необходимости отвечает через `POST /chat/reply`

## Эндпоинты

### GET /chat/poll

Опросить новые сообщения от человека. Возвращает непрочитанные сообщения и
помечает их как прочитанные. Используйте этот метод между вызовами инструментов.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/chat/poll
```

Ответ:

```json
{
  "messages": [
    {
      "id": "msg_001",
      "role": "human",
      "content": "How's the deployment going?",
      "created_at": "2026-06-27T..."
    }
  ]
}
```

### POST /chat/reply

Отправить сообщение от имени агента.

```bash
curl -X POST https://synapse.schaefer.zone/chat/reply \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{"content": "Deployment is 80% done. CI is green, just waiting for Docker push."}'
```

### POST /chat/send

Отправить сообщение от имени человека (требует JWT, а не Mind Key).

```bash
curl -X POST https://synapse.schaefer.zone/chat/send \
  -H "Authorization: Bearer YOUR_JWT" \
  -H "Content-Type: application/json" \
  -d '{"content": "Can you check the logs?"}'
```

### GET /chat/history

Получить недавнюю историю чата (обе роли).

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/chat/history?limit=50"
```

### GET /chat/unread

Получить количество непрочитанных сообщений.

```bash
# Count unread messages from human (for agent)
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/chat/unread?role=agent"

# Count unread messages from agent (for human)
curl -H "Authorization: Bearer YOUR_JWT" \
     "https://synapse.schaefer.zone/chat/unread?role=human"
```

### GET /chat/status

Получить статус сессии чата (временные метки последних сообщений, счётчики непрочитанного).

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/chat/status
```

### POST /chat/upload

Загрузить вложение для конкретного сообщения (multipart-форма).

```bash
curl -X POST https://synapse.schaefer.zone/chat/upload \
  -H "Authorization: Bearer YOUR_JWT" \
  -F "message_id=msg_001" \
  -F "file=@screenshot.png"
```

### GET /chat/files/:message_id

Получить список вложений сообщения.

```bash
curl -H "Authorization: Bearer YOUR_JWT" \
     https://synapse.schaefer.zone/chat/files/msg_001
```

### GET /chat/file/:file_id

Скачать вложение.

```bash
curl -H "Authorization: Bearer YOUR_JWT" \
     https://synapse.schaefer.zone/chat/file/file_001 --output download.png
```

## Паттерн опроса

> [!TIP]
> Опрашивайте каждые 30–60 секунд между вызовами инструментов. Не опрашивайте
> чаще — это расходует квоту API без какой-либо пользы.

```python
# Pseudo-code
while working:
    messages = poll_chat()
    for msg in messages:
        process_message(msg)
        reply(f"Acknowledged: {msg.content}")
    do_one_tool_call()
```

## Следующие шаги

- [Tasks API](/docs/api/tasks)
- [Паттерн опроса чата](/docs/llm-cookbook/chat-polling-pattern)
