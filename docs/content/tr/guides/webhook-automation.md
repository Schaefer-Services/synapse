---
title: "Webhook Otomasyonu"
slug: "webhook-automation"
category: "guides"
summary: "Bellekler değiştiğinde harici sistemleri tetikleyin — senkronize et, bildir, otomatikleştir."
audience: ["human", "llm"]
tags: ["guide", "webhooks", "automation", "integration"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# Webhook Otomasyonu

Webhook'lar, Synapse olayları gerçekleştiğinde harici sistemleri tetiklemenizi sağlar. Bu rehber yaygın otomasyon desenlerini kapsar.

## Yaygın Desenler

### Desen 1: Kritik Bellekte Bildirim

Kritik bir bellek saklandığında bir Slack mesajı gönder:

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

Webhook'u kaydet:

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

### Desen 2: Harici Sisteme Senkronize Et

Bellekleri Notion, Obsidian veya herhangi bir harici KB'ye senkronize et:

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

### Desen 3: CI/CD Tetikle

Bir "release" belleği saklandığında dağıtım tetikle:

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

### Desen 4: İnsan Mesajında Ajanı Uyandır

İnsan bir sohbet mesajı gönderdiğinde bir LLM ajan çalıştırması tetikle:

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

### Desen 5: Metrikleri Topla

Bellek büyümesini, sohbet aktivitesini, görev tamamlamayı izle:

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

## İmza Doğrulama

Sahteciliği önlemek için her zaman webhook imzalarını doğrulayın:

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

## Yeniden Deneme Mantığı

Synapse, başarısız webhook'ları üstel geri çekilme ile yeniden dener. İşleyiciniz şunları yapmalıdır:

1. **Hızlı 200 döndür** — ağır işi senkron yapma
2. **İşi kuyruğa al** — bir arka plan iş sistemi kullanın
3. **İdempotent ol** — aynı olay iki kez teslim edilebilir

```python
@app.post("/webhook")
async def handle(request):
    payload = await request.json()
    # Queue for async processing
    await job_queue.enqueue("process_webhook", payload)
    # Return immediately
    return 200
```

## Webhook Hata Ayıklama

### Teslimat geçmişini kontrol et

Webhook teslimatları loglanır. Webhook'unuzun son teslimatlarını kontrol edin:

```bash
# Get webhook details including recent deliveries
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks/wh_001
```

### Webhook'u manuel test et

```bash
# Trigger a test event
curl -X POST https://synapse.schaefer.zone/webhooks/wh_001/test \
  -H "Authorization: Bearer YOUR_MIND_KEY"
```

### Yaygın sorunlar

| Sorun | Çözüm |
|-------|-----|
| 4xx yanıtlar | İşleyicinizin 200 döndürdüğünü kontrol edin |
| 5xx yanıtlar | Sunucu hatası — uygulama loglarınızı kontrol edin |
| Zaman aşımı | Hızlı 200 döndür, işi asenkron kuyruğa al |
| Yinelenen teslimatlar | İşleyiciyi idempotent yap |
| İmza uyuşmazlığı | Gizli anahtarın doğru olduğunu doğrulayın |

## En İyi Uygulamalar

> [!TIP]
> - **Her zaman imzaları doğrulayın** — bunu asla atlamayın
> - **Hızlı 200 döndürün** — Synapse'i engellemeyin
> - **İdempotent olun** — yinelenen teslimatları ele alın
> - **Belirli olayları kullanın** — `*` değil `memory.store`
> - **Teslimat başarısızlıklarını izleyin** — uyarı kurun

## Sonraki Adımlar

- [Webhooks API](/docs/api/webhooks)
- [Cron & Zamanlayıcı](/docs/api/cron)
- [Kalıcı LLM Ajanı](/docs/guides/persistent-llm-agent)
