---
title: "Automação com webhooks"
slug: "webhook-automation"
category: "guides"
summary: "Dispare sistemas externos quando as memórias mudam — sincronize, notifique, automatize."
audience: ["human", "llm"]
tags: ["guide", "webhooks", "automation", "integration"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# Automação com webhooks

Webhooks permitem disparar sistemas externos quando eventos do Synapse
ocorrem. Este guia cobre padrões comuns de automação.

## Padrões comuns

### Padrão 1: notificar em memória crítica

Envie uma mensagem Slack quando uma memória crítica é armazenada:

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

Registre o webhook:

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

### Padrão 2: sincronizar com sistema externo

Sincronize memórias com Notion, Obsidian ou qualquer KB externo:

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

### Padrão 3: disparar CI/CD

Dispare um deploy quando uma memória "release" é armazenada:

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

### Padrão 4: acordar agente em mensagem humana

Dispare uma execução de agente LLM quando um humano envia uma mensagem de chat:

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

### Padrão 5: agregar métricas

Rastreie crescimento de memória, atividade de chat, conclusão de tarefas:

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

## Verificação de assinatura

Sempre verifique assinaturas de webhook para evitar spoofing:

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

## Lógica de retry

O Synapse refaz webhooks falhados com backoff exponencial. Seu handler deve:

1. **Retornar 200 rapidamente** — não faça trabalho pesado sincronamente
2. **Enfileirar trabalho** — use um sistema de jobs em background
3. **Ser idempotente** — o mesmo evento pode ser entregue duas vezes

```python
@app.post("/webhook")
async def handle(request):
    payload = await request.json()
    # Queue for async processing
    await job_queue.enqueue("process_webhook", payload)
    # Return immediately
    return 200
```

## Depurando webhooks

### Verifique o histórico de entrega

Entregas de webhook são registradas. Confira as entregas recentes do seu
webhook:

```bash
# Get webhook details including recent deliveries
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/webhooks/wh_001
```

### Teste o webhook manualmente

```bash
# Trigger a test event
curl -X POST https://synapse.schaefer.zone/webhooks/wh_001/test \
  -H "Authorization: Bearer YOUR_MIND_KEY"
```

### Problemas comuns

| Problema | Correção |
|----------|----------|
| Respostas 4xx | Verifique se seu handler retorna 200 |
| Respostas 5xx | Erro de servidor — confira os logs do seu app |
| Timeout | Retorne 200 rápido, enfileire trabalho assíncrono |
| Entregas duplicadas | Torne o handler idempotente |
| Incompatibilidade de assinatura | Verifique se o secret está correto |

## Melhores práticas

> [!TIP]
> - **Sempre verifique assinaturas** — nunca pule isso
> - **Retorne 200 rápido** — não bloqueie o Synapse
> - **Seja idempotente** — trate entregas duplicadas
> - **Use eventos específicos** — `memory.store` em vez de `*`
> - **Monitore falhas de entrega** — configure alertas

## Próximos passos

- [API de Webhooks](/docs/api/webhooks)
- [Cron & Agendador](/docs/api/cron)
- [Agente LLM persistente](/docs/guides/persistent-llm-agent)
