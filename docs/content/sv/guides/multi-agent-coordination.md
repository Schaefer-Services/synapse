---
title: "Multi-agent-koordinering"
slug: "multi-agent-coordination"
category: "guides"
summary: "Koordinera flera LLM-agenter med delade Synapse-minds, uppgifter och chatt."
audience: ["human", "llm"]
tags: ["guide", "multi-agent", "coordination", "patterns"]
difficulty: "advanced"
updated: "2026-06-27"
---

# Multi-agent-koordinering

När ni har flera LLM-agenter som arbetar med relaterade uppgifter tillhandahåller
Synapse koordinationslagret — delat minne, uppgiftstilldelning och asynkron chatt.

## Mönster

### Mönster 1: Delad mind (enskild sanningskälla)

Alla agenter delar en Mind Key. De läser/skriver till samma minneslager.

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

**Användningsområde:** Litet team av agenter som arbetar med ett projekt.

**Konfiguration:**

```bash
# All agents use the same Mind Key
export SYNAPSE_MIND_KEY=mk_shared_key...
```

**Koordinering via uppgifter:**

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

### Mönster 2: Specialiserade minds (isolerade kontexter)

Varje agent har sin egen mind. De kommunicerar via en delad
"koordinations"-mind.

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

**Användningsområde:** Agenter med olika specialiteter (kodning, granskning, driftsättning).

**Konfiguration:**

```bash
# Coder agent
SYNAPSE_MIND_KEY=mk_coder... MCP_TRANSPORT=stdio npx synapse-mcp-api@latest

# Reviewer agent
SYNAPSE_MIND_KEY=mk_reviewer... MCP_TRANSPORT=stdio npx synapse-mcp-api@latest

# Deployer agent
SYNAPSE_MIND_KEY=mk_deployer... MCP_TRANSPORT=stdio npx synapse-mcp-api@latest
```

**Koordinering via delad mind:**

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

### Mönster 3: Hub-and-spoke (orchestrator)

En central orchestrator-agent tilldelar uppgifter till arbetsagenter.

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

**Användningsområde:** Komplexa arbetsflöden med parallellt arbete.

**Implementering:**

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

## Koordinering via chatt

Agenter kan kommunicera via chattsystemet:

```python
# Agent A sends to Agent B
reply("@agent-b: Can you review my PR?")

# Agent B polls and responds
for msg in poll_messages():
    if "@agent-b" in msg["content"]:
        reply(f"@agent-a: Sure, looking at it now.")
```

> [!NOTE]
> Chattmeddelanden är rolltaggade. Sätt role=agent för agent-till-agent-meddelanden,
> role=human för människa-till-agent.

## Koordinering via variabler

Använd variabler för lättviktig koordinering (lås, flaggor):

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

## Bästa praxis

> [!TIP]
> - **Använd separata minds för separata ärenden** — blanda inte kodar- och granskarminne
> - **Tagga agenter i chatt** — `@agent-name` för tydlig adressering
> - **Använd uppgifter för arbetstilldelning** — inte chatt (chatt är för diskussion)
> - **Implementera idempotens** — agenter kan försöka om misslyckade åtgärder
> - **Logga allt** — lagra beslut i minne för granskbarhet

## Nästa steg

- [Beständig LLM-agent](/docs/guides/persistent-llm-agent)
- [LLM-kokbok](/docs/llm-cookbook/session-start-pattern)
- [Webhook-automatisering](/docs/guides/webhook-automation)
