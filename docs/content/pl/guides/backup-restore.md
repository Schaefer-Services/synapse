---
title: "Kopia zapasowa i przywracanie"
slug: "backup-restore"
category: "guides"
summary: "Eksportuj wspomnienia do kopii zapasowej, migruj między umysłami, przywracaj po utracie danych."
audience: ["human", "llm"]
tags: ["guide", "backup", "restore", "migration"]
difficulty: "beginner"
updated: "2026-06-27"
---

# Kopia zapasowa i przywracanie

Synapse zapewnia pełny eksport/import do kopii zapasowej pamięci, migracji i
odzyskiwania po awarii. Ten przewodnik obejmuje podstawowe operacje.

## Eksport

### Pełny eksport umysłu

Eksport wszystkich wspomnień w umyśle jako JSON:

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/memory/mind-export > backup.json
```

Format odpowiedzi:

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

### Eksport przyrostowy (diff)

Eksport tylko wspomnień zmienionych od znacznika czasu:

```bash
SINCE=$(date -d "2026-06-01" +%s)
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/memory/diff?since=$SINCE" > incremental.json
```

Odpowiedź:

```json
{
  "added": [...],
  "updated": [...],
  "deleted": [...]
}
```

### Zautomatyzowane kopie zapasowe

Planowanie codziennych kopii przez cron:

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
> Endpoint cron odbiera odpowiedź, ale jej nie przechowuje. Do rzeczywistych
> kopii zapasowych należy wskazać cronem własny serwer kopii, który zapisze
> odpowiedź.

### Lepiej: zewnętrzny skrypt kopii zapasowej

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

# Zachowanie ostatnich 30 dni
find "$BACKUP_DIR" -name "synapse-*.json" -mtime +30 -delete

echo "Backup saved: $BACKUP_DIR/synapse-$DATE.json"
```

Dodać do crontab:

```cron
0 2 * * * /usr/local/bin/backup-synapse.sh
```

## Przywracanie

### Przywracanie do tego samego umysłu

```bash
# Parsowanie kopii i ponowne POST każdego wspomnienia
jq -c '.memories[]' backup.json | while read mem; do
  curl -X POST https://synapse.schaefer.zone/memory \
    -H "Authorization: Bearer YOUR_MIND_KEY" \
    -H "Content-Type: application/json" \
    -d "$(echo "$mem" | jq '{category, key, content, tags, priority}')"
done
```

### Przywracanie do nowego umysłu

```bash
# 1. Utworzenie nowego umysłu
NEW_KEY=$(curl -s -X POST https://synapse.schaefer.zone/minds \
  -H "Authorization: Bearer YOUR_JWT" \
  -H "Content-Type: application/json" \
  -d '{"name":"Restored Mind","description":"Restore from backup"}' \
  | jq -r .mind_key)

# 2. Import wspomnień do nowego umysłu
jq -c '.memories[]' backup.json | while read mem; do
  curl -X POST https://synapse.schaefer.zone/memory \
    -H "Authorization: Bearer $NEW_KEY" \
    -H "Content-Type: application/json" \
    -d "$(echo "$mem" | jq '{category, key, content, tags, priority}')"
done
```

### Skrypt przywracania w Pythonie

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

## Migracja między umysłami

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

## Kopia zapasowa innych danych

Nie zapomnij zrobić kopii zapasowej:

| Typ danych | Endpoint |
|-----------|----------|
| Wspomnienia | `GET /memory/mind-export` |
| Zadania | `GET /mind/tasks` |
| Skrypty | `GET /scripts` |
| Webhooki | `GET /webhooks` |
| Zadania cron | `GET /cron` |
| Zmienne | `GET /var` |
| Historia czatu | `GET /chat/history?limit=10000` |

## Weryfikacja

Po przywróceniu zweryfikować:

```bash
# Liczba wspomnień
curl -s -H "Authorization: Bearer $KEY" \
     https://synapse.schaefer.zone/memory/stats | jq .total

# Porównanie z kopią
jq .memory_count backup.json
```

## Najlepsze praktyki

> [!TIP]
> - **Codzienna kopia zapasowa** — zautomatyzować przez cron
> - **Testować przywracanie** — kopia, której nie da się przywrócić, jest bezużyteczna
> - **Przechowywać wiele wersji** — co najmniej 30 dni
> - **Przechowywać poza siedzibą** — S3, Backblaze B2 itp.
> - **Szyfrować wrażliwe kopie** — wspomnienia mogą zawierać dane osobowe
> - **Dokumentować proces przywracania** — zapomni się go, gdy będzie potrzebny

## Następne kroki

- [Memory API](/docs/api/memory)
- [Cron i Scheduler](/docs/api/cron) — do zautomatyzowanych kopii
