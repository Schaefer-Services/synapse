---
title: "Backup e ripristino"
slug: "backup-restore"
category: "guides"
summary: "Esporti le sue memorie per backup, migrare tra menti, ripristinare dopo perdita di dati."
audience: ["human", "llm"]
tags: ["guide", "backup", "restore", "migration"]
difficulty: "beginner"
updated: "2026-06-27"
---

# Backup e ripristino

Synapse fornisce export/import completo per backup della memoria, migrazione e
disaster recovery. Questa guida copre le operazioni essenziali.

## Export

### Export completo della mente

Esporti tutte le memorie in una mente come JSON:

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/memory/mind-export > backup.json
```

Formato della risposta:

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

### Export incrementale (diff)

Esporti solo le memorie modificate da un timestamp:

```bash
SINCE=$(date -d "2026-06-01" +%s)
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/memory/diff?since=$SINCE" > incremental.json
```

Risposta:

```json
{
  "added": [...],
  "updated": [...],
  "deleted": [...]
}
```

### Backup automatizzati

Pianifichi backup giornalieri tramite cron:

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
> L'endpoint cron riceve la risposta ma non la memorizza. Per backup reali,
> punti il cron al suo server di backup che salva la risposta.

### Meglio: script di backup esterno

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

Aggiunga a crontab:

```cron
0 2 * * * /usr/local/bin/backup-synapse.sh
```

## Ripristino

### Ripristino sulla stessa mente

```bash
# Parse backup and re-POST each memory
jq -c '.memories[]' backup.json | while read mem; do
  curl -X POST https://synapse.schaefer.zone/memory \
    -H "Authorization: Bearer YOUR_MIND_KEY" \
    -H "Content-Type: application/json" \
    -d "$(echo "$mem" | jq '{category, key, content, tags, priority}')"
done
```

### Ripristino su una nuova mente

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

### Script di ripristino in Python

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

## Migrazione tra menti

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

## Backup di altri dati

Non dimentichi di fare backup di:

| Tipo di dato | Endpoint |
|-----------|----------|
| Memorie | `GET /memory/mind-export` |
| Attività | `GET /mind/tasks` |
| Script | `GET /scripts` |
| Webhook | `GET /webhooks` |
| Cron job | `GET /cron` |
| Variabili | `GET /var` |
| Cronologia chat | `GET /chat/history?limit=10000` |

## Verifica

Dopo il ripristino, verifichi:

```bash
# Count memories
curl -s -H "Authorization: Bearer $KEY" \
     https://synapse.schaefer.zone/memory/stats | jq .total

# Compare with backup
jq .memory_count backup.json
```

## Best practice

> [!TIP]
> - **Backup giornaliero** — automatizzi con cron
> - **Testi i ripristini** — un backup che non può ripristinare è inutile
> - **Mantenga versioni multiple** — almeno 30 giorni
> - **Salvi offsite** — S3, Backblaze B2, ecc.
> - **Cifri i backup sensibili** — le memorie possono contenere PII
> - **Documenti il processo di ripristino** — lo dimenticherà quando le servirà

## Prossimi passi

- [Memory API](/docs/api/memory)
- [Cron & Scheduler](/docs/api/cron) — per backup automatizzati
