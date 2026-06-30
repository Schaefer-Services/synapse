---
title: "Webhooks API"
slug: "webhooks"
category: "api"
summary: "Bellek, sohbet ve görev olayları için HTTP geri aramaları kaydetme — veriler değiştiğinde bildirim alın."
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

Webhook'lar, Synapse'ta olaylar gerçekleştiğinde HTTP geri aramaları almanızı sağlar. Harici otomasyon tetiklemek, bildirimler göndermek veya diğer sistemlerle senkronize etmek için mükemmeldir.

## Uç Noktalar

### POST /webhooks

Yeni bir webhook kaydet.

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

Yanıt:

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

Mevcut mind için tüm webhook'ları listele.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks
```

### GET /webhooks/:id

Tek bir webhook al.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks/wh_001
```

### PUT /webhooks/:id

Bir webhook'u güncelle (URL, olaylar, gizli anahtar veya etkin bayrağı).

```bash
curl -X PUT https://synapse.schaefer.zone/webhooks/wh_001 \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{"enabled": false}'
```

### DELETE /webhooks/:id

Bir webhook'u sil.

```bash
curl -X DELETE -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks/wh_001
```

## Olay Tipleri

| Desen | Ne zaman tetiklenir |
|---------|------------|
| `memory.*` | Herhangi bir bellek olayı |
| `memory.store` | Yeni bellek saklandı |
| `memory.update` | Bellek güncellendi |
| `memory.delete` | Bellek silindi |
| `chat.*` | Herhangi bir sohbet olayı |
| `chat.message_received` | İnsandan yeni mesaj |
| `task.*` | Herhangi bir görev olayı |
| `task.created` | Yeni görev oluşturuldu |
| `task.completed` | Görev tamamlandı olarak işaretlendi |
| `*` | Tüm olaylar |

## Webhook Yükü

Bir olay tetiklendiğinde Synapse URL'nize POST yapar:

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

## İmza Doğrulama

Bir `secret` ayarlarsanız, Synapse her yükü HMAC-SHA256 ile imzalar:

```
X-Synapse-Signature: sha256=<hex-hmac>
```

İşleyicinizde doğrulayın:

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

## Desen: Gerçek Zamanlı Senkronizasyon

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

## Sonraki Adımlar

- [Cron & Zamanlayıcı](/docs/api/cron)
- [Webhook Otomasyon Rehberi](/docs/guides/webhook-automation)
