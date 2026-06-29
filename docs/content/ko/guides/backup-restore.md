---
title: "백업 및 복원"
slug: "backup-restore"
category: "guides"
summary: "백업을 위해 메모리 내보내기, 마인드 간 마이그레이션, 데이터 손실 후 복원."
audience: ["human", "llm"]
tags: ["guide", "backup", "restore", "migration"]
difficulty: "beginner"
updated: "2026-06-27"
---

# 백업 및 복원

Synapse는 메모리 백업, 마이그레이션 및 재해 복구를 위한 전체 내보내기/가져오기를
제공합니다. 이 가이드는 필수 작업을 다룹니다.

## 내보내기

### 전체 마인드 내보내기

마인드의 모든 메모리를 JSON으로 내보내기:

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/memory/mind-export > backup.json
```

응답 형식:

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

### 증분 내보내기 (Diff)

타임스탬프 이후 변경된 메모리만 내보내기:

```bash
SINCE=$(date -d "2026-06-01" +%s)
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/memory/diff?since=$SINCE" > incremental.json
```

응답:

```json
{
  "added": [...],
  "updated": [...],
  "deleted": [...]
}
```

### 자동화된 백업

cron을 통해 일일 백업 예약:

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
> cron 엔드포인트는 응답을 받지만 저장하지 않습니다. 실제 백업을
> 위해 cron을 응답을 저장하는 자체 백업 서버로 지정하십시오.

### 더 나은 방법: 외부 백업 스크립트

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

crontab에 추가:

```cron
0 2 * * * /usr/local/bin/backup-synapse.sh
```

## 복원

### 동일 마인드로 복원

```bash
# Parse backup and re-POST each memory
jq -c '.memories[]' backup.json | while read mem; do
  curl -X POST https://synapse.schaefer.zone/memory \
    -H "Authorization: Bearer YOUR_MIND_KEY" \
    -H "Content-Type: application/json" \
    -d "$(echo "$mem" | jq '{category, key, content, tags, priority}')"
done
```

### 새 마인드로 복원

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

### Python 복원 스크립트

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

## 마인드 간 마이그레이션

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

## 기타 데이터 백업

다음도 백업하는 것을 잊지 마십시오:

| 데이터 유형 | 엔드포인트 |
|-----------|----------|
| Memories | `GET /memory/mind-export` |
| Tasks | `GET /mind/tasks` |
| Scripts | `GET /scripts` |
| Webhooks | `GET /webhooks` |
| Cron jobs | `GET /cron` |
| Variables | `GET /var` |
| Chat history | `GET /chat/history?limit=10000` |

## 검증

복원 후 검증:

```bash
# Count memories
curl -s -H "Authorization: Bearer $KEY" \
     https://synapse.schaefer.zone/memory/stats | jq .total

# Compare with backup
jq .memory_count backup.json
```

## 모범 사례

> [!TIP]
> - **매일 백업** — cron으로 자동화
> - **복원 테스트** — 복원할 수 없는 백업은 쓸모가 없음
> - **여러 버전 유지** — 최소 30일
> - **오프사이트 저장** — S3, Backblaze B2 등
> - **민감한 백업 암호화** — 메모리에 PII가 포함될 수 있음
> - **복원 프로세스 문서화** — 필요할 때 잊어버릴 것입니다

## 다음 단계

- [Memory API](/docs/api/memory)
- [Cron 및 Scheduler](/docs/api/cron) — 자동화된 백업용
