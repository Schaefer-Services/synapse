---
title: "Webhooks API"
slug: "webhooks"
category: "api"
summary: "Registrera HTTP-återanrop för minnes-, chatt- och uppgiftshändelser — bli meddelad när data ändras."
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

Webhooks låter er ta emot HTTP-återanrop när händelser sker i Synapse. Perfekt
för att utlösa extern automatisering, skicka aviseringar eller synkronisera till
andra system.

## Endpoints

### POST /webhooks

Registrera en ny webhook.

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

Svar:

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

Lista alla webhooks för den aktuella minden.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks
```

### GET /webhooks/:id

Hämta en enskild webhook.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks/wh_001
```

### PUT /webhooks/:id

Uppdatera en webhook (URL, händelser, secret eller enabled-flagga).

```bash
curl -X PUT https://synapse.schaefer.zone/webhooks/wh_001 \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{"enabled": false}'
```

### DELETE /webhooks/:id

Ta bort en webhook.

```bash
curl -X DELETE -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks/wh_001
```

## Händelsetyper

| Mönster | Utlöses när |
|---------|------------|
| `memory.*` | Vilken minneshändelse som helst |
| `memory.store` | Nytt minne lagrat |
| `memory.update` | Minne uppdaterat |
| `memory.delete` | Minne borttaget |
| `chat.*` | Vilken chatthändelse som helst |
| `chat.message_received` | Nytt meddelande från människa |
| `task.*` | Vilken uppgiftshändelse som helst |
| `task.created` | Ny uppgift skapad |
| `task.completed` | Uppgift markerad som slutförd |
| `*` | Alla händelser |

## Webhook-payload

När en händelse utlöses gör Synapse en POST till er URL:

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

## Signaturverifiering

Om ni sätter en `secret` signerar Synapse varje payload med HMAC-SHA256:

```
X-Synapse-Signature: sha256=<hex-hmac>
```

Verifiera i er hanterare:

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

## Mönster: Realtidssynk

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

## Nästa steg

- [Cron & Scheduler](/docs/api/cron)
- [Guide för webhook-automatisering](/docs/guides/webhook-automation)
