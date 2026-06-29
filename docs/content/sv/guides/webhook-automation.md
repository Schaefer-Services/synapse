---
title: "Webhook-automatisering"
slug: "webhook-automation"
category: "guides"
summary: "Utlös externa system när minnen ändras — synkronisera, avisera, automatisera."
audience: ["human", "llm"]
tags: ["guide", "webhooks", "automation", "integration"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# Webhook-automatisering

Webhooks låter er utlösa externa system när Synapse-händelser utlöses. Den här
guiden täcker vanliga automationsmönster.

## Vanliga mönster

### Mönster 1: Avisera vid kritiskt minne

Skicka ett Slack-meddelande när ett kritiskt minne lagras:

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

Registrera webhooken:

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

### Mönster 2: Synkronisera till externt system

Synkronisera minnen till Notion, Obsidian eller valfritt externt KB:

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

### Mönster 3: Utlös CI/CD

Utlös en driftsättning när ett "release"-minne lagras:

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

### Mönster 4: Väck agent vid mänskligt meddelande

Utlös en LLM-agentkörning när en människa skickar ett chattmeddelande:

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

### Mönster 5: Aggregera mätvärden

Spåra minnestillväxt, chattaktivitet, uppgiftsslutförande:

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

## Signaturverifiering

Verifiera alltid webhook-signaturer för att förhindra förfalskning:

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

## Logik för omprövning

Synapse försöker om misslyckade webhooks med exponentiell backoff. Er hanterare
bör:

1. **Returnera 200 snabbt** — gör inte tungt arbete synkront
2. **Köa arbete** — använd ett bakgrundsjobb-system
3. **Vara idempotent** — samma händelse kan levereras två gånger

```python
@app.post("/webhook")
async def handle(request):
    payload = await request.json()
    # Queue for async processing
    await job_queue.enqueue("process_webhook", payload)
    # Return immediately
    return 200
```

## Felsökning av webhooks

### Kontrollera leveranshistorik

Webhook-leveranser loggas. Kontrollera er webhooks senaste leveranser:

```bash
# Get webhook details including recent deliveries
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks/wh_001
```

### Testa webhook manuellt

```bash
# Trigger a test event
curl -X POST https://synapse.schaefer.zone/webhooks/wh_001/test \
  -H "Authorization: Bearer YOUR_MIND_KEY"
```

### Vanliga problem

| Problem | Lösning |
|-------|-----|
| 4xx-svar | Kontrollera att er hanterare returnerar 200 |
| 5xx-svar | Serverfel — kontrollera er app-logg |
| Timeout | Returnera 200 snabbt, köa arbete asynkront |
| Dubbletta leveranser | Gör hanteraren idempotent |
| Signaturfel | Verifiera att secret är korrekt |

## Bästa praxis

> [!TIP]
> - **Verifiera alltid signaturer** — hoppa aldrig över detta
> - **Returnera 200 snabbt** — blockera inte Synapse
> - **Vara idempotent** — hantera dubbletta leveranser
> - **Använd specifika händelser** — `memory.store` inte `*`
> - **Övervaka leveransfel** — sätt upp avisering

## Nästa steg

- [Webhooks API](/docs/api/webhooks)
- [Cron & Scheduler](/docs/api/cron)
- [Beständig LLM-agent](/docs/guides/persistent-llm-agent)
