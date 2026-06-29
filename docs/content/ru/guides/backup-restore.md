---
title: "Резервное копирование и восстановление"
slug: "backup-restore"
category: "guides"
summary: "Экспортируйте воспоминания для резервного копирования, переносите между mind, восстанавливайтесь после потери данных."
audience: ["human", "llm"]
tags: ["guide", "backup", "restore", "migration"]
difficulty: "beginner"
updated: "2026-06-27"
---

# Резервное копирование и восстановление

Synapse предоставляет полный экспорт/импорт для резервного копирования памяти,
миграции и восстановления после сбоев. Это руководство описывает основные операции.

## Экспорт

### Полный экспорт mind

Экспорт всех воспоминаний mind в JSON:

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/memory/mind-export > backup.json
```

Формат ответа:

```json
{
  "mind_id": "m_xyz789",
  "mind_name": "Work Mind",
  "exported_at": "2026-06-27T...",
  "memory_count": 142,
  "memories": [
    {
      "id": "mem_001",
      "category": "identity",
      "key": "user_name",
      "content": "Michael Schäfer",
      "tags": ["person", "identity"],
      "priority": "critical",
      "source": "user",
      "verified": true,
      "created_at": "2026-06-15T...",
      "updated_at": "2026-06-27T..."
    }
  ]
}
```

### Инкрементальный экспорт (diff)

Экспорт только изменённых с указанной временной метки воспоминаний:

```bash
SINCE=$(date -d "2026-06-01" +%s)
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/memory/diff?since=$SINCE" > incremental.json
```

Ответ:

```json
{
  "added": [...],
  "updated": [...],
  "deleted": [...]
}
```

### Автоматизированное резервное копирование

Планирование ежедневного резервного копирования через cron:

```bash
curl -X POST https://synapse.schaefer.zone/cron \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "schedule": "0 2 * * *",
    "endpoint": "https://synapse.schaefer.zone/memory/mind-export",
    "method": "GET",
    "headers": {"Authorization": "Bearer YOUR_MIND_KEY"}
  }'
```

> [!NOTE]
> Cron-эндпоинт получает ответ, но не сохраняет его. Для реальных резервных
> копий укажите cron на ваш собственный сервер, который сохраняет ответ.

### Лучше: внешний скрипт резервного копирования

```bash
#!/bin/bash
# backup-synapse.sh
MIND_KEY="${SYNAPSE_MIND_KEY}"
DATE=$(date +%Y%m%d)
BACKUP_DIR="/backups/synapse"

mkdir -p "$BACKUP_DIR"

curl -s -H "Authorization: Bearer $MIND_KEY" \
     https://synapse.schaefer.zone/memory/mind-export \
     > "$BACKUP_DIR/synapse-$DATE.json"

# Keep last 30 days
find "$BACKUP_DIR" -name "synapse-*.json" -mtime +30 -delete

echo "Backup saved: $BACKUP_DIR/synapse-$DATE.json"
```

Добавьте в crontab:

```cron
0 2 * * * /usr/local/bin/backup-synapse.sh
```

## Восстановление

### Восстановление в тот же mind

```bash
# Parse backup and re-POST each memory
jq -c '.memories[]' backup.json | while read mem; do
  curl -X POST https://synapse.schaefer.zone/memory \
    -H "Authorization: Bearer YOUR_MIND_KEY" \
    -H "Content-Type: application/json" \
    -d "$(echo "$mem" | jq '{category, key, content, tags, priority}')"
done
```

### Восстановление в новый mind

```bash
# 1. Create new mind
NEW_KEY=$(curl -s -X POST https://synapse.schaefer.zone/minds \
  -H "Authorization: Bearer YOUR_JWT" \
  -H "Content-Type: application/json" \
  -d '{"name":"Restored Mind","description":"Restore from backup"}' \
  | jq -r .mind_key)

# 2. Import memories to new mind
jq -c '.memories[]' backup.json | while read mem; do
  curl -X POST https://synapse.schaefer.zone/memory \
    -H "Authorization: Bearer $NEW_KEY" \
    -H "Content-Type: application/json" \
    -d "$(echo "$mem" | jq '{category, key, content, tags, priority}')"
done
```

### Скрипт восстановления на Python

```python
import json
import requests

URL = "https://synapse.schaefer.zone"
MIND_KEY = "mk_..."

def restore(backup_file):
    with open(backup_file) as f:
        data = json.load(f)
    
    for mem in data["memories"]:
        requests.post(
            f"{URL}/memory",
            headers={
                "Authorization": f"Bearer {MIND_KEY}",
                "Content-Type": "application/json"
            },
            json={
                "category": mem["category"],
                "key": mem["key"],
                "content": mem["content"],
                "tags": mem.get("tags", []),
                "priority": mem.get("priority", "normal")
            }
        )
    
    print(f"Restored {len(data['memories'])} memories")

restore("backup.json")
```

## Миграция между mind

```python
def migrate_memories(source_key, target_key):
    """Migrate all memories from source mind to target mind."""
    # Export from source
    r = requests.get(
        f"{URL}/memory/mind-export",
        headers={"Authorization": f"Bearer {source_key}"}
    )
    data = r.json()
    
    # Import to target
    for mem in data["memories"]:
        requests.post(
            f"{URL}/memory",
            headers={
                "Authorization": f"Bearer {target_key}",
                "Content-Type": "application/json"
            },
            json={
                "category": mem["category"],
                "key": mem["key"],
                "content": mem["content"],
                "tags": mem.get("tags", []),
                "priority": mem.get("priority", "normal")
            }
        )
    
    print(f"Migrated {len(data['memories'])} memories")
```

## Резервное копирование других данных

Не забудьте создать резервные копии:

| Тип данных | Эндпоинт |
|-----------|----------|
| Воспоминания | `GET /memory/mind-export` |
| Задачи | `GET /mind/tasks` |
| Скрипты | `GET /scripts` |
| Вебхуки | `GET /webhooks` |
| Cron-задачи | `GET /cron` |
| Переменные | `GET /var` |
| История чата | `GET /chat/history?limit=10000` |

## Проверка

После восстановления проверьте:

```bash
# Count memories
curl -s -H "Authorization: Bearer $KEY" \
     https://synapse.schaefer.zone/memory/stats | jq .total

# Compare with backup
jq .memory_count backup.json
```

## Лучшие практики

> [!TIP]
> - **Резервное копирование ежедневно** — автоматизируйте через cron
> - **Тестируйте восстановление** — бесполезна резервная копия, которую нельзя восстановить
> - **Храните несколько версий** — минимум 30 дней
> - **Храните вне площадки** — S3, Backblaze B2 и т. д.
> - **Шифруйте чувствительные резервные копии** — воспоминания могут содержать PII
> - **Документируйте процесс восстановления** — вы забудете его к моменту, когда понадобится

## Следующие шаги

- [Memory API](/docs/api/memory)
- [Cron и планировщик](/docs/api/cron) — для автоматизированного резервного копирования
