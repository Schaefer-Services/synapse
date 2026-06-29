---
title: "Backup & Restore"
slug: "backup-restore"
category: "guides"
summary: "Memories für Backup exportieren, zwischen Minds migrieren, nach Datenverlust wiederherstellen."
audience: ["human", "llm"]
tags: ["guide", "backup", "restore", "migration"]
difficulty: "beginner"
updated: "2026-06-27"
---

# Backup & Restore

Synapse bietet vollständigen Export/Import für Memory-Backup, Migration und
Disaster-Recovery. Dieser Guide behandelt die essenziellen Operationen.

## Export

### Vollständiger Mind-Export

Alle Memories eines Minds als JSON exportieren:

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/memory/mind-export > backup.json
```

Antwort-Format:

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

### Inkrementeller Export (Diff)

Nur Memories exportieren, die seit einem Zeitstempel geändert wurden:

```bash
SINCE=$(date -d "2026-06-01" +%s)
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/memory/diff?since=$SINCE" > incremental.json
```

Antwort:

```json
{
  "added": [...],
  "updated": [...],
  "deleted": [...]
}
```

### Automatisierte Backups

Tägliche Backups via Cron planen:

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
> Der Cron-Endpunkt empfängt die Antwort, speichert sie aber nicht. Für echte
> Backups lasse den Cron auf deinen eigenen Backup-Server zeigen, der die
> Antwort speichert.

### Besser: externes Backup-Script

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

Zur Crontab hinzufügen:

```cron
0 2 * * * /usr/local/bin/backup-synapse.sh
```

## Restore

### In denselben Mind wiederherstellen

```bash
# Parse backup and re-POST each memory
jq -c '.memories[]' backup.json | while read mem; do
  curl -X POST https://synapse.schaefer.zone/memory \
    -H "Authorization: Bearer YOUR_MIND_KEY" \
    -H "Content-Type: application/json" \
    -d "$(echo "$mem" | jq '{category, key, content, tags, priority}')"
done
```

### In neuen Mind wiederherstellen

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

### Python-Restore-Script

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

## Migration zwischen Minds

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

## Andere Daten sichern

Nicht vergessen zu sichern:

| Datentyp | Endpunkt |
|-----------|----------|
| Memories | `GET /memory/mind-export` |
| Tasks | `GET /mind/tasks` |
| Scripts | `GET /scripts` |
| Webhooks | `GET /webhooks` |
| Cron-Jobs | `GET /cron` |
| Variables | `GET /var` |
| Chat-Verlauf | `GET /chat/history?limit=10000` |

## Verifikation

Nach dem Restore verifizieren:

```bash
# Count memories
curl -s -H "Authorization: Bearer $KEY" \
     https://synapse.schaefer.zone/memory/stats | jq .total

# Compare with backup
jq .memory_count backup.json
```

## Best Practices

> [!TIP]
> - **Täglich sichern** — mit Cron automatisieren
> - **Restores testen** — ein Backup, das du nicht restoren kannst, ist nutzlos
> - **Mehrere Versionen aufbewahren** — mindestens 30 Tage
> - **Offsite speichern** — S3, Backblaze B2 etc.
> - **Sensible Backups verschlüsseln** — Memories können PII enthalten
> - **Restore-Prozess dokumentieren** — bis du ihn brauchst, hast du ihn vergessen

## Nächste Schritte

- [Memory-API](/docs/api/memory)
- [Cron & Scheduler](/docs/api/cron) — für automatisierte Backups
