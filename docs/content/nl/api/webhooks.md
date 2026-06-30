---
title: "Webhooks API"
slug: "webhooks"
category: "api"
summary: "Registreer HTTP-callbacks voor memory-, chat- en taak-gebeurtenissen — wordt op de hoogte gesteld wanneer data verandert."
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

Met webhooks kunt u HTTP-callbacks ontvangen wanneer er gebeurtenissen plaatsvinden in
Synapse. Perfect voor het triggeren van externe automatisering, het sturen van meldingen
of het synchroniseren met andere systemen.

## Eindpunten

### POST /webhooks

Registreer een nieuwe webhook.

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

Respons:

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

Toon alle webhooks voor de huidige mind.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks
```

### GET /webhooks/:id

Haal één webhook op.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks/wh_001
```

### PUT /webhooks/:id

Werk een webhook bij (URL, events, secret of enabled-vlag).

```bash
curl -X PUT https://synapse.schaefer.zone/webhooks/wh_001 \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{"enabled": false}'
```

### DELETE /webhooks/:id

Verwijder een webhook.

```bash
curl -X DELETE -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks/wh_001
```

## Gebeurtenistypen

| Patroon | Vuurt bij |
|---------|-----------|
| `memory.*` | Elke memory-gebeurtenis |
| `memory.store` | Nieuwe herinnering opgeslagen |
| `memory.update` | Herinnering bijgewerkt |
| `memory.delete` | Herinnering verwijderd |
| `chat.*` | Elke chat-gebeurtenis |
| `chat.message_received` | Nieuw bericht van mens |
| `task.*` | Elke taak-gebeurtenis |
| `task.created` | Nieuwe taak aangemaakt |
| `task.completed` | Taak als voltooid gemarkeerd |
| `*` | Alle gebeurtenissen |

## Webhook-payload

Wanneer een gebeurtenis vuurt, POST Synapse naar uw URL:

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

## Handtekeningverificatie

Als u een `secret` instelt, ondertekent Synapse elke payload met HMAC-SHA256:

```
X-Synapse-Signature: sha256=<hex-hmac>
```

Verifieer in uw handler:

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

## Patroon: realtime synchronisatie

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

## Volgende stappen

- [Cron & Scheduler](/docs/api/cron)
- [Webhook Automation-handleiding](/docs/guides/webhook-automation)
