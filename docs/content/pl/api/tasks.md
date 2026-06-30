---
title: "Tasks API"
slug: "tasks"
category: "api"
summary: "Zarządzanie zadaniami dla agentów LLM — tworzenie, lista, aktualizacja, ukończenie, usuwanie zadań z priorytetami."
audience: ["human", "llm"]
tags: ["api", "tasks", "todo", "management"]
difficulty: "beginner"
updated: "2026-06-27"
llm_context: "|"
  Auth: Mind Key
  List: GET /mind/tasks?status=pending|in_progress|done|cancelled|all
  Create: POST /mind/task { title, description?, priority?, due_at? }
  Update: PUT /mind/task/:id { title?, description?, priority?, status?, due_at? }
  Complete: GET /mind/task/:id/complete
  Delete: GET /mind/task/:id/delete
  Priorities: low, normal, high, critical
  Statuses: pending, in_progress, done, cancelled
  Pattern: create tasks for multi-step work, update status as you progress
---

# Tasks API

Tasks API zapewnia agentom LLM ustrukturyzowany sposób śledzenia wieloetapowych
prac. Zadania są ograniczone do bieżącego umysłu i utrzymują się między sesjami,
dzięki czemu agent może wznowić pracę tam, gdzie ją przerwał.

## Endpointy

### GET /mind/tasks

Lista wszystkich zadań dla bieżącego umysłu.

```bash
# Wszystkie zadania
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/mind/tasks

# Filtr wg statusu
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/mind/tasks?status=pending"
```

Odpowiedź:

```json
{
  "tasks": [
    {
      "id": "task_001",
      "title": "Deploy v1.5.0",
      "description": "Push to production after CI green",
      "priority": "high",
      "status": "in_progress",
      "due_at": "2026-06-28T...",
      "created_at": "2026-06-27T..."
    }
  ]
}
```

### POST /mind/task

Tworzy nowe zadanie.

```bash
curl -X POST https://synapse.schaefer.zone/mind/task \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Update documentation",
    "description": "Add v1.5.0 changelog entries",
    "priority": "normal",
    "due_at": "2026-06-30T00:00:00Z"
  }'
```

### GET /mind/task (parametry zapytania)

Tworzy zadanie przez GET (dla narzędzi obsługujących tylko URL-e).

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/mind/task?title=Test+task&priority=high"
```

### PUT /mind/task/:id

Aktualizuje istniejące zadanie.

```bash
curl -X PUT https://synapse.schaefer.zone/mind/task/task_001 \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "status": "in_progress",
    "description": "Currently deploying, CI is green"
  }'
```

### GET /mind/task/:id/complete

Oznacza zadanie jako ukończone.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/mind/task/task_001/complete
```

### GET /mind/task/:id/delete

Trwale usuwa zadanie.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/mind/task/task_001/delete
```

## Priorytety

- `low` — nienaglące
- `normal` — domyślny
- `high` — ważne
- `critical` — zrobić natychmiast

## Statusy

- `pending` — utworzone, nierozpoczęte
- `in_progress` — obecnie realizowane
- `done` — ukończone
- `cancelled` — porzucone

## Wzorzec: przepływ oparty na zadaniach

```python
# Na początku sesji
tasks = list_tasks(status="in_progress")
if tasks:
    print(f"Resuming: {tasks[0].title}")

# Planowanie wieloetapowej pracy
for step in plan:
    task = create_task(title=step)

# Aktualizacja w miarę postępów
update_task(task.id, status="in_progress")
# ... do work ...
update_task(task.id, status="done")
```

## Następne kroki

- [Przepływ oparty na zadaniach](/docs/llm-cookbook/task-driven-workflow)
- [Cron i Scheduler](/docs/api/cron)
