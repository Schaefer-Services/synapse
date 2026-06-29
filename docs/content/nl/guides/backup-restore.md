---
title: "Back-up & Restore"
slug: "backup-restore"
category: "guides"
summary: "Exporteer uw herinneringen voor back-up, migreer tussen minds, herstel na dataverlies."
audience: ["human", "llm"]
tags: ["guide", "backup", "restore", "migration"]
difficulty: "beginner"
updated: "2026-06-27"
---

# Back-up & Restore

Synapse biedt volledige export/import voor memory-back-up, migratie en disaster-
recovery. Deze handleiding behandelt de essentiële operaties.

## Export

### Volledige mind-export

Exporteer alle herinneringen in een mind als JSON:

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/memory/mind-export > backup.json
```

Responsformaat:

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

### Incrementele export (Diff)

Exporteer alleen herinneringen die sinds een tijdstempel zijn gewijzigd:

```bash
SINCE=$(date -d "2026-06-01" +%s)
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/memory/diff?since=$SINCE" > incremental.json
```

Respons:

```json
{
  "added": [...],
  "updated": [...],
  "deleted": [...]
}
```

### Geautomatiseerde back-ups

Plan dagelijkse back-ups via cron:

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
> Het cron-eindpunt ontvangt de respons maar slaat deze niet op. Voor echte
> back-ups, richt de cron op uw eigen back-upserver die de respons opslaat.

### Beter: extern back-upscript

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

Toevoegen aan crontab:

```cron
0 2 * * * /usr/local/bin/backup-synapse.sh
```

## Restore

### Herstel naar dezelfde mind

```bash
# Parse backup and re-POST each memory
jq -c '.memories[]' backup.json | while read mem; do
  curl -X POST https://synapse.schaefer.zone/memory \
    -H "Authorization: Bearer YOUR_MIND_KEY" \
    -H "Content-Type: application/json" \
    -d "$(echo "$mem" | jq '{category, key, content, tags, priority}')"
done
```

### Herstel naar nieuwe mind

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

### Python-herstelscript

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

## Migratie tussen minds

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

## Back-up van andere data

Vergeet niet te back-uppen:

| Datatype | Eindpunt |
|----------|----------|
| Memories | `GET /memory/mind-export` |
| Tasks | `GET /mind/tasks` |
| Scripts | `GET /scripts` |
| Webhooks | `GET /webhooks` |
| Cron jobs | `GET /cron` |
| Variables | `GET /var` |
| Chat history | `GET /chat/history?limit=10000` |

## Verificatie

Na herstel, verifieer:

```bash
# Count memories
curl -s -H "Authorization: Bearer $KEY" \
     https://synapse.schaefer.zone/memory/stats | jq .total

# Compare with backup
jq .memory_count backup.json
```

## Best practices

> [!TIP]
> - **Back-up dagelijks** — automatiseer met cron
> - **Test restores** — een back-up die u niet kunt herstellen is nutteloos
> - **Bewaar meerdere versies** — minimaal 30 dagen
> - **Sla offsite op** — S3, Backblaze B2, enz.
> - **Versleutel gevoelige back-ups** — herinneringen kunnen PII bevatten
> - **Documenteer het herstelproces** — u bent het vergeten tegen de tijd dat u het nodig heeft

## Volgende stappen

- [Memory API](/docs/api/memory)
- [Cron & Scheduler](/docs/api/cron) — voor geautomatiseerde back-ups
