---
title: "Резервне копіювання та відновлення"
slug: "backup-restore"
category: "guides"
summary: "Експортуйте спогади для резервного копіювання, міграції між mind-ами, відновлення після втрати даних."
audience: ["human", "llm"]
tags: ["guide", "backup", "restore", "migration"]
difficulty: "beginner"
updated: "2026-06-27"
---

# Резервне копіювання та відновлення

Synapse забезпечує повний експорт/імпорт для резервного копіювання пам'яті,
міграції та відновлення після збоїв. Цей посібник охоплює основні операції.

## Експорт

### Повний експорт mind-у

Експорт усіх спогадів у mind-і як JSON:

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/memory/mind-export > backup.json
```

Формат відповіді:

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

### Інкрементальний експорт (Diff)

Експорт лише спогадів, що змінилися з мітки часу:

```bash
SINCE=$(date -d "2026-06-01" +%s)
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/memory/diff?since=$SINCE" > incremental.json
```

Відповідь:

```json
{
  "added": [...],
  "updated": [...],
  "deleted": [...]
}
```

### Автоматизоване резервне копіювання

Плануйте щоденне резервне копіювання через cron:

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
> Cron-кінцева точка отримує відповідь, але не зберігає її. Для реального
> резервного копіювання вкажіть cron на ваш власний резервний сервер, що
> зберігає відповідь.

### Краще: зовнішній скрипт резервного копіювання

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

# Зберігати останні 30 днів
find "$BACKUP_DIR" -name "synapse-*.json" -mtime +30 -delete

echo "Backup saved: $BACKUP_DIR/synapse-$DATE.json"
```

Додайте у crontab:

```cron
0 2 * * * /usr/local/bin/backup-synapse.sh
```

## Відновлення

### Відновлення в той самий mind

```bash
# Розібрати резервну копію та повторно POST-нути кожен спогад
jq -c '.memories[]' backup.json | while read mem; do
  curl -X POST https://synapse.schaefer.zone/memory \
    -H "Authorization: Bearer YOUR_MIND_KEY" \
    -H "Content-Type: application/json" \
    -d "$(echo "$mem" | jq '{category, key, content, tags, priority}')"
done
```

### Відновлення в новий mind

```bash
# 1. Створити новий mind
NEW_KEY=$(curl -s -X POST https://synapse.schaefer.zone/minds \
  -H "Authorization: Bearer YOUR_JWT" \
  -H "Content-Type: application/json" \
  -d '{"name":"Restored Mind","description":"Restore from backup"}' \
  | jq -r .mind_key)

# 2. Імпортувати спогади в новий mind
jq -c '.memories[]' backup.json | while read mem; do
  curl -X POST https://synapse.schaefer.zone/memory \
    -H "Authorization: Bearer $NEW_KEY" \
    -H "Content-Type: application/json" \
    -d "$(echo "$mem" | jq '{category, key, content, tags, priority}')"
done
```

### Скрипт відновлення на Python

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

## Міграція між mind-ами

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

## Резервне копіювання інших даних

Не забудьте робити резервні копії:

| Тип даних | Кінцева точка |
|-----------|----------|
| Memories | `GET /memory/mind-export` |
| Tasks | `GET /mind/tasks` |
| Scripts | `GET /scripts` |
| Webhooks | `GET /webhooks` |
| Cron jobs | `GET /cron` |
| Variables | `GET /var` |
| Chat history | `GET /chat/history?limit=10000` |

## Перевірка

Після відновлення перевірте:

```bash
# Підрахунок спогадів
curl -s -H "Authorization: Bearer $KEY" \
     https://synapse.schaefer.zone/memory/stats | jq .total

# Порівняння з резервною копією
jq .memory_count backup.json
```

## Найкращі практики

> [!TIP]
> - **Резервне копіювання щодня** — автоматизуйте через cron
> - **Тестуйте відновлення** — резервна копія, яку не можна відновити, марна
> - **Зберігайте кілька версій** — щонайменше 30 днів
> - **Зберігайте поза сайтом** — S3, Backblaze B2 тощо
> - **Шифруйте чутливі резервні копії** — спогади можуть містити PII
> - **Документуйте процес відновлення** — ви забудете його до моменту, коли він знадобиться

## Наступні кроки

- [Memory API](/docs/api/memory)
- [Cron та планувальник](/docs/api/cron) — для автоматизованого резервного копіювання
