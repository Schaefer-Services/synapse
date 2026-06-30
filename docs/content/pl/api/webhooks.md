---
title: "Webhooks API"
slug: "webhooks"
category: "api"
summary: "Rejestrowanie wywołań zwrotnych HTTP dla zdarzeń pamięci, czatu i zadań — powiadomienia o zmianach danych."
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

Webhooki pozwalają otrzymywać wywołania zwrotne HTTP, gdy w Synapse mają miejsce
zdarzenia. Idealne do wyzwalania zewnętrznej automatyzacji, wysyłania powiadomień
lub synchronizacji z innymi systemami.

## Endpointy

### POST /webhooks

Rejestruje nowy webhook.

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

Odpowiedź:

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

Lista wszystkich webhooków dla bieżącego umysłu.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks
```

### GET /webhooks/:id

Zwraca pojedynczy webhook.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks/wh_001
```

### PUT /webhooks/:id

Aktualizuje webhook (URL, zdarzenia, sekret lub flagę enabled).

```bash
curl -X PUT https://synapse.schaefer.zone/webhooks/wh_001 \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{"enabled": false}'
```

### DELETE /webhooks/:id

Usuwa webhook.

```bash
curl -X DELETE -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks/wh_001
```

## Typy zdarzeń

| Wzorzec | Uruchamiane, gdy |
|---------|------------|
| `memory.*` | Dowolne zdarzenie pamięci |
| `memory.store` | Zapisano nowe wspomnienie |
| `memory.update` | Zaktualizowano wspomnienie |
| `memory.delete` | Usunięto wspomnienie |
| `chat.*` | Dowolne zdarzenie czatu |
| `chat.message_received` | Nowa wiadomość od człowieka |
| `task.*` | Dowolne zdarzenie zadania |
| `task.created` | Utworzono nowe zadanie |
| `task.completed` | Zadanie oznaczono jako ukończone |
| `*` | Wszystkie zdarzenia |

## Payload webhooka

Gdy wystąpi zdarzenie, Synapse wysyła POST pod podany URL:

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

## Weryfikacja podpisu

Jeśli ustawiono `secret`, Synapse podpisuje każdy payload algorytmem HMAC-SHA256:

```
X-Synapse-Signature: sha256=<hex-hmac>
```

Weryfikacja w obsłudze:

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

## Wzorzec: synchronizacja w czasie rzeczywistym

```python
# Obsługa webhooka
@app.post("/webhook")
async def handle_webhook(request):
    body = await request.body()
    signature = request.headers.get("X-Synapse-Signature", "")
    if not verify_signature(body, signature, WEBHOOK_SECRET):
        return 401

    event = json.loads(body)
    if event["event"] == "memory.store":
        # Synchronizacja do innego systemu
        sync_to_external(event["data"])
    elif event["event"] == "chat.message_received":
        # Wyzwolenie przebudzenia agenta
        notify_agent(event["data"])
```

## Następne kroki

- [Cron i Scheduler](/docs/api/cron)
- [Przewodnik automatyzacji webhookami](/docs/guides/webhook-automation)
