---
title: "Säkerhetskopiering & återställning"
slug: "backup-restore"
category: "guides"
summary: "Exportera era minnen för säkerhetskopiering, migrera mellan minds, återställ efter dataförlust."
audience: ["human", "llm"]
tags: ["guide", "backup", "restore", "migration"]
difficulty: "beginner"
updated: "2026-06-27"
---

# Säkerhetskopiering & återställning

Synapse tillhandahåller fullständig export/import för minnesbackup, migrering
och katastrofåterställning. Den här guiden täcker de väsentliga åtgärderna.

## Export

### Fullständig mind-export

Exportera alla minnen i en mind som JSON:

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/memory/mind-export > backup.json
```

Svarsformat:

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

### Inkrementell export (Diff)

Exportera endast minnen som ändrats sedan en tidsstämpel:

```bash
SINCE=$(date -d "2026-06-01" +%s)
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/memory/diff?since=$SINCE" > incremental.json
```

Svar:

```json
{
  "added": [...],
  "updated": [...],
  "deleted": [...]
}
```

### Automatiserade säkerhetskopior

Schemalägg dagliga säkerhetskopior via cron:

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
> Cron-endpoint tar emot svaret men lagrar det inte. För riktiga
> säkerhetskopior, peka cronen mot er egen backupserver som sparar svaret.

### Bättre: Externt säkerhetskopieringsskript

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

Lägg till i crontab:

```cron
0 2 * * * /usr/local/bin/backup-synapse.sh
```

## Återställning

### Återställ till samma mind

```bash
# Parse backup and re-POST each memory
jq -c '.memories[]' backup.json | while read mem; do
  curl -X POST https://synapse.schaefer.zone/memory \
    -H "Authorization: Bearer YOUR_MIND_KEY" \
    -H "Content-Type: application/json" \
    -d "$(echo "$mem" | jq '{category, key, content, tags, priority}')"
done
```

### Återställ till ny mind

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

### Python-återställningsskript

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

## Migrering mellan minds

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

## Säkerhetskopiera annan data

Glöm inte att säkerhetskopiera:

| Datatyp | Endpoint |
|-----------|----------|
| Minnen | `GET /memory/mind-export` |
| Uppgifter | `GET /mind/tasks` |
| Skript | `GET /scripts` |
| Webhooks | `GET /webhooks` |
| Cron-jobb | `GET /cron` |
| Variabler | `GET /var` |
| Chatthistorik | `GET /chat/history?limit=10000` |

## Verifiering

Efter återställning, verifiera:

```bash
# Count memories
curl -s -H "Authorization: Bearer $KEY" \
     https://synapse.schaefer.zone/memory/stats | jq .total

# Compare with backup
jq .memory_count backup.json
```

## Bästa praxis

> [!TIP]
> - **Säkerhetskopiera dagligen** — automatisera med cron
> - **Testa återställningar** — en säkerhetskopia ni inte kan återställa är värdelös
> - **Behåll flera versioner** — minst 30 dagar
> - **Lagra externt** — S3, Backblaze B2 etc.
> - **Kryptera känsliga säkerhetskopior** — minnen kan innehålla personuppgifter
> - **Dokumentera återställningsprocessen** — ni kommer att glömma den tills ni behöver den

## Nästa steg

- [Memory API](/docs/api/memory)
- [Cron & Scheduler](/docs/api/cron) — för automatiserade säkerhetskopior
