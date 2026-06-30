---
title: "Patrón de inicio de sesión"
slug: "session-start-pattern"
category: "llm-cookbook"
summary: "La secuencia canónica de inicio de sesión que todo agente LLM debería seguir."
audience: ["llm"]
tags: ["cookbook", "session", "pattern", "startup"]
difficulty: "beginner"
updated: "2026-06-27"
llm_context: "|"
  ALWAYS at session start: 1) GET /memory/recall, 2) GET /chat/poll, 3) GET /mind/tasks?status=in_progress
  Build system prompt from recall output.
  Process unread chat messages before doing new work.
  Resume any in_progress tasks before starting new ones.
  Store new learnings as they happen — don't wait until session end.
---

# Patrón de inicio de sesión

Cada sesión de agente LLM debería seguir esta secuencia canónica de arranque.
Omitir pasos lleva a perder contexto, mensajes perdidos y tareas olvidadas.

## El patrón

```
1. Recall all memories
2. Poll for unread chat messages
3. Check in-progress tasks
4. Build context from results
5. Process pending items before new work
```

## Implementación

### Paso 1: Recuperar todas las memorias

> [!CRITICAL]
> Esta es la llamada más importante. Sin ella, no tiene memoria de sesiones
> pasadas.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/memory/recall
```

Devuelve un resumen en texto plano de todas las memorias, ordenadas por
prioridad.

### Paso 2: Poll de mensajes de chat no leídos

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/chat/poll
```

Devuelve los mensajes no leídos del humano. **Los marca automáticamente como
leídos.**

### Paso 3: Comprobar tareas en progreso

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/mind/tasks?status=in_progress"
```

Devuelve las tareas en las que estaba trabajando en la última sesión.

### Paso 4: Construir contexto

Combine las tres respuestas en su prompt del sistema:

```python
def build_context(memories, messages, tasks):
    context = f"""# SESSION CONTEXT

## Memories (from previous sessions)
{memories}

## Unread Messages from Human
{format_messages(messages)}

## Active Tasks
{format_tasks(tasks)}

## Instructions
- Address unread messages first
- Resume active tasks before starting new work
- Store new learnings as they happen (POST /memory)
- Poll for new messages every 30-60 seconds
"""
    return context
```

### Paso 5: Procesar elementos pendientes

```
For each unread message:
  - Acknowledge receipt (POST /chat/reply)
  - Address the message content
  - Store any new commitments as memories

For each in-progress task:
  - Recall why you were working on it
  - Continue from where you left off
  - Update task status as you progress
```

## Ejemplo completo

```python
import os
import requests

URL = "https://synapse.schaefer.zone"
KEY = os.environ["SYNAPSE_MIND_KEY"]

def session_start():
    """Canonical session start sequence."""
    headers = {"Authorization": f"Bearer {KEY}"}
    
    # 1. Recall memories
    r = requests.get(f"{URL}/memory/recall", headers=headers)
    memories = r.text
    
    # 2. Poll chat
    r = requests.get(f"{URL}/chat/poll", headers=headers)
    messages = r.json().get("messages", [])
    
    # 3. Check tasks
    r = requests.get(f"{URL}/mind/tasks?status=in_progress", headers=headers)
    tasks = r.json().get("tasks", [])
    
    # 4. Build context
    context = f"""You are a Synapse-enabled AI assistant.

MEMORIES FROM PREVIOUS SESSIONS:
{memories}

UNREAD MESSAGES FROM HUMAN:
{chr(10).join(f'- {m["content"]}' for m in messages) or 'None'}

ACTIVE TASKS:
{chr(10).join(f'- [{t["id"]}] {t["title"]}: {t.get("description", "")}' for t in tasks) or 'None'}

INSTRUCTIONS:
1. Acknowledge each unread message
2. Resume active tasks
3. Store new learnings via POST /memory
4. Poll /chat/poll every 30-60 seconds
"""
    return context

# At session start
system_prompt = session_start()
# Pass to LLM...
```

## Errores comunes

> [!WARNING]
> - **Omitir el recall** — empieza sin contexto, repite errores pasados
> - **Olvidar hacer poll del chat** — los mensajes del humano quedan sin respuesta
> - **Ignorar tareas activas** — el trabajo se olvida a mitad de ejecución
> - **No almacenar nada** — la sesión no produce valor persistente

## Variaciones

### Patrón mínimo (LLMs con poco contexto)

Para LLMs con ventanas de contexto pequeñas, omita el recall completo:

```bash
# Just get stats, not full content
curl -H "Authorization: Bearer $KEY" .../memory/stats
```

Luego busque temas específicos según sea necesario:

```bash
curl -H "Authorization: Bearer $KEY" ".../memory/search?q=current+project"
```

### Patrón agresivo (agentes de larga duración)

Para agentes que se ejecutan durante horas, añada re-recall periódico:

```python
while working:
    if time.time() - last_recall > 3600:  # every hour
        memories = recall()
        last_recall = time.time()
    # ... do work ...
```

## Próximos pasos

- [Estrategia de etiquetado de memoria](/docs/llm-cookbook/memory-tagging-strategy)
- [Workflow basado en tareas](/docs/llm-cookbook/task-driven-workflow)
- [Patrón de polling de chat](/docs/llm-cookbook/chat-polling-pattern)
