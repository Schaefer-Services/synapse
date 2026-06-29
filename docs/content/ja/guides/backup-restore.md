---
title: "バックアップ & リストア"
slug: "backup-restore"
category: "guides"
summary: "バックアップのためのメモリエクスポート、mind 間の移行、データ損失後のリストア。"
audience: ["human", "llm"]
tags: ["guide", "backup", "restore", "migration"]
difficulty: "beginner"
updated: "2026-06-27"
---

# バックアップ & リストア

Synapse はメモリのバックアップ、移行、ディザスタリカバリのための完全なエクスポート/インポートを提供します。本ガイドでは必須操作を説明します。

## エクスポート

### 完全な mind エクスポート

mind 内の全メモリを JSON でエクスポートします。

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/memory/mind-export > backup.json
```

レスポンス形式：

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

### 差分エクスポート（Diff）

指定タイムスタンプ以降に変更されたメモリのみをエクスポートします。

```bash
SINCE=$(date -d "2026-06-01" +%s)
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/memory/diff?since=$SINCE" > incremental.json
```

レスポンス：

```json
{
  "added": [...],
  "updated": [...],
  "deleted": [...]
}
```

### 自動バックアップ

cron で毎日のバックアップをスケジュールします。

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
> cron エンドポイントはレスポンスを受け取りますが保存しません。実際のバックアップには、レスポンスを保存する独自のバックアップサーバーを cron の宛先にしてください。

### より良い方法：外部バックアップスクリプト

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

crontab に追加：

```cron
0 2 * * * /usr/local/bin/backup-synapse.sh
```

## リストア

### 同じ mind へのリストア

```bash
# Parse backup and re-POST each memory
jq -c '.memories[]' backup.json | while read mem; do
  curl -X POST https://synapse.schaefer.zone/memory \
    -H "Authorization: Bearer YOUR_MIND_KEY" \
    -H "Content-Type: application/json" \
    -d "$(echo "$mem" | jq '{category, key, content, tags, priority}')"
done
```

### 新しい mind へのリストア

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

### Python リストアスクリプト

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

## mind 間の移行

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

## その他のデータのバックアップ

以下も忘れずにバックアップしてください。

| データ型 | エンドポイント |
|-----------|----------|
| メモリ | `GET /memory/mind-export` |
| タスク | `GET /mind/tasks` |
| スクリプト | `GET /scripts` |
| Webhooks | `GET /webhooks` |
| Cron ジョブ | `GET /cron` |
| 変数 | `GET /var` |
| チャット履歴 | `GET /chat/history?limit=10000` |

## 検証

リストア後、検証します。

```bash
# Count memories
curl -s -H "Authorization: Bearer $KEY" \
     https://synapse.schaefer.zone/memory/stats | jq .total

# Compare with backup
jq .memory_count backup.json
```

## ベストプラクティス

> [!TIP]
> - **毎日バックアップ** — cron で自動化
> - **リストアをテスト** — 復元できないバックアップは無意味
> - **複数バージョンを保持** — 少なくとも 30 日分
> - **オフサイト保存** — S3、Backblaze B2 など
> - **機密バックアップを暗号化** — メモリに PII が含まれる可能性
> - **リストア手順を文書化** — 必要なときには忘れているはず

## 次のステップ

- [Memory API](/docs/api/memory)
- [Cron & Scheduler](/docs/api/cron) — 自動バックアップ用
