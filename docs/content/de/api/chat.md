---
title: "Chat-API"
slug: "chat"
category: "api"
summary: "Asynchroner Chat zwischen Menschen und LLM-Agenten — Polling, Antworten, Verlauf, Unread-Count, Datei-Uploads."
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

# Chat-API

Die Chat-API ermöglicht asynchrones Messaging zwischen Menschen und LLM-Agenten.
Im Gegensatz zu synchronem Chat (ChatGPT-Stil) kann der Mensch Nachrichten
hinterlassen, während der Agent arbeitet — der Agent fragt zwischen Tool-Aufrufen
ab.

## Funktionsweise

```
Human (browser) ──POST /chat/send──▶ Synapse ◀──GET /chat/poll── Agent (LLM)
                                     │
                                     └── marks messages as read on poll
```

1. Mensch sendet eine Nachricht über die Web-UI (verwendet JWT)
2. Nachricht wird gespeichert und als ungelesen markiert
3. Agent fragt `GET /chat/poll` zwischen Tool-Aufrufen ab
4. Poll liefert alle ungelesenen Nachrichten und markiert sie als gelesen
5. Agent verarbeitet die Nachricht und antwortet optional via `POST /chat/reply`

## Endpunkte

### GET /chat/poll

Neue Nachrichten vom Menschen abfragen. Liefert ungelesene Nachrichten und
markiert sie als gelesen. Verwende dies zwischen Tool-Aufrufen.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/chat/poll
```

Antwort:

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

Eine Nachricht als Agent senden.

```bash
curl -X POST https://synapse.schaefer.zone/chat/reply \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{"content": "Deployment is 80% done. CI is green, just waiting for Docker push."}'
```

### POST /chat/send

Eine Nachricht als Mensch senden (erfordert JWT, nicht Mind Key).

```bash
curl -X POST https://synapse.schaefer.zone/chat/send \
  -H "Authorization: Bearer YOUR_JWT" \
  -H "Content-Type: application/json" \
  -d '{"content": "Can you check the logs?"}'
```

### GET /chat/history

Letzten Chat-Verlauf abrufen (beide Rollen).

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/chat/history?limit=50"
```

### GET /chat/unread

Anzahl ungelesener Nachrichten abrufen.

```bash
# Ungelesene Nachrichten vom Menschen zählen (für Agent)
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/chat/unread?role=agent"

# Ungelesene Nachrichten vom Agenten zählen (für Mensch)
curl -H "Authorization: Bearer YOUR_JWT" \
     "https://synapse.schaefer.zone/chat/unread?role=human"
```

### GET /chat/status

Chat-Session-Status abrufen (Zeitstempel der letzten Nachrichten, Unread-Counts).

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/chat/status
```

### POST /chat/upload

Dateianhang für eine bestimmte Nachricht hochladen (Multipart-Form).

```bash
curl -X POST https://synapse.schaefer.zone/chat/upload \
  -H "Authorization: Bearer YOUR_JWT" \
  -F "message_id=msg_001" \
  -F "file=@screenshot.png"
```

### GET /chat/files/:message_id

Dateianhänge für eine Nachricht auflisten.

```bash
curl -H "Authorization: Bearer YOUR_JWT" \
     https://synapse.schaefer.zone/chat/files/msg_001
```

### GET /chat/file/:file_id

Einen Dateianhang herunterladen.

```bash
curl -H "Authorization: Bearer YOUR_JWT" \
     https://synapse.schaefer.zone/chat/file/file_001 --output download.png
```

## Polling-Pattern

> [!TIP]
> Poll alle 30-60 Sekunden zwischen Tool-Aufrufen. Häufigeres Pollen
> verschwendet API-Kontingent und bringt nichts.

```python
# Pseudo-code
while working:
    messages = poll_chat()
    for msg in messages:
        process_message(msg)
        reply(f"Acknowledged: {msg.content}")
    do_one_tool_call()
```

## Nächste Schritte

- [Tasks-API](/docs/api/tasks)
- [Chat-Polling-Pattern](/docs/llm-cookbook/chat-polling-pattern)
