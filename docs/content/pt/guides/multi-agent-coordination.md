---
title: "Coordenação multi-agente"
slug: "multi-agent-coordination"
category: "guides"
summary: "Coordene múltiplos agentes LLM usando minds, tarefas e chat compartilhados do Synapse."
audience: ["human", "llm"]
tags: ["guide", "multi-agent", "coordination", "patterns"]
difficulty: "advanced"
updated: "2026-06-27"
---

# Coordenação multi-agente

Quando você tem múltiplos agentes LLM trabalhando em tarefas relacionadas, o
Synapse fornece a camada de coordenação — memória compartilhada, atribuição de
tarefas e chat assíncrono.

## Padrões

### Padrão 1: mind compartilhado (fonte única de verdade)

Todos os agentes compartilham uma Mind Key. Eles leem/escrevem no mesmo
armazenamento de memória.

```
┌──────────┐  ┌──────────┐  ┌──────────┐
│ Agent A  │  │ Agent B  │  │ Agent C  │
└────┬─────┘  └────┬─────┘  └────┬─────┘
     │             │             │
     └─────────────┼─────────────┘
                   ▼
           ┌──────────────┐
           │ Shared Mind  │
           │  (one key)   │
           └──────────────┘
```

**Caso de uso:** pequena equipe de agentes trabalhando em um projeto.

**Configuração:**

```bash
# All agents use the same Mind Key
export SYNAPSE_MIND_KEY=mk_shared_key...
```

**Coordenação via tarefas:**

```python
# Agent A creates a task
create_task("Review PR #42", priority="high")

# Agent B picks it up
tasks = list_tasks(status="pending")
if tasks:
    task = tasks[0]
    update_task(task["id"], status="in_progress")
    # ... do work ...
    update_task(task["id"], status="done")
```

### Padrão 2: minds especializados (contextos isolados)

Cada agente tem seu próprio mind. Eles se comunicam via um mind de "coordenação"
compartilhado.

```
┌──────────┐  ┌──────────┐  ┌──────────┐
│ Coder    │  │ Reviewer │  │ Deployer │
│ Agent    │  │ Agent    │  │ Agent    │
└────┬─────┘  └────┬─────┘  └────┬─────┘
     │             │             │
     ▼             ▼             ▼
┌─────────┐  ┌─────────┐  ┌─────────┐
│ Mind C  │  │ Mind R  │  │ Mind D  │
└─────────┘  └─────────┘  └─────────┘
     │             │             │
     └─────────────┼─────────────┘
                   ▼
           ┌──────────────────┐
           │ Coordination Mind│
           │ (shared)         │
           └──────────────────┘
```

**Caso de uso:** agentes com diferentes especialidades (codificação, revisão,
deploy).

**Configuração:**

```bash
# Coder agent
SYNAPSE_MIND_KEY=mk_coder... MCP_TRANSPORT=stdio npx synapse-mcp-api@latest

# Reviewer agent
SYNAPSE_MIND_KEY=mk_reviewer... MCP_TRANSPORT=stdio npx synapse-mcp-api@latest

# Deployer agent
SYNAPSE_MIND_KEY=mk_deployer... MCP_TRANSPORT=stdio npx synapse-mcp-api@latest
```

**Coordenação via mind compartilhado:**

```python
# Coder stores "ready for review"
COORDINATION_KEY = "mk_coordination..."
requests.post(f"{URL}/memory",
    headers={"Authorization": f"Bearer {COORDINATION_KEY}"},
    json={
        "category": "project",
        "key": "pr_42_ready",
        "content": "PR #42 is ready for review. Branch: feature/docs-system",
        "tags": ["review", "pr-42"],
        "priority": "high"
    })

# Reviewer polls for review requests
r = requests.get(f"{URL}/memory/search?q=ready+for+review",
    headers={"Authorization": f"Bearer {COORDINATION_KEY}"})
```

### Padrão 3: hub-and-spoke (orquestrador)

Um agente orquestrador central atribui tarefas a agentes trabalhadores.

```
        ┌──────────────┐
        │ Orchestrator │
        │    Agent     │
        └──────┬───────┘
               │
    ┌──────────┼──────────┐
    ▼          ▼          ▼
┌──────┐  ┌──────┐  ┌──────┐
│Worker│  │Worker│  │Worker│
│  A   │  │  B   │  │  C   │
└──────┘  └──────┘  └──────┘
```

**Caso de uso:** workflows complexos com trabalho paralelo.

**Implementação:**

```python
# Orchestrator
class Orchestrator:
    def assign_task(self, worker_id, task_description):
        # Store task in worker's mind (or shared coordination mind)
        create_task(task_description, priority="high")
        # Notify worker via chat
        reply(f"@{worker_id}: New task — {task_description}")
    
    def check_progress(self):
        tasks = list_tasks(status="in_progress")
        for t in tasks:
            print(f"{t['title']}: {t['status']}")

# Workers poll for assigned tasks
class Worker:
    def run(self):
        while True:
            tasks = list_tasks(status="pending")
            for t in tasks:
                if assigned_to_me(t):
                    update_task(t["id"], status="in_progress")
                    result = do_work(t)
                    update_task(t["id"], status="done")
                    reply(f"Completed: {t['title']}")
            time.sleep(60)
```

## Coordenação via chat

Agentes podem se comunicar via o sistema de chat:

```python
# Agent A sends to Agent B
reply("@agent-b: Can you review my PR?")

# Agent B polls and responds
for msg in poll_messages():
    if "@agent-b" in msg["content"]:
        reply(f"@agent-a: Sure, looking at it now.")
```

> [!NOTE]
> Mensagens de chat são marcadas por papel. Defina role=agent para mensagens
> agente-para-agente, role=human para humano-para-agente.

## Coordenação via variáveis

Use variáveis para coordenação leve (locks, flags):

```python
# Acquire a lock
def acquire_lock(name):
    r = requests.post(f"{URL}/var",
        headers={"Authorization": f"Bearer {KEY}"},
        json={"key": f"lock_{name}", "value": "acquired"})
    return True

def release_lock(name):
    requests.delete(f"{URL}/var/lock_{name}",
        headers={"Authorization": f"Bearer {KEY}"})

# Use
if acquire_lock("deploy"):
    try:
        deploy_to_production()
    finally:
        release_lock("deploy")
```

## Melhores práticas

> [!TIP]
> - **Use minds separados para preocupações separadas** — não misture memória de coder e reviewer
> - **Marque agentes no chat** — `@agent-name` para endereçamento claro
> - **Use tarefas para atribuição de trabalho** — não chat (chat é para discussão)
> - **Implemente idempotência** — agentes podem refazer operações falhas
> - **Registre tudo** — armazene decisões em memória para auditabilidade

## Próximos passos

- [Agente LLM persistente](/docs/guides/persistent-llm-agent)
- [Cookbook de LLM](/docs/llm-cookbook/session-start-pattern)
- [Automação com webhooks](/docs/guides/webhook-automation)
