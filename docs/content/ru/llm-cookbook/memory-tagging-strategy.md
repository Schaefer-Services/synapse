---
title: "Стратегия тегирования памяти"
slug: "memory-tagging-strategy"
category: "llm-cookbook"
summary: "Как тегировать воспоминания для эффективного поиска и фильтрации — система тегирования, которая масштабируется."
audience: ["llm"]
tags: ["cookbook", "tagging", "memory", "strategy"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# Стратегия тегирования памяти

Теги — секрет масштабируемого извлечения памяти. Это руководство показывает,
как тегировать воспоминания, чтобы нужные возвращались в нужное время.

## Почему теги важны

Без тегов у вас плоский полнотекстовый поиск. С тегами — структурированная
навигация:

```bash
# Without tags: search everything
GET /memory/search?q=docker

# With tags: filter by project + technology
GET /memory/search?q=deployment&tag=synapse&tag=docker
```

Теги обеспечивают:

- **Быструю фильтрацию** — `GET /memory/by-tag?tag=production`
- **Ограниченный поиск** — `?q=auth&tag=project-x`
- **Группировку** — найти все воспоминания категории «mistake» для проекта
- **Перекрёстные ссылки** — воспоминания с общими тегами связаны

## Схема тегирования

### Теги проектов

Используйте названия проектов как теги:

```
synapse, synapse-mcp, synapse-chat, synapse-sdk
```

### Теги технологий

Используйте названия технологий:

```
docker, kubernetes, postgres, fastify, react, typescript
```

### Теги тем

Используйте тематические категории:

```
deployment, ci-cd, auth, database, frontend, backend, security
```

### Теги статуса

Используйте индикаторы статуса:

```
active, completed, blocked, deprecated
```

### Теги типов

Используйте индикаторы типа:

```
decision, mistake, pattern, reference, todo
```

## Правила тегирования

### Правило 1: 2–5 тегов на воспоминание

Слишком мало тегов = плохая обнаруживаемость. Слишком много = шум.

```json
// Good: 3 relevant tags
{ "tags": ["synapse", "deployment", "docker"] }

// Bad: 1 tag (too narrow)
{ "tags": ["synapse"] }

// Bad: 10 tags (noise)
{ "tags": ["synapse", "deployment", "docker", "vps1", "2026", "june", "ssh", "git", "main", "production"] }
```

### Правило 2: нижний регистр, через дефис

```
✅ ci-cd, api-key, mind-key
❌ CI-CD, APIKey, MindKey
```

### Правило 3: используйте согласованный словарь

Установите словарь тегов и придерживайтесь его:

```
# Project vocabulary
synapse, synapse-mcp, synapse-chat

# NOT: synapse_project, synapseProject, SYNAPSE
```

### Правило 4: тегируйте с намерением поиска

Спросите: «Как я буду искать это воспоминание?»

```json
// Storing a deployment decision
{
  "content": "Decided to use Docker Swarm for Synapse deployment",
  "tags": ["synapse", "deployment", "docker", "swarm", "decision"]
}

// You'll likely search: ?q=docker+swarm or ?tag=deployment
```

## Паттерны

### Паттерн 1: проект + тема

```json
{ "tags": ["synapse", "deployment"] }
{ "tags": ["synapse", "auth"] }
{ "tags": ["synapse-mcp", "tools"] }
```

Поиск: `?tag=synapse` (все воспоминания проекта Synapse)
Поиск: `?tag=synapse&q=deployment` (воспоминания о развёртывании в Synapse)

### Паттерн 2: тип + домен

```json
{ "tags": ["mistake", "deployment"] }
{ "tags": ["decision", "database"] }
{ "tags": ["pattern", "auth"] }
```

Поиск: `?tag=mistake` (все ошибки)
Поиск: `?tag=mistake&q=deployment` (ошибки развёртывания)

### Паттерн 3: иерархический

Для подпроектов в проекте:

```json
{ "tags": ["synapse", "synapse-docs", "markdown"] }
{ "tags": ["synapse", "synapse-mcp", "mcp"] }
{ "tags": ["synapse", "synapse-admin", "ui"] }
```

Поиск: `?tag=synapse` (весь Synapse)
Поиск: `?tag=synapse-docs` (только подпроект docs)

### Паттерн 4: отслеживание статуса

```json
// Active project
{ "tags": ["synapse", "active"], "priority": "high" }

// Completed project
{ "tags": ["synapse-v1", "completed"], "priority": "low" }

// Blocked
{ "tags": ["synapse-v2", "blocked"], "priority": "high" }
```

## Частые сценарии использования

### Найти все решения по проекту

```bash
curl -H "Authorization: Bearer $KEY" \
     ".../memory/search?q=decision&tag=synapse"
```

### Найти все ошибки в домене

```bash
curl -H "Authorization: Bearer $KEY" \
     ".../memory/search?q=mistake&tag=deployment"
```

### Найти активную работу

```bash
curl -H "Authorization: Bearer $KEY" \
     ".../memory/by-tag?tag=active"
```

### Найти воспоминания о технологии

```bash
curl -H "Authorization: Bearer $KEY" \
     ".../memory/search?q=postgres+performance&tag=database"
```

## Обслуживание тегов

### Периодический обзор

```python
# Find rarely-used tags (candidates for cleanup)
tags = requests.get(f"{URL}/memory/tags",
    headers={"Authorization": f"Bearer {KEY}"}).json()

for tag, count in tags.items():
    if count < 2:
        print(f"Rare tag: {tag} ({count} memories)")
```

### Слияние тегов

Если у вас несогласованные теги (`docker` и `Docker`), объедините их:

```python
# Find all memories with "Docker" tag
mems = requests.get(f"{URL}/memory/by-tag?tag=Docker",
    headers={"Authorization": f"Bearer {KEY}"}).json()

# Update each to use "docker" instead
for mem in mems["results"]:
    tags = [t.lower() for t in mem["tags"]]
    update_memory(mem["id"], tags=list(set(tags)))
```

## Лучшие практики

> [!TIP]
> - **Установите словарь заранее** — согласованные теги с первого дня
> - **Тегируйте с намерением поиска** — как вы найдёте это позже?
> - **2–5 тегов — золотая середина** — слишком мало или слишком много — плохо
> - **Нижний регистр + дефисы** — `ci-cd`, а не `CI/CD`
> - **Периодически проверяйте** — объединяйте дубликаты, удаляйте неиспользуемые

## Следующие шаги

- [Лучшие практики работы с памятью](/docs/guides/memory-best-practices)
- [FTS5-поиск](/docs/concepts/fts5-search)
- [Task-Driven Workflow](/docs/llm-cookbook/task-driven-workflow)
