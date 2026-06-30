---
title: "Webhooks-API"
slug: "webhooks"
category: "api"
summary: "HTTP-Callbacks für Memory-, Chat- und Task-Events registrieren — benachrichtigt werden, wenn sich Daten ändern."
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

# Webhooks-API

Webhooks ermöglichen den Empfang von HTTP-Callbacks, wenn in Synapse Events
auftreten. Perfekt, um externe Automatisierungen auszulösen, Benachrichtigungen
zu versenden oder zu anderen Systemen zu synchronisieren.

## Endpunkte

### POST /webhooks

Einen neuen Webhook registrieren.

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

Antwort:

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

Alle Webhooks des aktuellen Minds auflisten.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks
```

### GET /webhooks/:id

Einen einzelnen Webhook abrufen.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks/wh_001
```

### PUT /webhooks/:id

Einen Webhook aktualisieren (URL, Events, Secret oder Enabled-Flag).

```bash
curl -X PUT https://synapse.schaefer.zone/webhooks/wh_001 \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{"enabled": false}'
```

### DELETE /webhooks/:id

Einen Webhook löschen.

```bash
curl -X DELETE -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks/wh_001
```

## Event-Typen

| Pattern | Feuert bei |
|---------|------------|
| `memory.*` | Beliebiges Memory-Event |
| `memory.store` | Neuer Memory gespeichert |
| `memory.update` | Memory aktualisiert |
| `memory.delete` | Memory gelöscht |
| `chat.*` | Beliebiges Chat-Event |
| `chat.message_received` | Neue Nachricht vom Menschen |
| `task.*` | Beliebiges Task-Event |
| `task.created` | Neuer Task angelegt |
| `task.completed` | Task als erledigt markiert |
| `*` | Alle Events |

## Webhook-Payload

Wenn ein Event feuert, sendet Synapse ein POST an deine URL:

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

## Signatur-Verifikation

Wenn du ein `secret` setzt, signiert Synapse jeden Payload mit HMAC-SHA256:

```
X-Synapse-Signature: sha256=<hex-hmac>
```

In deinem Handler verifizieren:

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

## Pattern: Echtzeit-Sync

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

## Nächste Schritte

- [Cron & Scheduler](/docs/api/cron)
- [Webhook-Automation-Guide](/docs/guides/webhook-automation)
