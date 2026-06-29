---
title: "Webhook-automatisering"
slug: "webhook-automation"
category: "guides"
summary: "Trigger externe systemen wanneer herinneringen veranderen — sync, meld, automatiseer."
audience: ["human", "llm"]
tags: ["guide", "webhooks", "automation", "integration"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# Webhook-automatisering

Met webhooks kunt u externe systemen triggeren wanneer Synapse-gebeurtenissen vuren. Deze handleiding
behandelt veelvoorkomende automatiseringspatronen.

## Veelvoorkomende patronen

### Patroon 1: Melding bij kritieke herinnering

Stuur een Slack-bericht wanneer een kritieke herinnering wordt opgeslagen:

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

Registreer de webhook:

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

### Patroon 2: Synchroniseer naar extern systeem

Synchroniseer herinneringen naar Notion, Obsidian of een externe KB:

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

### Patroon 3: Trigger CI/CD

Trigger een deployment wanneer een "release"-herinnering wordt opgeslagen:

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

### Patroon 4: Word agent wakker bij menselijk bericht

Trigger een LLM-agent-run wanneer een mens een chatbericht stuurt:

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

### Patroon 5: Geaggregeerde metrics

Volg memory-groei, chat-activiteit, taakvoltooiing:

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

## Handtekeningverificatie

Verifieer altijd webhook-handtekeningen om spoofing te voorkomen:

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

## Retry-logica

Synapse probeert mislukte webhooks opnieuw met exponentiële backoff. Uw handler moet:

1. **Snel 200 retourneren** — doe niet zwaar werk synchroon
2. **Werk in wachtrij plaatsen** — gebruik een achtergrond-job-systeem
3. **Idempotent zijn** — dezelfde gebeurtenis kan twee keer worden geleverd

```python
@app.post("/webhook")
async def handle(request):
    payload = await request.json()
    # Queue for async processing
    await job_queue.enqueue("process_webhook", payload)
    # Return immediately
    return 200
```

## Webhooks debuggen

### Leveringsgeschiedenis controleren

Webhook-leveringen worden gelogd. Controleer recente leveringen van uw webhook:

```bash
# Get webhook details including recent deliveries
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks/wh_001
```

### Test webhook handmatig

```bash
# Trigger a test event
curl -X POST https://synapse.schaefer.zone/webhooks/wh_001/test \
  -H "Authorization: Bearer YOUR_MIND_KEY"
```

### Veelvoorkomende problemen

| Probleem | Oplossing |
|----------|-----------|
| 4xx-responsen | Controleer dat uw handler 200 retourneert |
| 5xx-responsen | Serverfout — controleer uw app-logs |
| Timeout | Retourneer 200 snel, wachtrij werk asynchroon |
| Dubbele leveringen | Maak handler idempotent |
| Handtekening-kloppingsprobleem | Verifieer dat secret correct is |

## Best practices

> [!TIP]
> - **Verifieer altijd handtekeningen** — sla dit nooit over
> - **Retourneer 200 snel** — blokkeer Synapse niet
> - **Wees idempotent** — handel dubbele leveringen af
> - **Gebruik specifieke events** — `memory.store` niet `*`
> - **Monitor leveringsfouten** — stel alerting in

## Volgende stappen

- [Webhooks API](/docs/api/webhooks)
- [Cron & Scheduler](/docs/api/cron)
- [Permanente LLM-agent](/docs/guides/persistent-llm-agent)
