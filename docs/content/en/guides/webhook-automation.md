---
title: "Webhook Automation"
slug: "webhook-automation"
category: "guides"
summary: "Trigger external systems when memories change — sync, notify, automate."
audience: ["human", "llm"]
tags: ["guide", "webhooks", "automation", "integration"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# Webhook Automation

Webhooks let you trigger external systems when Synapse events fire. This guide
covers common automation patterns.

## Common Patterns

### Pattern 1: Notify on Critical Memory

Send a Slack message when a critical memory is stored:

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

Register the webhook:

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

### Pattern 2: Sync to External System

Sync memories to Notion, Obsidian, or any external KB:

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

### Pattern 3: Trigger CI/CD

Trigger a deployment when a "release" memory is stored:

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

### Pattern 4: Wake Up Agent on Human Message

Trigger an LLM agent run when a human sends a chat message:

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

### Pattern 5: Aggregate Metrics

Track memory growth, chat activity, task completion:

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

## Signature Verification

Always verify webhook signatures to prevent spoofing:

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

## Retry Logic

Synapse retries failed webhooks with exponential backoff. Your handler should:

1. **Return 200 quickly** — don't do heavy work synchronously
2. **Queue work** — use a background job system
3. **Be idempotent** — same event may be delivered twice

```python
@app.post("/webhook")
async def handle(request):
    payload = await request.json()
    # Queue for async processing
    await job_queue.enqueue("process_webhook", payload)
    # Return immediately
    return 200
```

## Debugging Webhooks

### Check delivery history

Webhook deliveries are logged. Check your webhook's recent deliveries:

```bash
# Get webhook details including recent deliveries
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks/wh_001
```

### Test webhook manually

```bash
# Trigger a test event
curl -X POST https://synapse.schaefer.zone/webhooks/wh_001/test \
  -H "Authorization: Bearer YOUR_MIND_KEY"
```

### Common issues

| Issue | Fix |
|-------|-----|
| 4xx responses | Check your handler returns 200 |
| 5xx responses | Server error — check your app logs |
| Timeout | Return 200 fast, queue work async |
| Duplicate deliveries | Make handler idempotent |
| Signature mismatch | Verify secret is correct |

## Best Practices

> [!TIP]
> - **Always verify signatures** — never skip this
> - **Return 200 fast** — don't block Synapse
> - **Be idempotent** — handle duplicate deliveries
> - **Use specific events** — `memory.store` not `*`
> - **Monitor delivery failures** — set up alerting

## Next Steps

- [Webhooks API](/docs/api/webhooks)
- [Cron & Scheduler](/docs/api/cron)
- [Persistent LLM Agent](/docs/guides/persistent-llm-agent)
